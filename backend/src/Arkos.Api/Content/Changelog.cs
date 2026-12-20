using System.Globalization;
using System.Text.RegularExpressions;

namespace Arkos.Api.Content;

/// <summary>One thing that is different in a version.</summary>
public sealed record ChangelogChange(Guid Id, string Kind, string? Title, string? Text);

/// <summary>One version, as visitors see it. Date is "2026-12-19".</summary>
public sealed record ChangelogVersion(Guid Id, string Number, string Date, string? Summary, IReadOnlyList<ChangelogChange> Changes);

public sealed record ChangelogPage(IReadOnlyList<ChangelogVersion> Versions, int Page, int Pages);

/// <summary>
/// The changelog is a page of blocks like the resume: a block at the top is a version (title: its number, second line:
/// one sentence about it, start: the day it went live), and the blocks inside it are its changes.
/// A version without a date isn't released yet, and visitors never get it.
/// </summary>
public static partial class Changelog
{
    public const int VersionsPerPage = 10;

    public const string New = "new";
    public const string Fixed = "fixed";
    public const string Changed = "changed";

    public static readonly IReadOnlySet<string> Kinds = new HashSet<string> { New, Fixed, Changed };

    public static bool IsDay(string date) =>
        date.Length == 10 && DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) && day.Year is >= 1900 and < 2100;

    /// <summary>The versions visitors see, the newest first. On the same day the higher number is the newer one.</summary>
    public static IReadOnlyList<ChangelogVersion> Released(ContentBody body)
    {
        ArgumentNullException.ThrowIfNull(body);
        return body.Blocks
            .Where(block => block.Start is not null && IsDay(block.Start))
            .OrderByDescending(block => block.Start, StringComparer.Ordinal)
            .ThenByDescending(block => NumberOf(block), Comparer<long[]>.Create(Compare))
            .Select(block => new ChangelogVersion(
                block.Id,
                block.Words().Title?.Trim() ?? "",
                block.Start!,
                Clean(block.Words().Subtitle),
                [.. block.Blocks.Select(change => new ChangelogChange(change.Id, change.Kind ?? Changed, Clean(change.Words().Title), Clean(change.Words().Body)))]))
            .ToList();
    }

    /// <summary>One page of them, or null where there is nothing to show.</summary>
    public static ChangelogPage? Page(ContentBody body, int page)
    {
        var versions = Released(body);
        var pages = (versions.Count + VersionsPerPage - 1) / VersionsPerPage;
        return page < 1 || page > pages ? null : new([.. versions.Skip((page - 1) * VersionsPerPage).Take(VersionsPerPage)], page, pages);
    }

    /// <summary>What must hold before visitors see it. A version without a date may be unfinished: it stays off the site.</summary>
    public static IEnumerable<ContentProblem> CheckForPublishing(ContentBody body)
    {
        ArgumentNullException.ThrowIfNull(body);
        var numbers = new HashSet<string>();
        foreach (var version in body.Blocks)
        {
            var number = version.Words().Title?.Trim() ?? "";
            if (!NumberPattern().IsMatch(number))
            {
                yield return new(version.Id, "title", "Give the version three numbers, like 1.2.0.");
            }
            else if (!numbers.Add(number))
            {
                yield return new(version.Id, "title", "Another version has this number.");
            }

            if (version.Start is null)
            {
                continue;
            }

            foreach (var change in version.Blocks)
            {
                if (change.Kind is null)
                {
                    yield return new(change.Id, "kind", "Choose New, Fixed or Changed.");
                }

                if (string.IsNullOrWhiteSpace(change.Words().Title) && string.IsNullOrWhiteSpace(change.Words().Body))
                {
                    yield return new(change.Id, "title", "Give this change a title or some text, or remove it.");
                }
            }
        }
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static long[] NumberOf(Block version) =>
        NumberPattern().IsMatch(version.Words().Title?.Trim() ?? "") ? [.. version.Words().Title!.Trim().Split('.').Select(long.Parse)] : [];

    private static int Compare(long[]? a, long[]? b)
    {
        a ??= [];
        b ??= [];
        for (var i = 0; i < Math.Max(a.Length, b.Length); i++)
        {
            var difference = (i < a.Length ? a[i] : -1).CompareTo(i < b.Length ? b[i] : -1);
            if (difference != 0)
            {
                return difference;
            }
        }

        return 0;
    }

    [GeneratedRegex(@"^\d{1,4}\.\d{1,4}\.\d{1,4}\z")]
    private static partial Regex NumberPattern();
}
