using Arkos.Api.Security;
using Arkos.Api.Visits;

namespace Arkos.Api.Resume;

public static class ResumeEndpoints
{
    private sealed record ResumeFile(byte[] Content, string Name);

    /// <summary>
    /// Both are PDFs, each made once, when it is first asked for. "pdf" is the plain one, as it always was, so earlier
    /// download counts stay true.
    /// </summary>
    private static readonly Dictionary<string, Lazy<ResumeFile>> Files = new()
    {
        ["pdf"] = new(() => Make(PdfResume.Write, "")),
        ["designed"] = new(() => Make(DesignedResume.Write, "-Designed")),
    };

    public static void MapResume(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/resume", () => ResumeContent.Own);

        app.MapGet("/api/resume/download/{format}", async (string format, VisitRecorder visits, HttpContext http, CancellationToken ct) =>
        {
            if (!Files.TryGetValue(format, out var file))
            {
                return Results.NotFound();
            }

            await visits.RecordAsync(VisitRecorder.DownloadPrefix + format, http, touchScreen: false, ct);
            return Results.File(file.Value.Content, "application/pdf", file.Value.Name);
        }).RequireRateLimiting(SecuritySetup.DownloadLimit);
    }

    /// <param name="write">Makes the file.</param>
    /// <param name="suffix">What its name ends in, after the person's name and "Resume".</param>
    private static ResumeFile Make(Func<ResumeDocument, byte[]> write, string suffix)
    {
        var resume = ResumeDocument.From(ResumeContent.Own);
        return new(write(resume), $"{resume.FileName}{suffix}.pdf");
    }
}
