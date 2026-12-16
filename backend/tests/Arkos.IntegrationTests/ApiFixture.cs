using Arkos.Api.Admin;
using Arkos.Api.Data;
using Arkos.IntegrationTests;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Testcontainers.PostgreSql;

[assembly: AssemblyFixture(typeof(DatabaseServer))]

namespace Arkos.IntegrationTests;

/// <summary>One PostgreSQL for the whole run; each test class gets its own empty database on it.</summary>
public sealed class DatabaseServer : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17-alpine").Build();

    public async ValueTask InitializeAsync() => await _container.StartAsync(TestContext.Current.CancellationToken);

    public async ValueTask DisposeAsync() => await _container.DisposeAsync();

    public string NewDatabase() =>
        _container.GetConnectionString().Replace("Database=postgres", $"Database=test_{Guid.NewGuid():N}", StringComparison.Ordinal);
}

public sealed class ApiFixture(DatabaseServer server) : IAsyncLifetime
{
    public const string Email = "admin@example.test";
    public const string Password = "correct horse battery staple";

    private readonly string _connectionString = server.NewDatabase();

    public WebApplicationFactory<Program> Api { get; private set; } = null!;

    public string AuthenticatorKey { get; private set; } = "";

    public async ValueTask InitializeAsync()
    {
        Api = Create(_connectionString);
        await WaitUntilReadyAsync(Api);
        var (exitCode, output) = await RunCommandAsync(["create"], [Email], [Password, Password]);
        Assert.True(exitCode == 0, output);
    }

    public async ValueTask DisposeAsync() => await Api.DisposeAsync();

    public static WebApplicationFactory<Program> Create(string connectionString) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(host => host
            .UseSetting("ConnectionStrings:Arkos", connectionString)
            .ConfigureLogging(logging => logging.ClearProviders()));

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
