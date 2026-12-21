using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;

namespace Arkos.Api.Logs;

/// <param name="DownSince">Since when the database has been unreachable, if it is.</param>
/// <param name="Entries">What couldn't be written yet, in the order it happened.</param>
public sealed record Waiting(DateTimeOffset? DownSince, IReadOnlyList<LogEntry> Entries);

/// <summary>
/// Where log entries wait while the database is away: one small file in private storage, beside the photos. A restart of
/// the server loses nothing that way. It is deleted as soon as its entries are in the log.
/// </summary>
public sealed class WaitingFile(IConfiguration config)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    private readonly Lazy<BlobContainerClient> _container = new(() => new BlobContainerClient(
        config.GetConnectionString("Blobs") ?? throw new InvalidOperationException("The connection string 'Blobs' is not set."),
        config["Logs:Container"] ?? "logs"));

    public async Task<Waiting?> ReadAsync(CancellationToken ct)
    {
        try
        {
            var saved = await File().DownloadContentAsync(ct);
            return saved.Value.Content.ToObjectFromJson<Waiting>(Json);
        }
        catch (RequestFailedException exception) when (exception.Status == (int)HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public async Task SaveAsync(Waiting waiting, CancellationToken ct)
    {
        await _container.Value.CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        await File().UploadAsync(BinaryData.FromObjectAsJson(waiting, Json), overwrite: true, ct);
    }

    public async Task DeleteAsync(CancellationToken ct) => await File().DeleteIfExistsAsync(cancellationToken: ct);

    private BlobClient File() => _container.Value.GetBlobClient("waiting.json");
}
