using System.Globalization;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Status;
using Azure;
using Azure.Identity;
using Npgsql;

namespace Arkos.Api.Backups;

/// <summary>
/// Makes a backup every hour by itself, and one as soon as the site starts. Those that go well leave no line in the long-term
/// log, or it would hold little else.
/// </summary>
public sealed partial class BackupService(
    BackupStore store, BackupRestorer restorer, DatabaseMigrator database, LogKeeper keeper, IConfiguration config, TimeProvider clock,
    ILogger<BackupService> logger) : BackgroundService
{
    /// <summary>A backup that fails is tried again, this many times in all, before it counts as failed.</summary>
    public const int Tries = 3;

    private static readonly TimeSpan LookEvery = TimeSpan.FromMinutes(1);
    private readonly TimeSpan _betweenTries = TimeSpan.FromSeconds(config.GetValue("Backups:SecondsBetweenTries", 20));
    private DateOnly? _failureNotedOn;
    private DateTime? _lastHour;

    private string Version => AppVersion.Format(config["ARKOS_VERSION"]);

    private string ConnectionString => config.GetConnectionString("Arkos") ?? throw new InvalidOperationException("The connection string 'Arkos' is not set.");

    /// <summary>One look: makes this hour's backup if it wasn't tried yet. One that fails gets its next round with the next hour.</summary>
    public async Task LookAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var hour = now.Date.AddHours(now.Hour);
        if (_lastHour != hour)
        {
            _lastHour = hour;
            await MakeAsync(null, ct);
        }
    }

    /// <summary>Makes a backup now and waits for it.</summary>
    /// <param name="why">For the log, when it isn't the hourly one: "before a restore".</param>
    /// <param name="ct">Stops it.</param>
    /// <returns>Its name in the storage, or null when it failed, which the log then says.</returns>
    public async Task<string?> MakeAsync(string? why, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                var madeAt = clock.GetUtcNow();
                var name = $"arkos-{madeAt.UtcDateTime.ToString("yyyy-MM-dd-HHmmss", CultureInfo.InvariantCulture)}.zip";
                await using var file = OwnFile();
                await BackupFile.WriteAsync(file, ConnectionString, Version, madeAt, ct);
                // Opened and read here, as a restore would, because it can't be read back once it is stored.
                await using (var made = await BackupFile.OpenAsync(file, ct))
                {
                    await made.ReadThroughAsync(ct);
                }

                await store.AddAsync(name, file, ct);
                if (why is not null)
                {
                    await WriteAsync(EntryLevel.Info, LogWords.BackupMade, $"{name}, {Size(file.Length)}, {why}");
                }

                _failureNotedOn = null;
                return name;
            }
#pragma warning disable CA1031 // Whatever it was, it is tried again, and after the last try it is reported in words.
            catch (Exception exception) when (exception is not OperationCanceledException || !ct.IsCancellationRequested)
#pragma warning restore CA1031
            {
                LogFailure(logger, exception);
                if (attempt < Tries && exception is not BackupRefusedException)
                {
                    await Task.Delay(_betweenTries, ct);
                    continue;
                }

                // One line a day, however many rounds fail.
                var today = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
                if (_failureNotedOn != today)
                {
                    _failureNotedOn = today;
                    await WriteAsync(EntryLevel.Warning, LogWords.BackupFailed, Reason(exception));
                }

                return null;
            }
        }
    }

    /// <summary>A file on the server's own disk that is gone as soon as it is closed.</summary>
    public static FileStream OwnFile() => new(
        Path.Combine(Path.GetTempPath(), $"arkos-backup-{Guid.NewGuid():N}.zip"), FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 81920,
        FileOptions.Asynchronous | FileOptions.DeleteOnClose);

    /// <summary>Why something failed, in words that mean something a year later. The technical log has the rest.</summary>
    public static string Reason(Exception exception) => exception switch
    {
        BackupRefusedException => exception.Message,
        RequestFailedException { Status: 401 or 403 } => "the backup storage refused the file",
        AuthenticationFailedException => "the site could not prove to the backup storage who it is",
        RequestFailedException or HttpRequestException or TaskCanceledException => "the backup storage could not be reached",
        AggregateException { InnerException: { } inner } => Reason(inner),
        NpgsqlException or TimeoutException => "the database could not be read",
        IOException or UnauthorizedAccessException => "the server's disk could not take it",
        _ => $"an error stopped it ({exception?.GetType().Name})",
    };

    public static string Size(long bytes) => bytes < 1024 * 1024
        ? string.Create(CultureInfo.InvariantCulture, $"{Math.Max(1, bytes / 1024)} KB")
        : string.Create(CultureInfo.InvariantCulture, $"{bytes / 1048576.0:0.0} MB");

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await database.Done.WaitAsync(stoppingToken);
        using var timer = new PeriodicTimer(LookEvery);
        var isTidy = false;
        do
        {
            try
            {
                if (!isTidy)
                {
                    await restorer.RemoveLeftoversAsync(stoppingToken);
                    isTidy = true;
                }

                // Off only in the API's own tests, which make their backups themselves.
                if (config.GetValue("Backups:Automatic", true))
                {
                    await LookAsync(stoppingToken);
                }
            }
#pragma warning disable CA1031 // Whatever went wrong this time, the next look tries again.
            catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
            {
                LogFailure(logger, exception);
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private Task WriteAsync(EntryLevel level, string name, string details) =>
        keeper.WriteAsync(LogEntry.Create(clock.GetUtcNow(), level, LogWords.Backups, name, details), CancellationToken.None);

    [LoggerMessage(LogLevel.Warning, "A backup ran into a problem.")]
    private static partial void LogFailure(ILogger logger, Exception exception);
}
