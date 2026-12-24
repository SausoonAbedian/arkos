using System.Net;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace Arkos.IntegrationTests;

/// <summary>
/// Admin is for looking. Every address that can change something is one more to break into, so a new one has to be added
/// here on purpose.
/// </summary>
public sealed class AdminAddressTests(DatabaseServer server)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Besides_signing_in_and_out_only_the_LeetCode_session_can_be_changed()
    {
        await using var api = ApiFixture.Create(server.NewDatabase(), server.Blobs);
        Assert.Equal(
            [
                "DELETE /api/admin/leetcode/session",
                "POST /api/admin/leetcode/refresh",
                "POST /api/admin/sign-in",
                "POST /api/admin/sign-in/code",
                "POST /api/admin/sign-out",
                "PUT /api/admin/leetcode/session",
            ],
            Addresses(api.Services).Where(address => !address.StartsWith("GET ", StringComparison.Ordinal) && address.Contains("/api/admin", StringComparison.Ordinal)).Order(StringComparer.Ordinal));
        // And nobody but the admin sends anything, except the count of a page view.
        Assert.Equal(["POST /api/visits"], Addresses(api.Services).Where(address => !address.StartsWith("GET ", StringComparison.Ordinal) && !address.Contains("/api/admin", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task Nobody_reads_or_changes_anything_in_Admin_without_signing_in()
    {
        await using var fixture = new ApiFixture(server);
        await fixture.InitializeAsync();
        using var visitor = fixture.CreateClient();
        var inside = Addresses(fixture.Api.Services).Where(address => address.Contains("/api/admin", StringComparison.Ordinal) && !address.Contains("/sign-in", StringComparison.Ordinal)).ToList();
        Assert.True(inside.Count >= 10, string.Join(", ", inside));
        foreach (var address in inside)
        {
            var (method, path) = (address.Split(' ')[0], address.Split(' ')[1]);
            using var request = new HttpRequestMessage(new HttpMethod(method), new Uri(path, UriKind.Relative));
            using var response = await visitor.SendAsync(request, Ct);
            Assert.True(response.StatusCode == HttpStatusCode.Unauthorized, $"{address} answered {(int)response.StatusCode}");
        }
    }

    private static List<string> Addresses(IServiceProvider services) =>
        [.. services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .SelectMany(endpoint => (endpoint.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? ["GET"]).Select(method => $"{method} /{endpoint.RoutePattern.RawText?.Trim('/')}"))];
}
