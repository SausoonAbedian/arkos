using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Trackers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Arkos.IntegrationTests;

/// <summary>
/// Projects and solved problems: whose they are and which are shown comes from the settings, and the LeetCode session
/// from Admin.
/// </summary>
public sealed class TrackerTests(DatabaseServer server) : IAsyncLifetime
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };

    private readonly FakeInternet _internet = new();
    private ApiFixture _fixture = null!;
    private HttpClient _admin = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask InitializeAsync() => ValueTask.CompletedTask;

    public async ValueTask DisposeAsync()
    {
        _admin?.Dispose();
        if (_fixture is not null)
        {
            await _fixture.DisposeAsync();
        }

        _internet.Dispose();
    }

    [Fact]
    public async Task Projects_show_only_what_the_settings_name_in_that_order_and_never_a_private_repository()
    {
        await StartAsync(gitHub: "ani", projects: ["Route-Planner", "secret-plans", "payments"]);
        var page = (await _admin.GetFromJsonAsync<ProjectsPage>("/api/projects", Json, Ct))!;
        Assert.Equal(["route-planner", "payments"], page.Projects.Select(project => project.Name));
        Assert.Equal(("ani", 60), (page.User, page.IntervalMinutes));
        Assert.Equal(new LanguageShare("C#", 900), page.Projects[0].Languages[0]);
        // A link that could run code is dropped.
        Assert.Null(page.Projects[0].Homepage);
    }

    [Fact]
    public async Task Without_a_chosen_project_there_is_no_page()
    {
        await StartAsync(gitHub: "ani");
        Assert.Equal(2, await _fixture.WithDatabaseAsync(db => db.Repositories.CountAsync(Ct)));
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync("/api/projects"));
    }

    [Fact]
    public async Task Another_choice_in_the_settings_shows_right_after_the_start_that_brings_it()
    {
        await StartAsync(gitHub: "ani", projects: ["payments"]);
        await RestartAsync(new() { ["Trackers:Projects:0"] = "route-planner", ["Trackers:Projects:1"] = "payments" });
        // The refresh isn't due yet, but the languages of the new one are missing, so GitHub is asked at once.
        var page = (await _admin.GetFromJsonAsync<ProjectsPage>("/api/projects", Json, Ct))!;
        Assert.Equal(["route-planner", "payments"], page.Projects.Select(project => project.Name));
        Assert.All(page.Projects, project => Assert.NotEmpty(project.Languages));
    }

    [Fact]
    public async Task A_repository_made_private_leaves_the_site_and_languages_are_only_counted_after_a_push()
    {
        await StartAsync(gitHub: "ani", projects: ["payments", "route-planner"]);

        _internet.Repositories[0] = (1, "payments", true, "2026-05-01T10:00:00Z");
        _internet.Asked.Clear();
        await RefreshAsync(TrackerKind.GitHub);
        Assert.Equal("route-planner", Assert.Single((await _admin.GetFromJsonAsync<ProjectsPage>("/api/projects", Json, Ct))!.Projects).Name);
        Assert.DoesNotContain(_internet.Asked, path => path.EndsWith("/languages", StringComparison.Ordinal));

        _internet.Repositories[1] = (2, "route-planner", false, "2026-07-01T10:00:00Z");
        await RefreshAsync(TrackerKind.GitHub);
        Assert.Contains("/repos/ani/route-planner/languages", _internet.Asked);
    }

    [Fact]
    public async Task Without_a_session_LeetCode_shows_the_totals_and_the_recently_solved()
    {
        await StartAsync(leetCode: "ani");
        var state = await StateAsync();
        Assert.Equal(("ani", null, null, false), (state.User, state.Problem, state.Running, state.HasSession));
        var page = await LeetCodeAsync();
        Assert.Equal(new CountByDifficulty(1, 1, 0), page.Solved);
        Assert.Equal(new CountByDifficulty(900, 2000, 800), page.Available);
        Assert.Equal([(146, "LRU Cache", Difficulty.Medium, 1, 0), (1, "Two Sum", Difficulty.Easy, 1, 0)], page.Problems.Select(p => (p.Number, p.Title, p.Difficulty, p.Accepted, p.Failed)));
    }

    [Fact]
    public async Task With_a_session_every_submission_is_collected_and_later_only_new_ones_are_asked_for()
    {
        await StartAsync(leetCode: "ani");
        await SaveSessionAsync($"LEETCODE_SESSION={FakeInternet.Session}; path=/");
        Assert.Null((await StateAsync()).Problem);

        var history = (await _admin.GetFromJsonAsync<List<PublicSubmission>>("/api/leetcode/two-sum/submissions", Json, Ct))!;
        Assert.Equal(["Accepted", "Wrong Answer", "Accepted"], history.Select(submission => submission.Result));
        Assert.Equal(("C#", "71 ms", null), (history[0].Language, history[0].Runtime, history[1].Runtime));
        Assert.Equal(1_700_000_300, (await LeetCodeAsync()).Problems.Single(problem => problem.Slug == "two-sum").LastSolvedAt.ToUnixTimeSeconds());

        _internet.Asked.Clear();
        _internet.Solved["lru-cache"].Submissions.Insert(0, (202, 1_700_009_000, "Time Limit Exceeded"));
        await PressRefreshAsync();
        Assert.Equal(["lru-cache"], _internet.Asked);
        var problem = (await LeetCodeAsync()).Problems.Single(problem => problem.Slug == "lru-cache");
        // A failed try is part of the history, but doesn't count as solving it again.
        Assert.Equal((1, 1, 1_700_001_000), (problem.Accepted, problem.Failed, problem.LastSolvedAt.ToUnixTimeSeconds()));
    }

    [Fact]
    public async Task The_totals_are_never_gone_while_they_are_refreshed()
    {
        await StartAsync(leetCode: "ani");
        var before = (await StateAsync()).UpdatedAt;
        // A refresh that deletes them first fails here.
        await _fixture.WithDatabaseAsync(db => db.Database.ExecuteSqlRawAsync("""CREATE RULE kept AS ON DELETE TO "LeetCodeTotals" DO INSTEAD NOTHING""", Ct));
        await PressRefreshAsync();
        Assert.True((await StateAsync()).UpdatedAt > before);
    }

    [Fact]
    public async Task An_expired_session_is_reported_while_the_public_part_keeps_going()
    {
        await StartAsync(leetCode: "ani");
        _internet.SessionOwner = null;
        await SaveSessionAsync(FakeInternet.Session);
        var state = await StateAsync();
        Assert.Equal(TrackerProblem.SessionExpired, state.Problem);
        Assert.NotNull(state.UpdatedAt);
        Assert.Equal(2, (await LeetCodeAsync()).Problems.Count);
    }

    [Fact]
    public async Task A_session_of_someone_else_is_not_used()
    {
        await StartAsync(leetCode: "ani");
        _internet.SessionOwner = "somebody-else";
        await SaveSessionAsync(FakeInternet.Session);
        Assert.Equal(TrackerProblem.SessionOfAnotherUser, (await StateAsync()).Problem);
        Assert.Empty(_internet.Asked);
    }

    [Fact]
    public async Task The_session_is_encrypted_never_sent_back_and_can_be_removed()
    {
        await StartAsync(leetCode: "ani");
        await SaveSessionAsync(FakeInternet.Session);
        var answer = await _admin.GetStringAsync(new Uri("/api/admin/leetcode", UriKind.Relative), Ct);
        Assert.DoesNotContain("made-up-session", answer, StringComparison.Ordinal);
        Assert.Contains("\"hasSession\":true", answer, StringComparison.Ordinal);
        var stored = await _fixture.WithDatabaseAsync(db => db.TrackerSettings.Select(settings => settings.ProtectedLeetCodeSession).SingleAsync(Ct));
        Assert.DoesNotContain("made-up-session", stored, StringComparison.Ordinal);

        await _admin.DeleteAsync(new Uri("/api/admin/leetcode/session", UriKind.Relative), Ct);
        Assert.False((await StateAsync()).HasSession);
    }

    [Theory]
    [InlineData("")]
    [InlineData("short")]
    [InlineData("has a space in the middle of it, so it's not a value")]
    [InlineData("abcdefghijklmnopqrstuvwxyz\r\nX-Injected: yes")]
    public async Task Something_that_is_not_a_session_is_refused(string pasted)
    {
        await StartAsync(leetCode: "ani");
        var response = await _admin.PutAsJsonAsync("/api/admin/leetcode/session", new SessionRequest(pasted), Ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.StartsWith("That doesn't look like a LeetCode session.", (await response.Content.ReadFromJsonAsync<SessionRefused>(Json, Ct))!.Message, StringComparison.Ordinal);
        Assert.False((await StateAsync()).HasSession);
    }

    public static TheoryData<string, TrackerProblem> Failures => new()
    {
        { "offline", TrackerProblem.Unreachable }, { "robot check", TrackerProblem.Blocked }, { "slow down", TrackerProblem.RateLimited }, { "new shape", TrackerProblem.Unreachable },
    };

    [Theory]
    [MemberData(nameof(Failures))]
    public async Task When_LeetCode_fails_the_page_keeps_its_last_good_numbers_and_date(string failure, TrackerProblem expected)
    {
        await StartAsync(leetCode: "ani");
        var before = (await StateAsync()).UpdatedAt;
        _internet.Broken = () => failure switch
        {
            "robot check" => new(HttpStatusCode.Forbidden) { Content = new StringContent("<title>Just a moment...</title>", Encoding.UTF8, "text/html") },
            "slow down" => new(HttpStatusCode.TooManyRequests),
            "new shape" => FakeInternet.Json(new { data = new { something = "else" } }),
            _ => throw new HttpRequestException("No route to host"),
        };
        await PressRefreshAsync();
        var state = await StateAsync();
        Assert.Equal(expected, state.Problem);
        Assert.Equal(before, state.UpdatedAt);
        Assert.Equal(2, (await LeetCodeAsync()).Problems.Count);
        Assert.Equal(before, (await LeetCodeAsync()).UpdatedAt);
    }

    [Fact]
    public async Task Unknown_users_are_reported()
    {
        await StartAsync(gitHub: "nobody", leetCode: "nobody");
        Assert.Equal(
            [TrackerProblem.UserNotFound, TrackerProblem.UserNotFound],
            await _fixture.WithDatabaseAsync(db => db.TrackerStatuses.Select(status => status.Problem).ToListAsync(Ct)));
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync("/api/leetcode"));
    }

    [Fact]
    public async Task Another_username_in_the_settings_removes_the_old_ones_work_and_session()
    {
        await StartAsync(gitHub: "ani", leetCode: "ani", projects: ["payments"]);
        await SaveSessionAsync(FakeInternet.Session);
        // The same names keep everything.
        await RestartAsync([]);
        Assert.True((await StateAsync()).HasSession);
        Assert.NotEmpty((await LeetCodeAsync()).Problems);

        await RestartAsync(new() { ["Trackers:GitHubUser"] = "nobody", ["Trackers:LeetCodeUser"] = "nobody" });
        Assert.False((await StateAsync()).HasSession);
        Assert.Equal((0, 0), await _fixture.WithDatabaseAsync(async db => (await db.Repositories.CountAsync(Ct), await db.LeetCodeSubmissions.CountAsync(Ct))));
        // What an older version goes by follows too, so that it can be put back.
        Assert.Equal(("nobody", "nobody", 60), await _fixture.WithDatabaseAsync(async db =>
        {
            var saved = await db.TrackerSettings.SingleAsync(Ct);
            return (saved.GitHubUser, saved.LeetCodeUser, saved.IntervalMinutes);
        }));
    }

    private async Task StartAsync(string? gitHub = null, string? leetCode = null, string[]? projects = null)
    {
        var settings = new Dictionary<string, string> { ["Trackers:GitHubUser"] = gitHub ?? "", ["Trackers:LeetCodeUser"] = leetCode ?? "", ["Trackers:Projects:0"] = "none-of-them" };
        foreach (var (name, i) in (projects ?? []).Select((name, i) => (name, i)))
        {
            settings[$"Trackers:Projects:{i}"] = name;
        }

        _fixture = new ApiFixture(server, _internet, settings);
        await _fixture.InitializeAsync();
        _admin = await _fixture.CreateSignedInClientAsync();
        await WaitAsync();
    }

    private async Task RestartAsync(Dictionary<string, string> changed)
    {
        _admin.Dispose();
        await _fixture.RestartAsync(changed: changed);
        _admin = await _fixture.CreateSignedInClientAsync();
        await WaitAsync();
    }

    private async Task SaveSessionAsync(string session)
    {
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync("/api/admin/leetcode/session", new SessionRequest(session), Ct)).StatusCode);
        await WaitAsync();
    }

    /// <summary>What the button in Admin does.</summary>
    private async Task PressRefreshAsync()
    {
        Assert.Equal(HttpStatusCode.Accepted, (await _admin.PostAsync(new Uri("/api/admin/leetcode/refresh", UriKind.Relative), null, Ct)).StatusCode);
        await WaitAsync();
    }

    private async Task RefreshAsync(TrackerKind kind)
    {
        _fixture.Api.Services.GetRequiredService<TrackerScheduler>().RefreshNow(kind);
        await WaitAsync();
    }

    private Task WaitAsync() => _fixture.WaitForTrackersAsync();

    private async Task<LeetCodeState> StateAsync() => (await _admin.GetFromJsonAsync<LeetCodeState>("/api/admin/leetcode", Json, Ct))!;

    private async Task<LeetCodePage> LeetCodeAsync() => (await _admin.GetFromJsonAsync<LeetCodePage>("/api/leetcode", Json, Ct))!;

    private async Task<HttpStatusCode> StatusAsync(string address) => (await _admin.GetAsync(new Uri(address, UriKind.Relative), Ct)).StatusCode;
}
