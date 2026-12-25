using System.Globalization;
using Arkos.Api.Data;
using Arkos.Api.Logs;

namespace Arkos.Api.Backups;

/// <summary>
/// "backup make", "backup check" and "backup restore", run on the server's command line, where only the site's owner gets
/// to. A backup is given as a file, or as a link that opens one file in the storage for a short time: the site itself
/// can't read there. For the live site infra/restore.sh makes the link and runs these.
/// </summary>
public sealed class BackupCommands(BackupService service, BackupRestorer restorer, LogKeeper keeper, TimeProvider clock, HttpClient http, TextWriter output)
{
    public static async Task<int> RunAsync(IServiceProvider services, string[] command)
    {
        await DatabaseMigrator.MigrateAsync(services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(30) };
        var commands = new BackupCommands(
            services.GetRequiredService<BackupService>(), services.GetRequiredService<BackupRestorer>(), services.GetRequiredService<LogKeeper>(),
            services.GetRequiredService<TimeProvider>(), http, Console.Out);
        return await commands.RunAsync(command, CancellationToken.None);
    }

    public async Task<int> RunAsync(string[] command, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(command);
        try
        {
            switch (command)
            {
                case ["make"]:
                    return await MakeAsync("by hand", ct) ? 0 : 1;
                case ["check", var source]:
                    await using (var file = await OpenAsync(source, ct))
                    {
                        await DescribeAsync(await restorer.CheckAsync(file, ct));
                    }

                    return 0;
                case ["restore", var source]:
                    await using (var file = await OpenAsync(source, ct))
                    {
                        return await RestoreAsync(file, ct) ? 0 : 1;
                    }

                default:
                    await output.WriteLineAsync("Use: backup make | backup check <file or link> | backup restore <file or link>");
                    return 1;
            }
        }
        catch (Exception exception) when (exception is BackupRefusedException or HttpRequestException or IOException or UnauthorizedAccessException)
        {
            // Never the link itself, which opens the file for whoever has it.
            await output.WriteLineAsync($"Nothing was changed: {(exception is BackupRefusedException ? exception.Message : $"the backup could not be fetched ({exception.GetType().Name})")}.");
            return 1;
        }
    }

    private async Task<bool> MakeAsync(string why, CancellationToken ct)
    {
        if (await service.MakeAsync(why, ct) is not { } name)
        {
            await output.WriteLineAsync("The backup failed. Admin's log says why.");
            return false;
        }

        await output.WriteLineAsync($"Backup made: {name}");
        return true;
    }

    private async Task<bool> RestoreAsync(FileStream file, CancellationToken ct)
    {
        await DescribeAsync(await restorer.CheckAsync(file, ct));
        // So that this can be taken back.
        if (!await MakeAsync("before a restore", ct))
        {
            await output.WriteLineAsync("Nothing was changed: the site as it is now has to be backed up first.");
            return false;
        }

        try
        {
            var added = await restorer.ReplaceAsync(file, ct);
            await output.WriteLineAsync(string.Create(CultureInfo.InvariantCulture, $"Done. The site has the backup's data; {added:N0} log {(added == 1 ? "entry was" : "entries were")} added."));
            return true;
        }
#pragma warning disable CA1031 // Whatever it was, the restore undid itself, and the log has to say so.
        catch (Exception exception)
#pragma warning restore CA1031
        {
            var reason = BackupService.Reason(exception);
            await keeper.WriteAsync(LogEntry.Create(clock.GetUtcNow(), EntryLevel.Warning, LogWords.Backups, LogWords.RestoreFailed, $"{reason}; nothing changed"), CancellationToken.None);
            await output.WriteLineAsync($"Nothing was changed: {reason}.");
            return false;
        }
    }

    private async Task DescribeAsync(CheckedBackup found)
    {
        var (about, older) = found;
        await output.WriteLineAsync(string.Create(
            CultureInfo.InvariantCulture, $"A good backup of {about.MadeAt.UtcDateTime:yyyy-MM-dd HH:mm} UTC, made by version {about.Version}{(older ? ", from before the last database update" : "")}:"));
        foreach (var (table, rows) in about.Tables)
        {
            await output.WriteLineAsync(string.Create(CultureInfo.InvariantCulture, $"  {table}: {rows:N0} {(rows == 1 ? "row" : "rows")}"));
        }
    }

    /// <summary>A copy on the server's own disk, because a zip is read back and forth.</summary>
    private async Task<FileStream> OpenAsync(string source, CancellationToken ct)
    {
        var own = BackupService.OwnFile();
        try
        {
            await using var from = Uri.TryCreate(source, UriKind.Absolute, out var link) && !link.IsFile ? await FetchAsync(link, ct) : File.OpenRead(source);
            await from.CopyToAsync(own, ct);
            return own;
        }
        catch
        {
            await own.DisposeAsync();
            throw;
        }
    }

    private async Task<Stream> FetchAsync(Uri link, CancellationToken ct)
    {
        // Plain http only to a storage on the same machine, as in the local copies of the site.
        if (link.Scheme != Uri.UriSchemeHttps && !(link.Scheme == Uri.UriSchemeHttp && (link.IsLoopback || !link.Host.Contains('.', StringComparison.Ordinal))))
        {
            throw new BackupRefusedException("a link has to start with https://");
        }

        return await http.GetStreamAsync(link, ct);
    }
}
