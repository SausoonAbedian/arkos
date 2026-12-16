using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Status;

namespace Arkos.IntegrationTests;

public sealed class StatusTests(DatabaseServer server)
{
    [Fact]
    public async Task Api_is_ready_once_it_has_brought_an_empty_database_up_to_date()
    {
        await using var api = ApiFixture.Create(server.NewDatabase());
        using var client = api.CreateClient();
        var ct = TestContext.Current.CancellationToken;

        await ApiFixture.WaitUntilReadyAsync(api);
        var status = await client.GetFromJsonAsync<StatusResponse>("/api/status", ct);

        Assert.Equal(new StatusResponse("local", DatabaseReady: true), status);
    }

    [Fact]
    public async Task Api_stays_up_but_not_ready_when_the_database_is_down()
    {
        await using var api = ApiFixture.Create("Host=127.0.0.1;Port=1;Database=none;Username=none;Password=none;Timeout=2");
        using var client = api.CreateClient();
        var ct = TestContext.Current.CancellationToken;

        var live = await client.GetAsync(new Uri("/health/live", UriKind.Relative), ct);
        var ready = await client.GetAsync(new Uri("/health/ready", UriKind.Relative), ct);
        var status = await client.GetFromJsonAsync<StatusResponse>("/api/status", ct);

        Assert.Equal(HttpStatusCode.OK, live.StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, ready.StatusCode);
        Assert.Equal(new StatusResponse("local", DatabaseReady: false), status);
    }
}
