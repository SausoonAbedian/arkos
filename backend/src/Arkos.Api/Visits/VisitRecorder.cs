using System.Text.RegularExpressions;
using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Visits;

public sealed partial class VisitRecorder(ArkosDbContext db, Countries countries, TimeProvider clock)
{
    /// <summary>The only pages that are counted. Anything else a visitor sends is ignored, so nothing made up gets stored.</summary>
    public static readonly IReadOnlySet<string> Pages = new HashSet<string> { "/", "/about", "/resume", "/projects", "/leetcode", "/changelog", "/privacy", "/terms" };

    public const string DownloadPrefix = "download:";

    /// <summary>Adds one to this hour's count, unless it's the admin, or a machine. Takes what it needs from the request and forgets the rest.</summary>
    public async Task RecordAsync(string what, HttpContext http, bool touchScreen, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(http);
        var browser = http.Request.Headers.UserAgent.ToString();
        if (http.User.Identity?.IsAuthenticated == true || browser.Length == 0 || Machine().IsMatch(browser))
        {
            return;
        }

        // In UTC. Whoever looks at the counts sees them in their own time zone.
        var now = clock.GetUtcNow().UtcDateTime;
        var day = DateOnly.FromDateTime(now);
        var hour = (short)now.Hour;
        var country = countries.Find(http.Connection.RemoteIpAddress);
        var device = DeviceFor(browser, touchScreen).ToString();
        // In one step, so two visits at the same moment both count.
        await db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO "VisitCounts" ("Day", "Hour", "What", "Country", "Device", "Count") VALUES ({day}, {hour}, {what}, {country}, {device}, 1)
            ON CONFLICT ("Day", "Hour", "What", "Country", "Device") DO UPDATE SET "Count" = "VisitCounts"."Count" + 1
            """,
            ct);
    }

    /// <summary>iPads say they are Macs. Macs have no touch screen, which gives them away.</summary>
    public static Device DeviceFor(string browser, bool touchScreen)
    {
        if (Tablet().IsMatch(browser) || (touchScreen && browser.Contains("Macintosh", StringComparison.Ordinal)))
        {
            return Device.Tablet;
        }

        return Phone().IsMatch(browser) ? Device.Phone : Device.Desktop;
    }

    // Cubot makes phones.
    [GeneratedRegex("(?<!cu)bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|http-client", RegexOptions.IgnoreCase)]
    private static partial Regex Machine();

    [GeneratedRegex("iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)", RegexOptions.IgnoreCase)]
    private static partial Regex Tablet();

    [GeneratedRegex("Mobi|iPhone|iPod", RegexOptions.IgnoreCase)]
    private static partial Regex Phone();
}
