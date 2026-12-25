using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Trackers;

public sealed class LeetCodeTracker(ArkosDbContext db, LeetCodeClient leetCode, SessionProtector sessions, IConfiguration config) : ITracker
{
    /// <summary>Asking for one problem's history at a time, with a pause, keeps this well clear of LeetCode's limits.</summary>
    private readonly TimeSpan _pause = TimeSpan.FromMilliseconds(config.GetValue("Trackers:LeetCodePauseMilliseconds", 900));

    public TrackerKind Kind => TrackerKind.LeetCode;

    public async Task<TrackerProblem?> RefreshAsync(TrackerSettings settings, IProgress<string> progress, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(progress);
        try
        {
            var totals = await leetCode.GetTotalsAsync(settings.LeetCodeUser!, ct);
            // Written over the old ones, not after deleting them: whoever asked in between was told that there is no page.
            db.Entry(totals).State = await db.LeetCodeTotals.AnyAsync(ct) ? EntityState.Modified : EntityState.Added;
            await db.SaveChangesAsync(ct);

            var problem = await AddEverythingAsync(settings, progress, ct);
            // Without a working session there is still the public list of recent ones.
            if (problem is not null || settings.ProtectedLeetCodeSession is null)
            {
                await AddRecentAsync(settings.LeetCodeUser!, ct);
            }

            return problem;
        }
        catch (Exception exception) when (LeetCodeClient.IsUnusable(exception) && !ct.IsCancellationRequested)
        {
            throw new TrackerException(TrackerProblem.Unreachable, "LeetCode's answer has a different shape than expected.", exception);
        }
    }

    private async Task<TrackerProblem?> AddEverythingAsync(TrackerSettings settings, IProgress<string> progress, CancellationToken ct)
    {
        if (settings.ProtectedLeetCodeSession is null)
        {
            return null;
        }

        if (sessions.Reveal(settings) is not { } session || await leetCode.GetSessionOwnerAsync(session, ct) is not { } owner)
        {
            return TrackerProblem.SessionExpired;
        }

        if (!string.Equals(owner, settings.LeetCodeUser, StringComparison.OrdinalIgnoreCase))
        {
            return TrackerProblem.SessionOfAnotherUser;
        }

        var solved = await leetCode.GetAllSolvedAsync(session, ct);
        var saved = await db.LeetCodeProblems.ToDictionaryAsync(problem => problem.Slug, ct);
        foreach (var found in solved)
        {
            if (!saved.TryGetValue(found.Slug, out var own))
            {
                own = new LeetCodeProblem
                {
                    Slug = found.Slug, Number = found.Number, Title = found.Title, Difficulty = found.Difficulty,
                    // Until its history is in, the last submission is the best guess for when it was solved.
                    LastSolvedAt = found.LastSubmittedAt,
                };
                db.Add(own);
                saved.Add(own.Slug, own);
            }

            (own.Number, own.Title, own.Difficulty, own.LastSubmittedAt) = (found.Number, found.Title, found.Difficulty, found.LastSubmittedAt);
        }

        await db.SaveChangesAsync(ct);

        // Only problems with something new. Each one is saved as it arrives, so an interruption costs nothing.
        var waiting = saved.Values.Where(own => own.LastSubmittedAt is not null && (own.HistoryUpTo is null || own.HistoryUpTo < own.LastSubmittedAt))
            .OrderByDescending(own => own.LastSubmittedAt).ToList();
        for (var i = 0; i < waiting.Count; i++)
        {
            progress.Report($"{i + 1} of {waiting.Count}");
            await Task.Delay(_pause, ct);
            var own = waiting[i];
            await AddSubmissionsAsync(own, await leetCode.GetHistoryAsync(session, own.Slug, own.HistoryUpTo, ct), ct);
            own.HistoryUpTo = own.LastSubmittedAt;
            await db.SaveChangesAsync(ct);
        }

        return null;
    }

    private async Task AddRecentAsync(string user, CancellationToken ct)
    {
        var recent = (await leetCode.GetRecentlySolvedAsync(user, ct)).GroupBy(submission => submission.ProblemSlug).ToList();
        var slugs = recent.Select(group => group.Key).ToList();
        var saved = await db.LeetCodeProblems.Where(problem => slugs.Contains(problem.Slug)).ToDictionaryAsync(problem => problem.Slug, ct);
        foreach (var (slug, number, title, difficulty) in await leetCode.GetProblemsAsync([.. slugs.Where(slug => !saved.ContainsKey(slug))], ct))
        {
            var added = new LeetCodeProblem { Slug = slug, Number = number, Title = title, Difficulty = difficulty };
            db.Add(added);
            saved.Add(slug, added);
        }

        foreach (var group in recent.Where(group => saved.ContainsKey(group.Key)))
        {
            await AddSubmissionsAsync(saved[group.Key], [.. group], ct);
        }

        await db.SaveChangesAsync(ct);
    }

    private async Task AddSubmissionsAsync(LeetCodeProblem problem, IReadOnlyList<LeetCodeSubmission> found, CancellationToken ct)
    {
        var known = await db.LeetCodeSubmissions.Where(submission => submission.ProblemSlug == problem.Slug).Select(submission => submission.Id).ToHashSetAsync(ct);
        foreach (var submission in found.Where(submission => known.Add(submission.Id)))
        {
            db.Add(submission);
        }

        var accepted = found.Where(submission => submission.Result == "Accepted").Select(submission => (DateTimeOffset?)submission.At).Max();
        if (accepted is { } at && (at > problem.LastSolvedAt || problem.HistoryUpTo is null))
        {
            problem.LastSolvedAt = at;
        }
    }
}
