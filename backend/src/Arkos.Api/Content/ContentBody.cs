namespace Arkos.Api.Content;

/// <summary>
/// A page built from blocks: the resume, About or the changelog. Its words are stored under "en", so the stored pages can stay as they
/// are if there is ever more to tell apart.
/// </summary>
public sealed record ContentBody
{
    public IReadOnlyDictionary<string, HeaderText> Header { get; init; } = new Dictionary<string, HeaderText>();

    public IReadOnlyList<Block> Blocks { get; init; } = [];

    public IEnumerable<Block> AllBlocks() => Blocks.SelectMany(block => block.WithDescendants());

    public const string Words = "en";

    public HeaderText HeaderWords() => Header.GetValueOrDefault(Words) ?? new HeaderText();
}

/// <summary>The top of the page. On the resume the title is the person's name.</summary>
public sealed record HeaderText
{
    public string? Title { get; init; }

    public string? Subtitle { get; init; }

    /// <summary>One line under the subtitle, in the owner's own words: where they are, how to reach them and the like.</summary>
    public string? Details { get; init; }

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

    /// <summary>"2021" or "2021-03". A version in the changelog has the exact day: "2026-12-19".</summary>
    public string? Start { get; init; }

    public string? End { get; init; }

    public bool Ongoing { get; init; }

    public string? Link { get; init; }

    public IReadOnlyList<string> Tags { get; init; } = [];

    public Guid? PhotoId { get; init; }

    /// <summary>Only in the changelog: what kind of change this is. See <see cref="Changelog.Kinds"/>.</summary>
    public string? Kind { get; init; }

    public IReadOnlyList<Block> Blocks { get; init; } = [];

    public BlockText Words() => Text.GetValueOrDefault(ContentBody.Words) ?? new BlockText();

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
