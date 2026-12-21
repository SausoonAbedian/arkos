using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Arkos.Api.Performance;

namespace Arkos.IntegrationTests;

/// <summary>Admin's Performance page: what Azure measured, minute by minute, and never a zero where nothing was measured.</summary>
public sealed class PerformanceTests(DatabaseServer server)
{
    private const string Web = "/web";
    private const string Api = "/api";
    private const string Database = "/database";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly Dictionary<string, string> Measured = new()
    {
        ["Performance:AzureAddress"] = "http://azure.test/", ["Performance:Website"] = Web, ["Performance:Api"] = Api, ["Performance:Database"] = Database,
    };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The last whole hour that is over, so that nothing here depends on the minute the test runs in.</summary>
    private static DateTimeOffset LastHour
    {
        get
        {
            var now = DateTimeOffset.UtcNow;
            return new DateTimeOffset(now.Year, now.Month, now.Day, now.Hour, 0, 0, TimeSpan.Zero).AddHours(-1);
        }
    }

    [Fact]
    public async Task A_copy_that_Azure_doesnt_measure_says_so_and_only_the_admin_gets_an_answer()
    {
        await using var fixture = await StartAsync(new FakeAzure(), measured: false);
        using var visitor = fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.GetAsync(new Uri("/api/admin/performance", UriKind.Relative), Ct)).StatusCode);

        using var client = await fixture.CreateSignedInClientAsync();
        var chart = await ChartAsync(client, null, null);
        Assert.False(chart.Available);
        Assert.Empty(chart.Points);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(Path("/minutes", LastHour.AddHours(-1), LastHour), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(Path("/export", LastHour.AddHours(-1), LastHour), Ct)).StatusCode);
    }

    [Fact]
    public async Task A_short_range_has_every_minute_and_a_minute_that_wasnt_measured_is_missing_not_zero()
    {
        var azure = new FakeAzure();
        var (from, to) = (LastHour.AddHours(-6), LastHour);
        var busy = Site(azure, from, to);
        await using var fixture = await StartAsync(azure);
        using var client = await fixture.CreateSignedInClientAsync();

        var chart = await ChartAsync(client, from, to);

        Assert.True(chart.Available);
        Assert.Null(chart.Problem);
        Assert.Equal((from, to, 1, 360), (chart.From, chart.To, chart.Minutes, chart.Points.Count));
        Assert.Equal(busy, chart.Busiest);
        var point = chart.Points[200];
        Assert.Equal(busy, point.At);
        // 245 of the 250 million billionths of a processor it may use, and 0.2 of its 0.5 GB.
        Assert.Equal(new AppNumbers(412, null, 11, 2356, 98, 40), point.Website);
        Assert.Equal(new AppNumbers(298, null, 8, 1512, 66, 38), point.Api);
        Assert.Equal(new DatabaseNumbers(40.3, 51.4, 287.5), point.Database);

        // A quiet minute is a zero, and has no answer time because nothing was answered.
        Assert.Equal(new AppNumbers(0, null, 0, null, 2, 40), chart.Points[11].Website);
        Assert.Equal(new AppNumbers(3, null, 0, 41, 2, 40), chart.Points[10].Website);
        // Azure writes 0 requests for these five minutes too, but it didn't measure the website in them.
        Assert.All(chart.Points.Skip(100).Take(5), gap => Assert.Null(gap.Website));
        Assert.All(chart.Points.Skip(100).Take(5), gap => Assert.NotNull(gap.Api));
        Assert.NotNull(chart.Points[105].Website);

        // A stand-in for Azure never sees the site's proof of who it is.
        Assert.All(azure.Asked, question => Assert.Null(question.Proof));

        // Without a range it is the last six hours, and a range can't reach behind what Azure keeps or past now.
        var usual = await ChartAsync(client, null, null);
        Assert.Equal(TimeSpan.FromHours(6), usual.To - usual.From);
        var wide = await ChartAsync(client, DateTimeOffset.UtcNow.AddDays(-400), DateTimeOffset.UtcNow.AddDays(3));
        Assert.Equal(wide.Oldest, wide.From, TimeSpan.FromHours(6));
        Assert.Equal(wide.Now, wide.To);
        Assert.Equal(TimeSpan.FromDays(93) - TimeSpan.FromHours(1), wide.Now - wide.Oldest);
        Assert.Equal(360, wide.Minutes);
    }

    [Fact]
    public async Task A_long_range_shows_the_highest_minute_of_each_hour_and_is_read_in_parts_that_Azure_answers()
    {
        var azure = new FakeAzure();
        var to = LastHour;
        var from = to.AddDays(-31);
        // Two minutes of one hour: its point is the higher of them, not their sum and not Azure's own highest sample.
        var early = from.AddDays(3).AddMinutes(17);
        foreach (var (minute, requests, cores, credits) in new[] { (early, 50d, 100e6, 300d), (early.AddMinutes(1), 70d, 50e6, 120d), (to.AddMinutes(-115), 500d, 200e6, 250d) })
        {
            azure.Set(Web, "Requests", minute, requests, "2xx");
            azure.Set(Web, "ResponseTime", minute, requests * 2);
            azure.Set(Web, "UsageNanoCores", minute, cores);
            azure.Set(Web, "WorkingSetBytes", minute, 0.25 * 1024 * 1024 * 1024);
            azure.Set(Database, "cpu_percent", minute, 12);
            azure.Set(Database, "memory_percent", minute, 50);
            azure.Set(Database, "cpu_credits_remaining", minute, credits);
        }

        azure.Set(Web, "Requests", early, 9, "5xx");
        await using var fixture = await StartAsync(azure);
        using var client = await fixture.CreateSignedInClientAsync();

        var chart = await ChartAsync(client, from, to);

        Assert.Equal((60, 31 * 24), (chart.Minutes, chart.Points.Count));
        var hour = chart.Points[3 * 24];
        Assert.Equal(new AppNumbers(70, null, 9, 140, 40, 50), hour.Website);
        Assert.Equal(early.AddMinutes(1), hour.Busiest);
        // Of the saved-up processor time the lowest matters.
        Assert.Equal(new DatabaseNumbers(12, 50, 120), hour.Database);
        Assert.Equal(to.AddMinutes(-115), chart.Busiest);
        // The API was never measured, and the website only in two hours.
        Assert.All(chart.Points, point => Assert.Null(point.Api));
        Assert.Equal(2, chart.Points.Count(point => point.Website is not null));

        // Requests and answer times come minute by minute, processor and memory in hours; nothing asks for more than 30 days.
        Assert.All(azure.Asked, question => Assert.True(question.To - question.From <= TimeSpan.FromDays(30)));
        Assert.All(azure.Asked.Where(question => question.Names.Contains("Requests", StringComparison.Ordinal)), question => Assert.Equal(1, question.Minutes));
        Assert.All(azure.Asked.Where(question => question.Names.Contains("UsageNanoCores", StringComparison.Ordinal) || question.Resource == Database), question => Assert.Equal(60, question.Minutes));
        Assert.Equal(2, azure.Asked.Count(question => question.Resource == Web && question.Names == "Requests,ResponseTime"));
        Assert.Equal(2, azure.Asked.Count(question => question.Resource == Web && question.Filter == "statusCodeCategory eq '5xx'"));
    }

    [Fact]
    public async Task One_minute_in_full_has_the_answers_by_status_code_and_the_file_has_a_row_for_every_minute()
    {
        var azure = new FakeAzure();
        var (from, to) = (LastHour.AddHours(-6), LastHour);
        var busy = Site(azure, from, to);
        await using var fixture = await StartAsync(azure);
        using var client = await fixture.CreateSignedInClientAsync();

        var around = (await client.GetFromJsonAsync<PerformanceMinutes>(Path("/minutes", busy.AddMinutes(-30), busy.AddMinutes(31)), Json, Ct))!;

        Assert.Null(around.Problem);
        Assert.Equal(61, around.Minutes.Count);
        var minute = around.Minutes[30];
        Assert.Equal(busy, minute.At);
        Assert.Equal(new AppNumbers(412, 21, 11, 2356, 98, 40), minute.Website);
        Assert.Equal(new AppNumbers(298, 0, 8, 1512, 66, 38), minute.Api);
        Assert.Equal(new DatabaseNumbers(40.3, 51.4, 287.5), minute.Database);
        Assert.Equal(new AppNumbers(0, 0, 0, null, 2, 40), around.Minutes[0].Website);
        // More than three hours at once isn't answered in full.
        Assert.Equal(180, (await client.GetFromJsonAsync<PerformanceMinutes>(Path("/minutes", from, to), Json, Ct))!.Minutes.Count);

        using var answer = await client.GetAsync(new Uri($"{Path("/export", from, to)}&zone=Asia/Yerevan", UriKind.Relative), Ct);
        answer.EnsureSuccessStatusCode();
        string Local(DateTimeOffset time, string format) => time.ToOffset(TimeSpan.FromHours(4)).ToString(format, System.Globalization.CultureInfo.InvariantCulture);
        Assert.Equal($"arkos-performance-{Local(from, "yyyy-MM-dd-HHmm")}-to-{Local(to, "yyyy-MM-dd-HHmm")}.csv", answer.Content.Headers.ContentDisposition!.FileNameStar);
        var rows = (await answer.Content.ReadAsStringAsync(Ct)).TrimEnd().Split("\r\n");
        Assert.Equal(361, rows.Length);
        Assert.Equal(
            "Time,UTC offset,Website requests,Website not found,Website failed,Website answer time (ms),Website processor (%),Website memory (%),"
            + "API requests,API not found,API failed,API answer time (ms),API processor (%),API memory (%),Database processor (%),Database memory (%),Database processor credits",
            rows[0].TrimStart('\uFEFF'));
        Assert.Equal($"{Local(busy, "yyyy-MM-dd HH:mm")},+04:00,412,21,11,2356,98,40,298,0,8,1512,66,38,40.3,51.4,287.5", rows[201]);
        // The website wasn't measured in this minute: its cells are empty, the others are filled.
        Assert.Equal($"{Local(from.AddMinutes(100), "yyyy-MM-dd HH:mm")},+04:00,,,,,,,0,0,0,,1,38,6,47,300", rows[101]);

        // A longer file is read from Azure a week at a time, because every status code by itself is five times as much.
        azure.Asked.Clear();
        using var long9 = await client.GetAsync(Path("/export", to.AddDays(-9), to), Ct);
        Assert.Equal((9 * 1440) + 1, (await long9.Content.ReadAsStringAsync(Ct)).TrimEnd().Split("\r\n").Length);
        Assert.All(azure.Asked, question => Assert.True(question.To - question.From <= TimeSpan.FromDays(7)));
    }

    [Fact]
    public async Task When_Azure_refuses_the_page_hears_why_and_only_Azure_itself_sees_the_sites_proof()
    {
        var azure = new FakeAzure();
        var (from, to) = (LastHour.AddHours(-6), LastHour);
        Site(azure, from, to);
        // Azure's own address, which the stand-in answers here, and resources named the way Azure names them.
        var real = new Dictionary<string, string> { ["Performance:Website"] = "/subscriptions/1/web", ["Performance:Api"] = "/subscriptions/1/api", ["Performance:Database"] = "/subscriptions/1/database" };
        await using var fixture = await StartAsync(azure, settings: real);
        using var client = await fixture.CreateSignedInClientAsync();

        Assert.Null((await ChartAsync(client, from, to)).Problem);
        Assert.NotEmpty(azure.Asked);
        Assert.All(azure.Asked, question => Assert.Equal(("management.azure.com", $"Bearer {TestIdentity.Proof}"), (question.Host, question.Proof)));

        azure.Refuses = HttpStatusCode.TooManyRequests;
        var chart = await ChartAsync(client, from, to);
        Assert.True(chart.Available);
        Assert.Equal("too many requests", chart.Problem);
        Assert.Empty(chart.Points);
        Assert.Equal("too many requests", (await client.GetFromJsonAsync<PerformanceMinutes>(Path("/minutes", from, from.AddHours(1)), Json, Ct))!.Problem);
        Assert.Equal(HttpStatusCode.BadGateway, (await client.GetAsync(Path("/export", from, to), Ct)).StatusCode);

        azure.Refuses = HttpStatusCode.Forbidden;
        Assert.Equal("this site may not read the numbers", (await ChartAsync(client, from, to)).Problem);
    }

    /// <summary>
    /// A quiet site with one busy minute, 200 minutes into the range, and five minutes from the 100th in which the website wasn't
    /// measured. Returns the busy minute.
    /// </summary>
    private static DateTimeOffset Site(FakeAzure azure, DateTimeOffset from, DateTimeOffset to)
    {
        const double Gigabyte = 1024d * 1024 * 1024;
        var busy = from.AddMinutes(200);
        azure.Every(Web, "UsageNanoCores", from, from.AddMinutes(100), 5e6);
        azure.Every(Web, "UsageNanoCores", from.AddMinutes(105), to, 5e6);
        azure.Every(Web, "WorkingSetBytes", from, from.AddMinutes(100), 0.2 * Gigabyte);
        azure.Every(Web, "WorkingSetBytes", from.AddMinutes(105), to, 0.2 * Gigabyte);
        azure.Every(Api, "UsageNanoCores", from, to, 2.5e6);
        azure.Every(Api, "WorkingSetBytes", from, to, 0.19 * Gigabyte);
        azure.Every(Database, "cpu_percent", from, to, 6);
        azure.Every(Database, "memory_percent", from, to, 47);
        azure.Every(Database, "cpu_credits_remaining", from, to, 300);

        foreach (var (name, value, part) in new[] { ("Requests", 380d, "2xx"), ("Requests", 21d, "4xx"), ("Requests", 11d, "5xx"), ("ResponseTime", 2356.4, ""), ("UsageNanoCores", 245e6, ""), ("WorkingSetBytes", 0.2 * Gigabyte, "") })
        {
            azure.Set(Web, name, busy, value, part);
        }

        foreach (var (name, value, part) in new[] { ("Requests", 290d, "2xx"), ("Requests", 8d, "5xx"), ("ResponseTime", 1512d, ""), ("UsageNanoCores", 165e6, "") })
        {
            azure.Set(Api, name, busy, value, part);
        }

        azure.Set(Database, "cpu_percent", busy, 40.26);
        azure.Set(Database, "memory_percent", busy, 51.44);
        azure.Set(Database, "cpu_credits_remaining", busy, 287.5);
        azure.Set(Web, "Requests", from.AddMinutes(10), 3, "2xx");
        azure.Set(Web, "ResponseTime", from.AddMinutes(10), 41);
        return busy;
    }

    private async Task<ApiFixture> StartAsync(FakeAzure azure, bool measured = true, Dictionary<string, string>? settings = null)
    {
        var fixture = new ApiFixture(server, azure, measured ? settings ?? Measured : null);
        await fixture.InitializeAsync();
        return fixture;
    }

    private static Uri Path(string what, DateTimeOffset from, DateTimeOffset to) =>
        new($"/api/admin/performance{what}?from={Uri.EscapeDataString(from.ToString("O"))}&to={Uri.EscapeDataString(to.ToString("O"))}", UriKind.Relative);

    private static async Task<PerformanceChart> ChartAsync(HttpClient client, DateTimeOffset? from, DateTimeOffset? to) =>
        (await client.GetFromJsonAsync<PerformanceChart>(from is null ? new Uri("/api/admin/performance", UriKind.Relative) : Path("", from.Value, to!.Value), Json, Ct))!;
}
