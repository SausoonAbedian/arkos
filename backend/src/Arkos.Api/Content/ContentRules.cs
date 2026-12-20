using System.Net.Mail;
using System.Text.RegularExpressions;

namespace Arkos.Api.Content;

/// <summary>Something to fix. BlockId is null for the page's header and the contact details.</summary>
public sealed record ContentProblem(Guid? BlockId, string Field, string Message);

public static partial class ContentRules
{
    public const int MaxDepth = 5;
    public const int MaxBlocks = 400;

    /// <summary>Versions and their changes: about 285 versions with 6 changes each.</summary>
    public const int MaxChangelogBlocks = 2000;
    private const int MaxLine = 200;

    /// <summary>A place, a phone number, an address and two profiles fit on it.</summary>
    private const int MaxDetails = 300;
    private const int MaxText = 8000;
    private const int MaxTags = 40;
    private const int MaxTag = 60;
    private const int MaxLink = 500;

    /// <summary>What must hold for a draft to be saved at all. Unfinished is fine.</summary>
    public static IReadOnlyList<ContentProblem> CheckDraft(string key, ContentBody body)
    {
        ArgumentNullException.ThrowIfNull(body);
        var problems = new List<ContentProblem>();
        var isChangelog = key == ContentPage.Changelog;
        var most = isChangelog ? MaxChangelogBlocks : MaxBlocks;
        var blocks = body.AllBlocks().Take(most + 1).ToList();
        if (blocks.Count > most)
        {
            problems.Add(new(null, "blocks", $"A page can have at most {most} blocks."));
            return problems;
        }

        if (blocks.Select(block => block.Id).Distinct().Count() != blocks.Count)
        {
            problems.Add(new(null, "blocks", "Two blocks have the same id."));
        }

        if (Depth(body.Blocks) > MaxDepth)
        {
            problems.Add(new(null, "blocks", $"Blocks can be nested {MaxDepth} deep."));
        }

        if (isChangelog && Depth(body.Blocks) > 2)
        {
            problems.Add(new(null, "blocks", "The changelog has versions, and changes inside them."));
        }

        CheckKeys(null, body.Header.Keys, problems);
        foreach (var text in body.Header.Values)
        {
            CheckLength(null, "title", text.Title, MaxLine, problems);
            CheckLength(null, "subtitle", text.Subtitle, MaxLine, problems);
            CheckLength(null, "details", text.Details, MaxDetails, problems);
            CheckLength(null, "summary", text.Summary, MaxText, problems);
        }

        // Only a version has the exact day, and only a change has a kind.
        var versions = isChangelog ? body.Blocks.Select(block => block.Id).ToHashSet() : [];
        foreach (var block in blocks)
        {
            CheckBlock(block, versions.Contains(block.Id), problems);
            if (block.Kind is not null && (!isChangelog || versions.Contains(block.Id) || !Changelog.Kinds.Contains(block.Kind)))
            {
                problems.Add(new(block.Id, "kind", "Choose New, Fixed or Changed."));
            }
        }

        return problems;
    }

    /// <summary>What must also hold before visitors see it.</summary>
    public static IReadOnlyList<ContentProblem> CheckForPublishing(string key, ContentBody body)
    {
        ArgumentNullException.ThrowIfNull(body);
        var problems = CheckDraft(key, body).ToList();
        if (key == ContentPage.Changelog)
        {
            problems.AddRange(Changelog.CheckForPublishing(body));
            return problems;
        }

        // About has fixed parts and no title of its own. A part without words isn't shown.
        var isAbout = key == ContentPage.About;
        if (isAbout && body.AllBlocks().All(HasNoWords))
        {
            problems.Add(new(null, "blocks", "Write something in at least one part first."));
        }

        if (!isAbout && string.IsNullOrWhiteSpace(body.HeaderWords().Title))
        {
            problems.Add(new(null, "title", "The page needs a title."));
        }

        foreach (var block in body.AllBlocks())
        {
            var text = block.Words();
            if (!isAbout && HasNoWords(block))
            {
                problems.Add(new(block.Id, "title", "Give this block a title or some text, or remove it."));
            }

            if (block.PhotoId is not null && string.IsNullOrWhiteSpace(text.PhotoDescription))
            {
                problems.Add(new(block.Id, "photoDescription", "Describe the photo, for people who can't see it."));
            }
        }

        return problems;
    }

    public static IReadOnlyList<ContentProblem> CheckContact(ContactDetails contact)
    {
        ArgumentNullException.ThrowIfNull(contact);
        var problems = new List<ContentProblem>();
        if (contact.Email is { Length: > 0 } email && (email.Length > MaxLine || !MailAddress.TryCreate(email, out var parsed) || parsed.Address != email))
        {
            problems.Add(new(null, "email", "That isn't a complete email address."));
        }

        CheckSite("linkedIn", contact.LinkedIn, "linkedin.com", problems);
        CheckSite("gitHub", contact.GitHub, "github.com", problems);
        return problems;
    }

    private static bool HasNoWords(Block block) =>
        string.IsNullOrWhiteSpace(block.Words().Title) && string.IsNullOrWhiteSpace(block.Words().Body);

    private static void CheckBlock(Block block, bool isVersion, List<ContentProblem> problems)
    {
        CheckKeys(block.Id, block.Text.Keys, problems);
        foreach (var text in block.Text.Values)
        {
            CheckLength(block.Id, "title", text.Title, MaxLine, problems);
            CheckLength(block.Id, "subtitle", text.Subtitle, MaxLine, problems);
            CheckLength(block.Id, "location", text.Location, MaxLine, problems);
            CheckLength(block.Id, "body", text.Body, MaxText, problems);
            CheckLength(block.Id, "photoDescription", text.PhotoDescription, MaxLine, problems);
        }

        if (isVersion)
        {
            if (block.Start is not null && !Changelog.IsDay(block.Start))
            {
                problems.Add(new(block.Id, "start", "Use a full date: day, month and year."));
            }
        }
        else
        {
            CheckDate(block.Id, "start", block.Start, problems);
        }

        CheckDate(block.Id, "end", block.End, problems);
        if (block is { Start: { } start, End: { } end, Ongoing: false }
            && string.CompareOrdinal(end[..Math.Min(end.Length, start.Length)], start[..Math.Min(end.Length, start.Length)]) < 0)
        {
            problems.Add(new(block.Id, "end", "This ends before it starts."));
        }

        if (block.Link is { Length: > 0 } link && !IsSafeLink(link))
        {
            problems.Add(new(block.Id, "link", "Use a full web address starting with https:// or http://, or mailto:."));
        }

        if (block.Tags.Count > MaxTags || block.Tags.Any(tag => string.IsNullOrWhiteSpace(tag) || tag.Length > MaxTag))
        {
            problems.Add(new(block.Id, "tags", $"Use at most {MaxTags} tags of up to {MaxTag} characters."));
        }
    }

    /// <summary>Anything else, such as "javascript:", could run code in a visitor's browser.</summary>
    private static bool IsSafeLink(string link) =>
        link.Length <= MaxLink && Uri.TryCreate(link, UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeMailto);

    private static void CheckSite(string field, string? link, string host, List<ContentProblem> problems)
    {
        if (link is not { Length: > 0 })
        {
            return;
        }

        if (link.Length > MaxLink || !Uri.TryCreate(link, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps
            || !(uri.Host == host || uri.Host.EndsWith($".{host}", StringComparison.Ordinal)))
        {
            problems.Add(new(null, field, $"Use the full address, starting with https://{host}/."));
        }
    }

    private static void CheckDate(Guid id, string field, string? date, List<ContentProblem> problems)
    {
        if (date is not null && !DatePattern().IsMatch(date))
        {
            problems.Add(new(id, field, "Use a year, or a year and month."));
        }
    }

    private static void CheckLength(Guid? id, string field, string? value, int max, List<ContentProblem> problems)
    {
        if (value?.Length > max)
        {
            problems.Add(new(id, field, $"Keep this under {max} characters."));
        }
    }

    private static void CheckKeys(Guid? id, IEnumerable<string> keys, List<ContentProblem> problems)
    {
        if (keys.Any(key => key != ContentBody.Words))
        {
            problems.Add(new(id, "text", "Unknown words."));
        }
    }

    private static int Depth(IReadOnlyList<Block> blocks) => blocks.Count == 0 ? 0 : 1 + blocks.Max(block => Depth(block.Blocks));

    [GeneratedRegex(@"^(19|20)\d{2}(-(0[1-9]|1[0-2]))?\z")]
    private static partial Regex DatePattern();
}
