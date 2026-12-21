using Arkos.Api.Data;
using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Photos;

public sealed class PhotoService(ArkosDbContext db, PhotoStorage storage, TimeProvider clock)
{
    /// <summary>Photos this new may still be waiting for their draft to be saved.</summary>
    private static readonly TimeSpan Grace = TimeSpan.FromDays(1);

    public async Task<Photo> AddAsync(ProcessedPhoto picture, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(picture);
        var photo = new Photo { Id = Guid.NewGuid(), Width = picture.Width, Height = picture.Height, AddedAt = clock.GetUtcNow() };
        await storage.SaveAsync(photo.Id, picture, ct);
        db.Photos.Add(photo);
        await db.SaveChangesAsync(ct);
        return photo;
    }

    /// <summary>Deletes photos that no page uses any more, neither in its draft nor in what visitors see.</summary>
    public async Task RemoveUnusedAsync(CancellationToken ct)
    {
        var pages = await db.ContentPages.AsNoTracking().ToListAsync(ct);
        var used = pages.SelectMany(page => page.Draft.AllBlocks().Concat(page.Published?.AllBlocks() ?? []))
            .Select(block => block.PhotoId).OfType<Guid>().ToHashSet();
        var before = clock.GetUtcNow() - Grace;
        foreach (var photo in await db.Photos.Where(photo => photo.AddedAt < before && !used.Contains(photo.Id)).ToListAsync(ct))
        {
            await storage.DeleteAsync(photo.Id, ct);
            db.Photos.Remove(photo);
        }

        await db.SaveChangesAsync(ct);
    }
}

/// <summary>Keeps the pictures in Azure Blob Storage, or in its emulator during development.</summary>
public sealed class PhotoStorage(IConfiguration config)
{
    public static readonly IReadOnlyList<string> Sizes = ["large", "small"];

    private readonly Lazy<BlobContainerClient> _container = new(() => new BlobContainerClient(
        config.GetConnectionString("Blobs") ?? throw new InvalidOperationException("The connection string 'Blobs' is not set."), "photos"));

    public async Task SaveAsync(Guid id, ProcessedPhoto picture, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(picture);
        // Private: only this API reads them, and passes them on.
        await _container.Value.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        await Blob(id, "large").UploadAsync(new BinaryData(picture.Large), ct);
        await Blob(id, "small").UploadAsync(new BinaryData(picture.Small), ct);
    }

    /// <summary>Stores one size of a picture as it is, for a photo that comes back from a backup.</summary>
    public async Task PutAsync(Guid id, string size, Stream picture, CancellationToken ct)
    {
        await _container.Value.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        await Blob(id, size).UploadAsync(picture, overwrite: true, ct);
    }

    public async Task<Stream?> OpenAsync(Guid id, string size, CancellationToken ct)
    {
        try
        {
            return (await Blob(id, size).DownloadStreamingAsync(cancellationToken: ct)).Value.Content;
        }
        catch (RequestFailedException exception) when (exception.Status == StatusCodes.Status404NotFound)
        {
            return null;
        }
    }

    public async Task DeleteAsync(Guid id, CancellationToken ct)
    {
        foreach (var size in Sizes)
        {
            await Blob(id, size).DeleteIfExistsAsync(cancellationToken: ct);
        }
    }

    private BlobClient Blob(Guid id, string size) => _container.Value.GetBlobClient($"{id:N}/{size}.webp");
}
