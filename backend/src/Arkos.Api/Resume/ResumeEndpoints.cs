using Arkos.Api.Content;
using Arkos.Api.Security;
using Arkos.Api.Visits;
using Microsoft.Extensions.Caching.Memory;

namespace Arkos.Api.Resume;

public static class ResumeEndpoints
{
    /// <param name="Write">Makes the file.</param>
    /// <param name="Suffix">What its name ends in, after the person's name and "Resume".</param>
    private sealed record Format(Func<ResumeDocument, byte[]> Write, string Suffix);

    /// <summary>Both are PDFs. "pdf" is the plain one, as it always was, so earlier download counts stay true.</summary>
    private static readonly Dictionary<string, Format> Formats = new()
    {
        ["pdf"] = new(PdfResume.Write, ""),
        ["designed"] = new(DesignedResume.Write, "-Designed"),
    };

    public static void MapResume(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/resume/download/{format}", async (
            string format, ContentService content, IMemoryCache cache, VisitRecorder visits, HttpContext http, CancellationToken ct) =>
        {
            var page = await content.GetAsync(ContentPage.Resume, ct);
            if (page.Published is null || !Formats.TryGetValue(format, out var kind))
            {
                return Results.NotFound();
            }

            // Made once for each published version and kept, so downloads stay cheap however many there are.
            var key = ("resume", format, page.PublishedAt);
            var file = cache.GetOrCreate(key, entry =>
            {
                entry.SlidingExpiration = TimeSpan.FromHours(6);
                return Make(page.Published, format, kind);
            })!;
            await visits.RecordAsync(VisitRecorder.DownloadPrefix + format, http, touchScreen: false, ct);
            return Results.File(file.Content, "application/pdf", file.Name);
        }).RequireRateLimiting(SecuritySetup.DownloadLimit);

    /// <summary>The same files from the draft, to check before publishing.</summary>
    public static void MapAdminResume(this IEndpointRouteBuilder admin) =>
        admin.MapGet("/resume/preview/{format}", async (string format, ContentService content, CancellationToken ct) =>
        {
            if (!Formats.TryGetValue(format, out var kind))
            {
                return Results.NotFound();
            }

            var page = await content.GetAsync(ContentPage.Resume, ct);
            var file = Make(page.Draft, format, kind);
            return Results.File(file.Content, "application/pdf", file.Name);
        });

    private sealed record ResumeFile(byte[] Content, string Name);

    private static ResumeFile Make(ContentBody body, string format, Format kind)
    {
        var resume = ResumeDocument.From(body);
        return new(kind.Write(resume), $"{resume.FileName}{kind.Suffix}.pdf");
    }
}
