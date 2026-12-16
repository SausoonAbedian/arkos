using System.Globalization;
using System.Text;
using Arkos.Api.Data;
using Arkos.Api.Languages;
using Arkos.Api.Security;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Visits;

/// <param name="Page">The address of the page, without anything after it.</param>
/// <param name="TouchScreen">Whether the device has one, which tells an iPad from a Mac.</param>
public sealed record VisitRequest(string? Page, bool TouchScreen);

/// <param name="Country">Where the visitor seems to be.</param>
/// <param name="Languages">What the site is offered in right now.</param>
public sealed record VisitorResponse(string Country, IReadOnlyList<string> Languages);

public sealed record NamedCount(string Name, int Count);

public sealed record DayCount(DateOnly Day, int Count);

public sealed record CountryFileState(bool HasKey, DateTimeOffset? FileDate, DateTimeOffset? CheckedAt, CountryFileProblem? Problem);

public sealed record VisitsResponse(
    DateOnly From, DateOnly To, IReadOnlyList<DayCount> Days, IReadOnlyList<NamedCount> Pages, IReadOnlyList<NamedCount> Countries,
    IReadOnlyList<NamedCount> Devices, IReadOnlyList<NamedCount> Downloads, CountryFileState CountryFile);

public static class VisitEndpoints
{
    private const int DefaultDays = 30;
    private const int LongestRange = 3660;

    public static void AddVisits(this IServiceCollection services)
    {
        services.AddSingleton<Countries>();
        services.AddScoped<VisitRecorder>();
        services.AddSingleton<CountryFileUpdater>();
        services.AddHostedService(provider => provider.GetRequiredService<CountryFileUpdater>());
        services.AddHttpClient(CountryFileUpdater.ClientName, (provider, client) =>
            {
                client.BaseAddress = new Uri(provider.GetRequiredService<IConfiguration>()["Countries:MaxMindAddress"] ?? "https://download.maxmind.com/");
                client.Timeout = TimeSpan.FromMinutes(3);
            })
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false })
            // The license key travels in a header.
            .RedactLoggedHeaders(_ => true);
    }

    public static void MapVisits(this IEndpointRouteBuilder app) =>
        app.MapPost("/api/visits", async (
            VisitRequest visit, HttpContext http, VisitRecorder visits, Countries countries, ArkosDbContext db, CancellationToken ct) =>
        {
            if (visit.Page is { } page && VisitRecorder.Pages.Contains(page))
            {
                await visits.RecordAsync(page, http, visit.TouchScreen, ct);
            }

            return new VisitorResponse(countries.Find(http.Connection.RemoteIpAddress), await db.OfferedAsync(ct));
        }).RequireRateLimiting(SecuritySetup.VisitLimit);

    public static void MapAdminVisits(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/visits", async (DateOnly? from, DateOnly? to, ArkosDbContext db, TimeProvider clock, Countries countries, CountryFileUpdater updater, CancellationToken ct) =>
        {
            var (first, last) = Range(from, to, clock);
            var counts = await InRange(db, first, last).ToListAsync(ct);
            var pages = counts.Where(count => !IsDownload(count)).ToList();
            var downloads = counts.Where(IsDownload).ToList();
            var byDay = pages.GroupBy(count => count.Day).ToDictionary(group => group.Key, group => group.Sum(count => count.Count));
            return new VisitsResponse(
                first, last,
                // Every day, so a quiet one shows as a gap instead of going missing.
                [.. Enumerable.Range(0, last.DayNumber - first.DayNumber + 1).Select(i => first.AddDays(i)).Select(day => new DayCount(day, byDay.GetValueOrDefault(day)))],
                Totals(pages, count => count.What), Totals(pages, count => count.Country), Totals(pages, count => count.Device.ToString()),
                Totals(downloads, count => count.What[VisitRecorder.DownloadPrefix.Length..]),
                new(updater.HasKey, countries.FileDate, updater.CheckedAt, updater.Problem));
        });

        admin.MapGet("/visits/export", async (DateOnly? from, DateOnly? to, ArkosDbContext db, TimeProvider clock, CancellationToken ct) =>
        {
            var (first, last) = Range(from, to, clock);
            // Every value is a date, a number or one of our own words, so there's nothing a spreadsheet could run.
            var csv = new StringBuilder("Day,Page or download,Country,Device,Count\r\n");
            foreach (var count in await InRange(db, first, last).OrderBy(count => count.Day).ThenBy(count => count.What).ThenBy(count => count.Country).ToListAsync(ct))
            {
                csv.Append(CultureInfo.InvariantCulture, $"{count.Day:yyyy-MM-dd},{count.What},{count.Country},{count.Device},{count.Count}\r\n");
            }

            return Results.File(Encoding.UTF8.GetBytes(csv.ToString()), "text/csv; charset=utf-8", $"arkos-visits-{first:yyyy-MM-dd}-to-{last:yyyy-MM-dd}.csv");
        });
    }

    private static IQueryable<VisitCount> InRange(ArkosDbContext db, DateOnly from, DateOnly to) =>
        db.VisitCounts.AsNoTracking().Where(count => count.Day >= from && count.Day <= to);

    private static bool IsDownload(VisitCount count) => count.What.StartsWith(VisitRecorder.DownloadPrefix, StringComparison.Ordinal);

    private static List<NamedCount> Totals(IEnumerable<VisitCount> counts, Func<VisitCount, string> name) =>
        [.. counts.GroupBy(name).Select(group => new NamedCount(group.Key, group.Sum(count => count.Count))).OrderByDescending(total => total.Count).ThenBy(total => total.Name, StringComparer.Ordinal)];

    /// <summary>Turns whatever was asked for into a sensible range, the last 30 days by default.</summary>
    private static (DateOnly From, DateOnly To) Range(DateOnly? from, DateOnly? to, TimeProvider clock)
    {
        var last = to ?? DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        var first = from ?? last.AddDays(1 - DefaultDays);
        if (first > last)
        {
            (first, last) = (last, first);
        }

        return (last.DayNumber - first.DayNumber >= LongestRange ? last.AddDays(1 - LongestRange) : first, last);
    }
}
