using System.Globalization;
using System.Security.Cryptography;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Photos;
using Arkos.Api.Status;
using Azure;
using Npgsql;

namespace Arkos.Api.Backups;

/// <summary>How the last restore went, for the page. Kept until the next one or a restart; the log keeps it for good.</summary>
/// <param name="Ok">Whether the content was replaced. If not, nothing was changed.</param>
/// <param name="MadeAt">The backup's moment, when it got far enough to know.</param>
/// <param name="LogEntriesAdded">How many log entries the backup had that the site didn't.</param>
/// <param name="Problem">Why it failed, in a few words.</param>
/// <param name="At">When it ended.</param>
public sealed record RestoreOutcome(bool Ok, DateTimeOffset? MadeAt, int LogEntriesAdded, string? Problem, DateTimeOffset At);

/// <summary>
/// Makes the backups, one a day by itself and others when asked, and runs a restore. One thing at a time: a backup and
/// a restore never overlap.
/// </summary>
public sealed partial class BackupService(
    BackupStore store, BackupRestorer restorer, RestoreUploads uploads, PhotoStorage photos, DatabaseMigrator database, LogKeeper keeper,
    IConfiguration config, TimeProvider clock, IHostApplicationLifetime life, ILogger<BackupService> logger) : BackgroundService
{
    /// <summary>A backup that fails is tried again, this many times in all, before it counts as failed.</summary>
    public const int Tries = 3;

    public const string MakingBackup = "backup";
    public const string Restoring = "restore";

    private readonly SemaphoreSlim _one = new(1, 1);
    private readonly TimeSpan _betweenTries = TimeSpan.FromSeconds(config.GetValue("Backups:SecondsBetweenTries", 20));
    private readonly TimeSpan _lookEvery = TimeSpan.FromSeconds(Math.Max(1, config.GetValue("Backups:LookEverySeconds", 60)));
    private DateOnly? _unreachableOn;

    /// <summary>What is going on right now: <see cref="MakingBackup"/>, <see cref="Restoring"/> or nothing.</summary>
    public string? Working { get; private set; }

    public RestoreOutcome? LastRestore { get; private set; }

    private string Version => AppVersion.Format(config["ARKOS_VERSION"]);

    private string ConnectionString => config.GetConnectionString("Arkos") ?? throw new InvalidOperationException("The connection string 'Arkos' is not set.");

    /// <summary>
    /// One round: makes today's backup if it is due. A day starts at 00:00 UTC, which is 04:00 in Yerevan; when the server
    /// was off at that hour, the backup is made as soon as it runs again.
    /// </summary>
    public async Task LookAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var today = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero);
        try
        {
            if (await store.KeyAsync(ct) is null
                || (await store.ListAsync(ct)).Any(backup => backup.By == BackupBy.Daily && backup.MadeAt >= today)
                || (await store.FailedAsync(ct)).Any(failed => failed.By == BackupBy.Daily && failed.At >= today))
            {
                _unreachableOn = null;
                return;
            }
        }
        catch (Exception exception) when (exception is RequestFailedException or IOException or AggregateException)
        {
            // The storage can't even be looked at, so nothing can be noted there. One line a day in the log says so.
            if (_unreachableOn != DateOnly.FromDateTime(today.UtcDateTime))
            {
                _unreachableOn = DateOnly.FromDateTime(today.UtcDateTime);
                LogFailure(logger, exception);
                await WriteAsync(EntryLevel.Warning, LogWords.BackupFailed, $"{Word(BackupBy.Daily)}, {Reason(exception)}");
            }

            return;
        }

        await MakeAsync(BackupBy.Daily, ct);
    }

    /// <summary>Makes a backup now and waits for it. Null when it failed, which the Backups tab and the log then show.</summary>
    public async Task<StoredBackup?> MakeAsync(BackupBy by, CancellationToken ct)
    {
        await _one.WaitAsync(ct);
        Working = MakingBackup;
        try
        {
            return await MakeHeldAsync(by, ct);
        }
        finally
        {
            Working = null;
            _one.Release();
        }
    }

    /// <summary>Starts a backup and returns at once. False when a backup or a restore is already going on.</summary>
    public bool StartBackup() => Start(ct => MakeAsync(BackupBy.You, ct));

    /// <summary>Starts a restore of an uploaded, unlocked backup and returns at once. False when something is already going on.</summary>
    /// <param name="path">The unlocked backup. It is deleted when the restore ends.</param>
    /// <param name="source">For the log: "from the list" or "uploaded file".</param>
    public bool StartRestore(string path, string source) => Start(ct => RestoreAsync(path, source, ct));

    /// <summary>Replaces the site's content and waits for it. A backup of the site as it is comes first, so it can be taken back.</summary>
    public async Task<RestoreOutcome> RestoreAsync(string path, string source, CancellationToken ct)
    {
        await _one.WaitAsync(ct);
        Working = Restoring;
        DateTimeOffset? madeAt = null;
        try
        {
            madeAt = (await restorer.CheckAsync(path, ct)).MadeAt;
            if (await MakeHeldAsync(BackupBy.BeforeRestore, ct) is null)
            {
                throw new BackupRefusedException("the backup of the site as it is now could not be made");
            }

            var restored = await restorer.ReplaceAsync(path, source, ct);
            return LastRestore = new RestoreOutcome(true, madeAt, restored.LogEntriesAdded, null, clock.GetUtcNow());
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            LogFailure(logger, exception);
            var reason = exception is BackupRefusedException ? exception.Message : Reason(exception);
            // Written apart from the restore, which was undone, or this line would be undone with it.
            await WriteAsync(EntryLevel.Warning, LogWords.RestoreFailed, $"{reason}; nothing changed");
            return LastRestore = new RestoreOutcome(false, madeAt, 0, reason, clock.GetUtcNow());
        }
        finally
        {
            uploads.Remove(path);
            Working = null;
            _one.Release();
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await database.Done.WaitAsync(stoppingToken);
        uploads.RemoveAll();
        using var timer = new PeriodicTimer(_lookEvery);
        var first = true;
        do
        {
            try
            {
                if (first)
                {
                    await restorer.RemoveLeftoversAsync(stoppingToken);
                    first = false;
                }

                await LookAsync(stoppingToken);
            }
#pragma warning disable CA1031 // Whatever went wrong this round, the next one tries again.
            catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
            {
                LogFailure(logger, exception);
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private static string Word(BackupBy by) => by switch
    {
        BackupBy.Daily => "daily",
        BackupBy.You => "with the button",
        _ => "before a restore",
    };

    /// <summary>Why something failed, in words that mean something a year later. The technical log has the rest.</summary>
    private static string Reason(Exception exception) => exception switch
    {
        BackupRefusedException => exception.Message,
        RequestFailedException or IOException or HttpRequestException => "the storage could not be reached",
        AggregateException { InnerException: { } inner } => Reason(inner),
        NpgsqlException or TimeoutException => "the database could not be reached",
        CryptographicException => "the backup key could not be used",
        _ => $"an error stopped it ({exception.GetType().Name})",
    };

    private bool Start(Func<CancellationToken, Task> work)
    {
        if (Working is not null || _one.CurrentCount == 0)
        {
            return false;
        }

        // Shown as busy from this moment, before the work has its turn.
        Working ??= MakingBackup;
        _ = Task.Run(
            async () =>
            {
                try
                {
                    await work(life.ApplicationStopping);
                }
#pragma warning disable CA1031 // Nobody waits for this task, so nothing may escape it.
                catch (Exception exception)
#pragma warning restore CA1031
                {
                    Working = null;
                    LogFailure(logger, exception);
                }
            },
            CancellationToken.None);
        return true;
    }

    /// <summary>The caller holds the turn.</summary>
    private async Task<StoredBackup?> MakeHeldAsync(BackupBy by, CancellationToken ct)
    {
        Exception? last = null;
        for (var attempt = 1; attempt <= Tries; attempt++)
        {
            try
            {
                var key = BackupLock.Parse((await store.KeyAsync(ct))?.Recipient) ?? throw new BackupRefusedException("there is no backup key yet");
                var madeAt = clock.GetUtcNow();
                var backup = await store.SaveAsync(
                    madeAt, by, Version,
                    async output =>
                    {
                        await using var locked = await key.StartAsync(output, ct);
                        var manifest = await BackupFile.WriteAsync(locked, ConnectionString, photos, Version, madeAt, ct);
                        await locked.FinishAsync(ct);
                        return manifest.Photos;
                    },
                    ct);
                var details = string.Create(
                    CultureInfo.InvariantCulture, $"{Word(by)}, {backup.Size / 1048576.0:0.0} MB, {backup.Photos:N0} {(backup.Photos == 1 ? "photo" : "photos")}");
                await WriteAsync(by == BackupBy.You ? EntryLevel.Important : EntryLevel.Info, by == BackupBy.You ? LogWords.BackupMade : LogWords.BackupMadeAutomatically, details);
                try
                {
                    await store.RemoveOldAsync(ct);
                }
                catch (RequestFailedException exception)
                {
                    // The backup is good. Old ones get their turn after the next one.
                    LogFailure(logger, exception);
                }

                return backup;
            }
#pragma warning disable CA1031 // Whatever it was, it is tried again, and after the last try it is reported in words.
            catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
            {
                last = exception;
                LogFailure(logger, exception);
                if (attempt < Tries && exception is not BackupRefusedException)
                {
                    await Task.Delay(_betweenTries, ct);
                }
                else
                {
                    break;
                }
            }
        }

        var reason = Reason(last!);
        try
        {
            await store.NoteFailureAsync(new FailedBackup(clock.GetUtcNow(), by, reason), ct);
        }
        catch (Exception exception) when (exception is RequestFailedException or IOException or AggregateException)
        {
            LogFailure(logger, exception);
        }

        await WriteAsync(EntryLevel.Warning, LogWords.BackupFailed, $"{Word(by)}, {reason}");
        return null;
    }

    private Task WriteAsync(EntryLevel level, string name, string details) =>
        keeper.WriteAsync(LogEntry.Create(clock.GetUtcNow(), level, LogWords.Backups, name, details), CancellationToken.None);

    [LoggerMessage(LogLevel.Warning, "A backup or a restore ran into a problem.")]
    private static partial void LogFailure(ILogger logger, Exception exception);
}

/// <summary>
/// Holds an unlocked backup while it arrives from the browser in pieces, on the server's own disk and nowhere else. There
/// is one at a time: starting another drops the one before, and a restart drops it too.
/// </summary>
public sealed class RestoreUploads(IConfiguration config)
{
    /// <summary>One piece. Small enough for the website's own limit and for a slow line within Azure's time limit.</summary>
    public const int PieceBytes = 8 * 1024 * 1024;

    private readonly string _folder = config["Backups:UploadFolder"] ?? Path.Combine(Path.GetTempPath(), "arkos-restore");
    private readonly Lock _lock = new();
    private (string Id, string Path, long Size, int Next)? _current;

    /// <summary>The largest unlocked backup that is taken.</summary>
    public long MostBytes { get; } = config.GetValue("Backups:MostUploadMegabytes", 500L) * 1024 * 1024;

    public string Start()
    {
        lock (_lock)
        {
            RemoveAll();
            Directory.CreateDirectory(_folder);
            var id = Guid.NewGuid().ToString("N");
            var path = Path.Combine(_folder, $"{id}.zip");
            File.WriteAllBytes(path, []);
            _current = (id, path, 0, 0);
            return id;
        }
    }

    /// <summary>Adds the next piece. False when it isn't the piece that comes next, or it would make the file too large.</summary>
    public async Task<bool> AddAsync(string id, int piece, Stream content, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(content);
        (string Id, string Path, long Size, int Next) current;
        lock (_lock)
        {
            if (_current is not { } now || now.Id != id || now.Next != piece)
            {
                return false;
            }

            current = now;
        }

        var buffer = new byte[81920];
        long added = 0;
        await using (var file = new FileStream(current.Path, FileMode.Append, FileAccess.Write, FileShare.None))
        {
            for (int read; (read = await content.ReadAsync(buffer, ct)) > 0;)
            {
                added += read;
                if (added > PieceBytes || current.Size + added > MostBytes)
                {
                    Remove(current.Path);
                    return false;
                }

                await file.WriteAsync(buffer.AsMemory(0, read), ct);
            }
        }

        lock (_lock)
        {
            if (_current?.Id != id)
            {
                return false;
            }

            _current = (id, current.Path, current.Size + added, piece + 1);
            return true;
        }
    }

    /// <summary>Where the upload lies, when it is the current one and has anything in it.</summary>
    public string? PathOf(string id)
    {
        lock (_lock)
        {
            return _current is { Size: > 0 } now && now.Id == id ? now.Path : null;
        }
    }

    public void Remove(string path)
    {
        lock (_lock)
        {
            if (_current?.Path == path)
            {
                _current = null;
            }

            File.Delete(path);
        }
    }

    public void RemoveAll()
    {
        lock (_lock)
        {
            _current = null;
            if (Directory.Exists(_folder))
            {
                foreach (var file in Directory.EnumerateFiles(_folder))
                {
                    File.Delete(file);
                }
            }
        }
    }
}
