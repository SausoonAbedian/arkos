using System.Globalization;
using Arkos.Api.Content;

namespace Arkos.Api.Resume;

/// <summary>A paragraph, or one line of a list.</summary>
public sealed record TextPart(string Text, bool IsBullet);

public sealed record ContactLink(string Text, string Address);

public sealed record ResumeNode(
    string? Title, string? Subtitle, string? When, string? Where, string? Link,
    IReadOnlyList<TextPart> Text, IReadOnlyList<string> Tags, IReadOnlyList<ResumeNode> Children)
{
    /// <summary>Dates and place on one line.</summary>
    public string? Details => Join(" · ", When, Where);

    public static string? Join(string separator, params string?[] parts)
    {
        var present = parts.Where(part => !string.IsNullOrWhiteSpace(part)).ToList();
        return present.Count == 0 ? null : string.Join(separator, present);
    }
}

/// <summary>
/// The resume in one language, worked out once for all three files. Photos are left out on purpose: they get in
/// the way of the software many employers use to read resumes.
/// </summary>
public sealed record ResumeDocument(
    string Name, string? Headline, IReadOnlyList<TextPart> Summary, IReadOnlyList<ContactLink> Contact, IReadOnlyList<ResumeNode> Sections)
{
    public static ResumeDocument From(ContentBody body, ContactDetails contact, string language)
    {
        ArgumentNullException.ThrowIfNull(body);
        ArgumentNullException.ThrowIfNull(contact);
        var header = body.HeaderIn(language);
        var links = new List<ContactLink>();
        if (contact.Email is { } email)
        {
            links.Add(new(email, $"mailto:{email}"));
        }

        links.AddRange(new[] { contact.LinkedIn, contact.GitHub }.OfType<string>().Select(address => new ContactLink(Readable(address), address)));
        return new(
            Clean(header.Title) ?? "Resume", Clean(header.Subtitle), Split(header.Summary), links,
            [.. body.Blocks.Select(block => Node(block, language))]);
    }

    /// <summary>The name in the file names, such as "Ani-Petrosyan-Resume".</summary>
    public string FileName
    {
        get
        {
            var words = Name.Split([.. Name.Where(c => !char.IsLetterOrDigit(c)).Distinct()], StringSplitOptions.RemoveEmptyEntries);
            return string.Join('-', words.Append("Resume").Distinct());
        }
    }

    public static IReadOnlyList<TextPart> Split(string? text)
    {
        var parts = new List<TextPart>();
        var paragraph = new List<string>();
        foreach (var raw in (text ?? "").ReplaceLineEndings("\n").Split('\n').Append(""))
        {
            var line = raw.Trim();
            var bullet = line.StartsWith("- ", StringComparison.Ordinal);
            if ((bullet || line.Length == 0) && paragraph.Count > 0)
            {
                parts.Add(new(string.Join(' ', paragraph), IsBullet: false));
                paragraph.Clear();
            }

            if (bullet)
            {
                parts.Add(new(line[2..].Trim(), IsBullet: true));
            }
            else if (line.Length > 0)
            {
                paragraph.Add(line);
            }
        }

        return parts;
    }

    public static string? Dates(string? start, string? end, bool ongoing, string language)
    {
        var from = Date(start, language);
        var to = ongoing ? Present(language) : Date(end, language);
        return from == to ? from : ResumeNode.Join(" – ", from, to);
    }

    private static string? Date(string? date, string language) => date is { Length: 7 }
        ? DateOnly.ParseExact(date, "yyyy-MM", CultureInfo.InvariantCulture).ToString("MMM yyyy", CultureInfo.GetCultureInfo(language))
        : date;

    private static string Present(string language) => language switch
    {
        "hy" => "այժմ",
        "ru" => "по настоящее время",
        _ => "Present",
    };

    private static ResumeNode Node(Block block, string language)
    {
        var text = block.In(language);
        return new(
            Clean(text.Title), Clean(text.Subtitle), Dates(block.Start, block.End, block.Ongoing, language), Clean(text.Location),
            Clean(block.Link), Split(text.Body), block.Tags, [.. block.Blocks.Select(child => Node(child, language))]);
    }

    public static string Readable(string address)
    {
        ArgumentNullException.ThrowIfNull(address);
        var start = address.IndexOf("://", StringComparison.Ordinal);
        var rest = start < 0 ? address.Replace("mailto:", "", StringComparison.Ordinal) : address[(start + 3)..];
        return (rest.StartsWith("www.", StringComparison.Ordinal) ? rest[4..] : rest).TrimEnd('/');
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
