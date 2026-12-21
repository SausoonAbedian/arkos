using System.Globalization;
using Arkos.Api.Data;
using Arkos.Api.Status;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Logs;

/// <summary>
/// Looks after the long-term log in the background. It writes the entries that don't belong to a change in Admin, holds them
/// in a small file while the database is away and writes them with their own times once it is back, notes each start of the
/// server, and keeps the log from growing without end.
/// </summary>
public sealed partial class LogKeeper(
    IServiceScopeFactory scopes, DatabaseMigrator database, WaitingFile file, IConfiguration config, TimeProvider clock, ILogger<LogKeeper> logger) : BackgroundService
{
    /// <summary>About 500 MB. The disk has 32 GB.</summary>
    public const int DefaultMostEntries = 2_000_000;

    /// <summary>More than these can't wait for the database; later ones are dropped.</summary>
    public const int MostWaiting = 1000;

    /// <summary>The sign-in limit alone would allow 21 million lines a year.</summary>
    public const int FailedSignInsAnHour = 10;

    private static readonly TimeSpan LookEvery = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan LookEveryAtStart = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan CheckSizeEvery = TimeSpan.FromHours(24);
    private static readonly TimeSpan Hour = TimeSpan.FromHours(1);

    // Never disposed: where two things stop the site at once, as its tests do, StopAsync can still be using it while the
    // site's parts are thrown away. A SemaphoreSlim that nobody asks for its wait handle holds nothing to free.
    private readonly SemaphoreSlim _one = new(1, 1);
    private readonly List<LogEntry> _waiting = [];
    private readonly DateTimeOffset _startedAt = clock.GetUtcNow();
    private DateTimeOffset? _downSince;
    private bool _fileRead;
    private bool _fileHolds;
    private bool _startWritten;
    private DateTimeOffset? _sizeCheckedAt;
    private readonly CappedHour _signIns = new(LogWords.SignIn, LogWords.MoreFailedSignIns, "more");
    private readonly CappedHour _backupCodes = new(LogWords.Backups, LogWords.MoreWrongBackupCodes, "more wrong codes");

    /// <summary>When there are more, the oldest go.</summary>
    public int MostEntries { get; } = Math.Max(1, config.GetValue("Logs:MostEntries", DefaultMostEntries));

    public async Task WriteAsync(LogEntry entry, CancellationToken ct)
    {
        await _one.WaitAsync(ct);
        try
        {
            await WriteHeldAsync(entry, ct);
        }
        finally
        {
            _one.Release();
        }
    }

    /// <summary>The first ten of an hour get a line each. The rest are counted, and the hour ends with one line that says how many.</summary>
    public Task SignInFailedAsync(string name, string details, CancellationToken ct) => CountAsync(_signIns, name, details, ct);

    /// <summary>A wrong authenticator code where a restore or a new backup key asks for one again. Counted by the hour like failed sign-ins, but apart from them.</summary>
    public Task WrongBackupCodeAsync(string details, CancellationToken ct) => CountAsync(_backupCodes, LogWords.WrongBackupCode, details, ct);

    private async Task CountAsync(CappedHour hour, string name, string details, CancellationToken ct)
    {
        await _one.WaitAsync(ct);
        try
        {
            var now = clock.GetUtcNow();
            CloseHour(now, early: false);
            hour.Start ??= now;
            if (++hour.Count <= FailedSignInsAnHour)
            {
                await WriteHeldAsync(LogEntry.Create(now, EntryLevel.Warning, hour.Area, name, details), ct);
            }
        }
        finally
        {
            _one.Release();
        }
    }

    /// <summary>One round of looking after the log. It runs by itself every half minute.</summary>
    public async Task LookAsync(CancellationToken ct)
    {
        await _one.WaitAsync(ct);
        try
        {
            var now = clock.GetUtcNow();
            await ReadFileOnceAsync(ct);
            if (!database.Done.IsCompleted)
            {
                // Still being brought up to date, which a new, empty database is too. Away only if that keeps failing.
                if (_downSince is null && database.FailingSince is { } since)
                {
                    _downSince = since;
                    await SaveFileAsync(ct);
                }

                return;
            }

            if (!await CanConnectAsync(ct))
            {
                if (_downSince is null)
                {
                    _downSince = now;
                    await SaveFileAsync(ct);
                }

                return;
            }

            if (_downSince is { } from)
            {
                _waiting.Add(LogEntry.Create(now, EntryLevel.Warning, LogWords.Server, LogWords.DatabaseUnreachable, Between(from, now)));
                _downSince = null;
            }

            CloseHour(now, early: false);
            await EmptyAsync(ct);
            if (_waiting.Count == 0)
            {
                await NoteStartAsync(ct);
                await KeepSmallAsync(now, ct);
            }
        }
        finally
        {
            _one.Release();
        }
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        await base.StopAsync(cancellationToken);
        // The count of this hour's failed sign-ins is only in memory.
        await _one.WaitAsync(cancellationToken);
        try
        {
            if (CloseHour(clock.GetUtcNow(), early: true))
            {
                await EmptyAsync(cancellationToken);
            }
        }
#pragma warning disable CA1031 // Stopping must not fail over a line in the log.
        catch (Exception exception)
#pragma warning restore CA1031
        {
            LogFailure(logger, exception);
        }
        finally
        {
            _one.Release();
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await LookAsync(stoppingToken);
            }
#pragma warning disable CA1031 // The log has to survive anything, including storage and a database that aren't there.
            catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
#pragma warning restore CA1031
            {
                LogFailure(logger, exception);
            }

            // The line about a start shouldn't come half a minute after it.
            await Task.Delay(_startWritten ? LookEvery : LookEveryAtStart, stoppingToken);
        }
    }

    private async Task WriteHeldAsync(LogEntry entry, CancellationToken ct)
    {
        if (_waiting.Count >= MostWaiting)
        {
            LogDropped(logger, entry.Event);
            return;
        }

        // Behind the ones that already wait, so that the order stays.
        _waiting.Add(entry);
        await ReadFileOnceAsync(ct);
        await EmptyAsync(ct);
    }

    /// <summary>Writes what waits into the log, as far as the database takes it, and keeps the file in step.</summary>
    private async Task EmptyAsync(CancellationToken ct)
    {
        if (_waiting.Count > 0 && _downSince is null)
        {
            var written = await InsertAsync(ct);
            _waiting.RemoveRange(0, written);
            // Before the database is up to date nothing can be written yet, and that isn't the database being away.
            if (_waiting.Count > 0 && database.Done.IsCompleted)
            {
                _downSince = clock.GetUtcNow();
            }
        }

        await SaveFileAsync(ct);
    }

    /// <summary>Returns how many of the waiting entries are dealt with, from the first one on.</summary>
    private async Task<int> InsertAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ArkosDbContext>();
        var done = 0;
        foreach (var entry in _waiting)
        {
            try
            {
                var level = entry.Level.ToString();
                // One that is already there was written before the file could be deleted.
                await db.Database.ExecuteSqlAsync(
                    $"""
                    INSERT INTO "LogEntries" ("Id", "At", "Level", "Area", "Event", "Details")
                    VALUES ({entry.Id}, {entry.At.ToUniversalTime()}, {level}, {entry.Area}, {entry.Event}, {entry.Details})
                    ON CONFLICT ("Id") DO NOTHING
                    """, ct);
            }
#pragma warning disable CA1031 // Whatever the database's problem is, the entry waits.
            catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
            {
                // A command on the server's command line updates the database itself, without the service that reports it.
                if (database.Done.IsCompleted && await CanConnectAsync(ct))
                {
                    // The database is there and refuses this one. Waiting wouldn't change that, and it must not hold up the rest.
                    LogRefused(logger, entry.Event, exception);
                }
                else
                {
                    LogHeld(logger, exception);
                    return done;
                }
            }

            done++;
        }

        return done;
    }

    private async Task<bool> CanConnectAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<ArkosDbContext>().Database.CanConnectAsync(ct);
    }

    /// <summary>What a start before this one left behind. Until it could be read, nothing is saved over it.</summary>
    private async Task ReadFileOnceAsync(CancellationToken ct)
    {
        if (_fileRead)
        {
            return;
        }

        try
        {
            if (await file.ReadAsync(ct) is { } left)
            {
                var known = _waiting.Select(entry => entry.Id).ToHashSet();
                _waiting.InsertRange(0, left.Entries.Where(entry => !known.Contains(entry.Id)));
                _downSince = left.DownSince ?? _downSince;
                _fileHolds = true;
            }

            _fileRead = true;
        }
#pragma warning disable CA1031 // Without the storage the entries wait in memory.
        catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
        {
            LogFailure(logger, exception);
        }
    }

    private async Task SaveFileAsync(CancellationToken ct)
    {
        if (!_fileRead)
        {
            return;
        }

        try
        {
            if (_waiting.Count > 0 || _downSince is not null)
            {
                await file.SaveAsync(new Waiting(_downSince, _waiting), ct);
                _fileHolds = true;
            }
            else if (_fileHolds)
            {
                await file.DeleteAsync(ct);
                _fileHolds = false;
            }
        }
#pragma warning disable CA1031
        catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
        {
            LogFailure(logger, exception);
        }
    }

    /// <summary>Once per start: a new version, or the same one again.</summary>
    private async Task NoteStartAsync(CancellationToken ct)
    {
        if (_startWritten)
        {
            return;
        }

        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ArkosDbContext>();
        var version = AppVersion.Format(config["ARKOS_VERSION"]);
        var last = await db.LogEntries.AsNoTracking()
            .Where(entry => entry.Area == LogWords.Server && (entry.Event == LogWords.NewVersion || entry.Event == LogWords.Restarted))
            .OrderByDescending(entry => entry.At).ThenByDescending(entry => entry.Id).Select(entry => entry.Details).FirstOrDefaultAsync(ct);
        var before = last?.Split(',')[0];
        db.Add(before == version
            ? LogEntry.Create(_startedAt, EntryLevel.Info, LogWords.Server, LogWords.Restarted, version)
            : LogEntry.Create(_startedAt, EntryLevel.Important, LogWords.Server, LogWords.NewVersion, before is null ? $"{version}, the first one in this log" : $"{version}, before it {before}"));
        await db.SaveChangesAsync(ct);
        _startWritten = true;
    }

    /// <summary>Once a day: when the log is over its limit, the oldest entries go, and one line says how many.</summary>
    private async Task KeepSmallAsync(DateTimeOffset now, CancellationToken ct)
    {
        if (now - _sizeCheckedAt < CheckSizeEvery)
        {
            return;
        }

        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ArkosDbContext>();
        var extra = await db.LogEntries.LongCountAsync(ct) - MostEntries;
        if (extra > 0)
        {
            // One more, for the line about it.
            var remove = extra + 1;
            await using var all = await db.Database.BeginTransactionAsync(ct);
            var removed = await db.Database.ExecuteSqlAsync(
                $"""DELETE FROM "LogEntries" WHERE "Id" IN (SELECT "Id" FROM "LogEntries" ORDER BY "At", "Id" LIMIT {remove})""", ct);
            db.Add(LogEntry.Create(now, EntryLevel.Important, LogWords.Logs, LogWords.OldestRemoved, string.Create(
                CultureInfo.InvariantCulture, $"{removed:N0} {(removed == 1 ? "entry" : "entries")}, because the log holds at most {MostEntries:N0}")));
            await db.SaveChangesAsync(ct);
            await all.CommitAsync(ct);
        }

        _sizeCheckedAt = now;
    }

    /// <summary>Ends each hour of counted failures when it is over, or <paramref name="early"/>. True when that left a line to write.</summary>
    private bool CloseHour(DateTimeOffset now, bool early)
    {
        var left = false;
        foreach (var hour in (CappedHour[])[_signIns, _backupCodes])
        {
            if (hour.Start is not { } start || (!early && now - start < Hour))
            {
                continue;
            }

            var more = hour.Count - FailedSignInsAnHour;
            (hour.Start, hour.Count) = (null, 0);
            if (more > 0)
            {
                _waiting.Add(LogEntry.Create(early ? now : start + Hour, EntryLevel.Warning, hour.Area, hour.MoreEvent, string.Create(
                    CultureInfo.InvariantCulture, $"{more:N0} {hour.More} since {start.UtcDateTime:HH:mm:ss} UTC, not listed one by one")));
                left = true;
            }
        }

        return left;
    }

    /// <summary>Failures of one kind, of which the first ten in an hour get a line each and the rest one line together.</summary>
    private sealed class CappedHour(string area, string moreEvent, string more)
    {
        public string Area => area;

        public string MoreEvent => moreEvent;

        public string More => more;

        public DateTimeOffset? Start { get; set; }

        public int Count { get; set; }
    }

    private static string Between(DateTimeOffset from, DateTimeOffset to)
    {
        var (start, end) = (from.UtcDateTime, to.UtcDateTime);
        var sameDay = start.Date == end.Date;
        return string.Create(CultureInfo.InvariantCulture, $"from {start:yyyy-MM-dd HH:mm:ss} to {(sameDay ? end.ToString("HH:mm:ss", CultureInfo.InvariantCulture) : end.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture))} UTC");
    }

    [LoggerMessage(LogLevel.Warning, "The long-term log couldn't be looked after; trying again shortly.")]
    private static partial void LogFailure(ILogger logger, Exception exception);

    [LoggerMessage(LogLevel.Warning, "A log entry waits until the database is back.")]
    private static partial void LogHeld(ILogger logger, Exception exception);

    [LoggerMessage(LogLevel.Error, "The database refuses the log entry '{Event}'. It is dropped.")]
    private static partial void LogRefused(ILogger logger, string @event, Exception exception);

    [LoggerMessage(LogLevel.Error, "Too many log entries wait for the database. '{Event}' is dropped.")]
    private static partial void LogDropped(ILogger logger, string @event);
}
