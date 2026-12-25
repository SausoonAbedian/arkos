using System.Collections.Concurrent;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Trackers;

/// <summary>
/// Refreshes each tracker when it is due, or at once when asked. The two run side by side, so a slow first collection
/// from LeetCode doesn't hold up GitHub.
/// </summary>
public sealed partial class TrackerScheduler(
    IServiceScopeFactory scopes, DatabaseMigrator database, TrackerOptions options, TimeProvider clock, ILogger<TrackerScheduler> logger) : BackgroundService
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromSeconds(30);
    private readonly Dictionary<TrackerKind, SemaphoreSlim> _asked = Enum.GetValues<TrackerKind>().ToDictionary(kind => kind, _ => new SemaphoreSlim(0));
    private readonly ConcurrentDictionary<TrackerKind, string> _running = new();

    /// <summary>What a running refresh is up to, such as "12 of 250", or null when none is running.</summary>
    public string? Progress(TrackerKind kind) => _running.GetValueOrDefault(kind);

    public void RefreshNow(TrackerKind kind)
    {
        // Shown as running from the click on, rather than from the moment it starts. If one is already running, another
        // follows it, because what was asked for may have changed since it began.
        _running.TryAdd(kind, "");
        if (_asked[kind].CurrentCount == 0)
        {
            _asked[kind].Release();
        }
    }

    public override void Dispose()
    {
        foreach (var asked in _asked.Values)
        {
            asked.Dispose();
        }

        base.Dispose();
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await database.Done.WaitAsync(stoppingToken);
        while (!await FollowAsync(stoppingToken))
        {
            await Task.Delay(LookEvery, stoppingToken);
        }

        await Task.WhenAll(Enum.GetValues<TrackerKind>().Select(kind => RunAsync(kind, stoppingToken)));
    }

    /// <summary>
    /// Once at each start, brings what is saved in line with the settings, which a new version can bring along. Someone
    /// else's work must not stay on the site, nor someone else's session be kept. False when it has to be tried again.
    /// </summary>
    private async Task<bool> FollowAsync(CancellationToken ct)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ArkosDbContext>();
            var log = scope.ServiceProvider.GetRequiredService<EventLog>();
            await using var all = await db.Database.BeginTransactionAsync(ct);
            var saved = await db.TrackerSettings.SingleOrDefaultAsync(ct);
            if (saved is null)
            {
                saved = new TrackerSettings();
                db.Add(saved);
            }

            foreach (var kind in Enum.GetValues<TrackerKind>())
            {
                // Only someone who was followed before can have left anything to remove.
                if (saved.UserFor(kind) is { } before && !before.Equals(options.UserFor(kind), StringComparison.OrdinalIgnoreCase))
                {
                    await db.ForgetTrackedAsync(kind, ct);
                    saved.ProtectedLeetCodeSession = kind == TrackerKind.LeetCode ? null : saved.ProtectedLeetCodeSession;
                    log.Add(EntryLevel.Important, LogWords.Trackers, LogWords.DataRemoved, $"{kind}, the username changed");
                }
            }

            (saved.GitHubUser, saved.LeetCodeUser, saved.IntervalMinutes) = (options.GitHubUser, options.LeetCodeUser, options.IntervalMinutes);
            var repositories = await db.Repositories.ToListAsync(ct);
            repositories.ForEach(repository => repository.Position = options.PlaceOf(repository.Name));
            // One that is newly shown has no languages yet.
            if (repositories.Any(repository => repository.Position is not null && repository.LanguagesAt is null))
            {
                RefreshNow(TrackerKind.GitHub);
            }

            await db.SaveChangesAsync(ct);
            await all.CommitAsync(ct);
            return true;
        }
#pragma warning disable CA1031 // Whatever it was, it is tried again, and nothing is refreshed before it worked.
        catch (Exception exception) when (!ct.IsCancellationRequested)
#pragma warning restore CA1031
        {
            LogNotFollowed(logger, exception);
            return false;
        }
    }

    private async Task RunAsync(TrackerKind kind, CancellationToken ct)
    {
        // Looks at once, and takes along what was asked for in the meantime.
        var asked = await _asked[kind].WaitAsync(TimeSpan.Zero, ct);
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await RefreshIfDueAsync(kind, asked, ct);
            }
#pragma warning disable CA1031 // The schedule has to survive anything, including a database that isn't there yet.
            catch (Exception exception) when (!ct.IsCancellationRequested)
#pragma warning restore CA1031
            {
                LogFailure(logger, kind, exception);
            }
            finally
            {
                if (_asked[kind].CurrentCount == 0)
                {
                    _running.TryRemove(kind, out _);
                }
            }

            asked = await _asked[kind].WaitAsync(LookEvery, ct);
        }
    }

    private async Task RefreshIfDueAsync(TrackerKind kind, bool asked, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ArkosDbContext>();
        var settings = await db.TrackerSettings.AsNoTracking().SingleOrDefaultAsync(ct);
        if (settings?.UserFor(kind) is null)
        {
            return;
        }

        var last = await db.TrackerStatuses.AsNoTracking().SingleOrDefaultAsync(status => status.Kind == kind, ct);
        if (!asked && last?.LastTriedAt + TimeSpan.FromMinutes(options.IntervalMinutes) > clock.GetUtcNow())
        {
            return;
        }

        _running[kind] = "";
        var started = clock.GetUtcNow();
        TrackerProblem? problem;
        var updated = true;
        try
        {
            var tracker = scope.ServiceProvider.GetServices<ITracker>().Single(candidate => candidate.Kind == kind);
            problem = await tracker.RefreshAsync(settings, new Note(text => _running[kind] = text), ct);
        }
        catch (TrackerException exception)
        {
            LogFailure(logger, kind, exception);
            problem = exception.Problem;
            updated = false;
        }

        // A context of its own, because the tracker's may hold half-finished changes after a failure.
        await using var after = scopes.CreateAsyncScope();
        var fresh = after.ServiceProvider.GetRequiredService<ArkosDbContext>();
        var status = await fresh.TrackerStatuses.SingleOrDefaultAsync(candidate => candidate.Kind == kind, ct);
        if (status is null)
        {
            status = new TrackerStatus { Kind = kind };
            fresh.Add(status);
        }

        status.LastTriedAt = started;
        status.Problem = problem;
        status.UpdatedAt = updated ? clock.GetUtcNow() : status.UpdatedAt;
        var log = after.ServiceProvider.GetRequiredService<EventLog>();
        await log.NoteUpdateAsync(LogWords.Trackers, kind.ToString(), problem is { } reason ? InWords(reason) : null, ct);
        if (updated && kind == TrackerKind.GitHub)
        {
            // The settings name the projects, so one that was renamed on GitHub leaves the site.
            var names = await fresh.Repositories.Select(repository => repository.Name).ToListAsync(ct);
            foreach (var project in options.Projects)
            {
                var isThere = names.Contains(project, StringComparer.OrdinalIgnoreCase);
                await log.NoteUpdateAsync(LogWords.Trackers, $"Project {project}", isThere ? null : "GitHub has no public repository with this name", ct);
            }
        }

        await fresh.SaveChangesAsync(ct);
    }

    private static string InWords(TrackerProblem problem) => problem switch
    {
        TrackerProblem.UserNotFound => "the username wasn't found",
        TrackerProblem.RateLimited => "too many requests",
        TrackerProblem.Blocked => "stopped by the check for robots",
        TrackerProblem.SessionExpired => "the session expired",
        TrackerProblem.SessionOfAnotherUser => "the session belongs to another user",
        _ => "not reachable",
    };

    private sealed class Note(Action<string> write) : IProgress<string>
    {
        public void Report(string value) => write(value);
    }

    [LoggerMessage(LogLevel.Warning, "Refreshing {Kind} failed.")]
    private static partial void LogFailure(ILogger logger, TrackerKind kind, Exception exception);

    [LoggerMessage(LogLevel.Warning, "What the trackers saved couldn't be brought in line with the settings; trying again shortly.")]
    private static partial void LogNotFollowed(ILogger logger, Exception exception);
}
