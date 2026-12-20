using System.Net.Http.Json;
using Arkos.Api.Admin;
using Arkos.Api.Data;
using Arkos.Api.Trackers;
using Arkos.Api.Visits;
using Arkos.IntegrationTests;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Testcontainers.Azurite;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(DatabaseServer))]

namespace Arkos.IntegrationTests;

/// <summary>One PostgreSQL and one photo store for the whole run; each test gets its own empty database.</summary>
public sealed class DatabaseServer : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17-alpine")
        // Every test has an API and a database of its own, and they run side by side.
        .WithCommand("-c", "max_connections=500").Build();

    private readonly AzuriteContainer _blobs = new AzuriteBuilder("mcr.microsoft.com/azure-storage/azurite:3.38.0")
        .WithCommand("--skipApiVersionCheck").Build();

    public string Blobs => _blobs.GetConnectionString();

    public async ValueTask InitializeAsync() => await Task.WhenAll(
        _container.StartAsync(TestContext.Current.CancellationToken), _blobs.StartAsync(TestContext.Current.CancellationToken));

    public async ValueTask DisposeAsync()
    {
        await _container.DisposeAsync();
        await _blobs.DisposeAsync();
    }

    public string NewDatabase() =>
        _container.GetConnectionString().Replace("Database=postgres", $"Database=test_{Guid.NewGuid():N}", StringComparison.Ordinal);
}

/// <param name="server">The shared servers.</param>
/// <param name="internet">Stands in for GitHub and LeetCode. Tests never call the real ones.</param>
/// <param name="settings">Extra settings, for tests that need them.</param>
public sealed class ApiFixture(DatabaseServer server, HttpMessageHandler? internet = null, IReadOnlyDictionary<string, string>? settings = null) : IAsyncLifetime
{
    public const string Email = "admin@example.test";
    public const string Password = "correct horse battery staple";

    private readonly string _connectionString = server.NewDatabase();

    public WebApplicationFactory<Program> Api { get; private set; } = null!;

    public string AuthenticatorKey { get; private set; } = "";

    public async ValueTask InitializeAsync()
    {
        Api = Create(_connectionString, server.Blobs, internet, settings);
        await WaitUntilReadyAsync(Api);
        var (exitCode, output) = await RunCommandAsync(["create"], [Email], [Password, Password]);
        Assert.True(exitCode == 0, output);
    }

    public async ValueTask DisposeAsync() => await Api.DisposeAsync();

    /// <summary>Stops the API and starts it again on the same database, as a new version does.</summary>
    public async Task RestartAsync()
    {
        await Api.DisposeAsync();
        Api = Create(_connectionString, server.Blobs, internet, settings);
        await WaitUntilReadyAsync(Api);
    }

    public static WebApplicationFactory<Program> Create(
        string connectionString, string? blobs = null, HttpMessageHandler? internet = null, IReadOnlyDictionary<string, string>? settings = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(host => host
            .UseSetting("ConnectionStrings:Arkos", connectionString)
            .UseSetting("ConnectionStrings:Blobs", blobs)
            .UseSetting("Trackers:LeetCodePauseMilliseconds", "0")
            .ConfigureAppConfiguration(config => config.AddInMemoryCollection((settings ?? new Dictionary<string, string>()).Select(pair => KeyValuePair.Create(pair.Key, (string?)pair.Value))))
            .ConfigureLogging(logging => logging.ClearProviders())
            .ConfigureTestServices(services =>
            {
                // Set on each client by name, because a client's own handler wins over a general default.
                services.AddHttpClient<GitHubClient>().ConfigurePrimaryHttpMessageHandler(() => new Offline(internet));
                services.AddHttpClient(CountryFileUpdater.ClientName).ConfigurePrimaryHttpMessageHandler(() => new Offline(internet));
                services.AddHttpClient<LeetCodeClient>().ConfigurePrimaryHttpMessageHandler(() => new Offline(internet));
            }));

    /// <summary>Hands every request to the stand-in, and fails without one.</summary>
    private sealed class Offline(HttpMessageHandler? internet) : DelegatingHandler(internet ?? new NoInternet())
    {
        // The stand-in belongs to the test and outlives any one client.
        protected override void Dispose(bool disposing) => base.Dispose(false);
    }

    private sealed class NoInternet : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            throw new HttpRequestException("Tests don't go on the internet.");
    }

    /// <summary>The API creates and updates its own database when it starts.</summary>
    public static async Task WaitUntilReadyAsync(WebApplicationFactory<Program> api)
    {
        using var client = api.CreateClient();
        var ct = TestContext.Current.CancellationToken;
        for (var i = 0; i < 150; i++)
        {
            if ((await client.GetAsync(new Uri("/health/ready", UriKind.Relative), ct)).IsSuccessStatusCode)
            {
                return;
            }

            await Task.Delay(100, ct);
        }

        Assert.Fail("The API didn't become ready.");
    }

    /// <summary>Https, because the sign-in cookies are only ever sent over it.</summary>
    public HttpClient CreateClient(bool asWebsite = true)
    {
        var client = Api.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        if (asWebsite)
        {
            client.DefaultRequestHeaders.Add(AdminEndpoints.RequiredHeader, "1");
        }

        return client;
    }

    public async Task<HttpClient> CreateSignedInClientAsync()
    {
        var client = CreateClient();
        var ct = TestContext.Current.CancellationToken;
        (await client.PostAsJsonAsync("/api/admin/sign-in", new SignInRequest(Email, Password), ct)).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("/api/admin/sign-in/code", new CodeRequest(Authenticator.CodeFor(AuthenticatorKey)), ct)).EnsureSuccessStatusCode();
        return client;
    }

    /// <summary>
    /// Runs a command the way a person would: whenever it asks for a code, it gets the one the app would show.
    /// Pass <paramref name="wrongCodes"/> to play someone who never gets it right.
    /// </summary>
    public async Task<(int ExitCode, string Output)> RunCommandAsync(
        string[] command, string[] answers, string[] secrets, bool wrongCodes = false)
    {
        await using var scope = Api.Services.CreateAsyncScope();
        await using var output = new StringWriter();
        var secretQueue = new Queue<string>(secrets);
        using var input = new Person(new Queue<string>(answers), output, wrongCodes, key => AuthenticatorKey = key);
        var commands = new AdminCommands(
            scope.ServiceProvider.GetRequiredService<UserManager<AdminUser>>(), input, output, secretQueue.Dequeue);
        return (await commands.RunAsync(command), output.ToString());
    }

    public async Task<T> WithDatabaseAsync<T>(Func<ArkosDbContext, Task<T>> action)
    {
        await using var scope = Api.Services.CreateAsyncScope();
        return await action(scope.ServiceProvider.GetRequiredService<ArkosDbContext>());
    }

    private sealed class Person(Queue<string> answers, StringWriter screen, bool wrongCodes, Action<string> rememberKey) : TextReader
    {
        private const string KeyLabel = "type in this key: ";

        public override Task<string?> ReadLineAsync()
        {
            if (answers.TryDequeue(out var answer))
            {
                return Task.FromResult<string?>(answer);
            }

            var text = screen.ToString();
            var start = text.LastIndexOf(KeyLabel, StringComparison.Ordinal) + KeyLabel.Length;
            var key = text[start..text.IndexOf(Environment.NewLine, start, StringComparison.Ordinal)].Replace(" ", "", StringComparison.Ordinal);
            rememberKey(key);
            return Task.FromResult<string?>(wrongCodes ? "000000" : Authenticator.CodeFor(key));
        }
    }
}
