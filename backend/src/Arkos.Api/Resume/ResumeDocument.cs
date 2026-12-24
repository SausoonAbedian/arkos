using System.Globalization;

namespace Arkos.Api.Resume;

/// <summary>A paragraph, or one line of a list.</summary>
public sealed record TextPart(string Text, bool IsBullet);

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
/// The resume as the PDFs have it.
/// </summary>
public sealed record ResumeDocument(
    string Name, string? Headline, string? Details, IReadOnlyList<TextPart> Summary, IReadOnlyList<ResumeNode> Sections)
{
    public static ResumeDocument From(ResumeContent resume)
    {
        ArgumentNullException.ThrowIfNull(resume);
        return new(Clean(resume.Name) ?? "Resume", Clean(resume.Headline), Clean(resume.Details), Split(resume.Summary), [.. resume.Sections.Select(Node)]);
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

    public static IReadOnlyList<TextPart> Split(IReadOnlyList<string> lines)
    {
        var parts = new List<TextPart>();
        var paragraph = new List<string>();
        foreach (var raw in lines.Append(""))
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

    public static string? Dates(string? start, string? end, bool ongoing)
    {
        var from = Date(start);
        var to = ongoing ? "Present" : Date(end);
        return from == to ? from : ResumeNode.Join(" – ", from, to);
    }

    private static string? Date(string? date) => date is { Length: 7 }
        ? DateOnly.ParseExact(date, "yyyy-MM", CultureInfo.InvariantCulture).ToString("MMM yyyy", CultureInfo.InvariantCulture)
        : date;

    private static ResumeNode Node(ResumeEntry entry) => new(
        Clean(entry.Title), Clean(entry.Subtitle), Dates(entry.Start, entry.End, entry.Ongoing), Clean(entry.Place),
        Clean(entry.Link), Split(entry.Text), entry.Tags, [.. entry.Entries.Select(Node)]);

    public static string Readable(string address)
    {
        ArgumentNullException.ThrowIfNull(address);
        var start = address.IndexOf("://", StringComparison.Ordinal);
        var rest = start < 0 ? address.Replace("mailto:", "", StringComparison.Ordinal) : address[(start + 3)..];
        return (rest.StartsWith("www.", StringComparison.Ordinal) ? rest[4..] : rest).TrimEnd('/');
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
