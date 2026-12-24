using System.Text.RegularExpressions;
using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Visits;

public sealed partial class VisitRecorder(ArkosDbContext db, Countries countries, TimeProvider clock, ILogger<VisitRecorder> logger)
{
    /// <summary>The only pages that are counted. Anything else a visitor sends is ignored, so nothing made up gets stored.</summary>
    public static readonly IReadOnlySet<string> Pages = new HashSet<string> { "/", "/resume", "/projects", "/leetcode", "/changelog", "/privacy" };

    public const string DownloadPrefix = "download:";

    /// <summary>A file goes out also when it can't be counted, and doesn't wait long for that.</summary>
    private static readonly TimeSpan LongestWait = TimeSpan.FromSeconds(3);

    /// <summary>Counts a download, such as "pdf". Never stops it: without the database it is only missing from the counts.</summary>
    public async Task RecordDownloadAsync(string format, HttpContext http, CancellationToken ct)
    {
        using var soon = CancellationTokenSource.CreateLinkedTokenSource(ct);
        soon.CancelAfter(LongestWait);
        try
        {
            await RecordAsync(DownloadPrefix + format, http, touchScreen: false, soon.Token);
        }
#pragma warning disable CA1031 // Whatever it was, the visitor came for the file.
        catch (Exception exception) when (!ct.IsCancellationRequested)
#pragma warning restore CA1031
        {
            LogNotCounted(logger, exception);
        }
    }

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

    [LoggerMessage(LogLevel.Warning, "A download couldn't be counted.")]
    private static partial void LogNotCounted(ILogger logger, Exception exception);

    // Cubot makes phones. WhatsApp and Facebook fetch a shared link to show what is behind it.
    [GeneratedRegex("^whatsapp/|facebookexternalhit|(?<!cu)bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|http-client", RegexOptions.IgnoreCase)]
    private static partial Regex Machine();

    [GeneratedRegex("iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)", RegexOptions.IgnoreCase)]
    private static partial Regex Tablet();

    [GeneratedRegex("Mobi|iPhone|iPod", RegexOptions.IgnoreCase)]
    private static partial Regex Phone();
}
