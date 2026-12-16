using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace Arkos.Api.Trackers;

public sealed record SolvedProblem(string Slug, int Number, string Title, Difficulty Difficulty, DateTimeOffset LastSubmittedAt);

/// <summary>
/// LeetCode's GraphQL address, the one its own website uses. It isn't documented and can change without notice, so
/// anything unexpected becomes a <see cref="TrackerException"/> and the page keeps its last good numbers.
/// </summary>
public sealed class LeetCodeClient(HttpClient http)
{
    private const int PageSize = 50;
    private const int HistoryPageSize = 20;
    private const int MostHistoryPages = 25;
    private const int ProblemsAtOnce = 20;

    public async Task<LeetCodeTotals> GetTotalsAsync(string user, CancellationToken ct)
    {
        var data = await AskAsync(
            """
            query ($user: String!) {
              allQuestionsCount { difficulty count }
              matchedUser(username: $user) { submitStatsGlobal { acSubmissionNum { difficulty count } } }
            }
            """,
            new { user }, session: null, ct);
        var all = Counts(data.GetProperty("allQuestionsCount"));
        var solved = Counts(data.GetProperty("matchedUser").GetProperty("submitStatsGlobal").GetProperty("acSubmissionNum"));
        return new LeetCodeTotals
        {
            SolvedEasy = solved["Easy"], SolvedMedium = solved["Medium"], SolvedHard = solved["Hard"],
            AllEasy = all["Easy"], AllMedium = all["Medium"], AllHard = all["Hard"],
        };
    }

    /// <summary>The last 20 solved at most. That is all LeetCode shows without signing in; none is a normal answer too.</summary>
    public async Task<IReadOnlyList<LeetCodeSubmission>> GetRecentlySolvedAsync(string user, CancellationToken ct)
    {
        var data = await AskAsync(
            """
            query ($user: String!) {
              recentAcSubmissionList(username: $user, limit: 20) { id titleSlug timestamp statusDisplay lang langName runtime memory }
            }
            """,
            new { user }, session: null, ct);
        return [.. Items(data.GetProperty("recentAcSubmissionList")).Select(item => Submission(item, item.GetProperty("titleSlug").GetString()!))];
    }

    /// <summary>The number, title and difficulty of each problem.</summary>
    public async Task<IReadOnlyList<(string Slug, int Number, string Title, Difficulty Difficulty)>> GetProblemsAsync(
        IReadOnlyCollection<string> slugs, CancellationToken ct)
    {
        var problems = new List<(string, int, string, Difficulty)>();
        foreach (var some in slugs.Chunk(ProblemsAtOnce))
        {
            var query = $$"""
                query ({{string.Join(", ", some.Select((_, i) => $"$s{i}: String!"))}}) {
                  {{string.Join('\n', some.Select((_, i) => $"q{i}: question(titleSlug: $s{i}) {{ questionFrontendId title titleSlug difficulty }}"))}}
                }
                """;
            var data = await AskAsync(query, some.Select((slug, i) => (slug, i)).ToDictionary(pair => $"s{pair.i}", pair => pair.slug), session: null, ct);
            problems.AddRange(data.EnumerateObject().Select(field => field.Value).Where(question => question.ValueKind == JsonValueKind.Object).Select(question =>
                (question.GetProperty("titleSlug").GetString()!, Number(question.GetProperty("questionFrontendId")), question.GetProperty("title").GetString()!, Level(question))));
        }

        return problems;
    }

    /// <summary>Whose session it is, or null if it no longer works.</summary>
    public async Task<string?> GetSessionOwnerAsync(string session, CancellationToken ct)
    {
        var status = (await AskAsync("query { userStatus { isSignedIn username } }", new { }, session, ct)).GetProperty("userStatus");
        return status.ValueKind == JsonValueKind.Object && status.GetProperty("isSignedIn").GetBoolean() ? status.GetProperty("username").GetString() : null;
    }

    public async Task<IReadOnlyList<SolvedProblem>> GetAllSolvedAsync(string session, CancellationToken ct)
    {
        var solved = new Dictionary<string, SolvedProblem>();
        for (var total = int.MaxValue; solved.Count < total;)
        {
            var data = await AskAsync(
                """
                query ($filters: UserProgressQuestionListInput) {
                  userProgressQuestionList(filters: $filters) {
                    totalNum
                    questions { frontendId title titleSlug difficulty lastSubmittedAt }
                  }
                }
                """,
                new { filters = new { skip = solved.Count, limit = PageSize, questionStatus = "SOLVED" } }, session, ct);
            var list = data.GetProperty("userProgressQuestionList");
            if (list.ValueKind != JsonValueKind.Object)
            {
                throw new TrackerException(TrackerProblem.SessionExpired, "LeetCode didn't accept the session for the solved list.");
            }

            total = list.GetProperty("totalNum").GetInt32();
            var before = solved.Count;
            foreach (var question in Items(list.GetProperty("questions")))
            {
                var slug = question.GetProperty("titleSlug").GetString()!;
                solved[slug] = new(slug, Number(question.GetProperty("frontendId")), question.GetProperty("title").GetString()!, Level(question), Time(question.GetProperty("lastSubmittedAt")));
            }

            if (solved.Count == before)
            {
                break;
            }
        }

        return [.. solved.Values];
    }

    /// <summary>Every submission to a problem, newest first, stopping at the first one from <paramref name="upTo"/> or before.</summary>
    public async Task<IReadOnlyList<LeetCodeSubmission>> GetHistoryAsync(string session, string slug, DateTimeOffset? upTo, CancellationToken ct)
    {
        var history = new List<LeetCodeSubmission>();
        for (var page = 0; page < MostHistoryPages; page++)
        {
            var data = await AskAsync(
                """
                query ($slug: String!, $offset: Int!, $limit: Int!) {
                  questionSubmissionList(questionSlug: $slug, offset: $offset, limit: $limit) {
                    hasNext
                    submissions { id statusDisplay lang langName runtime memory timestamp }
                  }
                }
                """,
                new { slug, offset = page * HistoryPageSize, limit = HistoryPageSize }, session, ct);
            var list = data.GetProperty("questionSubmissionList");
            if (list.ValueKind != JsonValueKind.Object || list.GetProperty("submissions").ValueKind != JsonValueKind.Array)
            {
                throw new TrackerException(TrackerProblem.SessionExpired, "LeetCode didn't accept the session for a problem's history.");
            }

            var found = Items(list.GetProperty("submissions")).Select(item => Submission(item, slug)).ToList();
            var fresh = found.TakeWhile(submission => upTo is null || submission.At > upTo).ToList();
            history.AddRange(fresh);
            if (fresh.Count < found.Count || found.Count == 0 || list.GetProperty("hasNext").ValueKind != JsonValueKind.True)
            {
                break;
            }
        }

        return history;
    }

    private async Task<JsonElement> AskAsync(string query, object variables, string? session, CancellationToken ct)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, new Uri("graphql", UriKind.Relative));
            request.Content = JsonContent.Create(new { query, variables });
            request.Headers.Referrer = http.BaseAddress;
            if (session is not null)
            {
                // Signed-in requests must prove they come from a page that can read its own cookies: the same made-up
                // value in a cookie and a header does that.
                var token = Guid.NewGuid().ToString("N");
                request.Headers.Add("Cookie", $"LEETCODE_SESSION={session}; csrftoken={token}");
                request.Headers.Add("x-csrftoken", token);
            }

            using var response = await http.SendAsync(request, ct);
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
            {
                throw new TrackerException(TrackerProblem.RateLimited, "LeetCode asked to slow down.");
            }

            if (response.Content.Headers.ContentType?.MediaType != "application/json")
            {
                throw new TrackerException(TrackerProblem.Blocked, $"LeetCode answered {(int)response.StatusCode} with a page instead of data.");
            }

            var answer = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
            if (answer.TryGetProperty("errors", out var errors))
            {
                var message = errors.EnumerateArray().Select(error => error.GetProperty("message").GetString()).FirstOrDefault() ?? "";
                throw message.Contains("does not exist", StringComparison.OrdinalIgnoreCase)
                    ? new TrackerException(TrackerProblem.UserNotFound, "LeetCode has no such user.")
                    : new TrackerException(TrackerProblem.Unreachable, $"LeetCode refused the question: {message}");
            }

            return answer.GetProperty("data");
        }
        catch (Exception exception) when (IsUnusable(exception) && !ct.IsCancellationRequested)
        {
            throw new TrackerException(TrackerProblem.Unreachable, "LeetCode didn't give a usable answer.", exception);
        }
    }

    /// <summary>Turns a failure to understand an answer into a tracker problem, wherever it shows up.</summary>
    public static bool IsUnusable(Exception exception) =>
        exception is HttpRequestException or JsonException or TaskCanceledException or KeyNotFoundException or FormatException or InvalidOperationException;

    private static JsonElement[] Items(JsonElement list) => list.ValueKind == JsonValueKind.Array ? [.. list.EnumerateArray()] : [];

    private static Dictionary<string, int> Counts(JsonElement list) =>
        list.EnumerateArray().ToDictionary(item => item.GetProperty("difficulty").GetString()!, item => item.GetProperty("count").GetInt32());

    private static LeetCodeSubmission Submission(JsonElement item, string slug) => new()
    {
        Id = long.Parse(Text(item, "id")!, CultureInfo.InvariantCulture),
        ProblemSlug = slug,
        At = Time(item.GetProperty("timestamp")),
        Result = Text(item, "statusDisplay") ?? "Unknown",
        Language = Text(item, "langName") ?? Text(item, "lang"),
        Runtime = Known(Text(item, "runtime")),
        Memory = Known(Text(item, "memory")),
    };

    private static string? Text(JsonElement item, string name) =>
        item.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.String or JsonValueKind.Number ? value.ToString() : null;

    private static string? Known(string? value) => string.IsNullOrWhiteSpace(value) || value == "N/A" ? null : value;

    private static int Number(JsonElement value) => int.Parse(value.ToString(), CultureInfo.InvariantCulture);

    private static Difficulty Level(JsonElement question) => Enum.Parse<Difficulty>(question.GetProperty("difficulty").GetString()!, ignoreCase: true);

    /// <summary>LeetCode writes times as seconds in some places and as text in others.</summary>
    private static DateTimeOffset Time(JsonElement value) => long.TryParse(value.ToString(), CultureInfo.InvariantCulture, out var seconds)
        ? DateTimeOffset.FromUnixTimeSeconds(seconds)
        : DateTimeOffset.Parse(value.ToString(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);
}
