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
    IServiceScopeFactory scopes, DatabaseMigrator database, TimeProvider clock, ILogger<TrackerScheduler> logger) : BackgroundService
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
        await Task.WhenAll(Enum.GetValues<TrackerKind>().Select(kind => RunAsync(kind, stoppingToken)));
    }

    private async Task RunAsync(TrackerKind kind, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            var asked = await _asked[kind].WaitAsync(LookEvery, ct);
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
        if (!asked && last?.LastTriedAt + TimeSpan.FromMinutes(settings.IntervalMinutes) > clock.GetUtcNow())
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
        // The username was changed meanwhile: what was just saved is about someone else.
        if ((await fresh.TrackerSettings.AsNoTracking().SingleOrDefaultAsync(ct))?.UserFor(kind) != settings.UserFor(kind))
        {
            await fresh.ForgetTrackedAsync(kind, ct);
            return;
        }

        var status = await fresh.TrackerStatuses.SingleOrDefaultAsync(candidate => candidate.Kind == kind, ct);
        if (status is null)
        {
            status = new TrackerStatus { Kind = kind };
            fresh.Add(status);
        }

        status.LastTriedAt = started;
        status.Problem = problem;
        status.UpdatedAt = updated ? clock.GetUtcNow() : status.UpdatedAt;
        await after.ServiceProvider.GetRequiredService<EventLog>().NoteUpdateAsync(LogWords.Trackers, kind.ToString(), problem is { } reason ? InWords(reason) : null, ct);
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
}
