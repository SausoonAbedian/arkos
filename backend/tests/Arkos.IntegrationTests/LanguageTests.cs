using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Content;
using Arkos.Api.Languages;
using Arkos.Api.Visits;
using Microsoft.EntityFrameworkCore;

namespace Arkos.IntegrationTests;

public sealed class LanguageTests(DatabaseServer server) : IAsyncLifetime
{
    private readonly ApiFixture _fixture = new(server, settings: new Dictionary<string, string> { ["Countries:PretendCountry"] = "am" });
    private HttpClient _admin = null!;
    private HttpClient _visitor = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await _fixture.InitializeAsync();
        _admin = await _fixture.CreateSignedInClientAsync();
        _visitor = _fixture.CreateClient(asWebsite: false);
        _visitor.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0");
        // The test server has no address of its own to give.
        _visitor.DefaultRequestHeaders.Add("X-Forwarded-For", "172.18.0.1");
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        _visitor.Dispose();
        await _fixture.DisposeAsync();
    }

    [Fact]
    public async Task Only_English_is_offered_until_another_language_is_switched_on()
    {
        Assert.Equal(("AM", "en"), await VisitAsync());
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync("/api/admin/languages", new SaveLanguagesRequest(["en", "ru", "hy"]), Ct)).StatusCode);
        Assert.Equal(("AM", "en hy ru"), await VisitAsync());
        await _admin.PutAsJsonAsync("/api/admin/languages", new SaveLanguagesRequest(["ru"]), Ct);
        Assert.Equal(("AM", "en ru"), await VisitAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await _admin.PutAsJsonAsync("/api/admin/languages", new SaveLanguagesRequest(["de"]), Ct)).StatusCode);
    }

    [Fact]
    public async Task Wanted_languages_are_added_up_by_language_and_country()
    {
        Assert.Equal(HttpStatusCode.NoContent, await WantAsync("de", chosen: true));
        Assert.Equal(HttpStatusCode.NoContent, await WantAsync("de", chosen: true));
        Assert.Equal(HttpStatusCode.NoContent, await WantAsync("de", chosen: false));
        var request = Assert.Single((await _admin.GetFromJsonAsync<LanguagesResponse>("/api/admin/languages", Ct))!.Requests);
        Assert.Equal(("de", "AM", 2, 1), (request.Language, request.Country, request.Chosen, request.FromCountry));
    }

    [Theory]
    [InlineData("en")]
    [InlineData("xx")]
    [InlineData("<script>")]
    [InlineData(null)]
    public async Task Languages_the_site_has_or_that_do_not_exist_are_not_recorded(string? language)
    {
        Assert.Equal(HttpStatusCode.BadRequest, await WantAsync(language, chosen: true));
        Assert.Equal(0, await _fixture.WithDatabaseAsync(db => db.LanguageRequests.CountAsync(Ct)));
    }

    [Fact]
    public async Task Language_requests_have_a_limit()
    {
        HttpStatusCode last = default;
        for (var i = 0; i < 11; i++)
        {
            last = await WantAsync("de", chosen: true);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, last);
    }

    [Fact]
    public async Task Texts_can_be_changed_and_put_back()
    {
        await SaveTextAsync("hy", new() { ["hero.title"] = " Նոր վերնագիր ", ["nav.menu"] = "Մենյու" });
        Assert.Equal(new() { ["hero.title"] = "Նոր վերնագիր", ["nav.menu"] = "Մենյու" }, await _visitor.GetFromJsonAsync<Dictionary<string, string>>("/api/text/hy", Ct));
        await SaveTextAsync("hy", new() { ["hero.title"] = "" });
        Assert.Equal(new() { ["nav.menu"] = "Մենյու" }, await _visitor.GetFromJsonAsync<Dictionary<string, string>>("/api/text/hy", Ct));
        Assert.Empty((await _visitor.GetFromJsonAsync<Dictionary<string, string>>("/api/text/ru", Ct))!);
    }

    [Fact]
    public async Task A_translation_stops_showing_once_the_English_changes_and_comes_back_with_it()
    {
        await SaveTextAsync("hy", new() { ["hero.title"] = "Հին" });
        Assert.Empty((await InAdminAsync("hy")).Outdated);

        await SaveTextAsync("en", new() { ["hero.title"] = "New", ["hero.text"] = "Words" });
        Assert.Equal(new() { ["hero.title"] = "New", ["hero.text"] = "Words" }, await SeenAsync("hy"));
        var admin = await InAdminAsync("hy");
        Assert.Equal(["hero.text", "hero.title"], admin.Outdated);
        Assert.Equal(("Հին", "New"), (admin.Texts["hero.title"], admin.English["hero.title"]));

        await SaveTextAsync("hy", new() { ["hero.title"] = "Նոր" });
        Assert.Equal(new() { ["hero.title"] = "Նոր", ["hero.text"] = "Words" }, await SeenAsync("hy"));
        Assert.Equal(["hero.text"], (await InAdminAsync("hy")).Outdated);

        // With the original English back, a translation of the changed one is the outdated one.
        await SaveTextAsync("en", new() { ["hero.title"] = "", ["hero.text"] = "" });
        Assert.Empty(await SeenAsync("hy"));
        Assert.Equal(["hero.title"], (await InAdminAsync("hy")).Outdated);
        Assert.Empty((await InAdminAsync("en")).Outdated);
    }

    [Fact]
    public async Task Number_forms_English_does_not_have_follow_its_general_form()
    {
        await SaveTextAsync("en", new() { ["projects.stars.other"] = "{count} likes" });
        Assert.Equal("{count} likes", (await SeenAsync("ru"))["projects.stars.few"]);
        await SaveTextAsync("ru", new() { ["projects.stars.few"] = "{count} отметки" });
        Assert.Equal("{count} отметки", (await SeenAsync("ru"))["projects.stars.few"]);
        Assert.Equal(["projects.stars.many", "projects.stars.other"], (await InAdminAsync("ru")).Outdated);
    }

    [Theory]
    [InlineData("de", "hero.title", "x")]
    [InlineData("hy", "not a key", "x")]
    [InlineData("hy", "hero.title", null)]
    public async Task Only_known_languages_and_proper_keys_are_accepted(string language, string key, string? text)
    {
        var response = await _admin.PutAsJsonAsync($"/api/admin/text/{language}", new Dictionary<string, string?> { [key] = text ?? new string('x', 2001) }, Ct);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Downloads_come_in_the_chosen_language_with_English_where_a_text_is_missing()
    {
        var page = new ContentBody
        {
            Header = new Dictionary<string, HeaderText> { ["en"] = new() { Title = "Ani Petrosyan", Subtitle = "Engineer" }, ["hy"] = new() { Subtitle = "Ինժեներ" } },
            Blocks = [new Block { Id = Guid.NewGuid(), Start = "2021-03", Ongoing = true, Text = new Dictionary<string, BlockText> { ["en"] = new() { Title = "Work", Body = "Some text" }, ["hy"] = new() { Title = "Աշխատանք", Body = " " } } }],
        };
        await _admin.PutAsJsonAsync("/api/admin/content/resume", new SaveDraftRequest(page, 0), Ct);
        await _admin.PostAsJsonAsync("/api/admin/content/resume/publish", new PublishRequest(1), Ct);

        var armenian = await _visitor.GetStringAsync(new Uri("/api/resume/download/md?language=hy", UriKind.Relative), Ct);
        foreach (var expected in new[] { "# Ani Petrosyan", "**Ինժեներ**", "## Աշխատանք", "Some text", "այժմ" })
        {
            Assert.Contains(expected, armenian, StringComparison.Ordinal);
        }

        Assert.Contains("**Engineer**", await _visitor.GetStringAsync(new Uri("/api/resume/download/md?language=de", UriKind.Relative), Ct), StringComparison.Ordinal);
    }

    private async Task<(string Country, string Languages)> VisitAsync()
    {
        var answer = await (await _visitor.PostAsJsonAsync("/api/visits", new VisitRequest("/", false), Ct)).Content.ReadFromJsonAsync<VisitorResponse>(Ct);
        return (answer!.Country, string.Join(' ', answer.Languages));
    }

    private async Task<HttpStatusCode> WantAsync(string? language, bool chosen) =>
        (await _visitor.PostAsJsonAsync("/api/languages/requests", new WantedLanguage(language, chosen), Ct)).StatusCode;

    private async Task<Dictionary<string, string>> SeenAsync(string language) =>
        (await _visitor.GetFromJsonAsync<Dictionary<string, string>>($"/api/text/{language}", Ct))!;

    private async Task<AdminTextsResponse> InAdminAsync(string language) =>
        (await _admin.GetFromJsonAsync<AdminTextsResponse>($"/api/admin/text/{language}", Ct))!;

    private async Task SaveTextAsync(string language, Dictionary<string, string?> changes) =>
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PutAsJsonAsync($"/api/admin/text/{language}", changes, Ct)).StatusCode);
}
