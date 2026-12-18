using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Trackers;
using Microsoft.EntityFrameworkCore;

namespace Arkos.IntegrationTests;

public sealed class TrackerTests : IAsyncLifetime
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };

    private readonly FakeInternet _internet = new();
    private readonly ApiFixture _fixture;
    private HttpClient _admin = null!;

    public TrackerTests(DatabaseServer server) => _fixture = new ApiFixture(server, _internet);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await _fixture.InitializeAsync();
        _admin = await _fixture.CreateSignedInClientAsync();
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        await _fixture.DisposeAsync();
        _internet.Dispose();
    }

    [Fact]
    public async Task Projects_show_only_what_was_picked_in_that_order_and_never_a_private_repository()
    {
        await SaveUsersAsync(gitHub: "https://github.com/ani/");
        Assert.Null((await WaitAsync()).GitHub.Problem);
        var all = (await _admin.GetFromJsonAsync<List<AdminRepository>>("/api/admin/projects", Json, Ct))!;
        Assert.Equal(["payments", "route-planner"], all.Select(repository => repository.Name));
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync("/api/projects"));

        await PickAsync(2, 1, 3);
        await WaitAsync();
        var page = (await _admin.GetFromJsonAsync<ProjectsPage>("/api/projects", Json, Ct))!;
        Assert.Equal(["route-planner", "payments"], page.Projects.Select(project => project.Name));
        Assert.Equal(60, page.IntervalMinutes);
        Assert.Equal(new LanguageShare("C#", 900), page.Projects[0].Languages[0]);
        // A link that could run code is dropped.
        Assert.Null(page.Projects[0].Homepage);
    }

    [Fact]
    public async Task A_repository_made_private_leaves_the_site_and_languages_are_only_counted_after_a_push()
    {
        await SaveUsersAsync(gitHub: "ani");
        await WaitAsync();
        await PickAsync(1, 2);
        await WaitAsync();

        _internet.Repositories[0] = (1, "payments", true, "2026-05-01T10:00:00Z");
        _internet.Asked.Clear();
        await RefreshAsync("github");
        Assert.Equal("route-planner", Assert.Single((await _admin.GetFromJsonAsync<ProjectsPage>("/api/projects", Json, Ct))!.Projects).Name);
        Assert.DoesNotContain(_internet.Asked, path => path.EndsWith("/languages", StringComparison.Ordinal));

        _internet.Repositories[1] = (2, "route-planner", false, "2026-07-01T10:00:00Z");
        await RefreshAsync("github");
        Assert.Contains("/repos/ani/route-planner/languages", _internet.Asked);
    }

    [Fact]
    public async Task Without_a_session_LeetCode_shows_the_totals_and_the_recently_solved()
    {
        await SaveUsersAsync(leetCode: "ani");
        Assert.Null((await WaitAsync()).LeetCode.Problem);
        var page = await LeetCodeAsync();
        Assert.Equal(new CountByDifficulty(1, 1, 0), page.Solved);
        Assert.Equal(new CountByDifficulty(900, 2000, 800), page.Available);
        Assert.Equal([(146, "LRU Cache", Difficulty.Medium, 1, 0), (1, "Two Sum", Difficulty.Easy, 1, 0)], page.Problems.Select(p => (p.Number, p.Title, p.Difficulty, p.Accepted, p.Failed)));
    }

    [Fact]
    public async Task With_a_session_every_submission_is_collected_and_later_only_new_ones_are_asked_for()
    {
        await SaveUsersAsync(leetCode: "ani");
        await WaitAsync();
        await SaveSessionAsync($"LEETCODE_SESSION={FakeInternet.Session}; path=/");
        Assert.Null((await WaitAsync()).LeetCode.Problem);

        var history = (await _admin.GetFromJsonAsync<List<PublicSubmission>>("/api/leetcode/two-sum/submissions", Json, Ct))!;
        Assert.Equal(["Accepted", "Wrong Answer", "Accepted"], history.Select(submission => submission.Result));
        Assert.Equal(("C#", "71 ms", null), (history[0].Language, history[0].Runtime, history[1].Runtime));
        Assert.Equal(1_700_000_300, (await LeetCodeAsync()).Problems.Single(problem => problem.Slug == "two-sum").LastSolvedAt.ToUnixTimeSeconds());

        _internet.Asked.Clear();
        _internet.Solved["lru-cache"].Submissions.Insert(0, (202, 1_700_009_000, "Time Limit Exceeded"));
        await RefreshAsync("leetcode");
        Assert.Equal(["lru-cache"], _internet.Asked);
        var problem = (await LeetCodeAsync()).Problems.Single(problem => problem.Slug == "lru-cache");
        // A failed try is part of the history, but doesn't count as solving it again.
        Assert.Equal((1, 1, 1_700_001_000), (problem.Accepted, problem.Failed, problem.LastSolvedAt.ToUnixTimeSeconds()));
    }

    [Fact]
    public async Task An_expired_session_is_reported_while_the_public_part_keeps_going()
    {
        await SaveUsersAsync(leetCode: "ani");
        _internet.SessionOwner = null;
        await SaveSessionAsync(FakeInternet.Session);
        var state = (await WaitAsync()).LeetCode;
        Assert.Equal(TrackerProblem.SessionExpired, state.Problem);
        Assert.NotNull(state.UpdatedAt);
        Assert.Equal(2, (await LeetCodeAsync()).Problems.Count);
    }

    [Fact]
    public async Task A_session_of_someone_else_is_not_used()
    {
        await SaveUsersAsync(leetCode: "ani");
        _internet.SessionOwner = "somebody-else";
        await SaveSessionAsync(FakeInternet.Session);
        Assert.Equal(TrackerProblem.SessionOfAnotherUser, (await WaitAsync()).LeetCode.Problem);
        Assert.Empty(_internet.Asked);
    }

    [Fact]
    public async Task The_session_is_encrypted_never_sent_back_and_can_be_removed()
    {
        await SaveUsersAsync(leetCode: "ani");
        await SaveSessionAsync(FakeInternet.Session);
        await WaitAsync();
        var answer = await _admin.GetStringAsync(new Uri("/api/admin/trackers", UriKind.Relative), Ct);
        Assert.DoesNotContain("made-up-session", answer, StringComparison.Ordinal);
        Assert.Contains("\"hasLeetCodeSession\":true", answer, StringComparison.Ordinal);
        var stored = await _fixture.WithDatabaseAsync(db => db.TrackerSettings.Select(settings => settings.ProtectedLeetCodeSession).SingleAsync(Ct));
        Assert.DoesNotContain("made-up-session", stored, StringComparison.Ordinal);

        await _admin.DeleteAsync(new Uri("/api/admin/trackers/leetcode-session", UriKind.Relative), Ct);
        Assert.False((await StateAsync()).HasLeetCodeSession);
    }

    [Theory]
    [InlineData("")]
    [InlineData("short")]
    [InlineData("has a space in the middle of it, so it's not a value")]
    [InlineData("abcdefghijklmnopqrstuvwxyz\r\nX-Injected: yes")]
    public async Task Something_that_is_not_a_session_is_refused(string pasted)
    {
        var response = await _admin.PutAsJsonAsync("/api/admin/trackers/leetcode-session", new SessionRequest(pasted), Ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    public static TheoryData<string, TrackerProblem> Failures => new()
    {
        { "offline", TrackerProblem.Unreachable }, { "robot check", TrackerProblem.Blocked }, { "slow down", TrackerProblem.RateLimited }, { "new shape", TrackerProblem.Unreachable },
    };

    [Theory]
    [MemberData(nameof(Failures))]
    public async Task When_LeetCode_fails_the_page_keeps_its_last_good_numbers_and_date(string failure, TrackerProblem expected)
    {
        await SaveUsersAsync(leetCode: "ani");
        var before = (await WaitAsync()).LeetCode.UpdatedAt;
        _internet.Broken = () => failure switch
        {
            "robot check" => new(HttpStatusCode.Forbidden) { Content = new StringContent("<title>Just a moment...</title>", Encoding.UTF8, "text/html") },
            "slow down" => new(HttpStatusCode.TooManyRequests),
            "new shape" => FakeInternet.Json(new { data = new { something = "else" } }),
            _ => throw new HttpRequestException("No route to host"),
        };
        var state = await RefreshAsync("leetcode");
        Assert.Equal(expected, state.LeetCode.Problem);
        Assert.Equal(before, state.LeetCode.UpdatedAt);
        Assert.Equal(2, (await LeetCodeAsync()).Problems.Count);
        Assert.Equal(before, (await LeetCodeAsync()).UpdatedAt);
    }

    [Fact]
    public async Task Unknown_users_are_reported()
    {
        await SaveUsersAsync(gitHub: "nobody", leetCode: "nobody");
        var state = await WaitAsync();
        Assert.Equal((TrackerProblem.UserNotFound, TrackerProblem.UserNotFound), (state.GitHub.Problem, state.LeetCode.Problem));
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync("/api/leetcode"));
    }

    [Fact]
    public async Task Changing_the_username_removes_the_old_ones_work_and_session()
    {
        await SaveUsersAsync(gitHub: "ani", leetCode: "ani");
        await SaveSessionAsync(FakeInternet.Session);
        await WaitAsync();
        await SaveUsersAsync(gitHub: "nobody", leetCode: "nobody");
        Assert.False((await WaitAsync()).HasLeetCodeSession);
        Assert.Equal((0, 0), await _fixture.WithDatabaseAsync(async db => (await db.Repositories.CountAsync(Ct), await db.LeetCodeSubmissions.CountAsync(Ct))));
    }

    [Theory]
    [InlineData("not a name", null, 60)]
    [InlineData(null, "../../graphql", 60)]
    [InlineData("ani", null, 5)]
    [InlineData("ani", null, 999999)]
    public async Task Settings_that_make_no_sense_are_refused(string? gitHub, string? leetCode, int minutes)
    {
        // A path is cut down to its last part, so this one is a fine name; only the bad settings count here.
        var expected = leetCode == "../../graphql" ? HttpStatusCode.NoContent : HttpStatusCode.UnprocessableEntity;
        Assert.Equal(expected, (await _admin.PutAsJsonAsync("/api/admin/trackers", new SaveTrackersRequest(gitHub, leetCode, minutes), Ct)).StatusCode);
    }

    [Theory]
    [InlineData("/api/admin/trackers")]
    [InlineData("/api/admin/projects")]
    public async Task Signed_out_visitors_get_nothing_from_admin(string address)
    {
        using var visitor = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.GetAsync(new Uri(address, UriKind.Relative), Ct)).StatusCode);
    }

    private async Task SaveUsersAsync(string? gitHub = null, string? leetCode = null) =>
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync("/api/admin/trackers", new SaveTrackersRequest(gitHub, leetCode, 60), Ct)).StatusCode);

    private async Task SaveSessionAsync(string session) =>
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync("/api/admin/trackers/leetcode-session", new SessionRequest(session), Ct)).StatusCode);

    private async Task PickAsync(params long[] ids) =>
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync("/api/admin/projects", new SaveProjectsRequest(ids), Ct)).StatusCode);

    private async Task<TrackersResponse> RefreshAsync(string kind)
    {
        Assert.Equal(HttpStatusCode.Accepted, (await _admin.PostAsync(new Uri($"/api/admin/trackers/{kind}/refresh", UriKind.Relative), null, Ct)).StatusCode);
        return await WaitAsync();
    }

    /// <summary>Waits until nothing is being refreshed.</summary>
    private async Task<TrackersResponse> WaitAsync()
    {
        for (var i = 0; i < 200; i++)
        {
            if (await StateAsync() is { GitHub.Running: null, LeetCode.Running: null } state)
            {
                return state;
            }

            await Task.Delay(50, Ct);
        }

        throw new TimeoutException("A refresh never finished.");
    }

    private async Task<TrackersResponse> StateAsync() => (await _admin.GetFromJsonAsync<TrackersResponse>("/api/admin/trackers", Json, Ct))!;

    private async Task<LeetCodePage> LeetCodeAsync() => (await _admin.GetFromJsonAsync<LeetCodePage>("/api/leetcode", Json, Ct))!;

    private async Task<HttpStatusCode> StatusAsync(string address) => (await _admin.GetAsync(new Uri(address, UriKind.Relative), Ct)).StatusCode;
}
