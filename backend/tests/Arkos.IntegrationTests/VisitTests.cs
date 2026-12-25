using System.Formats.Tar;
using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Visits;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;

namespace Arkos.IntegrationTests;

public sealed class VisitTests(DatabaseServer server) : IAsyncLifetime
{
    /// <summary>In MaxMind's test file this address is in the United Kingdom.</summary>
    private const string British = "81.2.69.142";
    private const string Chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
    private const string Phone = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };

    private readonly MaxMind _maxMind = new();
    private ApiFixture _fixture = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        _fixture = new(server, _maxMind, new Dictionary<string, string> { ["Countries:MaxMindAccount"] = "123456", ["Countries:MaxMindKey"] = "made-up-key", ["Countries:Container"] = $"countries-{Guid.NewGuid():N}" });
        await _fixture.InitializeAsync();
    }

    public async ValueTask DisposeAsync()
    {
        await _fixture.DisposeAsync();
        _maxMind.Dispose();
    }

    [Fact]
    public async Task Visits_are_counted_together_and_never_stored_one_by_one()
    {
        await WaitForFileAsync();
        await VisitAsync("/resume", Chrome);
        await VisitAsync("/resume", Chrome);
        await VisitAsync("/resume", Phone);

        var counts = await _fixture.WithDatabaseAsync(db => db.VisitCounts.OrderBy(count => count.Device).ToListAsync(Ct));
        if (counts.Count == 4)
        {
            // The hour changed in between, which splits the counts in two. Once more is enough.
            await _fixture.WithDatabaseAsync(db => db.VisitCounts.ExecuteDeleteAsync(Ct));
            await VisitAsync("/resume", Chrome);
            await VisitAsync("/resume", Chrome);
            await VisitAsync("/resume", Phone);
            counts = await _fixture.WithDatabaseAsync(db => db.VisitCounts.OrderBy(count => count.Device).ToListAsync(Ct));
        }

        Assert.Equal([("/resume", "GB", Device.Desktop, 2), ("/resume", "GB", Device.Phone, 1)], counts.Select(count => (count.What, count.Country, count.Device, count.Count)));
        Assert.All(counts, count => Assert.InRange(count.Hour, (short)0, (short)23));
    }

    [Fact]
    public async Task Nothing_in_the_whole_database_contains_the_visitors_address()
    {
        await WaitForFileAsync();
        await VisitAsync("/", Chrome);
        var everything = await _fixture.WithDatabaseAsync(async db =>
        {
            var tables = await db.Database.SqlQuery<string>($"SELECT table_name AS \"Value\" FROM information_schema.tables WHERE table_schema = 'public'").ToListAsync(Ct);
            var text = new StringBuilder();
            foreach (var table in tables)
            {
#pragma warning disable EF1002 // The names come from the database's own list.
                text.AppendJoin('\n', await db.Database.SqlQueryRaw<string>($"SELECT t::text AS \"Value\" FROM \"{table}\" t").ToListAsync(Ct));
#pragma warning restore EF1002
            }

            return text.ToString();
        });
        Assert.Contains("GB", everything, StringComparison.Ordinal);
        Assert.DoesNotContain(British, everything, StringComparison.Ordinal);
        Assert.DoesNotContain("Chrome", everything, StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_changelog_is_a_page_whose_visits_are_counted()
    {
        await WaitForFileAsync();
        await VisitAsync("/changelog", Chrome);
        Assert.Equal("/changelog", (await _fixture.WithDatabaseAsync(db => db.VisitCounts.SingleAsync(Ct))).What);
    }

    [Theory]
    [InlineData("/admin", Chrome)]
    [InlineData("/resume?name=someone", Chrome)]
    [InlineData("/made-up", Chrome)]
    [InlineData(null, Chrome)]
    [InlineData("/", "Googlebot/2.1 (+http://www.google.com/bot.html)")]
    [InlineData("/", "curl/8.0")]
    // They fetch a shared link to show what is behind it.
    [InlineData("/", "WhatsApp/2.24.6.77 A")]
    [InlineData("/", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)")]
    [InlineData("/terms", Chrome)]
    public async Task Made_up_pages_and_machines_are_not_counted(string? page, string browser)
    {
        await VisitAsync(page, browser);
        Assert.Equal(0, await _fixture.WithDatabaseAsync(db => db.VisitCounts.CountAsync(Ct)));
    }

    [Fact]
    public async Task A_phone_with_bot_in_its_name_is_no_machine()
    {
        await VisitAsync("/", "Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36");
        Assert.Equal(1, await _fixture.WithDatabaseAsync(db => db.VisitCounts.CountAsync(Ct)));
    }

    [Fact]
    public async Task The_admins_own_visits_are_not_counted()
    {
        using var admin = await _fixture.CreateSignedInClientAsync();
        admin.DefaultRequestHeaders.UserAgent.ParseAdd(Chrome);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync("/api/visits", new VisitRequest("/", false), Ct)).StatusCode);
        Assert.Equal(0, await _fixture.WithDatabaseAsync(db => db.VisitCounts.CountAsync(Ct)));
    }

    [Fact]
    public async Task A_visit_is_counted_in_its_hour_in_UTC()
    {
        await using var api = _fixture.Api.WithWebHostBuilder(host => host.ConfigureTestServices(services => services.AddSingleton<TimeProvider>(new StoppedClock(new(2026, 12, 20, 21, 30, 0, TimeSpan.Zero)))));
        using var visitor = api.CreateClient(new() { BaseAddress = new Uri("https://localhost") });
        visitor.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", Chrome);
        (await visitor.PostAsJsonAsync("/api/visits", new VisitRequest("/", false), Ct)).EnsureSuccessStatusCode();
        (await visitor.PostAsJsonAsync("/api/visits", new VisitRequest("/", false), Ct)).EnsureSuccessStatusCode();

        var count = Assert.Single(await _fixture.WithDatabaseAsync(db => db.VisitCounts.ToListAsync(Ct)));
        Assert.Equal((new DateOnly(2026, 12, 20), (short)21, 2), (count.Day, count.Hour, count.Count));
    }

    [Fact]
    public async Task Hours_and_days_are_shown_on_the_clock_of_the_time_zone_that_asks()
    {
        await SeedAsync();
        using var admin = await _fixture.CreateSignedInClientAsync();
        Task<VisitsResponse> Ask(string range) => admin.GetFromJsonAsync<VisitsResponse>($"/api/admin/visits?{range}", Json, Ct)!;

        // Armenia is four hours ahead: 09:00 in UTC is 13:00 there, and its day starts at 20:00 the evening before in UTC.
        var armenia = await Ask("from=2026-03-10&to=2026-03-10&zone=Asia/Yerevan");
        Assert.Equal(("Asia/Yerevan", "hour", 24), (armenia.Zone, armenia.Unit, armenia.Bars.Count));
        Assert.Equal(("2026-03-10T00:00", "2026-03-10T23:00"), (armenia.Bars[0], armenia.Bars[^1]));
        Assert.Equal(
            [new(null, "/", "AM", "Desktop", 7), new("2026-03-10T13:00", "/", "AM", "Desktop", 2), new("2026-03-10T13:00", "/resume", "US", "Desktop", 1), new("2026-03-10T18:00", "/", "AM", "Phone", 4)],
            Sorted(armenia.Rows));
        // Midnight in UTC is four in the morning there, on the same day.
        Assert.Equal([new("2026-03-11T04:00", "/", "FR", "Desktop", 1)], (await Ask("from=2026-03-11&to=2026-03-11&zone=Asia/Yerevan")).Rows);
        // For Los Angeles it is still the evening before, and the days of a longer range follow.
        var losAngeles = await Ask("from=2026-03-09&to=2026-03-12&zone=America/Los_Angeles");
        Assert.Contains(new("2026-03-10", "/", "FR", "Desktop", 1), losAngeles.Rows);
        Assert.Contains(new("2026-03-10", "/", "AM", "Desktop", 9), losAngeles.Rows);

        // India is half an hour off: the bars are still whole hours, named by when they start there.
        var india = await Ask("from=2026-03-10&to=2026-03-10&zone=Asia/Kolkata");
        Assert.Equal((24, "2026-03-10T00:30", "2026-03-10T23:30"), (india.Bars.Count, india.Bars[0], india.Bars[^1]));
        Assert.Contains(new("2026-03-10T14:30", "/", "AM", "Desktop", 2), india.Rows);
        var busiest = await Ask("from=2026-03-10&to=2026-03-11&busiest=true&zone=Asia/Kolkata");
        Assert.Equal(("00:30", "23:30"), (busiest.Bars[0], busiest.Bars[^1]));
        Assert.Contains(new("19:30", "/", "AM", "Phone", 4), busiest.Rows);

        // The day the clocks go forward in Berlin has 23 hours, and no 02:00.
        var shortDay = await Ask("from=2026-03-29&to=2026-03-29&zone=Europe/Berlin");
        Assert.Equal(23, shortDay.Bars.Count);
        Assert.DoesNotContain("2026-03-29T02:00", shortDay.Bars);

        // A name that is no time zone counts as UTC.
        Assert.Equal("UTC", (await Ask("from=2026-03-10&to=2026-03-10&zone=Nowhere/At_All")).Zone);

        // The file holds what that range holds, but always says its days and hours in UTC: 18:00 on the 10th there is 14:00.
        var csv = await admin.GetStringAsync(new Uri("/api/admin/visits/export?from=2026-03-10&fromHour=17&to=2026-03-11&toHour=24&zone=Asia/Yerevan&devices=Phone,Desktop&pages=/", UriKind.Relative), Ct);
        Assert.Equal("Day,Hour (UTC),Page or download,Country,Device,Count\r\n2026-03-10,,/,Armenia,Desktop,7\r\n2026-03-10,14:00,/,Armenia,Phone,4\r\n2026-03-11,00:00,/,France,Desktop,1\r\n", csv);
    }

    [Fact]
    public async Task Admin_sees_hours_days_or_months_and_older_days_keep_their_totals_without_hours()
    {
        await SeedAsync();
        using var admin = await _fixture.CreateSignedInClientAsync();
        Task<VisitsResponse> Ask(string range) => admin.GetFromJsonAsync<VisitsResponse>($"/api/admin/visits?{range}", Json, Ct)!;

        // One day: a bar for every hour. What was counted that day before hours were kept has no bar of its own.
        var day = await Ask("from=2026-03-10&to=2026-03-10");
        Assert.Equal("hour", day.Unit);
        Assert.Equal(24, day.Bars.Count);
        Assert.Equal(("2026-03-10T00:00", "2026-03-10T23:00"), (day.Bars[0], day.Bars[^1]));
        Assert.Equal(
            [new(null, "/", "AM", "Desktop", 7), new("2026-03-10T09:00", "/", "AM", "Desktop", 2), new("2026-03-10T09:00", "/resume", "US", "Desktop", 1), new("2026-03-10T14:00", "/", "AM", "Phone", 4)],
            Sorted(day.Rows));
        Assert.Empty(day.Before);
        Assert.Equal(new DateTimeOffset(2026, 3, 10, 9, 0, 0, TimeSpan.Zero), day.HoursSince);
        // In the order they first came, which gives each its color.
        Assert.Equal(["AM", "DE", "US", "FR"], day.Countries);

        // From 10:00 to 15:00.
        var afternoon = await Ask("from=2026-03-10&fromHour=10&to=2026-03-10&toHour=15");
        Assert.Equal(["2026-03-10T10:00", "2026-03-10T11:00", "2026-03-10T12:00", "2026-03-10T13:00", "2026-03-10T14:00"], afternoon.Bars);
        Assert.Equal([new(null, "/", "AM", "Desktop", 7), new("2026-03-10T14:00", "/", "AM", "Phone", 4)], Sorted(afternoon.Rows));
        Assert.Equal((10, 15), (afternoon.FromHour, afternoon.ToHour));

        // Two days from before hours were kept: days, not empty hours.
        var old = await Ask("from=2026-03-01&to=2026-03-02");
        Assert.Equal("day", old.Unit);
        Assert.Equal(["2026-03-01", "2026-03-02"], old.Bars);
        Assert.Equal([new("2026-03-01", "/", "AM", "Desktop", 5), new("2026-03-02", "/", "DE", "Phone", 3)], Sorted(old.Rows));

        // Longer than two days: a bar per day, with the hours of a day added up.
        var days = await Ask("from=2026-03-01&to=2026-03-11");
        Assert.Equal("day", days.Unit);
        Assert.Equal(11, days.Bars.Count);
        Assert.Contains(new("2026-03-10", "/", "AM", "Desktop", 9), days.Rows);
        Assert.Equal(23, days.Rows.Sum(row => row.Count));

        // Longer than 92 days: a bar per month.
        var months = await Ask("from=2025-11-01&to=2026-03-11");
        Assert.Equal("month", months.Unit);
        Assert.Equal(["2025-11", "2025-12", "2026-01", "2026-02", "2026-03"], months.Bars);
        Assert.Contains(new("2026-01", "/", "AM", "Desktop", 100), months.Rows);
        Assert.Contains(new("2026-03", "/", "AM", "Desktop", 14), months.Rows);

        // The busiest hours: all days added up for each hour of the day.
        var busiest = await Ask("from=2026-03-01&to=2026-03-11&busiest=true");
        Assert.Equal("hourOfDay", busiest.Unit);
        Assert.Equal(24, busiest.Bars.Count);
        Assert.Equal(
            [new(null, "/", "AM", "Desktop", 12), new(null, "/", "DE", "Phone", 3), new("00:00", "/", "FR", "Desktop", 1), new("09:00", "/", "AM", "Desktop", 2), new("09:00", "/resume", "US", "Desktop", 1), new("14:00", "/", "AM", "Phone", 4)],
            Sorted(busiest.Rows));

        // Downloads are apart, under the name of their file.
        Assert.Equal([new("2026-03-10T14:00", "pdf", "AM", "Desktop", 6)], (await Ask("from=2026-03-10&to=2026-03-10&downloads=true")).Rows);

        // The stretch of the same length before, for the comparison.
        var next = await Ask("from=2026-03-11&to=2026-03-11");
        Assert.Equal([new("2026-03-11T00:00", "/", "FR", "Desktop", 1)], next.Rows);
        Assert.Equal([new(null, "/", "AM", "Desktop", 9), new(null, "/", "AM", "Phone", 4), new(null, "/resume", "US", "Desktop", 1)], Sorted(next.Before));
    }

    [Fact]
    public async Task The_chart_stops_at_today_however_far_the_range_goes()
    {
        using var admin = await _fixture.CreateSignedInClientAsync();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var visits = (await admin.GetFromJsonAsync<VisitsResponse>($"/api/admin/visits?from={today.AddDays(-9):yyyy-MM-dd}&to={today.AddDays(30):yyyy-MM-dd}", Json, Ct))!;
        // Just after midnight the day may have changed in between.
        Assert.Contains(visits.Bars[^1], new[] { today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), today.AddDays(1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) });
        Assert.Equal(today.AddDays(30), visits.To);
    }

    [Fact]
    public async Task The_export_follows_the_filters_and_names_the_hour_and_the_country()
    {
        await SeedAsync();
        using var admin = await _fixture.CreateSignedInClientAsync();
        Task<string> Export(string filters) => admin.GetStringAsync(new Uri($"/api/admin/visits/export?from=2026-03-10&to=2026-03-10{filters}", UriKind.Relative), Ct);
        const string Titles = "Day,Hour (UTC),Page or download,Country,Device,Count\r\n";

        // Nothing ticked: everything in the range, page views and downloads together.
        Assert.Equal(
            Titles + "2026-03-10,,/,Armenia,Desktop,7\r\n2026-03-10,09:00,/,Armenia,Desktop,2\r\n2026-03-10,09:00,/resume,United States,Desktop,1\r\n"
            + "2026-03-10,14:00,/,Armenia,Phone,4\r\n2026-03-10,14:00,download:pdf,Armenia,Desktop,6\r\n",
            await Export(""));
        // A tick narrows it to what the page shows: page views, or downloads.
        Assert.Equal(Titles + "2026-03-10,,/,Armenia,Desktop,7\r\n2026-03-10,09:00,/,Armenia,Desktop,2\r\n2026-03-10,14:00,/,Armenia,Phone,4\r\n", await Export("&countries=AM"));
        Assert.Equal(Titles + "2026-03-10,09:00,/resume,United States,Desktop,1\r\n", await Export("&pages=/resume,/about&devices=Desktop"));
        Assert.Equal(Titles + "2026-03-10,14:00,download:pdf,Armenia,Desktop,6\r\n", await Export("&downloads=true&countries=AM"));
        Assert.Equal(Titles, await Export("&downloads=true&files=designed"));
        Assert.Equal(Titles + "2026-03-10,14:00,/,Armenia,Phone,4\r\n", await Export("&fromHour=10&toHour=15&devices=Phone"));

        // Spreadsheets need the mark to read names with accents.
        var file = await admin.GetAsync(new Uri("/api/admin/visits/export?from=2026-03-10&to=2026-03-10", UriKind.Relative), Ct);
        Assert.Equal([0xEF, 0xBB, 0xBF], (await file.Content.ReadAsByteArrayAsync(Ct))[..3]);
        Assert.Equal("arkos-visits-2026-03-10-to-2026-03-10.csv", file.Content.Headers.ContentDisposition?.FileNameStar);
    }

    [Fact]
    public async Task The_database_update_keeps_every_older_count_and_can_be_undone()
    {
        var counts = await _fixture.WithDatabaseAsync(async db =>
        {
            var migrator = db.GetInfrastructure().GetRequiredService<IMigrator>();
            // The database as it was before hours were counted, with rows in it.
            await migrator.MigrateAsync("RemoveHomeSettings", Ct);
            await db.Database.ExecuteSqlAsync($"""INSERT INTO "VisitCounts" ("Day", "What", "Country", "Device", "Count") VALUES ('2026-12-18', '/', 'AM', 'Desktop', 5), ('2026-12-19', 'download:pdf', 'ZZ', 'Phone', 2)""", Ct);
            await migrator.MigrateAsync(null, Ct);
            return await db.VisitCounts.AsNoTracking().OrderBy(count => count.Day).ToListAsync(Ct);
        });
        Assert.Equal(
            [(new DateOnly(2026, 12, 18), VisitCount.NoHour, "/", "AM", Device.Desktop, 5), (new DateOnly(2026, 12, 19), VisitCount.NoHour, "download:pdf", "ZZ", Device.Phone, 2)],
            counts.Select(count => (count.Day, count.Hour, count.What, count.Country, count.Device, count.Count)));

        // New visits count beside them, by the hour.
        await VisitAsync("/", Chrome);
        await _fixture.WithDatabaseAsync(async db =>
        {
            db.AddRange(Count("2026-12-18", 9, "/", "AM", Device.Desktop, 3), Count("2026-12-18", 17, "/", "AM", Device.Desktop, 4));
            return await db.SaveChangesAsync(Ct);
        });

        // The way back: the hours of a day are added up, and no count is lost.
        var back = await _fixture.WithDatabaseAsync(async db =>
        {
            await db.GetInfrastructure().GetRequiredService<IMigrator>().MigrateAsync("RemoveHomeSettings", Ct);
            return await db.Database.SqlQuery<int>($"""SELECT "Count" AS "Value" FROM "VisitCounts" WHERE "Day" = '2026-12-18' AND "What" = '/' AND "Country" = 'AM' AND "Device" = 'Desktop'""").ToListAsync(Ct);
        });
        Assert.Equal([12], back);
    }

    [Fact]
    public async Task The_country_file_is_downloaded_once_and_the_key_is_not_passed_on()
    {
        await WaitForFileAsync();
        Assert.Equal(["HEAD download.maxmind.com key", "HEAD storage.example no key", "GET download.maxmind.com key", "GET storage.example no key"], _maxMind.Asked);

        // A restart uses the saved file, and sees that there is nothing newer.
        _maxMind.Asked.Clear();
        await using var again = _fixture.Api.WithWebHostBuilder(_ => { });
        await WaitForFileAsync(again.Services);
        for (var i = 0; i < 100 && again.Services.GetRequiredService<CountryFileUpdater>().CheckedAt is null; i++)
        {
            await Task.Delay(50, Ct);
        }

        Assert.DoesNotContain(_maxMind.Asked, request => request.StartsWith("GET", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_refused_key_is_reported_and_the_site_keeps_working()
    {
        await using var fixture = new ApiFixture(server, new Refuses(), new Dictionary<string, string> { ["Countries:MaxMindAccount"] = "1", ["Countries:MaxMindKey"] = "wrong", ["Countries:Container"] = $"countries-{Guid.NewGuid():N}" });
        await fixture.InitializeAsync();
        var updater = fixture.Api.Services.GetRequiredService<CountryFileUpdater>();
        for (var i = 0; i < 100 && updater.CheckedAt is null; i++)
        {
            await Task.Delay(50, Ct);
        }

        Assert.Equal(CountryFileProblem.KeyRefused, updater.Problem);
    }

    [Theory]
    [InlineData(Chrome, false, Device.Desktop)]
    [InlineData(Phone, true, Device.Phone)]
    [InlineData("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148 Safari/604.1", true, Device.Phone)]
    [InlineData("Mozilla/5.0 (Linux; Android 16; SM-X910) Chrome/140.0 Safari/537.36", true, Device.Tablet)]
    [InlineData("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/19.0 Safari/605.1.15", true, Device.Tablet)]
    [InlineData("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/19.0 Safari/605.1.15", false, Device.Desktop)]
    [InlineData("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36", true, Device.Desktop)]
    public void Devices_are_told_apart(string browser, bool touchScreen, Device expected) => Assert.Equal(expected, VisitRecorder.DeviceFor(browser, touchScreen));

    private static VisitCount Count(string day, short hour, string what, string country, Device device, int count) =>
        new() { Day = DateOnly.Parse(day, CultureInfo.InvariantCulture), Hour = hour, What = what, Country = country, Device = device, Count = count };

    /// <summary>Days from before hours were counted, the day they began, and the days after.</summary>
    private Task<int> SeedAsync() => _fixture.WithDatabaseAsync(async db =>
    {
        const short None = VisitCount.NoHour;
        db.AddRange(
            Count("2026-01-15", None, "/", "AM", Device.Desktop, 100), Count("2026-03-01", None, "/", "AM", Device.Desktop, 5), Count("2026-03-02", None, "/", "DE", Device.Phone, 3),
            Count("2026-03-10", None, "/", "AM", Device.Desktop, 7), Count("2026-03-10", 9, "/", "AM", Device.Desktop, 2), Count("2026-03-10", 9, "/resume", "US", Device.Desktop, 1),
            Count("2026-03-10", 14, "/", "AM", Device.Phone, 4), Count("2026-03-10", 14, "download:pdf", "AM", Device.Desktop, 6), Count("2026-03-11", 0, "/", "FR", Device.Desktop, 1));
        return await db.SaveChangesAsync(Ct);
    });

    private static List<VisitRow> Sorted(IEnumerable<VisitRow> rows) =>
        [.. rows.OrderBy(row => row.At, StringComparer.Ordinal).ThenBy(row => row.What, StringComparer.Ordinal).ThenBy(row => row.Country, StringComparer.Ordinal).ThenBy(row => row.Device, StringComparer.Ordinal)];

    private sealed class StoppedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private async Task VisitAsync(string? page, string browser)
    {
        using var visitor = _fixture.CreateClient(asWebsite: false);
        visitor.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", browser);
        visitor.DefaultRequestHeaders.Add("X-Forwarded-For", British);
        Assert.Equal(HttpStatusCode.NoContent, (await visitor.PostAsJsonAsync("/api/visits", new VisitRequest(page, false), Ct)).StatusCode);
    }

    private Task WaitForFileAsync() => WaitForFileAsync(_fixture.Api.Services);

    private static async Task WaitForFileAsync(IServiceProvider services)
    {
        var countries = services.GetRequiredService<Countries>();
        for (var i = 0; i < 200 && countries.FileDate is null; i++)
        {
            await Task.Delay(50, Ct);
        }

        Assert.NotNull(countries.FileDate);
    }

    private sealed class Refuses : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized));
    }

    /// <summary>Sends the download on to another company's storage, as the real one does.</summary>
    private sealed class MaxMind : HttpMessageHandler
    {
        public List<string> Asked { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var host = request.RequestUri!.Host;
            Asked.Add($"{request.Method} {host} {(request.Headers.Authorization is null ? "no key" : "key")}");
            if (host == "download.maxmind.com")
            {
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Found) { Headers = { Location = new Uri("https://storage.example/file.tar.gz?signed=1") } });
            }

            var response = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(Archive()) };
            response.Content.Headers.LastModified = new DateTimeOffset(2026, 12, 15, 0, 0, 0, TimeSpan.Zero);
            return Task.FromResult(response);
        }

        private static byte[] Archive()
        {
            using var file = typeof(VisitTests).Assembly.GetManifestResourceStream("country-test.mmdb")!;
            using var output = new MemoryStream();
            using (var zip = new GZipStream(output, CompressionLevel.Fastest, leaveOpen: true))
            using (var tar = new TarWriter(zip))
            {
                tar.WriteEntry(new PaxTarEntry(TarEntryType.RegularFile, "GeoLite2-Country_20261215/LICENSE.txt") { DataStream = new MemoryStream("terms"u8.ToArray()) });
                tar.WriteEntry(new PaxTarEntry(TarEntryType.RegularFile, "GeoLite2-Country_20261215/GeoLite2-Country.mmdb") { DataStream = file });
            }

            return output.ToArray();
        }
    }
}
