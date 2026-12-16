using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Arkos.IntegrationTests;

/// <summary>A made-up GitHub and LeetCode, answering in the same shapes as the real ones.</summary>
public sealed class FakeInternet : HttpMessageHandler
{
    private static readonly string[] Topics = ["dotnet"];

    public const string Session = "eyJhbGciOiJIUzI1NiJ9.made-up-session.for_tests";

    public List<(long Id, string Name, bool Private, string PushedAt)> Repositories { get; } =
    [
        (1, "payments", false, "2026-05-01T10:00:00Z"), (2, "route-planner", false, "2026-04-01T10:00:00Z"), (3, "secret-plans", true, "2026-06-01T10:00:00Z"),
    ];

    /// <summary>Slug, number, difficulty and the submissions, newest first.</summary>
    public Dictionary<string, (int Number, string Difficulty, List<(long Id, long At, string Result)> Submissions)> Solved { get; } = new()
    {
        ["two-sum"] = (1, "Easy", [(103, 1_700_000_300, "Accepted"), (102, 1_700_000_200, "Wrong Answer"), (101, 1_700_000_100, "Accepted")]),
        ["lru-cache"] = (146, "Medium", [(201, 1_700_001_000, "Accepted")]),
    };

    public string? SessionOwner { get; set; } = "ani";

    /// <summary>Makes every request fail in this way.</summary>
    public Func<HttpResponseMessage>? Broken { get; set; }

    public List<string> Asked { get; } = [];

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (Broken is { } broken)
        {
            return broken();
        }

        var path = request.RequestUri!.AbsolutePath;
        if (request.RequestUri.Host == "api.github.com")
        {
            lock (Asked)
            {
                Asked.Add(path);
            }

            return GitHub(path);
        }

        Assert.Equal("leetcode.com", request.RequestUri.Host);
        var question = JsonNode.Parse(await request.Content!.ReadAsStringAsync(cancellationToken))!;
        var signedIn = request.Headers.TryGetValues("Cookie", out var cookies) && cookies.Single().Contains($"LEETCODE_SESSION={Session};", StringComparison.Ordinal);
        return LeetCode(question["query"]!.GetValue<string>(), question["variables"]!, signedIn && SessionOwner is not null);
    }

    public static HttpResponseMessage Json(object? body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json") };

    private HttpResponseMessage GitHub(string path) => path switch
    {
        "/users/ani/repos" => Json(Repositories.Select(repository => new
        {
            id = repository.Id, name = repository.Name, description = $"About {repository.Name}", html_url = $"https://github.com/ani/{repository.Name}",
            homepage = "javascript:alert(1)", stargazers_count = 7, forks_count = 2, fork = false, archived = false, @private = repository.Private,
            pushed_at = repository.PushedAt, topics = Topics,
        })),
        _ when path.EndsWith("/languages", StringComparison.Ordinal) => Json(new Dictionary<string, long> { ["PowerShell"] = 100, ["C#"] = 900 }),
        _ => Json(new { message = "Not Found" }, HttpStatusCode.NotFound),
    };

    private HttpResponseMessage LeetCode(string query, JsonNode variables, bool signedIn)
    {
        static object Counts(int easy, int medium, int hard) => new[]
        {
            new { difficulty = "All", count = easy + medium + hard }, new { difficulty = "Easy", count = easy },
            new { difficulty = "Medium", count = medium }, new { difficulty = "Hard", count = hard },
        };

        object Submission(string slug, (long Id, long At, string Result) submission) => new
        {
            id = submission.Id.ToString(System.Globalization.CultureInfo.InvariantCulture), titleSlug = slug, statusDisplay = submission.Result, lang = "csharp", langName = "C#",
            runtime = submission.Result == "Accepted" ? "71 ms" : "N/A", memory = "44.1 MB", timestamp = submission.At.ToString(System.Globalization.CultureInfo.InvariantCulture),
        };

        if (query.Contains("matchedUser", StringComparison.Ordinal))
        {
            return variables["user"]!.GetValue<string>() == "ani"
                ? Json(new { data = new { allQuestionsCount = Counts(900, 2000, 800), matchedUser = new { submitStatsGlobal = new { acSubmissionNum = Counts(1, 1, 0) } } } })
                : Json(new { errors = new[] { new { message = "That user does not exist." } }, data = new { matchedUser = (object?)null } });
        }

        if (query.Contains("recentAcSubmissionList", StringComparison.Ordinal))
        {
            var recent = Solved.SelectMany(problem => problem.Value.Submissions.Where(s => s.Result == "Accepted").Take(1).Select(s => Submission(problem.Key, s)));
            return Json(new { data = new { recentAcSubmissionList = recent } });
        }

        if (query.Contains("userStatus", StringComparison.Ordinal))
        {
            return Json(new { data = new { userStatus = new { isSignedIn = signedIn, username = signedIn ? SessionOwner : "" } } });
        }

        if (query.Contains("userProgressQuestionList", StringComparison.Ordinal))
        {
            var skip = variables["filters"]!["skip"]!.GetValue<int>();
            // One at a time, so paging is tried too.
            var page = Solved.Skip(skip).Take(1).Select(problem => new
            {
                frontendId = problem.Value.Number.ToString(System.Globalization.CultureInfo.InvariantCulture), title = Title(problem.Key), titleSlug = problem.Key, difficulty = problem.Value.Difficulty.ToUpperInvariant(),
                lastSubmittedAt = DateTimeOffset.FromUnixTimeSeconds(problem.Value.Submissions[0].At).ToString("O"),
            });
            return Json(new { data = new { userProgressQuestionList = signedIn ? new { totalNum = Solved.Count, questions = page } : null } });
        }

        if (query.Contains("questionSubmissionList", StringComparison.Ordinal))
        {
            var slug = variables["slug"]!.GetValue<string>();
            lock (Asked)
            {
                Asked.Add(slug);
            }

            return Json(new
            {
                data = new { questionSubmissionList = new { hasNext = false, submissions = signedIn ? Solved[slug].Submissions.Select(s => Submission(slug, s)) : null } },
            });
        }

        return Json(new
        {
            data = variables.AsObject().ToDictionary(variable => $"q{variable.Key[1..]}", variable =>
            {
                var slug = variable.Value!.GetValue<string>();
                return new { questionFrontendId = Solved[slug].Number.ToString(System.Globalization.CultureInfo.InvariantCulture), title = Title(slug), titleSlug = slug, difficulty = Solved[slug].Difficulty };
            }),
        });
    }

    private static string Title(string slug) => slug == "two-sum" ? "Two Sum" : slug == "lru-cache" ? "LRU Cache" : slug;
}
