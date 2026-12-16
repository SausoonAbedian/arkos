using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace Arkos.Api.Data;

/// <summary>
/// Brings the database up to date when the API starts, and keeps trying while the database is unreachable.
/// The API reports itself as not ready until this is done.
/// </summary>
public sealed partial class DatabaseMigrator(IServiceScopeFactory scopes, ILogger<DatabaseMigrator> logger)
    : BackgroundService, IHealthCheck
{
    private static readonly TimeSpan RetryDelay = TimeSpan.FromSeconds(3);
    private volatile bool _done;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await MigrateAsync(scopes, stoppingToken);
                _done = true;
                return;
            }
#pragma warning disable CA1031 // Whatever the database's problem is, the answer is to try again.
            catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
            {
                LogRetry(logger, exception);
                await Task.Delay(RetryDelay, stoppingToken);
            }
        }
    }

    public static async Task MigrateAsync(IServiceScopeFactory scopes, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ArkosDbContext>().Database.MigrateAsync(ct);
    }

    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default) =>
        Task.FromResult(_done ? HealthCheckResult.Healthy() : HealthCheckResult.Unhealthy("The database isn't up to date yet."));

    [LoggerMessage(LogLevel.Warning, "The database can't be updated yet; trying again shortly.")]
    private static partial void LogRetry(ILogger logger, Exception exception);
}
