using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Logs;

/// <summary>Where the rest of the API writes into the long-term log.</summary>
public sealed class EventLog(ArkosDbContext db, TimeProvider clock, LogKeeper keeper)
{
    /// <summary>
    /// For an event that is a change: the entry joins what is being saved, so it is stored with the change or not at all,
    /// and the log never says something that didn't happen.
    /// </summary>
    public LogEntry Add(EntryLevel level, string area, string name, string details = "")
    {
        var entry = LogEntry.Create(clock.GetUtcNow(), level, area, name, details);
        db.Add(entry);
        return entry;
    }

    /// <summary>The same, but only when something is about to be saved: saving what was already there is no event.</summary>
    public void AddIfChanged(EntryLevel level, string area, string name, string details)
    {
        if (db.ChangeTracker.HasChanges())
        {
            Add(level, area, name, details);
        }
    }

    /// <summary>For an event that changes nothing itself, such as a sign-in. It is written at once, and waits if the database is away.</summary>
    public Task WriteAsync(EntryLevel level, string area, string name, string details, CancellationToken ct) =>
        keeper.WriteAsync(LogEntry.Create(clock.GetUtcNow(), level, area, name, details), ct);

    /// <summary>A failed sign-in, of which at most ten an hour get a line of their own.</summary>
    public Task SignInFailedAsync(string name, string details, CancellationToken ct) => keeper.SignInFailedAsync(name, details, ct);

    /// <summary>A wrong code for a restore or a new backup key, of which at most ten an hour get a line of their own.</summary>
    public Task WrongBackupCodeAsync(string details, CancellationToken ct) => keeper.WrongBackupCodeAsync(details, ct);

    /// <summary>
    /// Notes how an update that runs by itself went, to be saved by the caller. A failure gets a line once, and again only when
    /// its reason changes, or every try of a broken LeetCode session would add one. Its first success afterwards gets a line too.
    /// The log itself remembers how the last one went, so a restart doesn't repeat anything.
    /// </summary>
    /// <param name="area">Where it shows in the log.</param>
    /// <param name="what">What was updated, such as "LeetCode".</param>
    /// <param name="problem">Why it failed, in a few words, or null when it worked.</param>
    /// <param name="ct">Stops the lookup.</param>
    public async Task NoteUpdateAsync(string area, string what, string? problem, CancellationToken ct)
    {
        var ofThis = db.LogEntries.AsNoTracking().Where(entry =>
            entry.Area == area && (entry.Event == LogWords.UpdateFailed || entry.Event == LogWords.UpdateWorksAgain) && entry.Details.StartsWith(what + ","));
        var last = await ofThis.OrderByDescending(entry => entry.At).ThenByDescending(entry => entry.Id).FirstOrDefaultAsync(ct);
        var failing = last?.Event == LogWords.UpdateFailed;
        if (problem is not null)
        {
            var details = $"{what}, {problem}";
            if (!failing || last!.Details != details)
            {
                Add(EntryLevel.Warning, area, LogWords.UpdateFailed, details);
            }
        }
        else if (failing)
        {
            // Since the first failure in a row, whatever its reason was then.
            var lastGood = await ofThis.Where(entry => entry.Event == LogWords.UpdateWorksAgain).MaxAsync(entry => (DateTimeOffset?)entry.At, ct);
            var since = await ofThis.Where(entry => lastGood == null || entry.At > lastGood).MinAsync(entry => entry.At, ct);
            Add(EntryLevel.Info, area, LogWords.UpdateWorksAgain, $"{what}, after {LogWords.Lasting(clock.GetUtcNow() - since)}");
        }
    }
}
