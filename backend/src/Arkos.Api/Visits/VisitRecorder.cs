using System.Text.RegularExpressions;
using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Visits;

public sealed partial class VisitRecorder(ArkosDbContext db, Countries countries, TimeProvider clock)
{
    /// <summary>The only pages that are counted. Anything else a visitor sends is ignored, so nothing made up gets stored.</summary>
    public static readonly IReadOnlySet<string> Pages = new HashSet<string> { "/", "/about", "/resume", "/projects", "/leetcode", "/privacy", "/terms" };

    public const string DownloadPrefix = "download:";

    /// <summary>Adds one to today's count, unless it's the admin, or a machine. Takes what it needs from the request and forgets the rest.</summary>
    public async Task RecordAsync(string what, HttpContext http, bool touchScreen, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(http);
        if (!IsCounted(http))
        {
            return;
        }

        var day = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        var country = countries.Find(http.Connection.RemoteIpAddress);
        var device = DeviceFor(http.Request.Headers.UserAgent.ToString(), touchScreen).ToString();
        // In one step, so two visits at the same moment both count.
        await db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO "VisitCounts" ("Day", "What", "Country", "Device", "Count") VALUES ({day}, {what}, {country}, {device}, 1)
            ON CONFLICT ("Day", "What", "Country", "Device") DO UPDATE SET "Count" = "VisitCounts"."Count" + 1
            """,
            ct);
    }

    /// <summary>The admin's own visits and those of machines would only blur the picture.</summary>
    public static bool IsCounted(HttpContext http)
    {
        ArgumentNullException.ThrowIfNull(http);
        var browser = http.Request.Headers.UserAgent.ToString();
        return http.User.Identity?.IsAuthenticated != true && browser.Length > 0 && !Machine().IsMatch(browser);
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

    [GeneratedRegex("bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|http-client", RegexOptions.IgnoreCase)]
    private static partial Regex Machine();

    [GeneratedRegex("iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)", RegexOptions.IgnoreCase)]
    private static partial Regex Tablet();

    [GeneratedRegex("Mobi|iPhone|iPod", RegexOptions.IgnoreCase)]
    private static partial Regex Phone();
}
