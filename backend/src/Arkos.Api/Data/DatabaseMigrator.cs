using Arkos.Api.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace Arkos.Api.Data;

/// <summary>
/// Brings the database up to date when the API starts, and keeps trying while the database is unreachable.
/// The API reports itself as not ready until this is done.
/// </summary>
public sealed partial class DatabaseMigrator(IServiceScopeFactory scopes, TimeProvider clock, ILogger<DatabaseMigrator> logger)
    : BackgroundService, IHealthCheck
{
    private static readonly TimeSpan RetryDelay = TimeSpan.FromSeconds(3);
    private readonly TaskCompletionSource _done = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>Completes once the database is up to date, for anything in the background that needs its tables.</summary>
    public Task Done => _done.Task;

    /// <summary>Since when updating has failed, which at a start means that the database can't be reached. Null while all is well.</summary>
    public DateTimeOffset? FailingSince { get; private set; }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await MigrateAsync(scopes, stoppingToken);
                FailingSince = null;
                _done.TrySetResult();
                return;
            }
#pragma warning disable CA1031 // Whatever the database's problem is, the answer is to try again.
            catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
            {
                FailingSince ??= clock.GetUtcNow();
                LogRetry(logger, exception);
                await Task.Delay(RetryDelay, stoppingToken);
            }
        }
    }

    public static async Task MigrateAsync(IServiceScopeFactory scopes, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ArkosDbContext>();
        await db.Database.MigrateAsync(ct);
        await scope.ServiceProvider.GetRequiredService<AuthenticatorSecret>().ProtectStoredAsync(db, ct);
    }

    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default) =>
        Task.FromResult(_done.Task.IsCompleted ? HealthCheckResult.Healthy() : HealthCheckResult.Unhealthy("The database isn't up to date yet."));

    [LoggerMessage(LogLevel.Warning, "The database can't be updated yet; trying again shortly.")]
    private static partial void LogRetry(ILogger logger, Exception exception);
}
