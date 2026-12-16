using Arkos.Api.Content;
using Arkos.Api.Security;
using Arkos.Api.Visits;
using Microsoft.Extensions.Caching.Memory;

namespace Arkos.Api.Resume;

public static class ResumeEndpoints
{
    private sealed record Format(string ContentType, Func<ResumeDocument, byte[]> Write);

    private static readonly Dictionary<string, Format> Formats = new()
    {
        ["pdf"] = new("application/pdf", PdfResume.Write),
        ["docx"] = new("application/vnd.openxmlformats-officedocument.wordprocessingml.document", WordResume.Write),
        ["md"] = new("text/markdown; charset=utf-8", MarkdownResume.Write),
    };

    public static void MapResume(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/resume/download/{format}", async (
            string format, string? language, ContentService content, IMemoryCache cache, VisitRecorder visits, HttpContext http, CancellationToken ct) =>
        {
            var page = await content.GetAsync(ContentPage.Resume, ct);
            if (page.Published is null || !Formats.TryGetValue(format, out var kind))
            {
                return Results.NotFound();
            }

            // Made once for each published version and kept, so downloads stay cheap however many there are.
            var contact = await content.GetContactAsync(ct);
            var words = Known(language);
            var key = ("resume", format, words, page.PublishedAt, contact.Email, contact.LinkedIn, contact.GitHub);
            var file = cache.GetOrCreate(key, entry =>
            {
                entry.SlidingExpiration = TimeSpan.FromHours(6);
                return Make(page.Published, contact, words, format, kind);
            })!;
            await visits.RecordAsync(VisitRecorder.DownloadPrefix + format, http, touchScreen: false, ct);
            return Results.File(file.Content, kind.ContentType, file.Name);
        }).RequireRateLimiting(SecuritySetup.DownloadLimit);

    /// <summary>The same files from the draft, to check before publishing.</summary>
    public static void MapAdminResume(this IEndpointRouteBuilder admin) =>
        admin.MapGet("/resume/preview/{format}", async (string format, string? language, ContentService content, CancellationToken ct) =>
        {
            if (!Formats.TryGetValue(format, out var kind))
            {
                return Results.NotFound();
            }

            var page = await content.GetAsync(ContentPage.Resume, ct);
            var file = Make(page.Draft, await content.GetContactAsync(ct), Known(language), format, kind);
            return Results.File(file.Content, kind.ContentType, file.Name);
        });

    private sealed record ResumeFile(byte[] Content, string Name);

    private static string Known(string? language) => language is not null && Content.Languages.All.Contains(language) ? language : Content.Languages.Default;

    private static ResumeFile Make(ContentBody body, ContactDetails contact, string language, string format, Format kind)
    {
        var resume = ResumeDocument.From(body, contact, language);
        return new(kind.Write(resume), $"{resume.FileName}.{format}");
    }
}
