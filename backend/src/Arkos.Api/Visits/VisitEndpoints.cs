using System.Globalization;
using System.Text;
using Arkos.Api.Data;
using Arkos.Api.Security;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Visits;

/// <param name="Page">The address of the page, without anything after it.</param>
/// <param name="TouchScreen">Whether the device has one, which tells an iPad from a Mac.</param>
public sealed record VisitRequest(string? Page, bool TouchScreen);

/// <param name="At">The bar it belongs to, one of <see cref="VisitsResponse.Bars"/>. Null when the chart shows hours and this count has none.</param>
/// <param name="What">A page, such as "/resume", or a download's format, such as "pdf".</param>
public sealed record VisitRow(string? At, string What, string Country, string Device, int Count);

public sealed record CountryFileState(bool HasKey, DateTimeOffset? FileDate, DateTimeOffset? CheckedAt, CountryFileProblem? Problem);

/// <param name="Unit">What one bar is: "hour", "day", "month", or "hourOfDay" with all days added up.</param>
/// <param name="Bars">Every bar from left to right, also the empty ones: "2026-12-21T14", "2026-12-21", "2026-12" or "14".</param>
/// <param name="Rows">The counts of the range, as fine as the bars and the filters need them. The page adds them up.</param>
/// <param name="Before">The same for the stretch of the same length just before the range.</param>
/// <param name="Countries">Every country ever counted, in the order they first came. A country's place gives it its color, for good.</param>
/// <param name="HoursSince">The first day that has hours. Earlier days are in UTC and only know their total.</param>
/// <param name="Today">The day in Armenia, where the chart stops.</param>
public sealed record VisitsResponse(
    DateOnly From, int FromHour, DateOnly To, int ToHour, string Unit, IReadOnlyList<string> Bars, IReadOnlyList<VisitRow> Rows, IReadOnlyList<VisitRow> Before,
    IReadOnlyList<string> Countries, DateOnly? HoursSince, DateOnly Today, CountryFileState CountryFile);

public static class VisitEndpoints
{
    private const int DefaultDays = 30;
    private const int LongestRange = 3660;

    /// <summary>Up to two days show one bar per hour, up to 92 days one per day, longer ranges one per month.</summary>
    private const int MostDaysByHour = 2;
    private const int MostDaysByDay = 92;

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
        app.MapPost("/api/visits", async (VisitRequest visit, HttpContext http, VisitRecorder visits, CancellationToken ct) =>
        {
            if (visit.Page is { } page && VisitRecorder.Pages.Contains(page))
            {
                await visits.RecordAsync(page, http, visit.TouchScreen, ct);
            }

            return Results.NoContent();
        }).RequireRateLimiting(SecuritySetup.VisitLimit);

    public static void MapAdminVisits(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/visits", async (
            DateOnly? from, int? fromHour, DateOnly? to, int? toHour, bool? downloads, bool? busiest,
            ArkosDbContext db, TimeProvider clock, Countries countries, CountryFileUpdater updater, CancellationToken ct) =>
        {
            var now = ArmenianTime.Now(clock);
            var (start, end) = Range(from, fromHour, to, toHour, now);
            // The chart stops at the hour that is running now.
            var shown = Later(start.AddHours(1), Earlier(end, now.Date.AddHours(now.Hour + 1)));
            var length = shown - start;
            var counts = OfKind(InRange(db, start, shown), downloads == true);
            var hoursSince = await db.VisitCounts.Where(count => count.Hour >= 0).MinAsync(count => (DateOnly?)count.Day, ct);

            var unit = busiest == true ? "hourOfDay" : length <= TimeSpan.FromDays(MostDaysByHour) ? "hour" : length <= TimeSpan.FromDays(MostDaysByDay) ? "day" : "month";
            if (unit == "hour" && !await counts.AnyAsync(count => count.Hour >= 0, ct) && (hoursSince is null || Day(shown.AddHours(-1)) < hoursSince || await counts.AnyAsync(ct)))
            {
                // Nothing here knows its hour, so hours would be made up.
                unit = "day";
            }

            var rows = unit switch
            {
                "hour" => (await counts.ToListAsync(ct)).ConvertAll(count => Row(count.Hour < 0 ? null : HourKey(count.Day.ToDateTime(default).AddHours(count.Hour)), count.What, count.Country, count.Device, count.Count)),
                "hourOfDay" => (await counts.GroupBy(count => new { count.Hour, count.What, count.Country, count.Device }).Select(group => new { group.Key, Count = group.Sum(count => count.Count) }).ToListAsync(ct))
                    .ConvertAll(total => Row(total.Key.Hour < 0 ? null : HourOfDayKey(total.Key.Hour), total.Key.What, total.Key.Country, total.Key.Device, total.Count)),
                "day" => (await counts.GroupBy(count => new { count.Day, count.What, count.Country, count.Device }).Select(group => new { group.Key, Count = group.Sum(count => count.Count) }).ToListAsync(ct))
                    .ConvertAll(total => Row(DayKey(total.Key.Day), total.Key.What, total.Key.Country, total.Key.Device, total.Count)),
                _ => (await counts.GroupBy(count => new { count.Day.Year, count.Day.Month, count.What, count.Country, count.Device }).Select(group => new { group.Key, Count = group.Sum(count => count.Count) }).ToListAsync(ct))
                    .ConvertAll(total => Row(MonthKey(total.Key.Year, total.Key.Month), total.Key.What, total.Key.Country, total.Key.Device, total.Count)),
            };
            var before = (await OfKind(InRange(db, start - length, start), downloads == true)
                    .GroupBy(count => new { count.What, count.Country, count.Device }).Select(group => new { group.Key, Count = group.Sum(count => count.Count) }).ToListAsync(ct))
                .ConvertAll(total => Row(null, total.Key.What, total.Key.Country, total.Key.Device, total.Count));
            // By the first hour it was seen, which never changes afterwards, so neither does its color.
            var inOrder = await db.Database
                .SqlQuery<string>($"""SELECT "Country" AS "Value" FROM "VisitCounts" GROUP BY "Country" ORDER BY MIN("Day" + "Hour" * INTERVAL '1 hour'), "Country" """)
                .ToListAsync(ct);

            var last = shown.AddHours(-1);
            return new VisitsResponse(
                Day(start), start.Hour, Day(end.AddHours(-1)), end.AddHours(-1).Hour + 1, unit,
                // Every bar, so a quiet one shows as a gap instead of going missing.
                unit switch
                {
                    "hour" => [.. Enumerable.Range(0, (int)length.TotalHours).Select(i => HourKey(start.AddHours(i)))],
                    "hourOfDay" => [.. Enumerable.Range(0, 24).Select(HourOfDayKey)],
                    "day" => [.. Enumerable.Range(0, Day(last).DayNumber - Day(start).DayNumber + 1).Select(i => DayKey(Day(start).AddDays(i)))],
                    _ => [.. Enumerable.Range(0, (last.Year - start.Year) * 12 + last.Month - start.Month + 1).Select(i => start.Date.AddDays(1 - start.Day).AddMonths(i)).Select(month => MonthKey(month.Year, month.Month))],
                },
                rows, before, inOrder, hoursSince, Day(now), new(updater.HasKey, countries.FileDate, updater.CheckedAt, updater.Problem));
        });

        admin.MapGet("/visits/export", async (
            DateOnly? from, int? fromHour, DateOnly? to, int? toHour, bool? downloads, string? countries, string? pages, string? devices, string? files,
            ArkosDbContext db, TimeProvider clock, CancellationToken ct) =>
        {
            var (start, end) = Range(from, fromHour, to, toHour, ArmenianTime.Now(clock));
            var counts = InRange(db, start, end);
            var (inCountries, inPages, inFiles) = (Ticked(countries), Ticked(pages), Ticked(files));
            var onDevices = Ticked(devices).Select(name => Enum.TryParse<Device>(name, out var device) ? device : (Device?)null).OfType<Device>().ToList();
            // With nothing ticked the file holds everything in the range, page views and downloads together. A tick narrows it to what the page shows.
            if (inCountries.Count + inPages.Count + inFiles.Count + onDevices.Count > 0)
            {
                counts = OfKind(counts, downloads == true);
                var whats = downloads == true ? inFiles.ConvertAll(file => VisitRecorder.DownloadPrefix + file) : inPages;
                counts = counts.Where(count =>
                    (inCountries.Count == 0 || inCountries.Contains(count.Country)) && (whats.Count == 0 || whats.Contains(count.What)) && (onDevices.Count == 0 || onDevices.Contains(count.Device)));
            }

            // The UTF-8 mark makes spreadsheets read names such as Côte d'Ivoire properly.
            var csv = new StringBuilder("\uFEFFDay,Hour (Armenian time),Page or download,Country,Device,Count\r\n");
            foreach (var count in await counts.OrderBy(count => count.Day).ThenBy(count => count.Hour).ThenBy(count => count.What).ThenBy(count => count.Country).ThenBy(count => count.Device).ToListAsync(ct))
            {
                var hour = count.Hour < 0 ? "" : HourOfDayKey(count.Hour) + ":00";
                csv.Append(CultureInfo.InvariantCulture, $"{count.Day:yyyy-MM-dd},{hour},{count.What},{Quoted(CountryName(count.Country))},{count.Device},{count.Count}\r\n");
            }

            return Results.File(Encoding.UTF8.GetBytes(csv.ToString()), "text/csv; charset=utf-8", $"arkos-visits-{start:yyyy-MM-dd}-to-{end.AddHours(-1):yyyy-MM-dd}.csv");
        });
    }

    /// <summary>
    /// The counts from <paramref name="start"/> up to, not including, <paramref name="end"/>, both on whole hours.
    /// A count without an hour belongs to its whole day, so it is in when any hour of that day is.
    /// </summary>
    private static IQueryable<VisitCount> InRange(ArkosDbContext db, DateTime start, DateTime end)
    {
        var last = end.AddHours(-1);
        var (firstDay, firstHour, lastDay, lastHour) = (Day(start), start.Hour, Day(last), last.Hour);
        return db.VisitCounts.AsNoTracking().Where(count =>
            count.Day >= firstDay && count.Day <= lastDay
            && (count.Hour < 0 || ((count.Day > firstDay || count.Hour >= firstHour) && (count.Day < lastDay || count.Hour <= lastHour))));
    }

    /// <summary>Page views or downloads. A download's name loses its prefix, which only tells the two apart in the table.</summary>
    private static IQueryable<VisitCount> OfKind(IQueryable<VisitCount> counts, bool downloads) =>
        counts.Where(count => count.What.StartsWith(VisitRecorder.DownloadPrefix) == downloads);

    private static VisitRow Row(string? at, string what, string country, Device device, int count) =>
        new(at, what.StartsWith(VisitRecorder.DownloadPrefix, StringComparison.Ordinal) ? what[VisitRecorder.DownloadPrefix.Length..] : what, country, device.ToString(), count);

    private static DateOnly Day(DateTime time) => DateOnly.FromDateTime(time);

    private static string HourKey(DateTime hour) => hour.ToString("yyyy-MM-dd'T'HH", CultureInfo.InvariantCulture);

    private static string HourOfDayKey(int hour) => hour.ToString("00", CultureInfo.InvariantCulture);

    private static string DayKey(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string MonthKey(int year, int month) => string.Create(CultureInfo.InvariantCulture, $"{year:0000}-{month:00}");

    private static DateTime Earlier(DateTime one, DateTime other) => one < other ? one : other;

    private static DateTime Later(DateTime one, DateTime other) => one > other ? one : other;

    private static List<string> Ticked(string? names) => [.. (names ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)];

    private static string CountryName(string code)
    {
        if (code == Visits.Countries.Unknown)
        {
            return "Unknown";
        }

        try
        {
            return new RegionInfo(code).EnglishName;
        }
        catch (ArgumentException)
        {
            return code;
        }
    }

    /// <summary>A few countries have a comma in their name.</summary>
    private static string Quoted(string value) => value.Contains(',', StringComparison.Ordinal) || value.Contains('"', StringComparison.Ordinal) ? $"\"{value.Replace("\"", "\"\"", StringComparison.Ordinal)}\"" : value;

    /// <summary>
    /// Turns whatever was asked for into a sensible range in Armenian time, the last 30 days by default.
    /// The first hour is 0 to 23; the last one is 1 to 24, the hour the range ends at.
    /// </summary>
    private static (DateTime Start, DateTime End) Range(DateOnly? from, int? fromHour, DateOnly? to, int? toHour, DateTime now)
    {
        var last = to ?? Day(now);
        var first = from ?? last.AddDays(1 - DefaultDays);
        if (first > last)
        {
            (first, last) = (last, first);
        }

        if (last.DayNumber - first.DayNumber >= LongestRange)
        {
            first = last.AddDays(1 - LongestRange);
        }

        var start = first.ToDateTime(default).AddHours(Math.Clamp(fromHour ?? 0, 0, 23));
        var end = last.ToDateTime(default).AddHours(Math.Clamp(toHour ?? 24, 1, 24));
        return (start, end > start ? end : start.AddHours(1));
    }
}
