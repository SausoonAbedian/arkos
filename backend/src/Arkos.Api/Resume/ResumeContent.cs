using System.Text.Json;
using System.Text.Json.Serialization;

namespace Arkos.Api.Resume;

/// <summary>
/// The resume as resume.json has it, beside this file. The page and both PDFs are made from it, so a change there changes
/// all three. In every list of lines an empty line starts a new paragraph, and lines starting with "- " make a list.
/// </summary>
public sealed record ResumeContent
{
    private static readonly JsonSerializerOptions Strict = new(JsonSerializerDefaults.Web) { UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow };
    private static readonly Lazy<ResumeContent> Written = new(() => Read(Assets.Read("resume.json")));

    /// <summary>The owner's own.</summary>
    public static ResumeContent Own => Written.Value;

    public required string Name { get; init; }

    public string? Headline { get; init; }

    /// <summary>One line under the headline, in the owner's own words: where they are, how to reach them and the like.</summary>
    public string? Details { get; init; }

    public IReadOnlyList<string> Summary { get; init; } = [];

    public IReadOnlyList<ResumeEntry> Sections { get; init; } = [];

    /// <summary>A misspelled name is an error, or its text would silently be missing from the page.</summary>
    public static ResumeContent Read(ReadOnlySpan<byte> json) =>
        JsonSerializer.Deserialize<ResumeContent>(json, Strict) ?? throw new JsonException("The resume is empty.");
}

/// <summary>A section of the resume, or anything inside one. All are alike, whatever their depth, and any field can be left out.</summary>
public sealed record ResumeEntry
{
    public string? Title { get; init; }

    public string? Subtitle { get; init; }

    public string? Place { get; init; }

    /// <summary>"2021" or "2021-03".</summary>
    public string? Start { get; init; }

    public string? End { get; init; }

    public bool Ongoing { get; init; }

    public IReadOnlyList<string> Text { get; init; } = [];

    public string? Link { get; init; }

    public IReadOnlyList<string> Tags { get; init; } = [];

    public IReadOnlyList<ResumeEntry> Entries { get; init; } = [];

    public IEnumerable<ResumeEntry> WithAllInside() => Entries.SelectMany(entry => entry.WithAllInside()).Prepend(this);
}
