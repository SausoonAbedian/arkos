using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Content;

namespace Arkos.IntegrationTests;

public sealed class ChangelogTests(DatabaseServer server) : IAsyncLifetime
{
    private const string Draft = "/api/admin/content/changelog";
    private const string Publish = "/api/admin/content/changelog/publish";
    private const string Public = "/api/changelog";

    private readonly ApiFixture _fixture = new(server);
    private HttpClient _admin = null!;
    private HttpClient _visitor = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await _fixture.InitializeAsync();
        _admin = await _fixture.CreateSignedInClientAsync();
        _visitor = _fixture.CreateClient(asWebsite: false);
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        _visitor.Dispose();
        await _fixture.DisposeAsync();
    }

    [Fact]
    public async Task There_is_no_changelog_until_a_version_with_a_date_is_published()
    {
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(Public));

        // A draft is nobody's business but the admin's, and neither is a published version without a date.
        var change = new Block { Id = Guid.NewGuid(), Kind = Changelog.Fixed, Text = Words("Resume", body: "The golden line fills.") };
        await SaveAsync([Version("1.1.0", null, change), Version("1.0.0", "2026-12-19")], 0);
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(Public));
        await SaveAsync([Version("1.1.0", null, change)], 1);
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PostAsJsonAsync(Publish, new PublishRequest(2), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(Public));

        // Its date is the day it goes live.
        await SaveAsync([Version("1.1.0", "2026-12-28", change)], 2);
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PostAsJsonAsync(Publish, new PublishRequest(3), Ct)).StatusCode);
        var page = (await _visitor.GetFromJsonAsync<ChangelogPage>(Public, Ct))!;
        var version = Assert.Single(page.Versions);
        Assert.Equal(("1.1.0", "2026-12-28", 1, 1), (version.Number, version.Date, page.Page, page.Pages));
        Assert.Equal(new ChangelogChange(change.Id, Changelog.Fixed, "Resume", "The golden line fills."), Assert.Single(version.Changes));
    }

    [Fact]
    public async Task Versions_come_ten_at_a_time_and_a_page_past_the_last_one_does_not_exist()
    {
        await SaveAsync([.. Enumerable.Range(1, 11).Select(day => Version($"1.{day}.0", $"2027-01-{day:00}")), Version("2.0.0", null)], 0);
        await _admin.PostAsJsonAsync(Publish, new PublishRequest(1), Ct);

        var first = (await _visitor.GetFromJsonAsync<ChangelogPage>(Public, Ct))!;
        Assert.Equal((10, 2, "1.11.0"), (first.Versions.Count, first.Pages, first.Versions[0].Number));
        Assert.Equal("1.1.0", Assert.Single((await _visitor.GetFromJsonAsync<ChangelogPage>($"{Public}?page=2", Ct))!.Versions).Number);
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync($"{Public}?page=3"));
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync($"{Public}?page=0"));
        Assert.Equal(HttpStatusCode.BadRequest, await StatusAsync($"{Public}?page=two"));
    }

    [Fact]
    public async Task The_address_for_whole_pages_never_gives_the_changelog_away()
    {
        await SaveAsync([Version("1.1.0", null), Version("1.0.0", "2026-12-19")], 0);
        await _admin.PostAsJsonAsync(Publish, new PublishRequest(1), Ct);
        Assert.Equal(HttpStatusCode.OK, await StatusAsync(Public));
        // It would hold the version that isn't released yet.
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync("/api/content/changelog"));
    }

    [Fact]
    public async Task What_is_wrong_is_named_when_saving_and_when_publishing()
    {
        var wrongDay = await _admin.PutAsJsonAsync(Draft, new SaveDraftRequest(new ContentBody { Blocks = [Version("1.0.0", "2026-12")] }, 0), Ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, wrongDay.StatusCode);
        Assert.Equal("start", Assert.Single((await wrongDay.Content.ReadFromJsonAsync<ProblemsResponse>(Ct))!.Problems).Field);

        // A number that isn't finished can be saved, and is asked for at publishing.
        await SaveAsync([Version("1.0", "2026-12-19")], 0);
        var unfinished = await _admin.PostAsJsonAsync(Publish, new PublishRequest(1), Ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, unfinished.StatusCode);
        Assert.Equal("title", Assert.Single((await unfinished.Content.ReadFromJsonAsync<ProblemsResponse>(Ct))!.Problems).Field);
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(Public));
    }

    private static Dictionary<string, BlockText> Words(string? title, string? body = null) => new() { ["en"] = new() { Title = title, Body = body } };

    private static Block Version(string number, string? date, params Block[] changes) =>
        new() { Id = Guid.NewGuid(), Text = Words(number), Start = date, Blocks = changes };

    private async Task SaveAsync(Block[] versions, int basedOn)
    {
        var response = await _admin.PutAsJsonAsync(Draft, new SaveDraftRequest(new ContentBody { Blocks = versions }, basedOn), Ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(basedOn + 1, (await response.Content.ReadFromJsonAsync<VersionResponse>(Ct))!.Version);
    }

    private async Task<HttpStatusCode> StatusAsync(string address) => (await _visitor.GetAsync(new Uri(address, UriKind.Relative), Ct)).StatusCode;
}
