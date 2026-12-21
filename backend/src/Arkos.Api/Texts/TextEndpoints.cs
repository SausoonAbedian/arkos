using System.Text.RegularExpressions;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Texts;

public static partial class TextEndpoints
{
    private const int MostTexts = 100;
    private const int LongestText = 2000;

    public static void MapTexts(this IEndpointRouteBuilder app) => app.MapGet("/api/text", GetAsync);

    public static void MapAdminTexts(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/text", GetAsync);

        // An empty text puts the original back.
        admin.MapPut("/text", async (Dictionary<string, string?> changes, ArkosDbContext db, EventLog log, CancellationToken ct) =>
        {
            if (changes.Count > MostTexts || changes.Any(change => !Key().IsMatch(change.Key) || change.Value?.Length > LongestText))
            {
                return Results.BadRequest();
            }

            var saved = await db.ChangedTexts.ToDictionaryAsync(text => text.Key, ct);
            foreach (var (key, value) in changes)
            {
                var text = saved.GetValueOrDefault(key);
                if (string.IsNullOrWhiteSpace(value))
                {
                    if (text is not null)
                    {
                        db.Remove(text);
                        saved.Remove(key);
                    }
                }
                else if (text is not null)
                {
                    text.Text = value.Trim();
                }
                else
                {
                    text = new ChangedText { Key = key, Text = value.Trim() };
                    db.Add(text);
                    saved.Add(key, text);
                }
            }

            if (saved.Count > MostTexts)
            {
                return Results.BadRequest();
            }

            // These texts are the homepage's, the only page that has any.
            log.AddIfChanged(EntryLevel.Important, LogWords.Content, LogWords.SettingsSaved, "Homepage changed");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static async Task<Dictionary<string, string>> GetAsync(ArkosDbContext db, CancellationToken ct) =>
        await db.ChangedTexts.AsNoTracking().ToDictionaryAsync(text => text.Key, text => text.Text, ct);

    [GeneratedRegex(@"^[a-z]+(\.[a-z0-9]+){1,4}\z")]
    private static partial Regex Key();
}
