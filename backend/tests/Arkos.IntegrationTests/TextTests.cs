using System.Net;
using System.Net.Http.Json;

namespace Arkos.IntegrationTests;

public sealed class TextTests(DatabaseServer server) : IAsyncLifetime
{
    private readonly ApiFixture _fixture = new(server);
    private HttpClient _admin = null!;
    private HttpClient _visitor = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await _fixture.InitializeAsync();
        _admin = await _fixture.CreateSignedInClientAsync();
        _visitor = _fixture.CreateClient();
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        _visitor.Dispose();
        await _fixture.DisposeAsync();
    }

    [Fact]
    public async Task Texts_can_be_changed_and_put_back()
    {
        Assert.Equal(HttpStatusCode.NoContent, await SaveAsync(new() { ["hero.title"] = " New headline ", ["what.title"] = "Who" }));
        Assert.Equal(new() { ["hero.title"] = "New headline", ["what.title"] = "Who" }, await SeenAsync());
        Assert.Equal(HttpStatusCode.NoContent, await SaveAsync(new() { ["hero.title"] = "", ["what.title"] = "What" }));
        Assert.Equal(new() { ["what.title"] = "What" }, await SeenAsync());
    }

    [Theory]
    [InlineData("not a key", 1)]
    [InlineData("hero.title", 2001)]
    public async Task Only_proper_keys_and_lengths_are_accepted(string key, int length)
    {
        Assert.Equal(HttpStatusCode.BadRequest, await SaveAsync(new() { [key] = new string('x', length) }));
        Assert.Empty(await SeenAsync());
    }

    private async Task<HttpStatusCode> SaveAsync(Dictionary<string, string?> changes) =>
        (await _admin.PutAsJsonAsync("/api/admin/text", changes, Ct)).StatusCode;

    private async Task<Dictionary<string, string>> SeenAsync() => (await _visitor.GetFromJsonAsync<Dictionary<string, string>>("/api/text", Ct))!;
}
