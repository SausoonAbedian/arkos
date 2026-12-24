using Arkos.Api.Data;
using Arkos.Api.Logs;
using Azure.Core;
using Azure.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Arkos.Api.Backups;

/// <param name="At">When it ended.</param>
/// <param name="Details">For a good one its name and size, for a failed one the reason.</param>
public sealed record BackupNote(DateTimeOffset At, string Details);

/// <param name="Made">The last good backup.</param>
/// <param name="Failed">The last one that failed since then, if any did.</param>
/// <param name="NeedsLook">Whether something is wrong: one failed, or there was none for two days, or none ever.</param>
public sealed record LastBackup(BackupNote? Made, BackupNote? Failed, bool NeedsLook);

public static class BackupEndpoints
{
    private static readonly TimeSpan TooLong = TimeSpan.FromDays(2);

    public static void AddBackups(this IServiceCollection services)
    {
        services.TryAddSingleton<TokenCredential>(_ => new DefaultAzureCredential());
        services.AddSingleton<BackupStore>();
        services.AddSingleton<BackupRestorer>();
        services.AddSingleton<BackupService>();
        services.AddHostedService(provider => provider.GetRequiredService<BackupService>());
    }

    /// <summary>How the last backup went. The backups themselves can't be reached from here: their owner opens them in Azure.</summary>
    public static void MapAdminLastBackup(this IEndpointRouteBuilder admin) =>
        admin.MapGet("/last-backup", async (ArkosDbContext db, TimeProvider clock, CancellationToken ct) =>
        {
            var made = await LastAsync(db, LogWords.BackupMade, ct);
            var failed = await LastAsync(db, LogWords.BackupFailed, ct);
            failed = failed?.At > made?.At || made is null ? failed : null;
            return new LastBackup(made, failed, failed is not null || made is null || clock.GetUtcNow() - made.At > TooLong);
        });

    private static Task<BackupNote?> LastAsync(ArkosDbContext db, string name, CancellationToken ct) =>
        db.LogEntries.AsNoTracking().Where(entry => entry.Area == LogWords.Backups && entry.Event == name)
            .OrderByDescending(entry => entry.At).Select(entry => new BackupNote(entry.At, entry.Details)).FirstOrDefaultAsync(ct);
}
