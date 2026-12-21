using System.Globalization;
using System.Net;
using System.Text;
using Arkos.Api.Visits;
using Azure.Core;
using Azure.Identity;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Arkos.Api.Performance;

public static class PerformanceEndpoints
{
    /// <summary>The page keeps the minutes around the one it shows, so the arrows don't ask again each time.</summary>
    private static readonly TimeSpan MostMinutes = TimeSpan.FromHours(3);

    public static void AddPerformance(this IServiceCollection services)
    {
        services.AddSingleton<PerformanceSettings>();
        // The same identity that opens Key Vault. It may only read the numbers of the two apps and the database server.
        services.TryAddSingleton<TokenCredential>(_ => new DefaultAzureCredential());
        services.AddSingleton<AzureSignIn>();
        services.AddScoped<PerformanceReader>();
        services.AddHttpClient<AzureNumbers>(client =>
            {
                client.Timeout = TimeSpan.FromSeconds(60);
                client.DefaultRequestHeaders.Accept.ParseAdd("application/json");
            })
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AllowAutoRedirect = false, UseCookies = false, AutomaticDecompression = DecompressionMethods.All, PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            })
            // The proof of who is asking travels in a header.
            .RedactLoggedHeaders(_ => true);
    }

    public static void MapAdminPerformance(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/performance", (DateTimeOffset? from, DateTimeOffset? to, PerformanceReader reader, CancellationToken ct) => reader.ChartAsync(from, to, ct));

        admin.MapGet("/performance/minutes", async (DateTimeOffset from, DateTimeOffset to, PerformanceReader reader, CancellationToken ct) =>
        {
            if (!reader.Available)
            {
                return Results.NotFound();
            }

            var (first, last, _, _) = reader.Range(from, to);
            try
            {
                return Results.Ok(new PerformanceMinutes(null, await reader.MinutesAsync(first, last - first > MostMinutes ? first + MostMinutes : last, ct)));
            }
            catch (AzureSilentException silent)
            {
                return Results.Ok(new PerformanceMinutes(silent.Said, []));
            }
        });

        admin.MapGet("/performance/export", async (DateTimeOffset? from, DateTimeOffset? to, string? zone, PerformanceReader reader, CancellationToken ct) =>
        {
            if (!reader.Available)
            {
                return Results.NotFound();
            }

            var place = VisitEndpoints.ZoneOf(zone);
            var (first, last, _, _) = reader.Range(from, to);
            var weeks = PerformanceReader.Parts(first, last, PerformanceReader.MostInFull);
            IReadOnlyList<Stretch> start;
            try
            {
                // The first week is read before the file begins, so that a silent Azure gives no file at all instead of an empty one.
                start = await reader.MinutesAsync(weeks[0].From, weeks[0].To, ct);
            }
            catch (AzureSilentException)
            {
                return Results.StatusCode(StatusCodes.Status502BadGateway);
            }

            string Local(DateTimeOffset time, string format) => TimeZoneInfo.ConvertTime(time, place).ToString(format, CultureInfo.InvariantCulture);
            return Results.Stream(
                async stream =>
                {
                    // The UTF-8 mark makes spreadsheets read every letter properly.
                    await using var file = new StreamWriter(stream, new UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
                    await file.WriteAsync(
                        "Time,UTC offset,"
                        + "Website requests,Website not found,Website failed,Website answer time (ms),Website processor (%),Website memory (%),"
                        + "API requests,API not found,API failed,API answer time (ms),API processor (%),API memory (%),"
                        + "Database processor (%),Database memory (%),Database processor credits\r\n");
                    for (var week = 0; week < weeks.Count; week++)
                    {
                        IReadOnlyList<Stretch> minutes;
                        try
                        {
                            minutes = week == 0 ? start : await reader.MinutesAsync(weeks[week].From, weeks[week].To, ct);
                        }
                        catch (AzureSilentException silent)
                        {
                            await file.WriteAsync($"The file ends here: Azure answered {silent.Said}.\r\n");
                            return;
                        }

                        foreach (var minute in minutes)
                        {
                            // The offset stands on every row, because one range can cover summer and winter time.
                            await file.WriteAsync($"{Local(minute.At, "yyyy-MM-dd HH:mm")},{Local(minute.At, "zzz")},{App(minute.Website)},{App(minute.Api)},{Database(minute.Database)}\r\n");
                        }
                    }
                },
                "text/csv; charset=utf-8", $"arkos-performance-{Local(first, "yyyy-MM-dd-HHmm")}-to-{Local(last, "yyyy-MM-dd-HHmm")}.csv");
        });
    }

    /// <summary>A minute that wasn't measured keeps its cells empty: a zero would look like a quiet site.</summary>
    private static string App(AppNumbers? app) =>
        app is null ? ",,,,," : $"{Cell(app.Requests)},{Cell(app.NotFound)},{Cell(app.Failed)},{Cell(app.AnswerTime)},{Cell(app.Processor)},{Cell(app.Memory)}";

    private static string Database(DatabaseNumbers? database) => database is null ? ",," : $"{Cell(database.Processor)},{Cell(database.Memory)},{Cell(database.Credits)}";

    private static string Cell(double? number) => number?.ToString(CultureInfo.InvariantCulture) ?? "";
}
