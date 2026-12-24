using System.Text.RegularExpressions;

namespace Arkos.Api.Trackers;

/// <summary>Whose work the site follows, how often it looks, and what it shows of it: "Trackers" in appsettings.json.</summary>
public sealed partial class TrackerOptions
{
    /// <summary>GitHub allows 60 anonymous requests an hour, so looking more often than this could use them up.</summary>
    public const int ShortestInterval = 30;
    public const int LongestInterval = 7 * 24 * 60;

    /// <summary>Each shown repository can cost a request to GitHub too.</summary>
    public const int MostProjects = 24;

    private TrackerOptions(string? gitHubUser, string? leetCodeUser, int intervalMinutes, IReadOnlyList<string> projects) =>
        (GitHubUser, LeetCodeUser, IntervalMinutes, Projects) = (gitHubUser, leetCodeUser, intervalMinutes, projects);

    /// <summary>Null while nobody is followed there.</summary>
    public string? GitHubUser { get; }

    public string? LeetCodeUser { get; }

    public int IntervalMinutes { get; }

    /// <summary>The names of the repositories on the Projects page, in its order.</summary>
    public IReadOnlyList<string> Projects { get; }

    public string? UserFor(TrackerKind kind) => kind == TrackerKind.GitHub ? GitHubUser : LeetCodeUser;

    /// <summary>A repository's place on the Projects page, or null when it isn't shown there.</summary>
    public int? PlaceOf(string repository)
    {
        for (var i = 0; i < Projects.Count; i++)
        {
            if (Projects[i].Equals(repository, StringComparison.OrdinalIgnoreCase))
            {
                return i;
            }
        }

        return null;
    }

    /// <summary>With settings that make no sense the API doesn't start, and the version before it stays online.</summary>
    public static TrackerOptions From(IConfiguration config)
    {
        var section = config.GetSection("Trackers");
        var projects = section.GetSection(nameof(Projects)).Get<string[]>() ?? [];
        var options = new TrackerOptions(
            User(section, nameof(GitHubUser), GitHubName()), User(section, nameof(LeetCodeUser), LeetCodeName()), section.GetValue(nameof(IntervalMinutes), 60), projects);
        if (options.IntervalMinutes is < ShortestInterval or > LongestInterval)
        {
            throw Wrong(nameof(IntervalMinutes), $"it has to be between {ShortestInterval} minutes and a week");
        }

        if (projects.Length > MostProjects || projects.Any(string.IsNullOrWhiteSpace) || projects.Distinct(StringComparer.OrdinalIgnoreCase).Count() != projects.Length)
        {
            throw Wrong(nameof(Projects), $"it takes at most {MostProjects} names, each of them once");
        }

        return options;
    }

    private static string? User(IConfigurationSection section, string key, Regex rule) => section[key] switch
    {
        null or "" => null,
        { } name when rule.IsMatch(name) => name,
        _ => throw Wrong(key, "that isn't a username"),
    };

    private static InvalidOperationException Wrong(string key, string reason) => new($"The setting Trackers:{key} can't be used: {reason}.");

    [GeneratedRegex(@"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\z")]
    private static partial Regex GitHubName();

    [GeneratedRegex(@"^[A-Za-z0-9_.-]{1,60}\z")]
    private static partial Regex LeetCodeName();
}
