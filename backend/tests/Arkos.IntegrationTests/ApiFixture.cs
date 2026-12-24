using System.Net.Http.Json;
using Arkos.Api.Admin;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Security;
using Arkos.Api.Trackers;
using Arkos.Api.Visits;
using Arkos.IntegrationTests;
using Azure.Core;
using Azure.Storage.Blobs;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using Testcontainers.Azurite;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(DatabaseServer))]

namespace Arkos.IntegrationTests;

/// <summary>One PostgreSQL and one file storage for the whole run; each test gets its own empty database.</summary>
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

    /// <summary>Makes one test's database refuse everyone, as if it were away, or takes that back. The others don't notice.</summary>
    public async Task SetReachableAsync(string connectionString, bool reachable)
    {
        var name = new NpgsqlConnectionStringBuilder(connectionString).Database!;
        Assert.Matches("^test_[0-9a-f]{32}$", name);
        await using var connection = new NpgsqlConnection(_container.GetConnectionString());
        await connection.OpenAsync(TestContext.Current.CancellationToken);
        await using var command = connection.CreateCommand();
#pragma warning disable CA2100 // The name was checked above, and a database's name can't be a parameter.
        command.CommandText = reachable
            ? $"""ALTER DATABASE "{name}" WITH ALLOW_CONNECTIONS true"""
            : $"""ALTER DATABASE "{name}" WITH ALLOW_CONNECTIONS false; SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{name}'""";
#pragma warning restore CA2100
        await command.ExecuteNonQueryAsync(TestContext.Current.CancellationToken);
    }
}

/// <summary>The real clock, which a test can set ahead to get past an hour or a day.</summary>
public sealed class MovableClock : TimeProvider
{
    public TimeSpan Ahead { get; set; }

    public override DateTimeOffset GetUtcNow() => base.GetUtcNow() + Ahead;
}

/// <param name="server">The shared servers.</param>
/// <param name="internet">Stands in for GitHub and LeetCode. Tests never call the real ones.</param>
/// <param name="settings">Extra settings, for tests that need them.</param>
/// <param name="clock">A clock of the test's own, for tests that move it.</param>
public sealed class ApiFixture(DatabaseServer server, HttpMessageHandler? internet = null, IReadOnlyDictionary<string, string>? settings = null, TimeProvider? clock = null) : IAsyncLifetime
{
    public const string Email = "admin@example.test";
    public const string Password = "correct horse battery staple";

    private readonly string _connectionString = server.NewDatabase();

    public WebApplicationFactory<Program> Api { get; private set; } = null!;

    public string AuthenticatorKey { get; private set; } = "";

    public async ValueTask InitializeAsync()
    {
        Api = Create(_connectionString, server.Blobs, internet, settings, clock);
        await WaitUntilReadyAsync(Api);
        var (exitCode, output) = await RunCommandAsync(["create"], [Email], [Password, Password]);
        Assert.True(exitCode == 0, output);
    }

    public async ValueTask DisposeAsync() => await Api.DisposeAsync();

    /// <summary>The test's own database, for a test that looks into it or makes a backup of it by hand.</summary>
    public string ConnectionString => _connectionString;

    /// <summary>Where this test's backups go.</summary>
    public BlobContainerClient Backups => new(server.Blobs, OwnContainer("backups", _connectionString));

    /// <summary>Stops the API and starts it again on the same database, as a new version does.</summary>
    /// <param name="version">The version it then says it is, when that matters.</param>
    /// <param name="wait">False to go on while it isn't ready, as when its database is away.</param>
    /// <param name="changed">Settings that are different from then on.</param>
    public async Task RestartAsync(string? version = null, bool wait = true, IReadOnlyDictionary<string, string>? changed = null)
    {
        await Api.DisposeAsync();
        var all = new Dictionary<string, string>(settings ?? new Dictionary<string, string>());
        foreach (var (key, value) in changed ?? new Dictionary<string, string>())
        {
            all[key] = value;
        }

        if (version is not null)
        {
            all["ARKOS_VERSION"] = version;
        }

        Api = Create(_connectionString, server.Blobs, internet, all, clock);
        if (wait)
        {
            await WaitUntilReadyAsync(Api);
        }
        else
        {
            // Starting is all that is asked of it.
            _ = Api.Services;
        }
    }

    /// <summary>The database stops answering, or answers again.</summary>
    public Task SetDatabaseReachableAsync(bool reachable) => server.SetReachableAsync(_connectionString, reachable);

    public Task WaitUntilReadyAsync() => WaitUntilReadyAsync(Api);

    public LogKeeper LogKeeper => Api.Services.GetRequiredService<LogKeeper>();

    /// <summary>Waits until everyone who is followed has been looked at since the start, and no refresh is running.</summary>
    public async Task WaitForTrackersAsync()
    {
        var ct = TestContext.Current.CancellationToken;
        var options = Api.Services.GetRequiredService<TrackerOptions>();
        var scheduler = Api.Services.GetRequiredService<TrackerScheduler>();
        var kinds = Enum.GetValues<TrackerKind>().Where(kind => options.UserFor(kind) is not null).ToList();
        for (var i = 0; i < 400; i++)
        {
            var tried = await WithDatabaseAsync(async db => (
                Row: await db.TrackerSettings.SingleOrDefaultAsync(ct),
                Kinds: await db.TrackerStatuses.Where(status => status.LastTriedAt != null).Select(status => status.Kind).ToListAsync(ct)));
            if (kinds.All(kind => tried.Row?.UserFor(kind) == options.UserFor(kind) && tried.Kinds.Contains(kind) && scheduler.Progress(kind) is null))
            {
                return;
            }

            await Task.Delay(25, ct);
        }

        throw new TimeoutException("A refresh never finished.");
    }

    /// <summary>The whole long-term log from the oldest entry on, after the keeper had a look.</summary>
    public async Task<List<LogEntry>> LogAsync()
    {
        await LogKeeper.LookAsync(TestContext.Current.CancellationToken);
        return await WithDatabaseAsync(db => db.LogEntries.AsNoTracking().OrderBy(entry => entry.At).ThenBy(entry => entry.Id).ToListAsync(TestContext.Current.CancellationToken));
    }

    public static WebApplicationFactory<Program> Create(
        string connectionString, string? blobs = null, HttpMessageHandler? internet = null, IReadOnlyDictionary<string, string>? settings = null, TimeProvider? clock = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(host => host
            .UseSetting("ConnectionStrings:Arkos", connectionString)
            .UseSetting("ConnectionStrings:Blobs", blobs)
            // Tests run side by side on one storage, and each keeps its own waiting log entries and its own backups.
            .UseSetting("Logs:Container", OwnContainer("logs", connectionString))
            .UseSetting("Backups:LocalContainer", OwnContainer("backups", connectionString))
            // The hourly backup comes when a test asks, not by itself.
            .UseSetting("Backups:Automatic", "false")
            // Backups are named by the second, and two of a test can come in the same one. The next try has another name.
            .UseSetting("Backups:SecondsBetweenTries", "1")
            .UseSetting("Trackers:LeetCodePauseMilliseconds", "0")
            // Nobody is followed unless a test says who. The site's own settings would make every test ask for the owner's work.
            .ConfigureAppConfiguration(config => config.AddInMemoryCollection(
                new Dictionary<string, string?> { ["Trackers:GitHubUser"] = "", ["Trackers:LeetCodeUser"] = "", ["Trackers:IntervalMinutes"] = "60" }))
            .ConfigureAppConfiguration(config => config.AddInMemoryCollection((settings ?? new Dictionary<string, string>()).Select(pair => KeyValuePair.Create(pair.Key, (string?)pair.Value))))
            .ConfigureLogging(logging => logging.ClearProviders())
            .ConfigureTestServices(services =>
            {
                // Set on each client by name, because a client's own handler wins over a general default.
                services.AddHttpClient<GitHubClient>().ConfigurePrimaryHttpMessageHandler(() => new Offline(internet));
                services.AddHttpClient(CountryFileUpdater.ClientName).ConfigurePrimaryHttpMessageHandler(() => new Offline(internet));
                services.AddHttpClient<LeetCodeClient>().ConfigurePrimaryHttpMessageHandler(() => new Offline(internet));
                // No test signs in to the real Azure, whatever is installed on the machine that runs it.
                services.AddSingleton<TokenCredential>(new TestIdentity());
                if (clock is not null)
                {
                    services.AddSingleton(clock);
                }
            }));

    private static string OwnContainer(string what, string connectionString) =>
        $"{what}-{new NpgsqlConnectionStringBuilder(connectionString).Database?.Replace('_', '-')}";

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

    /// <summary>The site's identity in tests, which opens nothing.</summary>
    private sealed class TestIdentity : TokenCredential
    {
        public override AccessToken GetToken(TokenRequestContext requestContext, CancellationToken cancellationToken) => new("proof-for-tests", DateTimeOffset.UtcNow.AddHours(1));

        public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext requestContext, CancellationToken cancellationToken) => new(GetToken(requestContext, cancellationToken));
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

    /// <summary>
    /// The code the authenticator app shows, as if it were its next one: a code works once, and no test waits half a
    /// minute for the app to show another.
    /// </summary>
    public string NextCode()
    {
        Api.Services.GetRequiredService<UsedCodes>().Forget();
        return Authenticator.CodeFor(AuthenticatorKey);
    }

    public async Task<HttpClient> CreateSignedInClientAsync()
    {
        var client = CreateClient();
        var ct = TestContext.Current.CancellationToken;
        (await client.PostAsJsonAsync("/api/admin/sign-in", new SignInRequest(Email, Password), ct)).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("/api/admin/sign-in/code", new CodeRequest(NextCode()), ct)).EnsureSuccessStatusCode();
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
            scope.ServiceProvider.GetRequiredService<UserManager<AdminUser>>(), scope.ServiceProvider.GetRequiredService<EventLog>(), input, output, secretQueue.Dequeue);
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
