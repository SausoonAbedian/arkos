using Arkos.Api.Data;
using Arkos.Api.Logs;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Trackers;

public sealed record PublicProject(
    long Id, string Name, string? Description, string Address, string? Homepage, int Stars, int Forks, bool IsArchived,
    IReadOnlyList<string> Topics, IReadOnlyList<LanguageShare> Languages, DateTimeOffset PushedAt);

public sealed record ProjectsPage(string User, IReadOnlyList<PublicProject> Projects, DateTimeOffset UpdatedAt, int IntervalMinutes);

public sealed record CountByDifficulty(int Easy, int Medium, int Hard);

/// <summary>A solved problem, with how many of its submissions were accepted and how many failed.</summary>
public sealed record PublicProblem(int Number, string Slug, string Title, Difficulty Difficulty, DateTimeOffset LastSolvedAt, int Accepted, int Failed);

public sealed record LeetCodePage(
    string User, CountByDifficulty Solved, CountByDifficulty Available, IReadOnlyList<PublicProblem> Problems, DateTimeOffset UpdatedAt, int IntervalMinutes);

public sealed record PublicSubmission(DateTimeOffset At, string Result, string? Language, string? Runtime, string? Memory);

/// <param name="User">Who is followed, or null when nobody is.</param>
/// <param name="LastTriedAt">When the last refresh began.</param>
/// <param name="UpdatedAt">When the numbers on the page were last right.</param>
/// <param name="Problem">What was wrong with the last refresh, if anything.</param>
/// <param name="Running">What a refresh is up to, "" when it has only just begun, or null when none is running.</param>
/// <param name="HasSession">Whether a session is saved. The session itself never leaves the server.</param>
public sealed record LeetCodeState(string? User, DateTimeOffset? LastTriedAt, DateTimeOffset? UpdatedAt, TrackerProblem? Problem, string? Running, bool HasSession);

public sealed record SessionRequest(string? Session);

public sealed record SessionRefused(string Message);

public static class TrackerEndpoints
{
    /// <summary>LeetCode's word for a submission that solved the problem.</summary>
    private const string Accepted = "Accepted";

    public static void MapTrackedPages(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/projects", async (ArkosDbContext db, TrackerOptions options, CancellationToken ct) =>
        {
            var shown = await db.Repositories.AsNoTracking().Where(repository => repository.Position != null).OrderBy(repository => repository.Position).ToListAsync(ct);
            return options.GitHubUser is { } user && await UpdatedAtAsync(db, TrackerKind.GitHub, ct) is { } at && shown.Count > 0
                ? Results.Ok(new ProjectsPage(user, [.. shown.Select(Public)], at, options.IntervalMinutes))
                : Results.NotFound();
        });

        app.MapGet("/api/leetcode", async (ArkosDbContext db, TrackerOptions options, CancellationToken ct) =>
        {
            if (options.LeetCodeUser is not { } user || await UpdatedAtAsync(db, TrackerKind.LeetCode, ct) is not { } at
                || await db.LeetCodeTotals.AsNoTracking().SingleOrDefaultAsync(ct) is not { } totals)
            {
                return Results.NotFound();
            }

            var problems = await db.LeetCodeProblems.AsNoTracking().OrderByDescending(problem => problem.LastSolvedAt)
                .Select(problem => new PublicProblem(
                    problem.Number, problem.Slug, problem.Title, problem.Difficulty, problem.LastSolvedAt,
                    problem.Submissions.Count(submission => submission.Result == Accepted), problem.Submissions.Count(submission => submission.Result != Accepted)))
                .ToListAsync(ct);
            return Results.Ok(new LeetCodePage(
                user, new(totals.SolvedEasy, totals.SolvedMedium, totals.SolvedHard), new(totals.AllEasy, totals.AllMedium, totals.AllHard), problems, at, options.IntervalMinutes));
        });

        app.MapGet("/api/leetcode/{slug}/submissions", async (string slug, ArkosDbContext db, CancellationToken ct) =>
            await db.LeetCodeSubmissions.AsNoTracking().Where(submission => submission.ProblemSlug == slug).OrderByDescending(submission => submission.At)
                .Select(submission => new PublicSubmission(submission.At, submission.Result, submission.Language, submission.Runtime, submission.Memory))
                .ToListAsync(ct));
    }

    /// <summary>The one thing that is entered in Admin: the session, which is a secret and so can't be in the code.</summary>
    public static void MapAdminLeetCode(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/leetcode", async (ArkosDbContext db, TrackerOptions options, TrackerScheduler scheduler, CancellationToken ct) =>
        {
            // Looked up before the results: one that finishes in between must not show as done with its old result.
            var running = scheduler.Progress(TrackerKind.LeetCode);
            var status = await db.TrackerStatuses.AsNoTracking().SingleOrDefaultAsync(status => status.Kind == TrackerKind.LeetCode, ct);
            var hasSession = await db.TrackerSettings.AnyAsync(settings => settings.ProtectedLeetCodeSession != null, ct);
            return new LeetCodeState(options.LeetCodeUser, status?.LastTriedAt, status?.UpdatedAt, status?.Problem, running, hasSession);
        });

        admin.MapPut("/leetcode/session", async (
            SessionRequest request, ArkosDbContext db, SessionProtector protector, TrackerScheduler scheduler, EventLog log, CancellationToken ct) =>
        {
            if (SessionProtector.Clean(request.Session) is not { } session)
            {
                return Results.UnprocessableEntity(new SessionRefused("That doesn't look like a LeetCode session. Copy the whole value of LEETCODE_SESSION."));
            }

            if (await db.TrackerSettings.SingleOrDefaultAsync(ct) is not { } settings)
            {
                // Only in the first moments after a start, before the row is there.
                return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            }

            settings.ProtectedLeetCodeSession = protector.Protect(session);
            // That it was saved, never the session itself.
            log.Add(EntryLevel.Important, LogWords.Trackers, LogWords.SettingsSaved, "LeetCode session saved");
            await db.SaveChangesAsync(ct);
            scheduler.RefreshNow(TrackerKind.LeetCode);
            return Results.NoContent();
        });

        admin.MapDelete("/leetcode/session", async (ArkosDbContext db, EventLog log, CancellationToken ct) =>
        {
            if (await db.TrackerSettings.SingleOrDefaultAsync(ct) is { ProtectedLeetCodeSession: not null } settings)
            {
                settings.ProtectedLeetCodeSession = null;
                log.Add(EntryLevel.Important, LogWords.Trackers, LogWords.SettingsSaved, "LeetCode session removed");
                await db.SaveChangesAsync(ct);
            }

            return Results.NoContent();
        });

        admin.MapPost("/leetcode/refresh", (TrackerScheduler scheduler) =>
        {
            scheduler.RefreshNow(TrackerKind.LeetCode);
            return Results.Accepted();
        });
    }

    private static async Task<DateTimeOffset?> UpdatedAtAsync(ArkosDbContext db, TrackerKind kind, CancellationToken ct) =>
        (await db.TrackerStatuses.AsNoTracking().SingleOrDefaultAsync(status => status.Kind == kind, ct))?.UpdatedAt;

    private static PublicProject Public(Repository repository) => new(
        repository.Id, repository.Name, repository.Description, repository.Address, repository.Homepage, repository.Stars, repository.Forks,
        repository.IsArchived, repository.Topics, repository.Languages, repository.PushedAt);
}
