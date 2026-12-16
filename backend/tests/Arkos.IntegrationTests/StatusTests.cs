using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Status;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Hosting;
using Testcontainers.PostgreSql;

namespace Arkos.IntegrationTests;

public sealed class StatusTests : IAsyncLifetime
{
    private readonly PostgreSqlContainer _database = new PostgreSqlBuilder("postgres:17-alpine").Build();

    public async ValueTask InitializeAsync() =>
        await _database.StartAsync(TestContext.Current.CancellationToken);

    public async ValueTask DisposeAsync() => await _database.DisposeAsync();

    [Fact]
    public async Task Api_is_ready_when_the_database_answers()
    {
        await using var api = CreateApi(_database.GetConnectionString());
        using var client = api.CreateClient();
        var ct = TestContext.Current.CancellationToken;

        var ready = await client.GetAsync(new Uri("/health/ready", UriKind.Relative), ct);
        var status = await client.GetFromJsonAsync<StatusResponse>("/api/status", ct);

        Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
        Assert.Equal(new StatusResponse("local", DatabaseReady: true), status);
    }

    [Fact]
    public async Task Api_stays_up_but_not_ready_when_the_database_is_down()
    {
        await using var api = CreateApi("Host=127.0.0.1;Port=1;Database=none;Username=none;Password=none;Timeout=2");
        using var client = api.CreateClient();
        var ct = TestContext.Current.CancellationToken;

        var live = await client.GetAsync(new Uri("/health/live", UriKind.Relative), ct);
        var ready = await client.GetAsync(new Uri("/health/ready", UriKind.Relative), ct);
        var status = await client.GetFromJsonAsync<StatusResponse>("/api/status", ct);

        Assert.Equal(HttpStatusCode.OK, live.StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, ready.StatusCode);
        Assert.Equal(new StatusResponse("local", DatabaseReady: false), status);
    }

    private static WebApplicationFactory<Program> CreateApi(string connectionString) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(host =>
            host.UseSetting("ConnectionStrings:Arkos", connectionString));
}
