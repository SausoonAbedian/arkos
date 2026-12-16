namespace Arkos.Api.Content;

/// <summary>
/// A page built from blocks: the resume or About. Words are kept per language, keyed "en", "hy" or "ru";
/// everything else is the same in every language.
/// </summary>
public sealed record ContentBody
{
    public IReadOnlyDictionary<string, HeaderText> Header { get; init; } = new Dictionary<string, HeaderText>();

    public IReadOnlyList<Block> Blocks { get; init; } = [];

    public IEnumerable<Block> AllBlocks() => Blocks.SelectMany(block => block.WithDescendants());

    /// <summary>The header in a language, with English for whatever isn't translated yet.</summary>
    public HeaderText HeaderIn(string language)
    {
        var own = Header.GetValueOrDefault(language) ?? new HeaderText();
        var english = Header.GetValueOrDefault(Languages.Default) ?? new HeaderText();
        return new()
        {
            Title = Languages.Either(own.Title, english.Title), Subtitle = Languages.Either(own.Subtitle, english.Subtitle), Summary = Languages.Either(own.Summary, english.Summary),
        };
    }
}

/// <summary>The top of the page. On the resume the title is the person's name.</summary>
public sealed record HeaderText
{
    public string? Title { get; init; }

    public string? Subtitle { get; init; }

    public string? Summary { get; init; }
}

/// <summary>
/// One block. All blocks are alike, whatever their depth, and any field can be empty. The id never changes,
/// however the block is moved.
/// </summary>
public sealed record Block
{
    public required Guid Id { get; init; }

    public IReadOnlyDictionary<string, BlockText> Text { get; init; } = new Dictionary<string, BlockText>();

    /// <summary>"2021" or "2021-03".</summary>
    public string? Start { get; init; }

    public string? End { get; init; }

    public bool Ongoing { get; init; }

    public string? Link { get; init; }

    public IReadOnlyList<string> Tags { get; init; } = [];

    public Guid? PhotoId { get; init; }

    public IReadOnlyList<Block> Blocks { get; init; } = [];

    /// <summary>The words in a language, with English for whatever isn't translated yet.</summary>
    public BlockText In(string language)
    {
        var own = Text.GetValueOrDefault(language) ?? new BlockText();
        var english = Text.GetValueOrDefault(Languages.Default) ?? new BlockText();
        return new()
        {
            Title = Languages.Either(own.Title, english.Title), Subtitle = Languages.Either(own.Subtitle, english.Subtitle),
            Location = Languages.Either(own.Location, english.Location), Body = Languages.Either(own.Body, english.Body),
            PhotoDescription = Languages.Either(own.PhotoDescription, english.PhotoDescription),
        };
    }

    public IEnumerable<Block> WithDescendants() => Blocks.SelectMany(block => block.WithDescendants()).Prepend(this);
}

public sealed record BlockText
{
    public string? Title { get; init; }

    public string? Subtitle { get; init; }

    public string? Location { get; init; }

    /// <summary>Plain text. An empty line starts a new paragraph, and lines starting with "- " make a list.</summary>
    public string? Body { get; init; }

    /// <summary>What the photo shows, for people who can't see it.</summary>
    public string? PhotoDescription { get; init; }
}

public static class Languages
{
    public const string Default = "en";

    public static readonly IReadOnlySet<string> All = new HashSet<string> { Default, "hy", "ru" };

    public static string? Either(string? own, string? english) => string.IsNullOrWhiteSpace(own) ? english : own;
}
