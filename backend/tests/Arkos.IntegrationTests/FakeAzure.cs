using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Web;
using Azure.Core;

namespace Arkos.IntegrationTests;

/// <summary>
/// A made-up Azure Monitor that answers in the real one's shape, as it was seen on 21 December 2026: a 0 for the requests of any
/// minute, no value for a number that wasn't measured, a part of the status codes only where one happened, and never more than
/// its last 31 days of a longer range.
/// </summary>
public sealed class FakeAzure : HttpMessageHandler
{
    private static readonly Dictionary<string, int> Stretches = new() { ["PT1M"] = 1, ["PT5M"] = 5, ["PT15M"] = 15, ["PT30M"] = 30, ["PT1H"] = 60, ["PT6H"] = 360, ["PT12H"] = 720, ["P1D"] = 1440 };
    private readonly Dictionary<(string Resource, string Name, string Part), Dictionary<DateTimeOffset, double>> _minutes = [];

    public sealed record Question(string Host, string Resource, string Names, string Kinds, DateTimeOffset From, DateTimeOffset To, int Minutes, string? Filter, string? Proof);

    public List<Question> Asked { get; } = [];

    /// <summary>Makes it refuse every question in this way.</summary>
    public HttpStatusCode? Refuses { get; set; }

    /// <summary>What one number was in one minute. Requests are given by status code: "2xx", "4xx", "5xx".</summary>
    public void Set(string resource, string name, DateTimeOffset minute, double value, string part = "")
    {
        if (!_minutes.TryGetValue((resource, name, part), out var series))
        {
            _minutes[(resource, name, part)] = series = [];
        }

        series[minute] = value;
    }

    public void Every(string resource, string name, DateTimeOffset from, DateTimeOffset to, double value)
    {
        for (var minute = from; minute < to; minute = minute.AddMinutes(1))
        {
            Set(resource, name, minute, value);
        }
    }

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var query = HttpUtility.ParseQueryString(request.RequestUri!.Query);
        var span = query["timespan"]!.Split('/').Select(moment => DateTimeOffset.Parse(moment, CultureInfo.InvariantCulture)).ToArray();
        var asked = new Question(
            request.RequestUri.Host, request.RequestUri.AbsolutePath.Replace("/providers/Microsoft.Insights/metrics", "", StringComparison.Ordinal), query["metricnames"]!, query["aggregation"]!,
            span[0], span[1], Stretches[query["interval"]!], query["$filter"], request.Headers.Authorization?.ToString());
        lock (Asked)
        {
            Asked.Add(asked);
        }

        if (Refuses is { } status)
        {
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent("""{"code":"TooManyRequests","message":"Made up: too many."}""", Encoding.UTF8, "application/json") });
        }

        var from = asked.From < asked.To.AddDays(-31) ? asked.To.AddDays(-31) : asked.From;
        var part = asked.Filter?.Split('\'')[1];
        var numbers = asked.Names.Split(',').Select(name => new
        {
            name = new { value = name },
            timeseries = Parts(asked.Resource, name, part).Select(each => new
            {
                metadatavalues = each is null ? [] : new[] { new { name = new { value = "statuscodecategory" }, value = each } },
                data = Points(asked.Resource, name, each, from, asked.To, asked.Minutes).ToList(),
            }).ToList(),
        });
        var body = JsonSerializer.Serialize(new { cost = 0, interval = query["interval"], value = numbers });
        return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
    }

    /// <summary>The series of an answer: one for the number as a whole, or one for each status code that happened.</summary>
    private List<string?> Parts(string resource, string name, string? part) => part switch
    {
        null => [null],
        "*" => [.. _minutes.Keys.Where(key => key.Resource == resource && key.Name == name && key.Part.Length > 0).Select(key => key.Part).Order()],
        _ => _minutes.ContainsKey((resource, name, part)) ? [part] : [],
    };

    private IEnumerable<Dictionary<string, object>> Points(string resource, string name, string? part, DateTimeOffset from, DateTimeOffset to, int length)
    {
        // Without a filter the requests of every status code count together.
        var series = _minutes.Where(pair => pair.Key.Resource == resource && pair.Key.Name == name && (part is null ? name == "Requests" || pair.Key.Part.Length == 0 : pair.Key.Part == part)).Select(pair => pair.Value).ToList();
        for (var start = from; start < to; start = start.AddMinutes(length))
        {
            var values = new List<double>();
            for (var minute = start; minute < start.AddMinutes(length) && minute < to; minute = minute.AddMinutes(1))
            {
                var here = series.Where(each => each.ContainsKey(minute)).Select(each => each[minute]).ToList();
                if (here.Count > 0)
                {
                    values.Add(here.Sum());
                }
            }

            var point = new Dictionary<string, object> { ["timeStamp"] = start.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture) };
            if (values.Count > 0 || name == "Requests")
            {
                // Azure's own highest value of a stretch of requests is its highest sample, which is less than its highest minute.
                (point["total"], point["average"]) = (values.Sum(), values.Count > 0 ? values.Average() : 0);
                (point["maximum"], point["minimum"]) = (values.Count > 0 ? values.Max() / (name == "Requests" && length > 1 ? 2 : 1) : 0, values.Count > 0 ? values.Min() : 0);
            }

            yield return point;
        }
    }
}

/// <summary>The site's identity in tests. Nothing here ever signs in to the real Azure.</summary>
public sealed class TestIdentity : TokenCredential
{
    public const string Proof = "proof-for-tests";

    public override AccessToken GetToken(TokenRequestContext requestContext, CancellationToken cancellationToken) => new(Proof, DateTimeOffset.UtcNow.AddHours(1));

    public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext requestContext, CancellationToken cancellationToken) => new(GetToken(requestContext, cancellationToken));
}
