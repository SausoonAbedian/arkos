using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Azure.Core;

namespace Arkos.Api.Performance;

/// <summary>Where Azure measures the site. Only the live site has all three; every other copy shows that it has none.</summary>
public sealed class PerformanceSettings(IConfiguration config)
{
    /// <summary>Azure's own address. Tests and previews put a stand-in here, which never gets the site's sign-in.</summary>
    public Uri Address { get; } = new(config["Performance:AzureAddress"] ?? AzureSignIn.Azure);

    /// <summary>What Azure calls the website, the API and the database server: their resource ids.</summary>
    public string? Website { get; } = config["Performance:Website"];

    public string? Api { get; } = config["Performance:Api"];

    public string? Database { get; } = config["Performance:Database"];

    /// <summary>How much processor and memory each of the two apps may use, as infra/main.bicep gives them.</summary>
    public double Cores { get; } = config.GetValue("Performance:Cores", 0.25);

    public double MemoryGigabytes { get; } = config.GetValue("Performance:MemoryGigabytes", 0.5);

    public bool Available => Website is { Length: > 0 } && Api is { Length: > 0 } && Database is { Length: > 0 };
}

/// <summary>Azure refused or didn't answer. <see cref="Said"/> is a few plain words for the page.</summary>
public sealed class AzureSilentException(string said, Exception? inner = null) : Exception(said, inner)
{
    public string Said => Message;
}

/// <summary>The site's own identity in Azure, shown only to Azure itself.</summary>
public sealed class AzureSignIn(TokenCredential identity, PerformanceSettings settings) : IDisposable
{
    public const string Azure = "https://management.azure.com/";
    private static readonly string[] Scope = [$"{Azure}.default"];
    private readonly SemaphoreSlim _one = new(1, 1);
    private AccessToken _token;

    public void Dispose() => _one.Dispose();

    /// <summary>The proof of who is asking, or nothing when the address isn't Azure's: a stand-in must never see it.</summary>
    public async Task<string?> ProofAsync(TimeProvider clock, CancellationToken ct)
    {
        if (settings.Address.AbsoluteUri != Azure)
        {
            return null;
        }

        await _one.WaitAsync(ct);
        try
        {
            if (_token.ExpiresOn < clock.GetUtcNow().AddMinutes(5))
            {
                _token = await identity.GetTokenAsync(new TokenRequestContext(Scope), ct);
            }

            return _token.Token;
        }
        finally
        {
            _one.Release();
        }
    }
}

/// <summary>One number for one stretch of time, as Azure gives it. A stretch that wasn't measured has none of the four.</summary>
public sealed record AzurePoint(DateTimeOffset TimeStamp, double? Total, double? Average, double? Maximum, double? Minimum);

/// <param name="Name">Azure's name of the number, such as Requests.</param>
/// <param name="Part">When the number was asked for in parts, which one: "5xx" of the status codes.</param>
public sealed record AzureSeries(string Name, string? Part, IReadOnlyList<AzurePoint> Points);

/// <summary>Asks Azure Monitor for numbers. It only reads, and it never asks for more than one answer may hold.</summary>
public sealed partial class AzureNumbers(HttpClient http, PerformanceSettings settings, AzureSignIn signIn, TimeProvider clock, ILogger<AzureNumbers> logger)
{
    /// <summary>The lengths of a stretch that Azure can add up by itself, in minutes.</summary>
    public static readonly IReadOnlyList<int> Stretches = [1, 5, 15, 30, 60, 360, 720, 1440];

    private static readonly JsonSerializerOptions Reading = new(JsonSerializerDefaults.Web);

    /// <param name="resource">The resource id of an app or the database server.</param>
    /// <param name="names">Azure's names of the numbers, with commas.</param>
    /// <param name="kinds">total, average, maximum or minimum, with commas.</param>
    /// <param name="minutes">The length of one stretch, one of <see cref="Stretches"/>.</param>
    /// <param name="filter">For example "statusCodeCategory eq '5xx'", or with '*' for every part by itself.</param>
    public async Task<IReadOnlyList<AzureSeries>> ReadAsync(
        string resource, string names, string kinds, DateTimeOffset from, DateTimeOffset to, int minutes, string? filter, CancellationToken ct)
    {
        var stretch = minutes switch { 1440 => "P1D", >= 60 => $"PT{minutes / 60}H", _ => $"PT{minutes}M" };
        var question = $"{settings.Address.AbsoluteUri.TrimEnd('/')}{resource}/providers/Microsoft.Insights/metrics?api-version=2024-02-01"
            + $"&metricnames={Uri.EscapeDataString(names)}&aggregation={Uri.EscapeDataString(kinds)}&timespan={Moment(from)}/{Moment(to)}&interval={stretch}"
            + (filter is null ? "" : $"&$filter={Uri.EscapeDataString(filter)}");
        using var request = new HttpRequestMessage(HttpMethod.Get, question);
        try
        {
            if (await signIn.ProofAsync(clock, ct) is { } proof)
            {
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", proof);
            }

            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            if (!response.IsSuccessStatusCode)
            {
                var why = await response.Content.ReadAsStringAsync(ct);
                Refused(logger, (int)response.StatusCode, names, why.Length > 600 ? why[..600] : why);
                throw new AzureSilentException(response.StatusCode switch
                {
                    HttpStatusCode.TooManyRequests => "too many requests",
                    HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => "this site may not read the numbers",
                    >= HttpStatusCode.InternalServerError => $"an error on its own side ({(int)response.StatusCode})",
                    _ => $"it can't answer this question ({(int)response.StatusCode})",
                });
            }

            await using var body = await response.Content.ReadAsStreamAsync(ct);
            var answer = await JsonSerializer.DeserializeAsync<Answer>(body, Reading, ct);
            return [.. (answer?.Value ?? []).SelectMany(number => number.Timeseries.Select(series => new AzureSeries(number.Name.Value, series.Metadatavalues?.FirstOrDefault()?.Value, series.Data)))];
        }
        catch (Exception problem) when (problem is HttpRequestException or JsonException or Azure.Identity.AuthenticationFailedException || (problem is OperationCanceledException && !ct.IsCancellationRequested))
        {
            Silent(logger, names, problem);
            throw new AzureSilentException(problem is Azure.Identity.AuthenticationFailedException ? "this site couldn't sign in to it" : "nothing", problem);
        }
    }

    [LoggerMessage(LogLevel.Warning, "Azure answered {Status} to a question about {Names}: {Why}")]
    private static partial void Refused(ILogger logger, int status, string names, string why);

    [LoggerMessage(LogLevel.Warning, "Azure gave no answer to a question about {Names}.")]
    private static partial void Silent(ILogger logger, string names, Exception problem);

    private static string Moment(DateTimeOffset time) => time.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    private sealed record Answer(List<Number>? Value);

    private sealed record Number(Named Name, List<Series> Timeseries);

    private sealed record Named(string Value);

    private sealed record Series(List<Label>? Metadatavalues, List<AzurePoint> Data);

    private sealed record Label(string Value);
}
