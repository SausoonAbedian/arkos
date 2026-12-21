using System.Formats.Tar;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;

namespace Arkos.Api.Visits;

public enum CountryFileProblem
{
    /// <summary>MaxMind doesn't accept the account number and license key.</summary>
    KeyRefused,
    RateLimited,
    /// <summary>No answer, or not a file that can be used.</summary>
    Unreachable,
}

/// <summary>
/// Keeps MaxMind's GeoLite country file up to date. It is downloaded by each installation for itself and kept in
/// private storage, because the license doesn't allow passing it on. The newest replaces the one before it.
/// </summary>
public sealed partial class CountryFileUpdater(
    Countries countries, IHttpClientFactory clients, IConfiguration config, TimeProvider clock, IServiceScopeFactory scopes, DatabaseMigrator database,
    ILogger<CountryFileUpdater> logger) : BackgroundService
{
    public const string ClientName = "country-file";
    private const string Address = "geoip/databases/GeoLite2-Country/download?suffix=tar.gz";
    private const int MostBytes = 100 * 1024 * 1024;
    private const string PublishedAt = "publishedat";
    private static readonly TimeSpan CheckEvery = TimeSpan.FromHours(24);
    private static readonly TimeSpan RetryAfter = TimeSpan.FromHours(1);

    /// <summary>MaxMind publishes twice a week.</summary>
    private static readonly TimeSpan OldEnough = TimeSpan.FromDays(5);

    private readonly string? _account = config["Countries:MaxMindAccount"];
    private readonly string? _key = config["Countries:MaxMindKey"];

    /// <summary>When MaxMind published the file in use, as its server writes it.</summary>
    private string? _published;

    public bool HasKey => !string.IsNullOrWhiteSpace(_account) && !string.IsNullOrWhiteSpace(_key);

    public DateTimeOffset? CheckedAt { get; private set; }

    public CountryFileProblem? Problem { get; private set; }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await TryAsync(UseSavedAsync, stoppingToken);
        while (HasKey && !stoppingToken.IsCancellationRequested)
        {
            Problem = await TryAsync(UpdateAsync, stoppingToken);
            CheckedAt = clock.GetUtcNow();
            await TryAsync(NoteAsync, stoppingToken);
            await Task.Delay(Problem is null ? CheckEvery : RetryAfter, clock, stoppingToken);
        }
    }

    /// <summary>Nothing here may stop the site: without a file, countries are simply unknown.</summary>
    private async Task<CountryFileProblem?> TryAsync(Func<CancellationToken, Task<CountryFileProblem?>> step, CancellationToken ct)
    {
        try
        {
            return await step(ct);
        }
#pragma warning disable CA1031
        catch (Exception exception) when (!ct.IsCancellationRequested)
#pragma warning restore CA1031
        {
            LogFailure(logger, exception);
            return CountryFileProblem.Unreachable;
        }
    }

    /// <summary>For the long-term log: a failure once, and that it works again. The file itself doesn't need the database, so this doesn't wait long for it.</summary>
    private async Task<CountryFileProblem?> NoteAsync(CancellationToken ct)
    {
        await database.Done.WaitAsync(TimeSpan.FromMinutes(1), ct);
        await using var scope = scopes.CreateAsyncScope();
        var reason = Problem switch
        {
            null => null,
            CountryFileProblem.KeyRefused => "MaxMind refuses the account number and license key",
            CountryFileProblem.RateLimited => "MaxMind's daily limit is used up",
            _ => "the file couldn't be downloaded",
        };
        await scope.ServiceProvider.GetRequiredService<EventLog>().NoteUpdateAsync(LogWords.Visits, "Country file", reason, ct);
        await scope.ServiceProvider.GetRequiredService<ArkosDbContext>().SaveChangesAsync(ct);
        return null;
    }

    private async Task<CountryFileProblem?> UseSavedAsync(CancellationToken ct)
    {
        try
        {
            var saved = (await Saved().DownloadContentAsync(ct)).Value;
            countries.Use(saved.Content.ToArray());
            _published = saved.Details.Metadata.TryGetValue(PublishedAt, out var published) ? published : null;
        }
        catch (RequestFailedException exception) when (exception.Status == (int)HttpStatusCode.NotFound)
        {
            // The first start: there is none yet.
        }

        return null;
    }

    private async Task<CountryFileProblem?> UpdateAsync(CancellationToken ct)
    {
        // Asking for the date doesn't count toward the daily number of downloads.
        var (check, isStorage) = await SendAsync(HttpMethod.Head, ct);
        using var _ = check;
        if (!isStorage && Refusal(check) is { } refusal)
        {
            return refusal;
        }

        // The storage may answer only to real downloads. Then the age of the file has to do.
        var newest = check.StatusCode == HttpStatusCode.OK ? check.Content.Headers.LastModified?.ToString("O") : null;
        if (countries.FileDate is { } date && (newest is null ? clock.GetUtcNow() - date < OldEnough : newest == _published))
        {
            return null;
        }

        var (download, fromStorage) = await SendAsync(HttpMethod.Get, ct);
        using var __ = download;
        if (Refusal(download) is { } downloadRefusal)
        {
            return fromStorage ? CountryFileProblem.Unreachable : downloadRefusal;
        }

        var file = await UnpackAsync(await download.Content.ReadAsStreamAsync(ct), ct);
        // Tried before it replaces the working one.
        countries.Use(file);
        await Container().CreateIfNotExistsAsync(PublicAccessType.None, cancellationToken: ct);
        await Saved().UploadAsync(
            new BinaryData(file), new BlobUploadOptions { Metadata = new Dictionary<string, string> { [PublishedAt] = newest ?? "" } }, ct);
        _published = newest;
        LogUpdated(logger, countries.FileDate);
        return null;
    }

    private async Task<(HttpResponseMessage Response, bool IsStorage)> SendAsync(HttpMethod method, CancellationToken ct)
    {
        var client = clients.CreateClient(ClientName);
        using var request = new HttpRequestMessage(method, new Uri(Address, UriKind.Relative));
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{_account}:{_key}")));
        var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        if (response.StatusCode is not (HttpStatusCode.Found or HttpStatusCode.RedirectMethod or HttpStatusCode.TemporaryRedirect) || response.Headers.Location is not { IsAbsoluteUri: true } location)
        {
            return (response, false);
        }

        // The file itself is on another company's storage. The key stays behind.
        response.Dispose();
        if (location.Scheme != Uri.UriSchemeHttps && location.Host != client.BaseAddress!.Host)
        {
            throw new HttpRequestException("The download leads to an address that isn't secure.");
        }

        using var next = new HttpRequestMessage(method, location);
        return (await client.SendAsync(next, HttpCompletionOption.ResponseHeadersRead, ct), true);
    }

    private static CountryFileProblem? Refusal(HttpResponseMessage response) => response.StatusCode switch
    {
        HttpStatusCode.OK => null,
        HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => CountryFileProblem.KeyRefused,
        HttpStatusCode.TooManyRequests => CountryFileProblem.RateLimited,
        _ => CountryFileProblem.Unreachable,
    };

    /// <summary>Takes the one database out of the archive, and nothing else.</summary>
    private static async Task<byte[]> UnpackAsync(Stream archive, CancellationToken ct)
    {
        await using var unzipped = new GZipStream(archive, CompressionMode.Decompress);
        await using var tar = new TarReader(unzipped);
        while (await tar.GetNextEntryAsync(cancellationToken: ct) is { } entry)
        {
            if (entry.Name.EndsWith(".mmdb", StringComparison.Ordinal) && entry.DataStream is { Length: > 0 and <= MostBytes } data)
            {
                using var file = new MemoryStream();
                await data.CopyToAsync(file, ct);
                return file.ToArray();
            }
        }

        throw new InvalidDataException("The archive has no country file in it.");
    }

    private BlobClient Saved() => Container().GetBlobClient("country.mmdb");

    private BlobContainerClient Container() => new(
        config.GetConnectionString("Blobs") ?? throw new InvalidOperationException("The connection string 'Blobs' is not set."), config["Countries:Container"] ?? "countries");

    [LoggerMessage(LogLevel.Warning, "The country file couldn't be read or updated.")]
    private static partial void LogFailure(ILogger logger, Exception exception);

    [LoggerMessage(LogLevel.Information, "Using the country file of {Date}.")]
    private static partial void LogUpdated(ILogger logger, DateTimeOffset? date);
}
