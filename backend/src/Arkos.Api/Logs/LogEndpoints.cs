using System.Globalization;
using System.Text;
using Arkos.Api.Data;
using Arkos.Api.Visits;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Logs;

public sealed record LogLine(Guid Id, DateTimeOffset At, EntryLevel Level, string Area, string Event, string Details);

/// <param name="Entries">The newest of the range first, 50 at a time.</param>
/// <param name="Count">How many the range holds.</param>
/// <param name="Total">How many the whole log holds.</param>
/// <param name="Most">How many it may hold before the oldest go.</param>
public sealed record LogsResponse(IReadOnlyList<LogLine> Entries, long Count, long Total, int Most);

public static class LogEndpoints
{
    private const int AtATime = 50;

    public static void AddEventLog(this IServiceCollection services)
    {
        services.AddSingleton<WaitingFile>();
        services.AddSingleton<LogKeeper>();
        services.AddHostedService(provider => provider.GetRequiredService<LogKeeper>());
        services.AddScoped<EventLog>();
    }

    public static void MapAdminLogs(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/logs", async (DateTimeOffset? from, DateTimeOffset? to, int? skip, ArkosDbContext db, LogKeeper keeper, TimeProvider clock, CancellationToken ct) =>
        {
            var range = Range(db, from, to, clock);
            var entries = await range.Entries.OrderByDescending(entry => entry.At).ThenByDescending(entry => entry.Id)
                .Skip(Math.Max(0, skip ?? 0)).Take(AtATime)
                .Select(entry => new LogLine(entry.Id, entry.At, entry.Level, entry.Area, entry.Event, entry.Details)).ToListAsync(ct);
            return new LogsResponse(entries, await range.Entries.LongCountAsync(ct), await db.LogEntries.LongCountAsync(ct), keeper.MostEntries);
        });

        admin.MapGet("/logs/export", async (DateTimeOffset? from, DateTimeOffset? to, string? zone, ArkosDbContext db, EventLog log, TimeProvider clock, CancellationToken ct) =>
        {
            var place = VisitEndpoints.ZoneOf(zone);
            var range = Range(db, from, to, clock);
            string Local(DateTimeOffset time, string format) => TimeZoneInfo.ConvertTime(time, place).ToString(format, CultureInfo.InvariantCulture);
            var first = range.From is { } start ? Local(start, "yyyy-MM-dd HH:mm:ss") : "the first entry";
            var own = log.Add(EntryLevel.Important, LogWords.Logs, LogWords.FileDownloaded, $"{first} to {Local(range.To, "yyyy-MM-dd HH:mm:ss")} (UTC{Local(range.To, "zzz")})").Id;
            await db.SaveChangesAsync(ct);
            // The file doesn't list its own download.
            var entries = range.Entries.Where(entry => entry.Id != own);

            var name = range.From is { } day ? $"arkos-log-{Local(day, "yyyy-MM-dd")}-to-{Local(range.To, "yyyy-MM-dd")}.csv" : $"arkos-log-up-to-{Local(range.To, "yyyy-MM-dd")}.csv";
            // Written row by row as it is read, because a full log is half a gigabyte.
            return Results.Stream(
                async stream =>
                {
                    // The UTF-8 mark makes spreadsheets read every letter properly.
                    await using var file = new StreamWriter(stream, new UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
                    // The offset stands on every row, because one range can cover summer and winter time.
                    await file.WriteAsync("Time,UTC offset,Level,Area,Event,Details\r\n");
                    await foreach (var entry in entries.OrderBy(entry => entry.At).ThenBy(entry => entry.Id).AsAsyncEnumerable().WithCancellation(ct))
                    {
                        await file.WriteAsync(
                            $"{Local(entry.At, "yyyy-MM-dd HH:mm:ss")},{Local(entry.At, "zzz")},{entry.Level},{Quoted(entry.Area)},{Quoted(entry.Event)},{Quoted(entry.Details)}\r\n");
                    }
                },
                "text/csv; charset=utf-8", name);
        });
    }

    /// <summary>
    /// The entries from one second up to and including another, as the page's fields have them. Without a start it is the whole
    /// log up to the end, and the end is now unless one is given.
    /// </summary>
    private static (IQueryable<LogEntry> Entries, DateTimeOffset? From, DateTimeOffset To) Range(ArkosDbContext db, DateTimeOffset? from, DateTimeOffset? to, TimeProvider clock)
    {
        var (first, last) = (from is { } start ? WholeSecond(start) : (DateTimeOffset?)null, WholeSecond(to ?? clock.GetUtcNow()));
        var after = last.AddSeconds(1);
        var entries = db.LogEntries.AsNoTracking().Where(entry => entry.At < after);
        return (first is { } since ? entries.Where(entry => entry.At >= since) : entries, first, last);
    }

    private static DateTimeOffset WholeSecond(DateTimeOffset time)
    {
        var utc = time.ToUniversalTime();
        return new DateTimeOffset(utc.Year, utc.Month, utc.Day, utc.Hour, utc.Minute, utc.Second, TimeSpan.Zero);
    }

    private static string Quoted(string value) =>
        value.AsSpan().ContainsAny(",\"\r\n") ? $"\"{value.Replace("\"", "\"\"", StringComparison.Ordinal)}\"" : value;
}
