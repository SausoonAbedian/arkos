using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Home;

namespace Arkos.IntegrationTests;

public sealed class HomeTests(DatabaseServer server) : IAsyncLifetime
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
    public async Task The_homepage_has_no_buttons_until_it_is_changed()
    {
        Assert.Equal(new HomeResponse(true, new(false, "projects"), new(false, "about")), await SeenAsync());
        // Saved twice: the first creates the settings and the second changes them.
        foreach (var wanted in new HomeResponse[] { new(false, new(true, "explore"), new(false, "resume")), new(true, new(false, "what"), new(true, "leetcode")) })
        {
            Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync("/api/admin/home", wanted, Ct)).StatusCode);
            Assert.Equal(wanted, await SeenAsync());
        }
    }

    [Theory]
    [InlineData("https://evil.example")]
    [InlineData("/about")]
    [InlineData("")]
    [InlineData(null)]
    public async Task A_button_can_only_lead_to_a_known_place(string? target)
    {
        Assert.Equal(HttpStatusCode.BadRequest, (await _admin.PutAsJsonAsync("/api/admin/home", new HomeResponse(true, new(true, target!), new(true, "about")), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _admin.PutAsJsonAsync("/api/admin/home", new { showText = true }, Ct)).StatusCode);
        Assert.Equal("projects", (await SeenAsync()).Primary.Target);
    }

    private async Task<HomeResponse> SeenAsync() => (await _visitor.GetFromJsonAsync<HomeResponse>("/api/home", Ct))!;
}
