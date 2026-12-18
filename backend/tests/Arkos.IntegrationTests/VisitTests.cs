using System.Formats.Tar;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Visits;
using Microsoft.EntityFrameworkCore;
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
        Assert.Equal([("/resume", "GB", Device.Desktop, 2), ("/resume", "GB", Device.Phone, 1)], counts.Select(count => (count.What, count.Country, count.Device, count.Count)));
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

    [Theory]
    [InlineData("/admin", Chrome)]
    [InlineData("/resume?name=someone", Chrome)]
    [InlineData("/made-up", Chrome)]
    [InlineData(null, Chrome)]
    [InlineData("/", "Googlebot/2.1 (+http://www.google.com/bot.html)")]
    [InlineData("/", "curl/8.0")]
    public async Task Made_up_pages_and_machines_are_not_counted(string? page, string browser)
    {
        await VisitAsync(page, browser);
        Assert.Equal(0, await _fixture.WithDatabaseAsync(db => db.VisitCounts.CountAsync(Ct)));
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
    public async Task Admin_sees_totals_for_a_range_and_can_export_them()
    {
        await _fixture.WithDatabaseAsync(async db =>
        {
            db.AddRange(
                Count("2026-03-01", "/", "AM", Device.Desktop, 5), Count("2026-03-02", "/", "AM", Device.Phone, 3), Count("2026-03-02", "/resume", "US", Device.Desktop, 2),
                Count("2026-03-02", "download:pdf", "AM", Device.Desktop, 4), Count("2026-04-01", "/", "AM", Device.Desktop, 100));
            return await db.SaveChangesAsync(Ct);
        });
        using var admin = await _fixture.CreateSignedInClientAsync();
        var visits = (await admin.GetFromJsonAsync<VisitsResponse>("/api/admin/visits?from=2026-03-01&to=2026-03-03", Json, Ct))!;
        Assert.Equal([5, 5, 0], visits.Days.Select(day => day.Count));
        Assert.Equal([new("/", 8), new("/resume", 2)], visits.Pages);
        Assert.Equal([new("AM", 8), new("US", 2)], visits.Countries);
        Assert.Equal([new("Desktop", 7), new("Phone", 3)], visits.Devices);
        Assert.Equal([new("pdf", 4)], visits.Downloads);

        var csv = await admin.GetStringAsync(new Uri("/api/admin/visits/export?from=2026-03-01&to=2026-03-01", UriKind.Relative), Ct);
        Assert.Equal("Day,Page or download,Country,Device,Count\r\n2026-03-01,/,AM,Desktop,5\r\n", csv);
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

    private static VisitCount Count(string day, string what, string country, Device device, int count) =>
        new() { Day = DateOnly.Parse(day, System.Globalization.CultureInfo.InvariantCulture), What = what, Country = country, Device = device, Count = count };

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
