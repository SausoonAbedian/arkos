using System.Text.RegularExpressions;
using Arkos.Api.Content;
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

public sealed record TrackerState(DateTimeOffset? LastTriedAt, DateTimeOffset? UpdatedAt, TrackerProblem? Problem, string? Running);

public sealed record TrackersResponse(
    string? GitHubUser, string? LeetCodeUser, int IntervalMinutes, bool HasLeetCodeSession, TrackerState GitHub, TrackerState LeetCode);

public sealed record SaveTrackersRequest(string? GitHubUser, string? LeetCodeUser, int IntervalMinutes);

public sealed record SessionRequest(string? Session);

public sealed record AdminRepository(long Id, string Name, string? Description, bool IsFork, bool IsArchived, DateTimeOffset PushedAt, int? Position);

public sealed record SaveProjectsRequest(IReadOnlyList<long> Ids);

public static partial class TrackerEndpoints
{
    /// <summary>Each shown repository can cost a request to GitHub, which allows 60 an hour.</summary>
    private const int MostProjects = 24;

    /// <summary>LeetCode's word for a submission that solved the problem.</summary>
    private const string Accepted = "Accepted";

    public static void MapTrackedPages(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/projects", async (ArkosDbContext db, CancellationToken ct) =>
        {
            var (settings, updatedAt) = await ReadAsync(db, TrackerKind.GitHub, ct);
            var shown = await db.Repositories.AsNoTracking().Where(repository => repository.Position != null).OrderBy(repository => repository.Position).ToListAsync(ct);
            return settings?.GitHubUser is { } user && updatedAt is { } at && shown.Count > 0
                ? Results.Ok(new ProjectsPage(user, [.. shown.Select(Public)], at, settings.IntervalMinutes))
                : Results.NotFound();
        });

        app.MapGet("/api/leetcode", async (ArkosDbContext db, CancellationToken ct) =>
        {
            var (settings, updatedAt) = await ReadAsync(db, TrackerKind.LeetCode, ct);
            if (settings?.LeetCodeUser is not { } user || updatedAt is not { } at || await db.LeetCodeTotals.AsNoTracking().SingleOrDefaultAsync(ct) is not { } totals)
            {
                return Results.NotFound();
            }

            var problems = await db.LeetCodeProblems.AsNoTracking().OrderByDescending(problem => problem.LastSolvedAt)
                .Select(problem => new PublicProblem(
                    problem.Number, problem.Slug, problem.Title, problem.Difficulty, problem.LastSolvedAt,
                    problem.Submissions.Count(submission => submission.Result == Accepted), problem.Submissions.Count(submission => submission.Result != Accepted)))
                .ToListAsync(ct);
            return Results.Ok(new LeetCodePage(
                user, new(totals.SolvedEasy, totals.SolvedMedium, totals.SolvedHard), new(totals.AllEasy, totals.AllMedium, totals.AllHard), problems, at, settings.IntervalMinutes));
        });

        app.MapGet("/api/leetcode/{slug}/submissions", async (string slug, ArkosDbContext db, CancellationToken ct) =>
            await db.LeetCodeSubmissions.AsNoTracking().Where(submission => submission.ProblemSlug == slug).OrderByDescending(submission => submission.At)
                .Select(submission => new PublicSubmission(submission.At, submission.Result, submission.Language, submission.Runtime, submission.Memory))
                .ToListAsync(ct));
    }

    public static void MapAdminTrackers(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/trackers", async (ArkosDbContext db, TrackerScheduler scheduler, CancellationToken ct) =>
        {
            // Looked up before the results: one that finishes in between must not show as done with its old result.
            var running = Enum.GetValues<TrackerKind>().ToDictionary(kind => kind, scheduler.Progress);
            var settings = await db.TrackerSettings.AsNoTracking().SingleOrDefaultAsync(ct) ?? new TrackerSettings();
            var statuses = await db.TrackerStatuses.AsNoTracking().ToDictionaryAsync(status => status.Kind, ct);
            TrackerState State(TrackerKind kind)
            {
                var status = statuses.GetValueOrDefault(kind);
                return new(status?.LastTriedAt, status?.UpdatedAt, status?.Problem, running[kind]);
            }

            return new TrackersResponse(
                settings.GitHubUser, settings.LeetCodeUser, settings.IntervalMinutes, settings.ProtectedLeetCodeSession is not null,
                State(TrackerKind.GitHub), State(TrackerKind.LeetCode));
        });

        admin.MapPut("/trackers", SaveSettingsAsync);

        admin.MapPut("/trackers/leetcode-session", async (
            SessionRequest request, ArkosDbContext db, SessionProtector protector, TrackerScheduler scheduler, EventLog log, CancellationToken ct) =>
        {
            if (SessionProtector.Clean(request.Session) is not { } session)
            {
                return Refuse("session", "That doesn't look like a LeetCode session. Copy the whole value of LEETCODE_SESSION.");
            }

            var settings = await OwnSettingsAsync(db, ct);
            settings.ProtectedLeetCodeSession = protector.Protect(session);
            // That it was saved, never the session itself.
            log.Add(EntryLevel.Important, LogWords.Content, LogWords.SettingsSaved, "LeetCode session saved");
            await db.SaveChangesAsync(ct);
            scheduler.RefreshNow(TrackerKind.LeetCode);
            return Results.NoContent();
        });

        admin.MapDelete("/trackers/leetcode-session", async (ArkosDbContext db, EventLog log, CancellationToken ct) =>
        {
            (await OwnSettingsAsync(db, ct)).ProtectedLeetCodeSession = null;
            log.AddIfChanged(EntryLevel.Important, LogWords.Content, LogWords.SettingsSaved, "LeetCode session removed");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        admin.MapPost("/trackers/{kind}/refresh", (string kind, TrackerScheduler scheduler) =>
        {
            if (!Enum.TryParse<TrackerKind>(kind, ignoreCase: true, out var tracker) || !Enum.IsDefined(tracker))
            {
                return Results.NotFound();
            }

            scheduler.RefreshNow(tracker);
            return Results.Accepted();
        });

        admin.MapGet("/projects", async (ArkosDbContext db, CancellationToken ct) =>
            await db.Repositories.AsNoTracking().OrderBy(repository => repository.Position == null).ThenBy(repository => repository.Position)
                .ThenByDescending(repository => repository.PushedAt)
                .Select(repository => new AdminRepository(
                    repository.Id, repository.Name, repository.Description, repository.IsFork, repository.IsArchived, repository.PushedAt, repository.Position))
                .ToListAsync(ct));

        admin.MapPut("/projects", SaveProjectsAsync);
    }

    private static async Task<IResult> SaveSettingsAsync(SaveTrackersRequest request, ArkosDbContext db, TrackerScheduler scheduler, EventLog log, CancellationToken ct)
    {
        var gitHubUser = UserName(request.GitHubUser);
        var leetCodeUser = UserName(request.LeetCodeUser);
        if (gitHubUser is not null && !GitHubName().IsMatch(gitHubUser))
        {
            return Refuse("gitHubUser", "That isn't a GitHub username.");
        }

        if (leetCodeUser is not null && !LeetCodeName().IsMatch(leetCodeUser))
        {
            return Refuse("leetCodeUser", "That isn't a LeetCode username.");
        }

        if (request.IntervalMinutes is < TrackerSettings.ShortestInterval or > TrackerSettings.LongestInterval)
        {
            return Refuse("intervalMinutes", $"Choose at least {TrackerSettings.ShortestInterval} minutes and at most a week.");
        }

        var settings = await OwnSettingsAsync(db, ct);
        var (newGitHub, newLeetCode) = (Differ(settings.GitHubUser, gitHubUser), Differ(settings.LeetCodeUser, leetCodeUser));
        // Only someone who was followed before can have left anything to remove.
        var (hadGitHub, hadLeetCode) = (settings.GitHubUser is not null, settings.LeetCodeUser is not null);
        (settings.GitHubUser, settings.LeetCodeUser, settings.IntervalMinutes) = (gitHubUser, leetCodeUser, request.IntervalMinutes);
        await using var all = await db.Database.BeginTransactionAsync(ct);
        // Someone else's work must not stay on the page, nor someone else's session be kept.
        if (newGitHub)
        {
            await db.ForgetTrackedAsync(TrackerKind.GitHub, ct);
        }

        if (newLeetCode)
        {
            settings.ProtectedLeetCodeSession = null;
            await db.ForgetTrackedAsync(TrackerKind.LeetCode, ct);
        }

        log.AddIfChanged(EntryLevel.Important, LogWords.Content, LogWords.SettingsSaved, "Trackers changed");
        foreach (var name in new[] { newGitHub && hadGitHub ? nameof(TrackerKind.GitHub) : null, newLeetCode && hadLeetCode ? nameof(TrackerKind.LeetCode) : null }.OfType<string>())
        {
            log.Add(EntryLevel.Important, LogWords.Trackers, LogWords.DataRemoved, $"{name}, the username changed");
        }

        await db.SaveChangesAsync(ct);
        await all.CommitAsync(ct);
        if (newGitHub && gitHubUser is not null)
        {
            scheduler.RefreshNow(TrackerKind.GitHub);
        }

        if (newLeetCode && leetCodeUser is not null)
        {
            scheduler.RefreshNow(TrackerKind.LeetCode);
        }

        return Results.NoContent();
    }

    private static async Task<IResult> SaveProjectsAsync(SaveProjectsRequest request, ArkosDbContext db, TrackerScheduler scheduler, EventLog log, CancellationToken ct)
    {
        if (request.Ids.Count > MostProjects)
        {
            return Refuse("ids", $"Show at most {MostProjects} projects.");
        }

        var order = request.Ids.Distinct().Select((id, i) => (id, i)).ToDictionary(pair => pair.id, pair => pair.i);
        var repositories = await db.Repositories.ToListAsync(ct);
        foreach (var repository in repositories)
        {
            repository.Position = order.TryGetValue(repository.Id, out var position) ? position : null;
        }

        log.AddIfChanged(EntryLevel.Important, LogWords.Content, LogWords.SettingsSaved, "Projects changed");
        await db.SaveChangesAsync(ct);
        if (repositories.Any(repository => repository.Position is not null && repository.LanguagesAt is null))
        {
            scheduler.RefreshNow(TrackerKind.GitHub);
        }

        return Results.NoContent();
    }

    private static async Task<(TrackerSettings? Settings, DateTimeOffset? UpdatedAt)> ReadAsync(ArkosDbContext db, TrackerKind kind, CancellationToken ct) => (
        await db.TrackerSettings.AsNoTracking().SingleOrDefaultAsync(ct),
        (await db.TrackerStatuses.AsNoTracking().SingleOrDefaultAsync(status => status.Kind == kind, ct))?.UpdatedAt);

    private static async Task<TrackerSettings> OwnSettingsAsync(ArkosDbContext db, CancellationToken ct)
    {
        var settings = await db.TrackerSettings.SingleOrDefaultAsync(ct);
        if (settings is null)
        {
            settings = new TrackerSettings();
            db.Add(settings);
        }

        return settings;
    }

    private static PublicProject Public(Repository repository) => new(
        repository.Id, repository.Name, repository.Description, repository.Address, repository.Homepage, repository.Stars, repository.Forks,
        repository.IsArchived, repository.Topics, repository.Languages, repository.PushedAt);

    /// <summary>Accepts a pasted profile address as well as the bare name.</summary>
    private static string? UserName(string? typed)
    {
        var name = (typed ?? "").Trim().TrimEnd('/').Split('/')[^1].TrimStart('@');
        return name.Length == 0 ? null : name;
    }

    private static bool Differ(string? before, string? after) => !string.Equals(before, after, StringComparison.OrdinalIgnoreCase);

    private static IResult Refuse(string field, string message) =>
        Results.UnprocessableEntity(new ProblemsResponse([new ContentProblem(null, field, message)]));

    [GeneratedRegex(@"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\z")]
    private static partial Regex GitHubName();

    [GeneratedRegex(@"^[A-Za-z0-9_.-]{1,60}\z")]
    private static partial Regex LeetCodeName();
}
