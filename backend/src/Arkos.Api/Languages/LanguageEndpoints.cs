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

/// <param name="Texts">The texts changed in this language, outdated ones too.</param>
/// <param name="English">The texts changed in English, to translate from.</param>
/// <param name="Outdated">The keys whose words in this language belong to an earlier English text.</param>
public sealed record AdminTextsResponse(
    IReadOnlyDictionary<string, string> Texts, IReadOnlyDictionary<string, string> English, IReadOnlyList<string> Outdated);

public static partial class LanguageEndpoints
{
    /// <summary>Number forms that some languages have and English doesn't. They translate the English "other" form.</summary>
    private static readonly string[] ExtraForms = [".few", ".many"];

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
        {
            if (!Content.Languages.All.Contains(language))
            {
                return Results.NotFound();
            }

            // A changed English text takes the place of its translations until there are new ones.
            var (own, english) = await ChangedAsync(language, db, ct);
            var texts = WithExtraForms(english);
            foreach (var text in own.Where(text => IsCurrent(text, english)))
            {
                texts[text.Key] = text.Text;
            }

            return Results.Ok(texts);
        });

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

        admin.MapGet("/text/{language}", async (string language, ArkosDbContext db, CancellationToken ct) =>
        {
            if (!Content.Languages.All.Contains(language))
            {
                return Results.NotFound();
            }

            var (own, english) = await ChangedAsync(language, db, ct);
            IEnumerable<string> outdated = language == Content.Languages.Default
                ? []
                : WithExtraForms(english).Keys.Union(own.Select(text => text.Key))
                    .Except(own.Where(text => IsCurrent(text, english)).Select(text => text.Key)).Order(StringComparer.Ordinal);
            return Results.Ok(new AdminTextsResponse(own.ToDictionary(text => text.Key, text => text.Text), english, [.. outdated]));
        });

        // An empty text puts the original back.
        admin.MapPut("/text/{language}", async (string language, Dictionary<string, string?> changes, ArkosDbContext db, CancellationToken ct) =>
        {
            if (!Content.Languages.All.Contains(language) || changes.Count > MostTexts || changes.Any(change => !Key().IsMatch(change.Key) || change.Value?.Length > LongestText))
            {
                return Results.BadRequest();
            }

            var saved = await db.ChangedTexts.Where(text => text.Language == language).ToDictionaryAsync(text => text.Key, ct);
            var (_, english) = await ChangedAsync(language, db, ct);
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
                    own.English = EnglishFor(own, english);
                }
                else
                {
                    own = new ChangedText { Language = language, Key = key, Text = value.Trim() };
                    own.English = EnglishFor(own, english);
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

    private static async Task<(List<ChangedText> Own, Dictionary<string, string> English)> ChangedAsync(string language, ArkosDbContext db, CancellationToken ct)
    {
        var changed = await db.ChangedTexts.AsNoTracking()
            .Where(text => text.Language == language || text.Language == Content.Languages.Default).ToListAsync(ct);
        return (
            [.. changed.Where(text => text.Language == language)],
            changed.Where(text => text.Language == Content.Languages.Default).ToDictionary(text => text.Key, text => text.Text));
    }

    private static string? EnglishFor(ChangedText text, Dictionary<string, string> english)
    {
        var form = ExtraForms.FirstOrDefault(form => text.Key.EndsWith(form, StringComparison.Ordinal));
        return text.Language == Content.Languages.Default ? null : english.GetValueOrDefault(form is null ? text.Key : text.Key[..^form.Length] + ".other");
    }

    private static bool IsCurrent(ChangedText text, Dictionary<string, string> english) => text.English == EnglishFor(text, english);

    private static Dictionary<string, string> WithExtraForms(Dictionary<string, string> english)
    {
        var texts = new Dictionary<string, string>(english);
        foreach (var (key, text) in english.Where(text => text.Key.EndsWith(".other", StringComparison.Ordinal)))
        {
            foreach (var form in ExtraForms)
            {
                texts[key[..^".other".Length] + form] = text;
            }
        }

        return texts;
    }

    [GeneratedRegex(@"^[a-z]+(\.[a-z0-9]+){1,4}\z")]
    private static partial Regex Key();
}
