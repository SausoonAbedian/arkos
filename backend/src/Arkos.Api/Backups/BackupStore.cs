using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;

namespace Arkos.Api.Backups;

/// <summary>Who or what made a backup.</summary>
public enum BackupBy
{
    Daily,
    You,
    BeforeRestore,
}

/// <param name="Recipient">The half of the backup key that locks. It can't open anything.</param>
/// <param name="Since">When this key was set.</param>
public sealed record BackupKey(string Recipient, DateTimeOffset Since);

/// <param name="Name">The file's name, which is also how the page asks for it.</param>
/// <param name="Size">Of the locked file, in bytes.</param>
public sealed record StoredBackup(string Name, DateTimeOffset MadeAt, BackupBy By, string Version, int Photos, long Size);

public sealed record FailedBackup(DateTimeOffset At, BackupBy By, string Reason);

/// <summary>
/// Where the locked backups lie: a private container of their own, beside the photos. The public half of the backup key
/// lies there too and not in the database, so a restore can't bring back an old one, and it outlives a lost database
/// together with the backups it locked.
/// </summary>
public sealed partial class BackupStore(IConfiguration config, TimeProvider clock)
{
    /// <summary>Backups older than this go, except the newest few.</summary>
    public static readonly TimeSpan KeptFor = TimeSpan.FromDays(30);

    /// <summary>However old they are, this many good backups always stay.</summary>
    public const int AlwaysKept = 7;

    private const string Files = "files/";
    private const string Failures = "failed/";
    private static readonly TimeSpan Unfinished = TimeSpan.FromHours(1);

    private readonly Lazy<BlobContainerClient> _container = new(() => new BlobContainerClient(
        config.GetConnectionString("Blobs") ?? throw new InvalidOperationException("The connection string 'Blobs' is not set."),
        config["Backups:Container"] ?? "backups"));

    public static bool IsName(string? name) => name is not null && Name().IsMatch(name);

    public async Task<BackupKey?> KeyAsync(CancellationToken ct)
    {
        try
        {
            return (await Key().DownloadContentAsync(ct)).Value.Content.ToObjectFromJson<BackupKey>(JsonSerializerOptions.Web);
        }
        catch (RequestFailedException exception) when (exception.Status == StatusCodes.Status404NotFound)
        {
            return null;
        }
    }

    public async Task SetKeyAsync(BackupKey key, CancellationToken ct)
    {
        await _container.Value.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        await Key().UploadAsync(BinaryData.FromObjectAsJson(key, JsonSerializerOptions.Web), overwrite: true, ct);
    }

    /// <summary>The good backups, newest first. One that was never read back and checked is not among them.</summary>
    public async Task<List<StoredBackup>> ListAsync(CancellationToken ct)
    {
        var found = new List<StoredBackup>();
        await foreach (var blob in BlobsAsync(Files, ct))
        {
            if (Read(blob) is { } backup)
            {
                found.Add(backup);
            }
        }

        return [.. found.OrderByDescending(backup => backup.MadeAt)];
    }

    public async Task<List<FailedBackup>> FailedAsync(CancellationToken ct)
    {
        var found = new List<FailedBackup>();
        await foreach (var blob in BlobsAsync(Failures, ct))
        {
            var content = await _container.Value.GetBlobClient(blob.Name).DownloadContentAsync(ct);
            found.Add(content.Value.Content.ToObjectFromJson<FailedBackup>(JsonSerializerOptions.Web)!);
        }

        return [.. found.OrderByDescending(failed => failed.At)];
    }

    /// <summary>
    /// Stores one backup: <paramref name="write"/> writes the locked file, which is then read back whole and compared.
    /// Only after that does it count as a backup.
    /// </summary>
    /// <param name="madeAt">The moment it shows the site at.</param>
    /// <param name="by">Who or what made it.</param>
    /// <param name="version">The site's version.</param>
    /// <param name="write">Writes the locked file and returns how many photos it holds.</param>
    /// <param name="ct">Stops it.</param>
    public async Task<StoredBackup> SaveAsync(DateTimeOffset madeAt, BackupBy by, string version, Func<Stream, Task<int>> write, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(write);
        await _container.Value.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        var blob = await FreeNameAsync(madeAt, ct);
        int photos;
        byte[] written;
        await using (var file = await blob.OpenWriteAsync(overwrite: true, cancellationToken: ct))
        {
            using var hash = SHA256.Create();
            await using (var hashed = new CryptoStream(file, hash, CryptoStreamMode.Write, leaveOpen: true))
            {
                photos = await write(hashed);
            }

            written = hash.Hash!;
        }

        byte[] stored;
        await using (var back = (await blob.DownloadStreamingAsync(cancellationToken: ct)).Value.Content)
        {
            stored = await SHA256.HashDataAsync(back, ct);
        }

        if (!stored.AsSpan().SequenceEqual(written))
        {
            await blob.DeleteIfExistsAsync(cancellationToken: ct);
            throw new IOException("The stored backup is not what was written.");
        }

        await blob.SetMetadataAsync(
            new Dictionary<string, string>
            {
                ["made"] = madeAt.UtcDateTime.ToString("O", CultureInfo.InvariantCulture),
                ["by"] = by.ToString(),
                ["version"] = Uri.EscapeDataString(version),
                ["photos"] = photos.ToString(CultureInfo.InvariantCulture),
                ["checked"] = "1",
            },
            cancellationToken: ct);
        var size = (await blob.GetPropertiesAsync(cancellationToken: ct)).Value.ContentLength;
        return new StoredBackup(blob.Name[Files.Length..], madeAt.ToUniversalTime(), by, version, photos, size);
    }

    /// <summary>The locked file, or null when there is none of that name.</summary>
    public async Task<(Stream Content, long Size)?> OpenAsync(string name, CancellationToken ct)
    {
        if (!IsName(name))
        {
            return null;
        }

        try
        {
            var file = (await _container.Value.GetBlobClient(Files + name).DownloadStreamingAsync(cancellationToken: ct)).Value;
            return (file.Content, file.Details.ContentLength);
        }
        catch (RequestFailedException exception) when (exception.Status == StatusCodes.Status404NotFound)
        {
            return null;
        }
    }

    public async Task NoteFailureAsync(FailedBackup failed, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(failed);
        await _container.Value.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        var name = $"{Failures}{failed.At.UtcDateTime.ToString("yyyyMMdd-HHmmssfff", CultureInfo.InvariantCulture)}.json";
        await _container.Value.GetBlobClient(name).UploadAsync(BinaryData.FromObjectAsJson(failed, JsonSerializerOptions.Web), overwrite: true, ct);
    }

    /// <summary>
    /// Removes what is older than <see cref="KeptFor"/>, but never the newest <see cref="AlwaysKept"/> good backups. Called
    /// after a good backup only, so while backups fail nothing goes.
    /// </summary>
    public async Task RemoveOldAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var good = await ListAsync(ct);
        foreach (var old in good.Skip(AlwaysKept).Where(backup => now - backup.MadeAt > KeptFor))
        {
            await _container.Value.DeleteBlobIfExistsAsync(Files + old.Name, cancellationToken: ct);
        }

        var names = good.Select(backup => Files + backup.Name).ToHashSet(StringComparer.Ordinal);
        await foreach (var blob in BlobsAsync("", ct))
        {
            var age = now - (blob.Properties.LastModified ?? now);
            var leftover = blob.Name.StartsWith(Files, StringComparison.Ordinal) && !names.Contains(blob.Name) && age > Unfinished;
            if (leftover || (blob.Name.StartsWith(Failures, StringComparison.Ordinal) && age > KeptFor))
            {
                await _container.Value.DeleteBlobIfExistsAsync(blob.Name, cancellationToken: ct);
            }
        }
    }

    private static StoredBackup? Read(BlobItem blob)
    {
        var name = blob.Name[Files.Length..];
        var about = blob.Metadata;
        if (!IsName(name) || about is null || !about.TryGetValue("checked", out var isChecked) || isChecked != "1")
        {
            return null;
        }

        return DateTimeOffset.TryParse(about.TryGetValue("made", out var made) ? made : null, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var madeAt)
            && Enum.TryParse<BackupBy>(about.TryGetValue("by", out var by) ? by : null, out var who)
            ? new StoredBackup(
                name, madeAt.ToUniversalTime(), who, Uri.UnescapeDataString(about.TryGetValue("version", out var version) ? version : ""),
                int.TryParse(about.TryGetValue("photos", out var photos) ? photos : null, NumberStyles.None, CultureInfo.InvariantCulture, out var count) ? count : 0,
                blob.Properties.ContentLength ?? 0)
            : null;
    }

    private async IAsyncEnumerable<BlobItem> BlobsAsync(string prefix, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        var blobs = _container.Value.GetBlobsAsync(BlobTraits.Metadata, BlobStates.None, prefix, ct).GetAsyncEnumerator(ct);
        await using (blobs)
        {
            while (true)
            {
                try
                {
                    if (!await blobs.MoveNextAsync())
                    {
                        yield break;
                    }
                }
                catch (RequestFailedException exception) when (exception.Status == StatusCodes.Status404NotFound)
                {
                    // No container yet: nothing was ever stored.
                    yield break;
                }

                yield return blobs.Current;
            }
        }
    }

    private async Task<BlobClient> FreeNameAsync(DateTimeOffset madeAt, CancellationToken ct)
    {
        var start = $"{Files}arkos-backup-{madeAt.UtcDateTime.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture)}";
        for (var number = 1; ; number++)
        {
            var blob = _container.Value.GetBlobClient($"{start}{(number == 1 ? "" : $"-{number.ToString(CultureInfo.InvariantCulture)}")}.zip.age");
            if (!await blob.ExistsAsync(ct))
            {
                return blob;
            }
        }
    }

    private BlobClient Key() => _container.Value.GetBlobClient("key.json");

    [GeneratedRegex(@"^arkos-backup-\d{8}-\d{6}(-\d{1,3})?\.zip\.age\z")]
    private static partial Regex Name();
}
