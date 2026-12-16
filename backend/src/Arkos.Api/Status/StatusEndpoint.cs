using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace Arkos.Api.Status;

public sealed record StatusResponse(string Version, bool DatabaseReady);

public static class StatusEndpoint
{
    public static void MapStatus(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/status", async (HealthCheckService health, IConfiguration config, CancellationToken ct) =>
        {
            var report = await health.CheckHealthAsync(ct);
            return new StatusResponse(
                AppVersion.Format(config["ARKOS_VERSION"]),
                report.Status == HealthStatus.Healthy);
        });
}
