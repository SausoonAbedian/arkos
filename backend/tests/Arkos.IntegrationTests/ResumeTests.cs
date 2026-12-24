using System.Net;
using System.Net.Http.Json;
using Arkos.Api.Resume;
using Microsoft.EntityFrameworkCore;

namespace Arkos.IntegrationTests;

public sealed class ResumeTests(DatabaseServer server) : IAsyncLifetime
{
    private readonly ApiFixture _fixture = new(server);
    private HttpClient _visitor = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await _fixture.InitializeAsync();
        _visitor = _fixture.CreateClient(asWebsite: false);
    }

    public async ValueTask DisposeAsync()
    {
        _visitor.Dispose();
        await _fixture.DisposeAsync();
    }

    [Fact]
    public async Task The_page_gets_the_resume_as_it_is_written_in_the_code()
    {
        var page = await _visitor.GetFromJsonAsync<ResumeContent>("/api/resume", Ct);
        Assert.Equal(ResumeContent.Own.Name, page!.Name);
        Assert.Equal(ResumeContent.Own.Summary, page.Summary);
        Assert.Equal(
            ResumeContent.Own.Sections.SelectMany(section => section.WithAllInside()).SelectMany(entry => entry.Text.Prepend(entry.Title)),
            page.Sections.SelectMany(section => section.WithAllInside()).SelectMany(entry => entry.Text.Prepend(entry.Title)));
    }

    [Theory]
    [InlineData("pdf", "-Resume.pdf")]
    [InlineData("designed", "-Resume-Designed.pdf")]
    public async Task Both_files_download_under_the_owners_name_and_are_counted(string format, string nameEnd)
    {
        var sizes = new List<int>();
        for (var i = 0; i < 2; i++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri($"/api/resume/download/{format}", UriKind.Relative));
            request.Headers.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36");
            using var file = await _visitor.SendAsync(request, Ct);
            Assert.Equal("application/pdf", file.Content.Headers.ContentType?.MediaType);
            Assert.Equal($"{ResumeContent.Own.Name.Replace(' ', '-')}{nameEnd}", file.Content.Headers.ContentDisposition?.FileNameStar);
            sizes.Add((await file.Content.ReadAsByteArrayAsync(Ct)).Length);
        }

        // Made once and kept.
        Assert.Equal(sizes[0], sizes[1]);
        Assert.Equal(2, await _fixture.WithDatabaseAsync(db => db.VisitCounts.Where(count => count.What == $"download:{format}").SumAsync(count => count.Count, Ct)));
    }

    [Fact]
    public async Task The_files_download_while_the_database_is_away()
    {
        _visitor.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
        await _fixture.SetDatabaseReachableAsync(false);
        using var file = await _visitor.GetAsync(new Uri("/api/resume/download/pdf", UriKind.Relative), Ct);
        Assert.Equal((HttpStatusCode.OK, "application/pdf"), (file.StatusCode, file.Content.Headers.ContentType?.MediaType));
        await _fixture.SetDatabaseReachableAsync(true);
    }

    [Theory]
    [InlineData("/api/resume/download/docx")]
    [InlineData("/api/resume/download/md")]
    // Their contents are in the website's code since 1.2.0.
    [InlineData("/api/content/resume")]
    [InlineData("/api/content/about")]
    [InlineData("/api/changelog")]
    [InlineData("/api/contact")]
    [InlineData("/api/text")]
    public async Task There_is_nothing_else(string address) =>
        Assert.Equal(HttpStatusCode.NotFound, (await _visitor.GetAsync(new Uri(address, UriKind.Relative), Ct)).StatusCode);
}
