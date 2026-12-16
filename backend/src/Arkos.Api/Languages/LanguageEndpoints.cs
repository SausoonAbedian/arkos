using System.Globalization;
using System.Text.RegularExpressions;
using Arkos.Api.Content;
using Arkos.Api.Data;
using Arkos.Api.Security;
using Arkos.Api.Visits;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Languages;

public sealed record WantedLanguage(string? Language, bool Chosen);

public sealed record RequestTotal(string Language, string Country, int Chosen, int FromCountry, DateOnly LastDay);

public sealed record LanguagesResponse(IReadOnlyList<string> Offered, IReadOnlyList<RequestTotal> Requests);

public sealed record SaveLanguagesRequest(IReadOnlyList<string> Offered);

public static partial class LanguageEndpoints
{
    private const int MostTexts = 600;
    private const int LongestText = 2000;

    /// <summary>Codes of languages that really exist, so nothing made up can be recorded.</summary>
    private static readonly HashSet<string> Known =
        [.. CultureInfo.GetCultures(CultureTypes.NeutralCultures).Select(culture => culture.TwoLetterISOLanguageName).Where(code => code.Length is 2 or 3)];

    public static async Task<IReadOnlyList<string>> OfferedAsync(this ArkosDbContext db, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(db);
        return [Content.Languages.Default, .. await db.OfferedLanguages.AsNoTracking().OrderBy(language => language.Code).Select(language => language.Code).ToListAsync(ct)];
    }

    public static void MapLanguages(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/text/{language}", async (string language, ArkosDbContext db, CancellationToken ct) =>
            await TextsAsync(language, db, ct));

        app.MapPost("/api/languages/requests", async (
            WantedLanguage wanted, HttpContext http, ArkosDbContext db, Countries countries, TimeProvider clock, CancellationToken ct) =>
        {
            var language = wanted.Language ?? "";
            if (!Known.Contains(language) || (await db.OfferedAsync(ct)).Contains(language))
            {
                return Results.BadRequest();
            }

            if (VisitRecorder.IsCounted(http))
            {
                var day = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
                var country = countries.Find(http.Connection.RemoteIpAddress);
                await db.Database.ExecuteSqlAsync(
                    $"""
                    INSERT INTO "LanguageRequests" ("Day", "Language", "Country", "Chosen", "Count") VALUES ({day}, {language}, {country}, {wanted.Chosen}, 1)
                    ON CONFLICT ("Day", "Language", "Country", "Chosen") DO UPDATE SET "Count" = "LanguageRequests"."Count" + 1
                    """,
                    ct);
            }

            return Results.NoContent();
        }).RequireRateLimiting(SecuritySetup.LanguageLimit);
    }

    public static void MapAdminLanguages(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/languages", async (ArkosDbContext db, CancellationToken ct) =>
        {
            var requests = await db.LanguageRequests.AsNoTracking().GroupBy(request => new { request.Language, request.Country })
                .Select(group => new RequestTotal(
                    group.Key.Language, group.Key.Country, group.Where(request => request.Chosen).Sum(request => request.Count),
                    group.Where(request => !request.Chosen).Sum(request => request.Count), group.Max(request => request.Day)))
                .ToListAsync(ct);
            return new LanguagesResponse(await db.OfferedAsync(ct), [.. requests.OrderByDescending(request => request.Chosen + request.FromCountry).ThenBy(request => request.Language, StringComparer.Ordinal)]);
        });

        admin.MapPut("/languages", async (SaveLanguagesRequest request, ArkosDbContext db, CancellationToken ct) =>
        {
            var wanted = request.Offered.Where(code => code != Content.Languages.Default).ToHashSet();
            if (wanted.Any(code => !Content.Languages.All.Contains(code)))
            {
                return Results.BadRequest();
            }

            var offered = await db.OfferedLanguages.ToListAsync(ct);
            db.RemoveRange(offered.Where(language => !wanted.Contains(language.Code)));
            db.AddRange(wanted.Except(offered.Select(language => language.Code)).Select(code => new OfferedLanguage { Code = code }));
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        admin.MapGet("/text/{language}", async (string language, ArkosDbContext db, CancellationToken ct) => await TextsAsync(language, db, ct));

        // An empty text puts the original back.
        admin.MapPut("/text/{language}", async (string language, Dictionary<string, string?> changes, ArkosDbContext db, CancellationToken ct) =>
        {
            if (!Content.Languages.All.Contains(language) || changes.Count > MostTexts || changes.Any(change => !Key().IsMatch(change.Key) || change.Value?.Length > LongestText))
            {
                return Results.BadRequest();
            }

            var saved = await db.ChangedTexts.Where(text => text.Language == language).ToDictionaryAsync(text => text.Key, ct);
            foreach (var (key, value) in changes)
            {
                var own = saved.GetValueOrDefault(key);
                if (string.IsNullOrWhiteSpace(value))
                {
                    if (own is not null)
                    {
                        db.Remove(own);
                        saved.Remove(key);
                    }
                }
                else if (own is not null)
                {
                    own.Text = value.Trim();
                }
                else
                {
                    own = new ChangedText { Language = language, Key = key, Text = value.Trim() };
                    db.Add(own);
                    saved.Add(key, own);
                }
            }

            if (saved.Count > MostTexts)
            {
                return Results.BadRequest();
            }

            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static async Task<IResult> TextsAsync(string language, ArkosDbContext db, CancellationToken ct) => Content.Languages.All.Contains(language)
        ? Results.Ok(await db.ChangedTexts.AsNoTracking().Where(text => text.Language == language).ToDictionaryAsync(text => text.Key, text => text.Text, ct))
        : Results.NotFound();

    [GeneratedRegex(@"^[a-z]+(\.[a-z0-9]+){1,4}\z")]
    private static partial Regex Key();
}
