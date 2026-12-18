using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Arkos.Api.Trackers;

public sealed record GitHubRepository(
    long Id,
    string Name,
    string? Description,
    string HtmlUrl,
    string? Homepage,
    int StargazersCount,
    int ForksCount,
    bool Fork,
    bool Archived,
    bool Private,
    DateTimeOffset? PushedAt,
    [property: JsonPropertyName("topics")] IReadOnlyList<string>? Topics);

/// <summary>GitHub's official API, without signing in, so it can only ever see what is public.</summary>
public sealed class GitHubClient(HttpClient http)
{
    private const int PageSize = 100;
    private const int MostPages = 5;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower };

    public async Task<IReadOnlyList<GitHubRepository>> GetRepositoriesAsync(string user, CancellationToken ct)
    {
        var all = new List<GitHubRepository>();
        for (var page = 1; page <= MostPages; page++)
        {
            var found = await GetAsync<List<GitHubRepository>>($"users/{Uri.EscapeDataString(user)}/repos?type=owner&sort=pushed&per_page={PageSize}&page={page}", ct);
            // Asked for public ones only, and checked again: a private repository's name must never end up here.
            all.AddRange(found.Where(repository => !repository.Private));
            if (found.Count < PageSize)
            {
                break;
            }
        }

        return all;
    }

    public async Task<List<LanguageShare>> GetLanguagesAsync(string user, string repository, CancellationToken ct)
    {
        var bytes = await GetAsync<Dictionary<string, long>>($"repos/{Uri.EscapeDataString(user)}/{Uri.EscapeDataString(repository)}/languages", ct);
        return [.. bytes.Select(language => new LanguageShare(language.Key, language.Value)).OrderByDescending(language => language.Bytes)];
    }

    private async Task<T> GetAsync<T>(string address, CancellationToken ct)
    {
        try
        {
            using var response = await http.GetAsync(new Uri(address, UriKind.Relative), ct);
            return response.StatusCode switch
            {
                HttpStatusCode.OK => await response.Content.ReadFromJsonAsync<T>(Json, ct) ?? throw new JsonException("GitHub sent nothing."),
                HttpStatusCode.NotFound => throw new TrackerException(TrackerProblem.UserNotFound, "GitHub has no such user."),
                HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests => throw new TrackerException(TrackerProblem.RateLimited, "GitHub's limit is used up."),
                _ => throw new TrackerException(TrackerProblem.Unreachable, $"GitHub answered {(int)response.StatusCode}."),
            };
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException || (exception is TaskCanceledException && !ct.IsCancellationRequested))
        {
            throw new TrackerException(TrackerProblem.Unreachable, "GitHub didn't give a usable answer.", exception);
        }
    }
}
