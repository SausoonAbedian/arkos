using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Admin;
using Arkos.Api.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Arkos.IntegrationTests;

/// <summary>Each test gets its own API and database, because several of them lock or change the account.</summary>
public sealed class AdminSignInTests(DatabaseServer server) : IAsyncLifetime
{
    private static readonly Uri Session = new("/api/admin/session", UriKind.Relative);
    private static readonly Uri Password = new("/api/admin/sign-in", UriKind.Relative);
    private static readonly Uri Code = new("/api/admin/sign-in/code", UriKind.Relative);
    private static readonly Uri SignOut = new("/api/admin/sign-out", UriKind.Relative);

    private static readonly Dictionary<string, string> Automatic = new() { [AutomaticSignIn.Setting] = "true" };

    private readonly ApiFixture _fixture = new(server);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public ValueTask InitializeAsync() => _fixture.InitializeAsync();

    public ValueTask DisposeAsync() => _fixture.DisposeAsync();

    [Fact]
    public async Task Password_and_code_together_sign_in_and_signing_out_ends_it()
    {
        using var client = _fixture.CreateClient();

        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(client));
        Assert.Equal(HttpStatusCode.NoContent, await EnterCodeAsync(client));
        Assert.Equal(new SessionResponse(ApiFixture.Email), await client.GetFromJsonAsync<SessionResponse>(Session, Ct));

        await client.PostAsync(SignOut, null, Ct);
        Assert.Equal(HttpStatusCode.Unauthorized, await StatusAsync(client, Session));
    }

    [Fact]
    public async Task Without_its_setting_there_is_no_automatic_sign_in()
    {
        using var client = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.NotFound, await SignInByItselfAsync(client, "localhost:3000"));
        Assert.Equal(HttpStatusCode.Unauthorized, await StatusAsync(client, Session));
    }

    [Theory]
    [InlineData("localhost:3000", true)]
    [InlineData("menu.localhost:3101", true)]
    [InlineData("arkos.am", false)]
    [InlineData("localhost.example.test:3000", false)]
    [InlineData("notlocalhost", false)]
    [InlineData("192.168.1.10:3300", false)]
    [InlineData(null, false)]
    public async Task Automatic_sign_in_works_only_at_an_address_of_this_computer(string? host, bool works)
    {
        await using var staging = new ApiFixture(server, settings: Automatic);
        await staging.InitializeAsync();
        using var client = staging.CreateClient();

        Assert.Equal(works ? HttpStatusCode.OK : HttpStatusCode.Forbidden, await SignInByItselfAsync(client, host));
        Assert.Equal(works ? HttpStatusCode.OK : HttpStatusCode.Unauthorized, await StatusAsync(client, Session));
    }

    [Fact]
    public async Task Automatic_sign_in_needs_the_websites_header_and_an_account_that_is_set_up()
    {
        await using var staging = new ApiFixture(server, settings: Automatic);
        await staging.InitializeAsync();
        using var elsewhere = staging.CreateClient(asWebsite: false);
        Assert.Equal(HttpStatusCode.Forbidden, await SignInByItselfAsync(elsewhere, "localhost:3000"));

        await staging.WithDatabaseAsync(db => db.Users.ExecuteUpdateAsync(set => set.SetProperty(user => user.TwoFactorEnabled, false), Ct));
        using var client = staging.CreateClient();
        Assert.Equal(HttpStatusCode.NotFound, await SignInByItselfAsync(client, "localhost:3000"));
    }

    [Fact]
    public void The_live_site_does_not_start_with_automatic_sign_in()
    {
        var live = new Dictionary<string, string?> { [AutomaticSignIn.Setting] = "true", ["DataProtection:KeyVaultKey"] = "https://vault.example.test/keys/site" };
        Assert.Throws<InvalidOperationException>(() => AutomaticSignIn.IsOn(new ConfigurationBuilder().AddInMemoryCollection(live).Build()));
        live.Remove(AutomaticSignIn.Setting);
        Assert.False(AutomaticSignIn.IsOn(new ConfigurationBuilder().AddInMemoryCollection(live).Build()));
    }

    [Fact]
    public async Task Password_alone_does_not_sign_in()
    {
        using var client = _fixture.CreateClient();
        await EnterPasswordAsync(client);
        Assert.Equal(HttpStatusCode.Unauthorized, await StatusAsync(client, Session));
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterCodeAsync(client, "000000"));
        Assert.Equal(HttpStatusCode.Unauthorized, await StatusAsync(client, Session));
    }

    [Fact]
    public async Task Code_alone_does_not_sign_in()
    {
        using var client = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterCodeAsync(client));
    }

    [Fact]
    public async Task Wrong_email_and_wrong_password_get_the_same_answer()
    {
        using var client = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterPasswordAsync(client, "wrong password here"));
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterPasswordAsync(client, email: "someone@example.test"));
    }

    [Fact]
    public async Task Wrong_passwords_never_lock_the_owner_out()
    {
        using var stranger = _fixture.CreateClient();
        for (var i = 0; i < 5; i++)
        {
            await EnterPasswordAsync(stranger, "wrong password here");
        }

        using var owner = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(owner));
    }

    [Fact]
    public async Task Five_wrong_codes_lock_the_account_too()
    {
        using var client = _fixture.CreateClient();
        await EnterPasswordAsync(client);
        for (var i = 0; i < 5; i++)
        {
            await EnterCodeAsync(client, "000000");
        }

        Assert.Equal(HttpStatusCode.Unauthorized, await EnterCodeAsync(client));
    }

    [Fact]
    public async Task Too_many_attempts_from_one_address_are_turned_away()
    {
        using var client = _fixture.CreateClient();
        HttpStatusCode last = default;
        for (var i = 0; i < 11; i++)
        {
            last = await EnterPasswordAsync(client, email: "someone@example.test");
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, last);
    }

    [Fact]
    public async Task One_stranger_does_not_use_up_the_attempts_of_everyone()
    {
        for (var i = 0; i < 60; i++)
        {
            await TryFromAsync("203.0.113.9");
        }

        Assert.Equal((HttpStatusCode.TooManyRequests, HttpStatusCode.Unauthorized), (await TryFromAsync("203.0.113.9"), await TryFromAsync("198.51.100.7")));

        async Task<HttpStatusCode> TryFromAsync(string address)
        {
            using var client = _fixture.CreateClient();
            client.DefaultRequestHeaders.Add("X-Forwarded-For", address);
            return await EnterPasswordAsync(client, email: "someone@example.test");
        }
    }

    [Fact]
    public async Task Faking_addresses_does_not_get_around_the_limit()
    {
        HttpStatusCode last = default;
        for (var i = 0; i < 41; i++)
        {
            using var client = _fixture.CreateClient();
            client.DefaultRequestHeaders.Add("X-Forwarded-For", $"203.0.113.{i}");
            last = await EnterPasswordAsync(client, email: "someone@example.test");
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, last);
    }

    [Fact]
    public async Task Requests_without_the_websites_header_are_refused()
    {
        using var client = _fixture.CreateClient(asWebsite: false);
        Assert.Equal(HttpStatusCode.Forbidden, await EnterPasswordAsync(client));
    }

    [Fact]
    public async Task Sign_in_cookies_are_hidden_from_scripts_and_other_sites()
    {
        using var client = _fixture.CreateClient();
        await EnterPasswordAsync(client);
        var response = await client.PostAsJsonAsync(Code, new CodeRequest(_fixture.NextCode()), Ct);
        var cookie = Assert.Single(response.Headers.GetValues("Set-Cookie"), value => value.StartsWith("__Host-arkos-admin=", StringComparison.Ordinal));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task An_account_without_an_authenticator_cannot_sign_in()
    {
        await _fixture.WithDatabaseAsync(db => db.Users.ExecuteUpdateAsync(set => set.SetProperty(user => user.TwoFactorEnabled, false), Ct));
        using var client = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterPasswordAsync(client));
    }

    [Fact]
    public async Task A_second_account_cannot_be_created()
    {
        var (exitCode, output) = await _fixture.RunCommandAsync(["create"], ["other@example.test"], ["another long password", "another long password"]);
        Assert.Equal(1, exitCode);
        Assert.Contains("already exists", output, StringComparison.Ordinal);
        Assert.Equal(1, await _fixture.WithDatabaseAsync(db => db.Users.CountAsync(Ct)));
    }

    [Fact]
    public async Task Resetting_the_password_unlocks_the_account_and_retires_the_old_password()
    {
        using var client = _fixture.CreateClient();
        for (var i = 0; i < 5; i++)
        {
            await EnterPasswordAsync(client, "wrong password here");
        }

        const string changed = "a different long password";
        var (exitCode, output) = await _fixture.RunCommandAsync(["reset-password"], [], [changed, changed]);
        Assert.True(exitCode == 0, output);

        Assert.Equal(HttpStatusCode.Unauthorized, await EnterPasswordAsync(client));
        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(client, changed));
    }

    [Fact]
    public async Task Resetting_the_authenticator_keeps_two_steps_and_retires_the_old_one()
    {
        var oldKey = _fixture.AuthenticatorKey;
        var (exitCode, output) = await _fixture.RunCommandAsync(["reset-authenticator"], [], []);
        Assert.True(exitCode == 0, output);

        using var client = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(client));
        Assert.Equal(HttpStatusCode.Unauthorized, await StatusAsync(client, Session));
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterCodeAsync(client, Authenticator.CodeFor(oldKey)));
        Assert.Equal(HttpStatusCode.NoContent, await EnterCodeAsync(client));
    }

    [Fact]
    public async Task The_authenticator_secret_is_stored_encrypted()
    {
        var stored = await StoredSecretAsync();

        Assert.NotEqual(_fixture.AuthenticatorKey, stored);
        Assert.False(AuthenticatorSecret.IsUnprotected(stored));
        Assert.DoesNotContain(_fixture.AuthenticatorKey, stored, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_secret_stored_by_an_older_version_is_encrypted_at_the_next_start_and_the_same_app_still_signs_in()
    {
        // As versions before 1.1.0 left it.
        var key = _fixture.AuthenticatorKey;
        await _fixture.WithDatabaseAsync(db => db.UserTokens.ExecuteUpdateAsync(set => set.SetProperty(token => token.Value, key), Ct));

        await _fixture.RestartAsync();

        Assert.False(AuthenticatorSecret.IsUnprotected(await StoredSecretAsync()));
        using var client = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(client));
        Assert.Equal(HttpStatusCode.NoContent, await EnterCodeAsync(client));
        Assert.Equal(HttpStatusCode.OK, await StatusAsync(client, Session));
    }

    [Fact]
    public async Task A_secret_that_cannot_be_read_refuses_every_code_until_the_authenticator_is_reset()
    {
        await _fixture.WithDatabaseAsync(db => db.UserTokens.ExecuteUpdateAsync(set => set.SetProperty(token => token.Value, "not what the site stored"), Ct));
        using var client = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(client));
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterCodeAsync(client));

        var (exitCode, output) = await _fixture.RunCommandAsync(["reset-authenticator"], [], []);
        Assert.True(exitCode == 0, output);

        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(client));
        Assert.Equal(HttpStatusCode.NoContent, await EnterCodeAsync(client));
    }

    [Fact]
    public async Task Short_or_mistyped_passwords_are_not_accepted()
    {
        var (tooShort, shortOutput) = await _fixture.RunCommandAsync(["reset-password"], [], ["short", "short"]);
        var (mistyped, mistypedOutput) = await _fixture.RunCommandAsync(["reset-password"], [], ["a different long password", "a diferent long password"]);
        Assert.Equal((1, 1), (tooShort, mistyped));
        Assert.Contains("14", shortOutput, StringComparison.Ordinal);
        Assert.Contains("don't match", mistypedOutput, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Setup_that_never_gets_a_right_code_leaves_no_account()
    {
        await _fixture.WithDatabaseAsync(db => db.Users.ExecuteDeleteAsync(Ct));
        var (exitCode, _) = await _fixture.RunCommandAsync(["create"], [ApiFixture.Email], [ApiFixture.Password, ApiFixture.Password], wrongCodes: true);
        Assert.Equal(1, exitCode);
        Assert.Equal(0, await _fixture.WithDatabaseAsync(db => db.Users.CountAsync(Ct)));
    }

    [Fact]
    public async Task A_code_signs_in_once_so_whoever_saw_it_typed_cannot_use_it()
    {
        using var owner = _fixture.CreateClient();
        var code = _fixture.NextCode();
        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(owner));
        Assert.Equal(HttpStatusCode.NoContent, await EnterCodeAsync(owner, code));

        // Someone who knows the password and saw the code a moment ago.
        using var watcher = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, await EnterPasswordAsync(watcher));
        Assert.Equal(HttpStatusCode.Unauthorized, await EnterCodeAsync(watcher, code));
        Assert.Equal(HttpStatusCode.Unauthorized, (await watcher.GetAsync(Session, Ct)).StatusCode);

        // It counts as no wrong try, so it can't lock the owner out either.
        for (var i = 0; i < 4; i++)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, await EnterCodeAsync(watcher, code));
        }

        Assert.Equal(HttpStatusCode.NoContent, await EnterCodeAsync(watcher));
        Assert.Contains(await _fixture.LogAsync(), entry => entry.Details == "a code that was used before");
    }

    [Fact]
    public async Task The_database_model_has_no_change_without_a_migration() =>
        Assert.False(await _fixture.WithDatabaseAsync(db => Task.FromResult(db.Database.HasPendingModelChanges())));

    private static async Task<HttpStatusCode> EnterPasswordAsync(
        HttpClient client, string password = ApiFixture.Password, string email = ApiFixture.Email) =>
        (await client.PostAsJsonAsync(Password, new SignInRequest(email, password), Ct)).StatusCode;

    private async Task<HttpStatusCode> EnterCodeAsync(HttpClient client, string? code = null) =>
        (await client.PostAsJsonAsync(Code, new CodeRequest(code ?? _fixture.NextCode()), Ct)).StatusCode;

    /// <param name="client">The browser.</param>
    /// <param name="host">The address it is at, as the website passes it on.</param>
    private static async Task<HttpStatusCode> SignInByItselfAsync(HttpClient client, string? host)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/admin/automatic-sign-in");
        if (host is not null)
        {
            request.Headers.Add(AutomaticSignIn.HostHeader, host);
        }

        return (await client.SendAsync(request, Ct)).StatusCode;
    }

    private async Task<string> StoredSecretAsync() =>
        (await _fixture.WithDatabaseAsync(db => db.UserTokens.Select(token => token.Value).SingleAsync(Ct)))!;

    private static async Task<HttpStatusCode> StatusAsync(HttpClient client, Uri address) =>
        (await client.GetAsync(address, Ct)).StatusCode;
}
