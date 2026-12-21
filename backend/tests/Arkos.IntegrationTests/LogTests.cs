using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Admin;
using Arkos.Api.Content;
using Arkos.Api.Logs;
using Arkos.Api.Trackers;
using Arkos.Api.Visits;
using Microsoft.Extensions.DependencyInjection;

namespace Arkos.IntegrationTests;

/// <summary>The long-term log: every event of its list leaves one line, also after the database was away.</summary>
public sealed class LogTests(DatabaseServer server)
{
    private const string Started = "Important|Server|New version started|1.0.0, the first one in this log";
    private const string Created = "Important|Sign-in|Account command on the server|account created";
    private const string SignedIn = "Important|Sign-in|Signed in|";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };
    private static readonly Uri SignOut = new("/api/admin/sign-out", UriKind.Relative);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Each_start_each_command_on_the_server_and_signing_in_and_out_leave_one_line()
    {
        await using var fixture = await StartAsync();
        using var client = await fixture.CreateSignedInClientAsync();
        (await client.PostAsync(SignOut, null, Ct)).EnsureSuccessStatusCode();
        var (exitCode, output) = await fixture.RunCommandAsync(["reset-password"], [], ["another long password 1", "another long password 1"]);
        Assert.True(exitCode == 0, output);
        (exitCode, output) = await fixture.RunCommandAsync(["reset-authenticator"], [], []);
        Assert.True(exitCode == 0, output);
        (exitCode, _) = await fixture.RunCommandAsync(["reset-authenticator"], [], [], wrongCodes: true);
        Assert.Equal(1, exitCode);

        await fixture.LogAsync();
        await fixture.RestartAsync();
        await fixture.LogAsync();
        await fixture.RestartAsync(version: "1.1.0");

        Assert.Equal(
            [
                Started,
                Created,
                SignedIn,
                "Important|Sign-in|Signed out|",
                "Important|Sign-in|Account command on the server|password reset",
                "Important|Sign-in|Account command on the server|authenticator reset",
                "Important|Sign-in|Account command on the server|authenticator removed, the new one wasn't confirmed",
                "Info|Server|Restarted with the same version|1.0.0",
                "Important|Server|New version started|1.1.0, before it 1.0.0",
            ],
            await LinesAsync(fixture));
    }

    [Fact]
    public async Task A_failed_sign_in_leaves_its_reason_and_never_what_was_typed()
    {
        await using var fixture = await StartAsync();
        using var client = fixture.CreateClient();
        await PasswordAsync(client, email: "someone@example.test");
        await PasswordAsync(client, email: "");
        await CodeAsync(client, "123456");
        await PasswordAsync(client);
        await CodeAsync(client, "12");
        await CodeAsync(client, "000000");

        var log = await fixture.LogAsync();
        Assert.Equal(
            [
                Started,
                Created,
                "Warning|Sign-in|Sign-in failed|wrong email address",
                "Warning|Sign-in|Sign-in failed|nothing usable was sent",
                "Warning|Sign-in|Sign-in failed|a code without the password before it",
                "Warning|Sign-in|Sign-in failed|not a 6-digit code",
                "Warning|Sign-in|Right password, wrong code|someone may know the password",
            ],
            log.Select(Line));
        Assert.DoesNotContain(log, entry => new[] { "someone@example.test", "123456", "000000", ApiFixture.Password }.Any(typed => Line(entry).Contains(typed, StringComparison.Ordinal)));
    }

    [Fact]
    public async Task Five_wrong_passwords_leave_five_lines_and_one_about_the_lock()
    {
        await using var fixture = await StartAsync();
        using var client = fixture.CreateClient();
        for (var i = 0; i < 5; i++)
        {
            await PasswordAsync(client, "wrong password here");
        }

        await PasswordAsync(client);

        Assert.Equal(
            [
                Started,
                Created,
                .. Enumerable.Repeat("Warning|Sign-in|Sign-in failed|wrong password", 5),
                "Warning|Sign-in|Account locked|15 minutes, after 5 wrong tries",
                "Warning|Sign-in|Sign-in failed|the account is locked",
            ],
            await LinesAsync(fixture));
    }

    [Fact]
    public async Task Only_ten_failed_sign_ins_an_hour_get_a_line_and_the_rest_are_counted_in_one()
    {
        var clock = new MovableClock();
        await using var fixture = await StartAsync(clock: clock);
        for (var i = 0; i < 14; i++)
        {
            await fixture.LogKeeper.SignInFailedAsync(LogWords.SignInFailed, "wrong password", Ct);
        }

        Assert.Equal([Started, Created, .. Enumerable.Repeat("Warning|Sign-in|Sign-in failed|wrong password", 10)], await LinesAsync(fixture));

        clock.Ahead = TimeSpan.FromMinutes(61);
        var log = await fixture.LogAsync();
        Assert.Equal(13, log.Count);
        Assert.Matches(@"^Warning\|Sign-in\|More failed sign-ins\|4 more since \d\d:\d\d:\d\d UTC, not listed one by one$", Line(log[^1]));

        // The next hour counts from the start again, and a stop of the server doesn't lose its count.
        for (var i = 0; i < 12; i++)
        {
            await fixture.LogKeeper.SignInFailedAsync(LogWords.WrongCode, "someone may know the password", Ct);
        }

        await fixture.RestartAsync();
        var lines = await LinesAsync(fixture);
        Assert.Equal(10, lines.Count(line => line == "Warning|Sign-in|Right password, wrong code|someone may know the password"));
        Assert.Single(lines, line => line.StartsWith("Warning|Sign-in|More failed sign-ins|2 more since ", StringComparison.Ordinal));
        Assert.Equal(2, lines.Count(line => line.Contains(LogWords.MoreFailedSignIns, StringComparison.Ordinal)));
    }

    [Fact]
    public async Task Publishing_and_each_saved_setting_leave_a_line_but_saving_the_same_again_does_not()
    {
        using var internet = new FakeInternet();
        await using var fixture = await StartAsync(internet);
        using var admin = await fixture.CreateSignedInClientAsync();

        var page = new ContentBody { Header = new Dictionary<string, HeaderText> { ["en"] = new() { Title = "Ani" } } };
        await SentAsync(admin.PutAsJsonAsync("/api/admin/content/resume", new SaveDraftRequest(page, 0), Ct));
        await SentAsync(admin.PostAsJsonAsync("/api/admin/content/resume/publish", new PublishRequest(1), Ct));
        for (var i = 0; i < 2; i++)
        {
            await SentAsync(admin.PutAsJsonAsync("/api/admin/contact", new ContactResponse("ani@example.test", null, null), Ct));
            await SentAsync(admin.PutAsJsonAsync("/api/admin/text", new Dictionary<string, string?> { ["hero.title"] = "Hello" }, Ct));
            await SentAsync(admin.PutAsJsonAsync("/api/admin/trackers", new SaveTrackersRequest("ani", "ani", 60), Ct));
            await IdleAsync(admin);
            await SentAsync(admin.PutAsJsonAsync("/api/admin/projects", new SaveProjectsRequest([2, 1]), Ct));
            await IdleAsync(admin);
        }

        await SentAsync(admin.PutAsJsonAsync("/api/admin/trackers/leetcode-session", new SessionRequest(FakeInternet.Session), Ct));
        await IdleAsync(admin);
        // GitHub is no longer followed: what was collected about it goes.
        await SentAsync(admin.PutAsJsonAsync("/api/admin/trackers", new SaveTrackersRequest(null, "ani", 60), Ct));
        for (var i = 0; i < 2; i++)
        {
            await SentAsync(admin.DeleteAsync(new Uri("/api/admin/trackers/leetcode-session", UriKind.Relative), Ct));
        }

        // Two lines of one save have the same time, so their order isn't fixed.
        Assert.Equal(
            new[]
            {
                Started,
                Created,
                SignedIn,
                "Important|Content|Content published|Resume, version 1",
                "Important|Content|Settings saved|Contact changed",
                "Important|Content|Settings saved|Homepage changed",
                "Important|Content|Settings saved|Trackers changed",
                "Important|Content|Settings saved|Projects changed",
                "Important|Content|Settings saved|LeetCode session saved",
                "Important|Content|Settings saved|Trackers changed",
                "Important|Trackers|Collected data removed|GitHub, the username changed",
                "Important|Content|Settings saved|LeetCode session removed",
            }.Order(StringComparer.Ordinal),
            (await LinesAsync(fixture)).Order(StringComparer.Ordinal));
        // The session opens the whole LeetCode account, so the log only says that it was saved.
        Assert.DoesNotContain(await LinesAsync(fixture), line => line.Contains(FakeInternet.Session, StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_failing_update_leaves_one_line_another_when_its_reason_changes_and_one_when_it_works_again()
    {
        using var internet = new FakeInternet();
        await using var fixture = await StartAsync(internet);
        using var admin = await fixture.CreateSignedInClientAsync();
        await SentAsync(admin.PutAsJsonAsync("/api/admin/trackers", new SaveTrackersRequest(null, "ani", 60), Ct));
        await IdleAsync(admin);

        internet.Broken = () => new(HttpStatusCode.TooManyRequests);
        await RefreshAsync(admin);
        await RefreshAsync(admin);
        internet.Broken = () => new(HttpStatusCode.Forbidden) { Content = new StringContent("<title>Just a moment...</title>", Encoding.UTF8, "text/html") };
        await RefreshAsync(admin);
        internet.Broken = null;
        await RefreshAsync(admin);
        await RefreshAsync(admin);

        Assert.Equal(
            [
                "Warning|Trackers|Update failed|LeetCode, too many requests",
                "Warning|Trackers|Update failed|LeetCode, stopped by the check for robots",
                "Info|Trackers|Update works again|LeetCode, after less than a minute",
            ],
            (await LinesAsync(fixture)).Where(line => line.Contains("|Trackers|", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task A_country_file_that_cannot_be_updated_leaves_one_line_also_after_a_restart()
    {
        const string line = "Warning|Visits|Update failed|Country file, MaxMind refuses the account number and license key";
        using var refuses = new Refuses();
        await using var fixture = await StartAsync(refuses, settings: new()
        {
            ["Countries:MaxMindAccount"] = "1", ["Countries:MaxMindKey"] = "wrong", ["Countries:Container"] = $"countries-{Guid.NewGuid():N}",
        });
        await UntilAsync(fixture, log => log.Any(entry => Line(entry) == line));

        await fixture.RestartAsync();
        for (var i = 0; i < 100 && fixture.Api.Services.GetRequiredService<CountryFileUpdater>().CheckedAt is null; i++)
        {
            await Task.Delay(50, Ct);
        }

        // Time for a second line, if one were coming.
        await Task.Delay(1000, Ct);
        Assert.Single(await LinesAsync(fixture), line);
    }

    [Fact]
    public async Task What_happens_while_the_database_is_away_is_written_once_it_is_back_also_across_a_restart()
    {
        await using var fixture = await StartAsync();
        await fixture.LogAsync();

        await fixture.SetDatabaseReachableAsync(false);
        var held = LogEntry.Create(DateTimeOffset.UtcNow, EntryLevel.Warning, LogWords.Visits, LogWords.UpdateFailed, "Country file, the file couldn't be downloaded");
        await fixture.LogKeeper.WriteAsync(held, Ct);
        await fixture.LogKeeper.LookAsync(Ct);
        // The server is restarted while its database is still away. What waited is in the file.
        await fixture.RestartAsync(wait: false);
        await Task.Delay(500, Ct);
        await fixture.SetDatabaseReachableAsync(true);
        await fixture.WaitUntilReadyAsync();

        var log = await UntilAsync(fixture, entries => entries.Any(entry => entry.Event == LogWords.DatabaseUnreachable) && entries.Any(entry => entry.Event == LogWords.Restarted));
        var written = Assert.Single(log, entry => entry.Id == held.Id);
        Assert.Equal("Warning|Visits|Update failed|Country file, the file couldn't be downloaded", Line(written));
        // With the time it happened at, not the time it was written at.
        Assert.Equal(held.At.ToUnixTimeMilliseconds(), written.At.ToUnixTimeMilliseconds());
        var away = Assert.Single(log, entry => entry.Event == LogWords.DatabaseUnreachable);
        Assert.Matches(@"^Warning\|Server\|Database was unreachable\|from \d{4}-\d\d-\d\d \d\d:\d\d:\d\d to (\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d UTC$", Line(away));
        Assert.True(away.At > written.At);
        Assert.Equal(5, log.Count);

        // A file that outlived its entries, as after a crash between writing them and deleting it, adds nothing.
        await fixture.Api.Services.GetRequiredService<WaitingFile>().SaveAsync(new Waiting(null, [held, away]), Ct);
        await fixture.RestartAsync();
        log = await fixture.LogAsync();
        Assert.Single(log, entry => entry.Id == held.Id);
        Assert.Single(log, entry => entry.Event == LogWords.DatabaseUnreachable);
        Assert.Equal(6, log.Count);
        Assert.Null(await fixture.Api.Services.GetRequiredService<WaitingFile>().ReadAsync(Ct));
    }

    [Fact]
    public async Task Over_its_limit_the_log_loses_its_oldest_entries_once_a_day_and_says_how_many()
    {
        var clock = new MovableClock();
        await using var fixture = await StartAsync(clock: clock, settings: new() { ["Logs:MostEntries"] = "5" });
        await fixture.LogAsync();
        for (var i = 1; i <= 8; i++)
        {
            await fixture.LogKeeper.WriteAsync(LogEntry.Create(clock.GetUtcNow(), EntryLevel.Info, LogWords.Server, LogWords.Restarted, $"made up {i}"), Ct);
        }

        // It was looked at when the server started, and isn't again the same day.
        Assert.Equal(10, (await fixture.LogAsync()).Count);

        clock.Ahead = TimeSpan.FromHours(25);
        Assert.Equal(
            [
                .. Enumerable.Range(5, 4).Select(i => $"Info|Server|Restarted with the same version|made up {i}"),
                "Important|Logs|Oldest entries removed|6 entries, because the log holds at most 5",
            ],
            await LinesAsync(fixture));
    }

    [Fact]
    public async Task The_page_gets_a_range_to_the_second_fifty_at_a_time_and_the_file_has_every_entry_with_its_offset()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        var (winter, summer, spring) = (At("2020-01-15T10:00:00Z"), At("2020-07-15T10:00:00.400Z"), At("2020-03-01T00:00:00Z"));
        await fixture.WithDatabaseAsync(async db =>
        {
            db.Add(LogEntry.Create(winter, EntryLevel.Important, LogWords.Content, LogWords.Published, "Resume, version 3"));
            db.Add(LogEntry.Create(summer, EntryLevel.Warning, LogWords.SignIn, LogWords.WrongCode, "someone may know the password"));
            db.Add(LogEntry.Create(summer.AddSeconds(1), EntryLevel.Info, LogWords.Server, LogWords.Restarted, "say \"hi\""));
            db.AddRange(Enumerable.Range(0, 60).Select(i => LogEntry.Create(spring.AddMinutes(i), EntryLevel.Info, LogWords.Server, LogWords.Restarted, $"{i}")));
            return await db.SaveChangesAsync(Ct);
        });
        var real = (await fixture.LogAsync()).Count - 63;

        // A second counts whole, whatever its fraction.
        var second = await ListAsync(admin, "?from=2020-07-15T10:00:00Z&to=2020-07-15T10:00:00Z");
        Assert.Equal((1, 63 + real, LogKeeper.DefaultMostEntries), (second.Count, second.Total, second.Most));
        Assert.Equal(new LogLine(second.Entries[0].Id, summer, EntryLevel.Warning, "Sign-in", "Right password, wrong code", "someone may know the password"), Assert.Single(second.Entries));

        // The newest first, and the rest on asking.
        var day = await ListAsync(admin, "?from=2020-03-01T00:00:00Z&to=2020-03-01T23:59:59Z");
        Assert.Equal(60, day.Count);
        Assert.Equal(Enumerable.Range(10, 50).Reverse().Select(i => $"{i}"), day.Entries.Select(entry => entry.Details));
        var rest = await ListAsync(admin, "?from=2020-03-01T00:00:00Z&to=2020-03-01T23:59:59Z&skip=50");
        Assert.Equal(Enumerable.Range(0, 10).Reverse().Select(i => $"{i}"), rest.Entries.Select(entry => entry.Details));

        // Without a start it is everything up to the end, and without an end up to now.
        Assert.Equal(1, (await ListAsync(admin, "?to=2020-02-01T00:00:00Z")).Count);
        Assert.Equal(63 + real, (await ListAsync(admin, "")).Count);

        using var answer = await admin.GetAsync(new Uri("/api/admin/logs/export?from=2020-01-01T00:00:00Z&to=2020-12-31T00:00:00Z&zone=Europe/Berlin", UriKind.Relative), Ct);
        Assert.Equal("text/csv; charset=utf-8", answer.Content.Headers.ContentType!.ToString());
        Assert.Equal("arkos-log-2020-01-01-to-2020-12-31.csv", answer.Content.Headers.ContentDisposition!.FileNameStar);
        var bytes = await answer.Content.ReadAsByteArrayAsync(Ct);
        // The mark that makes a spreadsheet read it as UTF-8.
        Assert.Equal(Encoding.UTF8.GetPreamble(), bytes[..3]);
        var rows = Encoding.UTF8.GetString(bytes[3..]).Split("\r\n");
        Assert.Equal(1 + 63 + 1, rows.Length);
        Assert.Equal("Time,UTC offset,Level,Area,Event,Details", rows[0]);
        // Winter and summer are a different distance from UTC, which each row says for itself.
        Assert.Equal("2020-01-15 11:00:00,+01:00,Important,Content,Content published,\"Resume, version 3\"", rows[1]);
        Assert.Equal("2020-03-01 01:00:00,+01:00,Info,Server,Restarted with the same version,0", rows[2]);
        Assert.Equal("2020-07-15 12:00:00,+02:00,Warning,Sign-in,\"Right password, wrong code\",someone may know the password", rows[^3]);
        Assert.Equal("2020-07-15 12:00:01,+02:00,Info,Server,Restarted with the same version,\"say \"\"hi\"\"\"", rows[^2]);
        Assert.Equal("", rows[^1]);

        // The download is an event too, but a file doesn't list its own.
        Assert.Equal("Important|Logs|Log file downloaded|2020-01-01 01:00:00 to 2020-12-31 01:00:00 (UTC+01:00)", (await LinesAsync(fixture))[^1]);
        using var everything = await admin.GetAsync(new Uri("/api/admin/logs/export", UriKind.Relative), Ct);
        Assert.StartsWith("arkos-log-up-to-", everything.Content.Headers.ContentDisposition!.FileNameStar, StringComparison.Ordinal);
        var all = (await everything.Content.ReadAsStringAsync(Ct)).Split("\r\n");
        Assert.Equal(1 + 63 + real + 1 + 1, all.Length);
        Assert.Single(all, row => row.Contains(LogWords.FileDownloaded, StringComparison.Ordinal));
        Assert.Equal(2, (await LinesAsync(fixture)).Count(line => line.Contains(LogWords.FileDownloaded, StringComparison.Ordinal)));
    }

    [Fact]
    public async Task Nobody_reads_the_log_without_signing_in()
    {
        await using var fixture = await StartAsync();
        using var visitor = fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.GetAsync(new Uri("/api/admin/logs", UriKind.Relative), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.GetAsync(new Uri("/api/admin/logs/export", UriKind.Relative), Ct)).StatusCode);
        Assert.DoesNotContain(await LinesAsync(fixture), line => line.Contains(LogWords.FileDownloaded, StringComparison.Ordinal));
    }

    private async Task<ApiFixture> StartAsync(HttpMessageHandler? internet = null, MovableClock? clock = null, Dictionary<string, string>? settings = null)
    {
        // The version is named, because the machine that runs the tests may have one of its own.
        var fixture = new ApiFixture(server, internet, new Dictionary<string, string>(settings ?? []) { ["ARKOS_VERSION"] = "1.0.0" }, clock);
        await fixture.InitializeAsync();
        return fixture;
    }

    private static string Line(LogEntry entry) => $"{entry.Level}|{entry.Area}|{entry.Event}|{entry.Details}";

    private static async Task<List<string>> LinesAsync(ApiFixture fixture) => [.. (await fixture.LogAsync()).Select(Line)];

    /// <summary>Waits for what happens in the background.</summary>
    private static async Task<List<LogEntry>> UntilAsync(ApiFixture fixture, Func<List<LogEntry>, bool> there)
    {
        for (var i = 0; i < 200; i++)
        {
            if (await fixture.LogAsync() is { } log && there(log))
            {
                return log;
            }

            await Task.Delay(100, Ct);
        }

        throw new TimeoutException("The log never got the line that was waited for.");
    }

    private static DateTimeOffset At(string time) => DateTimeOffset.Parse(time, System.Globalization.CultureInfo.InvariantCulture);

    private static async Task<LogsResponse> ListAsync(HttpClient admin, string query) =>
        (await admin.GetFromJsonAsync<LogsResponse>($"/api/admin/logs{query}", Json, Ct))!;

    private static async Task PasswordAsync(HttpClient client, string password = ApiFixture.Password, string email = ApiFixture.Email) =>
        await client.PostAsJsonAsync("/api/admin/sign-in", new SignInRequest(email, password), Ct);

    private static async Task CodeAsync(HttpClient client, string code) =>
        await client.PostAsJsonAsync("/api/admin/sign-in/code", new CodeRequest(code), Ct);

    private static async Task SentAsync(Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.True(response.IsSuccessStatusCode, $"{response.RequestMessage?.RequestUri} answered {(int)response.StatusCode}");
    }

    private static async Task RefreshAsync(HttpClient admin)
    {
        await SentAsync(admin.PostAsync(new Uri("/api/admin/trackers/leetcode/refresh", UriKind.Relative), null, Ct));
        await IdleAsync(admin);
    }

    /// <summary>Waits until no tracker is being refreshed.</summary>
    private static async Task IdleAsync(HttpClient admin)
    {
        for (var i = 0; i < 200; i++)
        {
            if (await admin.GetFromJsonAsync<TrackersResponse>("/api/admin/trackers", Json, Ct) is { GitHub.Running: null, LeetCode.Running: null })
            {
                return;
            }

            await Task.Delay(50, Ct);
        }

        throw new TimeoutException("A refresh never finished.");
    }

    private sealed class Refuses : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized));
    }
}
