using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Trackers;

public interface ITracker
{
    TrackerKind Kind { get; }

    /// <summary>
    /// Brings the saved numbers up to date. Returns a problem that only touched part of them, or throws when the page
    /// has to keep its old ones.
    /// </summary>
    Task<TrackerProblem?> RefreshAsync(TrackerSettings settings, IProgress<string> progress, CancellationToken ct);
}

public sealed class GitHubTracker(ArkosDbContext db, GitHubClient gitHub, TrackerOptions options) : ITracker
{
    public TrackerKind Kind => TrackerKind.GitHub;

    public async Task<TrackerProblem?> RefreshAsync(TrackerSettings settings, IProgress<string> progress, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(settings);
        var user = settings.GitHubUser!;
        var found = await gitHub.GetRepositoriesAsync(user, ct);
        var saved = await db.Repositories.ToDictionaryAsync(repository => repository.Id, ct);
        foreach (var repository in found)
        {
            if (!saved.TryGetValue(repository.Id, out var own))
            {
                own = new Repository { Id = repository.Id, Name = repository.Name, Address = repository.HtmlUrl };
                db.Add(own);
                saved.Add(own.Id, own);
            }

            own.Name = repository.Name;
            own.Description = repository.Description;
            own.Address = repository.HtmlUrl;
            own.Homepage = IsWebAddress(repository.Homepage) ? repository.Homepage : null;
            own.Stars = repository.StargazersCount;
            own.Forks = repository.ForksCount;
            own.IsFork = repository.Fork;
            own.IsArchived = repository.Archived;
            own.Topics = [.. repository.Topics ?? []];
            own.PushedAt = repository.PushedAt ?? DateTimeOffset.UnixEpoch;
            own.Position = options.PlaceOf(own.Name);
        }

        // Deleted, or made private: either way it has to leave the site.
        var gone = saved.Values.Where(own => found.All(repository => repository.Id != own.Id)).ToList();
        db.Repositories.RemoveRange(gone);
        await db.SaveChangesAsync(ct);

        await AddLanguagesAsync(user, ct);
        return null;
    }

    /// <summary>One request per repository, so only for those on the page, and only after something was pushed.</summary>
    public async Task AddLanguagesAsync(string user, CancellationToken ct)
    {
        var waiting = await db.Repositories
            .Where(repository => repository.Position != null && (repository.LanguagesAt == null || repository.LanguagesAt != repository.PushedAt))
            .OrderBy(repository => repository.Position).ToListAsync(ct);
        foreach (var repository in waiting)
        {
            repository.Languages = await gitHub.GetLanguagesAsync(user, repository.Name, ct);
            repository.LanguagesAt = repository.PushedAt;
            await db.SaveChangesAsync(ct);
        }
    }

    private static bool IsWebAddress(string? address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp);
}
