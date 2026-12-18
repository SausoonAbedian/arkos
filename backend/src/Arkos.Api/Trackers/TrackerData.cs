namespace Arkos.Api.Trackers;

public enum TrackerKind
{
    GitHub,
    LeetCode,
}

/// <summary>Why a refresh failed. Admin explains each one; nothing else about the failure leaves the server's log.</summary>
public enum TrackerProblem
{
    /// <summary>No answer, or not one that makes sense.</summary>
    Unreachable,
    UserNotFound,
    /// <summary>Too many requests from this address.</summary>
    RateLimited,
    /// <summary>The site answered with its check for robots instead of data.</summary>
    Blocked,
    /// <summary>The LeetCode session no longer works. The public numbers are still refreshed.</summary>
    SessionExpired,
    /// <summary>The LeetCode session belongs to someone else than the username.</summary>
    SessionOfAnotherUser,
}

public enum Difficulty
{
    Easy,
    Medium,
    Hard,
}

/// <summary>Whose work to show and how often to look. There is only ever one row.</summary>
public sealed class TrackerSettings
{
    public const int OnlyId = 1;
    public const int DefaultInterval = 60;

    /// <summary>GitHub allows 60 anonymous requests an hour, so looking more often than this could use them up.</summary>
    public const int ShortestInterval = 30;
    public const int LongestInterval = 7 * 24 * 60;

    public int Id { get; init; } = OnlyId;

    public string? GitHubUser { get; set; }

    public string? LeetCodeUser { get; set; }

    public int IntervalMinutes { get; set; } = DefaultInterval;

    /// <summary>Encrypted. It opens the whole LeetCode account, so it is never sent back to the browser or logged.</summary>
    public string? ProtectedLeetCodeSession { get; set; }

    public string? UserFor(TrackerKind kind) => kind == TrackerKind.GitHub ? GitHubUser : LeetCodeUser;
}

/// <summary>How a tracker is doing. Kept in the database, so a restart doesn't start the schedule over.</summary>
public sealed class TrackerStatus
{
    public required TrackerKind Kind { get; init; }

    public DateTimeOffset? LastTriedAt { get; set; }

    /// <summary>When the numbers on the page were last right.</summary>
    public DateTimeOffset? UpdatedAt { get; set; }

    public TrackerProblem? Problem { get; set; }
}

public sealed class Repository
{
    /// <summary>GitHub's own id, which stays the same when a repository is renamed.</summary>
    public required long Id { get; init; }

    public required string Name { get; set; }

    public string? Description { get; set; }

    public required string Address { get; set; }

    public string? Homepage { get; set; }

    public int Stars { get; set; }

    public int Forks { get; set; }

    public bool IsFork { get; set; }

    public bool IsArchived { get; set; }

    public List<string> Topics { get; set; } = [];

    /// <summary>Bytes of code per language, largest first.</summary>
    public List<LanguageShare> Languages { get; set; } = [];

    /// <summary>The push the languages were counted at, so they are only asked for again after a new one.</summary>
    public DateTimeOffset? LanguagesAt { get; set; }

    public DateTimeOffset PushedAt { get; set; }

    /// <summary>Its place on the Projects page, or null while it isn't shown there.</summary>
    public int? Position { get; set; }
}

public sealed record LanguageShare(string Name, long Bytes);

/// <summary>The totals on the LeetCode page. There is only ever one row.</summary>
public sealed class LeetCodeTotals
{
    public const int OnlyId = 1;

    public int Id { get; init; } = OnlyId;

    public int SolvedEasy { get; set; }

    public int SolvedMedium { get; set; }

    public int SolvedHard { get; set; }

    public int AllEasy { get; set; }

    public int AllMedium { get; set; }

    public int AllHard { get; set; }
}

public sealed class LeetCodeProblem
{
    /// <summary>The problem's name in its address, such as "two-sum".</summary>
    public required string Slug { get; init; }

    public required int Number { get; set; }

    public required string Title { get; set; }

    public required Difficulty Difficulty { get; set; }

    public DateTimeOffset LastSolvedAt { get; set; }

    /// <summary>The last submission LeetCode reported, and the one the saved history reaches up to.</summary>
    public DateTimeOffset? LastSubmittedAt { get; set; }

    public DateTimeOffset? HistoryUpTo { get; set; }

    public List<LeetCodeSubmission> Submissions { get; } = [];
}

/// <summary>One submission. The code itself is never asked for or stored.</summary>
public sealed class LeetCodeSubmission
{
    /// <summary>LeetCode's own id.</summary>
    public required long Id { get; init; }

    public required string ProblemSlug { get; init; }

    public required DateTimeOffset At { get; init; }

    /// <summary>"Accepted", "Wrong Answer" and so on, in LeetCode's words.</summary>
    public required string Result { get; init; }

    public string? Language { get; init; }

    public string? Runtime { get; init; }

    public string? Memory { get; init; }
}
