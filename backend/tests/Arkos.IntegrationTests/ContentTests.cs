using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Content;

namespace Arkos.IntegrationTests;

public sealed class ContentTests(DatabaseServer server) : IAsyncLifetime
{
    private const string Draft = "/api/admin/content/resume";
    private const string Publish = "/api/admin/content/resume/publish";
    private const string Public = "/api/content/resume";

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
    public async Task Visitors_see_a_page_only_once_it_is_published_and_never_its_draft()
    {
        await SaveAsync(Page("First"), 0);
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(_visitor, Public));

        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PostAsJsonAsync(Publish, new PublishRequest(1), Ct)).StatusCode);
        Assert.Equal("First", await PublicTitleAsync());

        await SaveAsync(Page("Second"), 1);
        Assert.Equal("First", await PublicTitleAsync());
    }

    [Theory]
    [InlineData("/api/admin/content/resume")]
    [InlineData("/api/admin/contact")]
    [InlineData("/api/admin/text")]
    [InlineData("/api/admin/resume/preview/pdf")]
    public async Task Signed_out_visitors_get_nothing_from_admin(string address)
    {
        using var signedOut = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, await StatusAsync(signedOut, address));
    }

    [Fact]
    public async Task Blocks_come_back_exactly_as_they_were_saved()
    {
        var inner = new Block
        {
            Id = Guid.NewGuid(), Start = "2021-03", Ongoing = true, Link = "https://example.com", Tags = ["C#"],
            Text = new Dictionary<string, BlockText> { ["en"] = new() { Title = "Work", Body = "- one\n- two" } },
        };
        var page = Page("Nested") with { Blocks = [new Block { Id = Guid.NewGuid(), Blocks = [inner] }] };
        await SaveAsync(page, 0);

        var saved = Assert.Single(Assert.Single((await _admin.GetFromJsonAsync<DraftPage>(Draft, Ct))!.Body.Blocks).Blocks);
        Assert.Equal((inner.Id, inner.Start, inner.Ongoing, inner.Link), (saved.Id, saved.Start, saved.Ongoing, saved.Link));
        Assert.Equal(inner.Tags, saved.Tags);
        Assert.Equal(inner.Text, saved.Text);
    }

    [Fact]
    public async Task A_window_that_fell_behind_cannot_overwrite_newer_work()
    {
        await SaveAsync(Page("Window one"), 0);
        var late = await _admin.PutAsJsonAsync(Draft, new SaveDraftRequest(Page("Window two"), 0), Ct);
        Assert.Equal(HttpStatusCode.Conflict, late.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await _admin.PostAsJsonAsync(Publish, new PublishRequest(0), Ct)).StatusCode);
        Assert.Equal("Window one", (await _admin.GetFromJsonAsync<DraftPage>(Draft, Ct))!.Body.HeaderWords().Title);
    }

    [Fact]
    public async Task Problems_name_the_block_and_field_to_fix()
    {
        var block = new Block { Id = Guid.NewGuid(), Link = "javascript:alert(1)" };
        var response = await _admin.PutAsJsonAsync(Draft, new SaveDraftRequest(Page("Bad link") with { Blocks = [block] }, 0), Ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var problem = Assert.Single((await response.Content.ReadFromJsonAsync<ProblemsResponse>(Ct))!.Problems);
        Assert.Equal((block.Id, "link"), (problem.BlockId, problem.Field));
    }

    [Fact]
    public async Task Unknown_pages_do_not_exist()
    {
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(_admin, "/api/admin/content/secrets"));
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(_visitor, "/api/content/secrets"));
    }

    [Theory]
    [InlineData("pdf", "Resume.pdf")]
    [InlineData("designed", "Resume-Designed.pdf")]
    public async Task Downloads_follow_the_published_resume(string format, string nameEnd)
    {
        var address = $"/api/resume/download/{format}";
        await SaveAsync(Page("Ani Petrosyan"), 0);
        Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(_visitor, address));
        Assert.Equal(HttpStatusCode.OK, await StatusAsync(_admin, $"/api/admin/resume/preview/{format}"));

        await _admin.PostAsJsonAsync(Publish, new PublishRequest(1), Ct);
        var first = await _visitor.GetAsync(new Uri(address, UriKind.Relative), Ct);
        Assert.Equal("application/pdf", first.Content.Headers.ContentType?.MediaType);
        Assert.Equal($"Ani-Petrosyan-{nameEnd}", first.Content.Headers.ContentDisposition?.FileNameStar);

        await SaveAsync(Page("Ani Sargsyan"), 1);
        await _admin.PostAsJsonAsync(Publish, new PublishRequest(2), Ct);
        var second = await _visitor.GetAsync(new Uri(address, UriKind.Relative), Ct);
        Assert.Equal($"Ani-Sargsyan-{nameEnd}", second.Content.Headers.ContentDisposition?.FileNameStar);

        // The resume comes as two PDFs and nothing else.
        foreach (var other in new[] { "docx", "md" })
        {
            Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(_visitor, $"/api/resume/download/{other}"));
            Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(_admin, $"/api/admin/resume/preview/{other}"));
        }
    }

    [Fact]
    public async Task Contact_details_are_checked_saved_and_shown()
    {
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _admin.PutAsJsonAsync("/api/admin/contact", new ContactResponse("nope", null, null), Ct)).StatusCode);
        var contact = new ContactResponse("ani@example.test", null, "https://github.com/ani-example");
        Assert.Equal(new ContactResponse(null, null, null), await _visitor.GetFromJsonAsync<ContactResponse>("/api/contact", Ct));
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync("/api/admin/contact", contact, Ct)).StatusCode);
        // The footer reads them from here. They are no longer part of a page.
        Assert.Equal(contact, await _visitor.GetFromJsonAsync<ContactResponse>("/api/contact", Ct));
    }

    private static ContentBody Page(string title) =>
        new() { Header = new Dictionary<string, HeaderText> { ["en"] = new() { Title = title } } };

    private async Task SaveAsync(ContentBody body, int basedOn)
    {
        var response = await _admin.PutAsJsonAsync(Draft, new SaveDraftRequest(body, basedOn), Ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(basedOn + 1, (await response.Content.ReadFromJsonAsync<VersionResponse>(Ct))!.Version);
    }

    private async Task<string?> PublicTitleAsync() => (await _visitor.GetFromJsonAsync<PublicPage>(Public, Ct))!.Body.HeaderWords().Title;

    private static async Task<HttpStatusCode> StatusAsync(HttpClient client, string address) =>
        (await client.GetAsync(new Uri(address, UriKind.Relative), Ct)).StatusCode;
}
