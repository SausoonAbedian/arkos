using Azure;
using Azure.Core;
using Azure.Storage;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;

namespace Arkos.Api.Backups;

/// <summary>
/// Where the backups go: a storage of their own. On the live site it lets the API add new files and nothing else, so
/// whoever breaks into the site can't read, change or delete a backup there, and neither can the API itself. That is why
/// nothing here lists or reads.
/// </summary>
public sealed class BackupStore(IConfiguration config, TokenCredential azure)
{
    /// <summary>The live site's storage. The API proves who it is with its own identity in Azure, not with a key.</summary>
    private const string Address = "Backups:Address";

    /// <summary>On a development machine: a container beside the site's other files, made here if it isn't there yet.</summary>
    private const string LocalContainer = "Backups:LocalContainer";

    /// <summary>The most that Azure takes in one request.</summary>
    private const long MostInOneRequest = 5000L * 1024 * 1024;

    /// <summary>
    /// Stores a file under a name that isn't taken yet. It is sent in one request together with its checksum, and Azure
    /// only says yes when what arrived has the same one. So a file that is there is whole, and needs no reading back.
    /// </summary>
    public async Task AddAsync(string name, Stream file, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(file);
        if (file.Length > MostInOneRequest)
        {
            throw new BackupRefusedException("it is too large to be sent in one piece");
        }

        file.Position = 0;
        await (await ContainerAsync(ct)).GetBlobClient(name).UploadAsync(
            file,
            new BlobUploadOptions
            {
                // Never over another file. The live storage would refuse that anyway.
                Conditions = new BlobRequestConditions { IfNoneMatch = ETag.All },
                HttpHeaders = new BlobHttpHeaders { ContentType = "application/zip" },
                TransferOptions = new StorageTransferOptions { InitialTransferSize = MostInOneRequest, MaximumTransferSize = MostInOneRequest, MaximumConcurrency = 1 },
                TransferValidation = new UploadTransferValidationOptions { ChecksumAlgorithm = StorageChecksumAlgorithm.MD5 },
            },
            ct);
    }

    private async Task<BlobContainerClient> ContainerAsync(CancellationToken ct)
    {
        if (config[Address] is { Length: > 0 } address)
        {
            return new BlobContainerClient(new Uri(address), azure);
        }

        if (config[LocalContainer] is not { Length: > 0 } name || config.GetConnectionString("Blobs") is not { Length: > 0 } storage)
        {
            throw new BackupRefusedException("no backup storage is set");
        }

        var container = new BlobContainerClient(storage, name);
        await container.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        return container;
    }
}
