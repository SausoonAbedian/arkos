using System.Globalization;

namespace Arkos.Api.Logs;

/// <summary>From least to most serious. Info is good to know, Important is a normal action worth keeping, Warning went wrong or looks suspicious.</summary>
public enum EntryLevel
{
    Info,
    Important,
    Warning,
}

/// <summary>
/// One line of the long-term log: something that happened on the site and is worth knowing a year later. It never holds a
/// visitor's address, anything that was typed at a failed sign-in, a password, a code or a key.
/// </summary>
public sealed class LogEntry
{
    public const int LongestArea = 20;
    public const int LongestEvent = 80;
    public const int LongestDetails = 300;

    /// <summary>Its own, made where the event happens, so an entry that waited in the file can't be written twice.</summary>
    public required Guid Id { get; init; }

    public required DateTimeOffset At { get; init; }

    public required EntryLevel Level { get; init; }

    public required string Area { get; init; }

    public required string Event { get; init; }

    public string Details { get; init; } = "";

    public static LogEntry Create(DateTimeOffset at, EntryLevel level, string area, string name, string details = "")
    {
        ArgumentNullException.ThrowIfNull(details);
        return new()
        {
            Id = Guid.CreateVersion7(at),
            At = at.ToUniversalTime(),
            Level = level,
            Area = area,
            Event = name,
            Details = details.Length <= LongestDetails ? details : string.Concat(details.AsSpan(0, LongestDetails - 1), "…"),
        };
    }
}

/// <summary>The words the log uses, in one place, so the same thing is always called the same.</summary>
public static class LogWords
{
    public const string SignIn = "Sign-in";
    public const string Content = "Content";
    public const string Trackers = "Trackers";
    public const string Visits = "Visits";
    public const string Logs = "Logs";
    public const string Server = "Server";
    public const string Backups = "Backups";

    public const string SignedIn = "Signed in";
    public const string SignedOut = "Signed out";
    public const string AccountCommand = "Account command on the server";
    public const string Published = "Content published";
    public const string SettingsSaved = "Settings saved";
    public const string DataRemoved = "Collected data removed";
    public const string FileDownloaded = "Log file downloaded";
    public const string NewVersion = "New version started";
    public const string Restarted = "Restarted with the same version";
    public const string WrongCode = "Right password, wrong code";
    public const string SignInFailed = "Sign-in failed";
    public const string MoreFailedSignIns = "More failed sign-ins";
    public const string AccountLocked = "Account locked";
    public const string UpdateFailed = "Update failed";
    public const string UpdateWorksAgain = "Update works again";
    public const string DatabaseUnreachable = "Database was unreachable";
    public const string OldestRemoved = "Oldest entries removed";
    public const string BackupMade = "Backup made";
    public const string BackupMadeAutomatically = "Backup made automatically";
    public const string BackupDownloaded = "Backup downloaded";
    public const string BackupFailed = "Backup failed";
    public const string BackupKeyChanged = "Backup key changed";
    public const string ContentReplaced = "Content replaced";
    public const string RestoreFailed = "Restore failed";
    public const string WrongBackupCode = "Wrong code for a restore or key change";
    public const string MoreWrongBackupCodes = "More wrong codes for a restore or key change";

    /// <summary>"5 hours 10 minutes", as a person would say it.</summary>
    public static string Lasting(TimeSpan time)
    {
        if (time < TimeSpan.FromMinutes(1))
        {
            return "less than a minute";
        }

        var parts = new List<string>();
        Add(parts, (int)time.TotalDays, "day");
        Add(parts, time.Hours, "hour");
        // Past a day, the minutes say nothing.
        if (time < TimeSpan.FromDays(1))
        {
            Add(parts, time.Minutes, "minute");
        }

        return string.Join(' ', parts);
    }

    private static void Add(List<string> parts, int count, string unit)
    {
        if (count > 0)
        {
            parts.Add(string.Create(CultureInfo.InvariantCulture, $"{count} {unit}{(count == 1 ? "" : "s")}"));
        }
    }
}
