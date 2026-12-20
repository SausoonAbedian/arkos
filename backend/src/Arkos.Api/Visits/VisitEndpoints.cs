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

/// <param name="Zone">The time zone the days and hours here are in: the one that was asked for, or UTC.</param>
/// <param name="Unit">What one bar is: "hour", "day", "month", or "hourOfDay" with all days added up.</param>
/// <param name="Bars">Every bar from left to right, also the empty ones: "2026-12-21T14:00", "2026-12-21", "2026-12" or "14:00".</param>
/// <param name="Rows">The counts of the range, as fine as the bars and the filters need them. The page adds them up.</param>
/// <param name="Before">The same for the stretch of the same length just before the range.</param>
/// <param name="Countries">Every country ever counted, in the order they first came. A country's place gives it its color, for good.</param>
/// <param name="HoursSince">The first hour that was counted as one. Earlier days are whole days in UTC.</param>
/// <param name="Today">The day in that time zone, where the chart stops.</param>
public sealed record VisitsResponse(
    string Zone, DateOnly From, int FromHour, DateOnly To, int ToHour, string Unit, IReadOnlyList<string> Bars, IReadOnlyList<VisitRow> Rows, IReadOnlyList<VisitRow> Before,
    IReadOnlyList<string> Countries, DateTimeOffset? HoursSince, DateOnly Today, CountryFileState CountryFile);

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
            DateOnly? from, int? fromHour, DateOnly? to, int? toHour, bool? downloads, bool? busiest, string? zone,
            ArkosDbContext db, TimeProvider clock, Countries countries, CountryFileUpdater updater, CancellationToken ct) =>
        {
            var place = ZoneOf(zone);
            var now = clock.GetUtcNow().UtcDateTime;
            var today = Day(Local(now, place));
            var range = Range(from, fromHour, to, toHour, today, place);
            // The chart stops at the hour that is running now.
            var shown = Later(range.Start.AddHours(1), Earlier(range.End, WholeHour(now).AddHours(1)));
            var length = shown - range.Start;
            var hoursSince = await db.Database.SqlQuery<DateTime?>($"""SELECT MIN("Day" + "Hour" * INTERVAL '1 hour') AS "Value" FROM "VisitCounts" WHERE "Hour" >= 0""").SingleAsync(ct);

            // An hour more than the days, for the night the clocks go back.
            var unit = busiest == true ? "hourOfDay" : length <= TimeSpan.FromHours((MostDaysByHour * 24) + 1) ? "hour" : length <= TimeSpan.FromHours((MostDaysByDay * 24) + 1) ? "day" : "month";
            var rows = await CountsAsync(db, unit, range.Start, shown, range.From, Earlier(range.To, today), downloads == true, place, ct);
            if (unit == "hour" && rows.TrueForAll(row => row.At is null) && (rows.Count > 0 || hoursSince is null || shown <= hoursSince))
            {
                // Nothing here knows its hour, so hours would be made up.
                unit = "day";
                rows = await CountsAsync(db, unit, range.Start, shown, range.From, Earlier(range.To, today), downloads == true, place, ct);
            }

            var before = await CountsAsync(db, null, range.Start - length, range.Start, Day(Local(range.Start - length, place)), Day(Local(range.Start.AddHours(-1), place)), downloads == true, place, ct);
            // By the first hour it was seen, which never changes afterwards, so neither does its color.
            var inOrder = await db.Database
                .SqlQuery<string>($"""SELECT "Country" AS "Value" FROM "VisitCounts" GROUP BY "Country" ORDER BY MIN("Day" + "Hour" * INTERVAL '1 hour'), "Country" """)
                .ToListAsync(ct);

            // Every bar, so a quiet one shows as a gap instead of going missing. They follow the hours as that time zone has them.
            var hours = Enumerable.Range(0, (int)length.TotalHours).Select(i => Local(range.Start.AddHours(i), place));
            var bars = unit == "hourOfDay"
                ? Enumerable.Range(0, 24).Select(i => Local(range.Start.AddHours(i), place).ToString(Format(unit), CultureInfo.InvariantCulture)).Order(StringComparer.Ordinal)
                : hours.Select(hour => hour.ToString(Format(unit), CultureInfo.InvariantCulture)).Distinct();
            return new VisitsResponse(
                place.Id, range.From, range.FromHour, range.To, range.ToHour, unit, [.. bars], rows, before, inOrder,
                hoursSince is { } since ? new DateTimeOffset(since, TimeSpan.Zero) : null, today, new(updater.HasKey, countries.FileDate, updater.CheckedAt, updater.Problem));
        });

        admin.MapGet("/visits/export", async (
            DateOnly? from, int? fromHour, DateOnly? to, int? toHour, bool? downloads, string? countries, string? pages, string? devices, string? files, string? zone,
            ArkosDbContext db, TimeProvider clock, CancellationToken ct) =>
        {
            var place = ZoneOf(zone);
            var range = Range(from, fromHour, to, toHour, Day(Local(clock.GetUtcNow().UtcDateTime, place)), place);
            var last = range.End.AddHours(-1);
            var (firstDay, firstHour, lastDay, lastHour) = (Day(range.Start), range.Start.Hour, Day(last), last.Hour);
            // A count without an hour belongs to its whole day, so it is in when that day was asked for.
            var counts = db.VisitCounts.AsNoTracking().Where(count => count.Hour < 0
                ? count.Day >= range.From && count.Day <= range.To
                : count.Day >= firstDay && count.Day <= lastDay && (count.Day > firstDay || count.Hour >= firstHour) && (count.Day < lastDay || count.Hour <= lastHour));
            var (inCountries, inPages, inFiles) = (Ticked(countries), Ticked(pages), Ticked(files));
            var onDevices = Ticked(devices).Select(name => Enum.TryParse<Device>(name, out var device) ? device : (Device?)null).OfType<Device>().ToList();
            // With nothing ticked the file holds everything in the range, page views and downloads together. A tick narrows it to what the page shows.
            if (inCountries.Count + inPages.Count + inFiles.Count + onDevices.Count > 0)
            {
                var whats = downloads == true ? inFiles.ConvertAll(file => VisitRecorder.DownloadPrefix + file) : inPages;
                counts = counts.Where(count =>
                    count.What.StartsWith(VisitRecorder.DownloadPrefix) == (downloads == true)
                    && (inCountries.Count == 0 || inCountries.Contains(count.Country)) && (whats.Count == 0 || whats.Contains(count.What)) && (onDevices.Count == 0 || onDevices.Contains(count.Device)));
            }

            // The UTF-8 mark makes spreadsheets read names such as Côte d'Ivoire properly.
            // The file is always in UTC, as the counts are kept, so files made in different countries can be put side by side.
            var csv = new StringBuilder("\uFEFFDay,Hour (UTC),Page or download,Country,Device,Count\r\n");
            foreach (var count in await counts.OrderBy(count => count.Day).ThenBy(count => count.Hour).ThenBy(count => count.What).ThenBy(count => count.Country).ThenBy(count => count.Device).ToListAsync(ct))
            {
                var hour = count.Hour < 0 ? "" : string.Create(CultureInfo.InvariantCulture, $"{count.Hour:00}:00");
                csv.Append(CultureInfo.InvariantCulture, $"{count.Day:yyyy-MM-dd},{hour},{count.What},{Quoted(CountryName(count.Country))},{count.Device},{count.Count}\r\n");
            }

            return Results.File(Encoding.UTF8.GetBytes(csv.ToString()), "text/csv; charset=utf-8", $"arkos-visits-{range.From:yyyy-MM-dd}-to-{range.To:yyyy-MM-dd}.csv");
        });
    }

    /// <summary>
    /// The counts from <paramref name="start"/> up to, not including, <paramref name="end"/>, both whole hours in UTC, added up per bar of the
    /// chart as <paramref name="zone"/> has it. A count without an hour belongs to its whole day: it is in when that day is one of the days
    /// asked for, and it has a bar only where bars are days or months. Without a <paramref name="unit"/> everything is added up into one.
    /// </summary>
    private static Task<List<VisitRow>> CountsAsync(
        ArkosDbContext db, string? unit, DateTime start, DateTime end, DateOnly firstDay, DateOnly lastDay, bool downloads, TimeZoneInfo zone, CancellationToken ct)
    {
        var (format, dayFormat) = (unit is null ? null : PostgresFormat(unit), unit is "day" or "month" ? PostgresFormat(unit) : null);
        var (firstUtcDay, lastUtcDay) = (Day(start), Day(end));
        // The database takes a moment only when it says that it is in UTC.
        var (from, until) = (DateTime.SpecifyKind(start, DateTimeKind.Utc), DateTime.SpecifyKind(end, DateTimeKind.Utc));
        return db.Database.SqlQuery<VisitRow>(
            $"""
            SELECT CASE WHEN "Hour" < 0 THEN to_char("Day", {dayFormat}::text)
                        ELSE to_char((("Day" + "Hour" * INTERVAL '1 hour') AT TIME ZONE 'UTC') AT TIME ZONE {zone.Id}::text, {format}::text) END AS "At",
                   CASE WHEN "What" LIKE 'download:%' THEN substr("What", 10) ELSE "What" END AS "What", "Country", "Device", SUM("Count")::integer AS "Count"
            FROM "VisitCounts"
            WHERE (("Hour" < 0 AND "Day" >= {firstDay} AND "Day" <= {lastDay})
                OR ("Hour" >= 0 AND "Day" >= {firstUtcDay} AND "Day" <= {lastUtcDay} AND ("Day" + "Hour" * INTERVAL '1 hour') AT TIME ZONE 'UTC' >= {from} AND ("Day" + "Hour" * INTERVAL '1 hour') AT TIME ZONE 'UTC' < {until}))
                AND ("What" LIKE 'download:%') = {downloads}
            GROUP BY 1, 2, "Country", "Device"
            """).ToListAsync(ct);
    }

    /// <summary>How a bar is named, for .NET. <see cref="PostgresFormat"/> must say the same.</summary>
    private static string Format(string unit) => unit switch { "hour" => "yyyy-MM-dd'T'HH:mm", "hourOfDay" => "HH:mm", "day" => "yyyy-MM-dd", _ => "yyyy-MM" };

    private static string PostgresFormat(string unit) => unit switch { "hour" => "YYYY-MM-DD\"T\"HH24:MI", "hourOfDay" => "HH24:MI", "day" => "YYYY-MM-DD", _ => "YYYY-MM" };

    /// <summary>The time zone the browser named, such as "Asia/Yerevan". Anything else counts as UTC.</summary>
    private static TimeZoneInfo ZoneOf(string? id) => id is { Length: > 0 and <= 64 } && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var zone) && zone.HasIanaId ? zone : TimeZoneInfo.Utc;

    private static DateTime Local(DateTime utc, TimeZoneInfo zone) => TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), zone);

    /// <summary>The first whole hour in UTC at or after that time on the zone's clock. Some zones are half an hour off, and some hours don't exist when clocks go forward.</summary>
    private static DateTime Utc(DateTime local, TimeZoneInfo zone)
    {
        while (zone.IsInvalidTime(local))
        {
            local = local.AddMinutes(30);
        }

        var utc = DateTime.SpecifyKind(TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), zone), DateTimeKind.Unspecified);
        return utc == WholeHour(utc) ? utc : WholeHour(utc).AddHours(1);
    }

    private static DateTime WholeHour(DateTime time) => DateTime.SpecifyKind(time.Date.AddHours(time.Hour), DateTimeKind.Unspecified);

    private static DateOnly Day(DateTime time) => DateOnly.FromDateTime(time);

    private static DateTime Earlier(DateTime one, DateTime other) => one < other ? one : other;

    private static DateOnly Earlier(DateOnly one, DateOnly other) => one < other ? one : other;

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
    /// Turns whatever was asked for into a sensible range, the last 30 days by default. The days and hours that are asked for are on the
    /// zone's clock; the first hour is 0 to 23, the last one is 1 to 24, the hour the range ends at. Start and End are the same in UTC.
    /// </summary>
    private static (DateOnly From, int FromHour, DateOnly To, int ToHour, DateTime Start, DateTime End) Range(DateOnly? from, int? fromHour, DateOnly? to, int? toHour, DateOnly today, TimeZoneInfo zone)
    {
        var last = to ?? today;
        var first = from ?? last.AddDays(1 - DefaultDays);
        if (first > last)
        {
            (first, last) = (last, first);
        }

        if (last.DayNumber - first.DayNumber >= LongestRange)
        {
            first = last.AddDays(1 - LongestRange);
        }

        var (firstHour, lastHour) = (Math.Clamp(fromHour ?? 0, 0, 23), Math.Clamp(toHour ?? 24, 1, 24));
        var start = Utc(first.ToDateTime(default).AddHours(firstHour), zone);
        var end = Utc(last.ToDateTime(default).AddHours(lastHour), zone);
        return (first, firstHour, last, lastHour, start, end > start ? end : start.AddHours(1));
    }
}
