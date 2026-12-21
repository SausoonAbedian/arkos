using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Photos;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Content;

public sealed class ContentService(ArkosDbContext db, TimeProvider clock, EventLog log)
{
    public async Task<ContentPage> GetAsync(string key, CancellationToken ct) =>
        await db.ContentPages.AsNoTracking().SingleOrDefaultAsync(page => page.Key == key, ct) ?? new ContentPage { Key = key };

    /// <summary>Saves the draft, unless someone else saved since this version was read. Returns the new version.</summary>
    public async Task<int?> SaveDraftAsync(string key, ContentBody draft, int basedOn, CancellationToken ct)
    {
        var page = await db.ContentPages.SingleOrDefaultAsync(candidate => candidate.Key == key, ct);
        if ((page?.DraftVersion ?? 0) != basedOn)
        {
            return null;
        }

        if (page is null)
        {
            page = new ContentPage { Key = key };
            db.Add(page);
        }

        page.Draft = draft;
        page.DraftVersion = basedOn + 1;
        try
        {
            await db.SaveChangesAsync(ct);
            return page.DraftVersion;
        }
        catch (DbUpdateException)
        {
            // Both windows saved at the same moment, and the other one won.
            return null;
        }
    }

    /// <summary>Shows the draft to visitors, unless it isn't the version the person publishing was looking at.</summary>
    public async Task<bool> PublishAsync(string key, int version, CancellationToken ct)
    {
        var page = await db.ContentPages.SingleOrDefaultAsync(candidate => candidate.Key == key, ct);
        if (page is null || page.DraftVersion != version)
        {
            return false;
        }

        page.Published = page.Draft;
        page.PublishedVersion = page.DraftVersion;
        page.PublishedAt = clock.GetUtcNow();
        log.Add(EntryLevel.Important, LogWords.Content, LogWords.Published, $"{char.ToUpperInvariant(key[0])}{key[1..]}, version {page.PublishedVersion}");
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<ContactDetails> GetContactAsync(CancellationToken ct) =>
        await db.ContactDetails.AsNoTracking().SingleOrDefaultAsync(ct) ?? new ContactDetails();

    public async Task SaveContactAsync(ContactDetails contact, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(contact);
        var saved = await db.ContactDetails.SingleOrDefaultAsync(ct);
        if (saved is null)
        {
            saved = new ContactDetails();
            db.Add(saved);
        }

        (saved.Email, saved.LinkedIn, saved.GitHub) = (Clean(contact.Email), Clean(contact.LinkedIn), Clean(contact.GitHub));
        log.AddIfChanged(EntryLevel.Important, LogWords.Content, LogWords.SettingsSaved, "Contact changed");
        await db.SaveChangesAsync(ct);
    }

    /// <summary>The sizes of the photos a page uses, so the browser can leave room for them.</summary>
    public async Task<IReadOnlyDictionary<Guid, PhotoSize>> PhotosInAsync(ContentBody body, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(body);
        var ids = body.AllBlocks().Select(block => block.PhotoId).OfType<Guid>().ToHashSet();
        return ids.Count == 0
            ? new Dictionary<Guid, PhotoSize>()
            : await db.Photos.Where(photo => ids.Contains(photo.Id)).ToDictionaryAsync(photo => photo.Id, photo => new PhotoSize(photo.Width, photo.Height), ct);
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
