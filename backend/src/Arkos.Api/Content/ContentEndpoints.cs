using Arkos.Api.Photos;

namespace Arkos.Api.Content;

public sealed record PublicPage(ContentBody Body, IReadOnlyDictionary<Guid, PhotoSize> Photos, DateTimeOffset PublishedAt);

public sealed record DraftPage(
    ContentBody Body, IReadOnlyDictionary<Guid, PhotoSize> Photos, int Version, int PublishedVersion, DateTimeOffset? PublishedAt);

public sealed record SaveDraftRequest(ContentBody Body, int Version);

public sealed record PublishRequest(int Version);

public sealed record VersionResponse(int Version);

public sealed record ContactResponse(string? Email, string? LinkedIn, string? GitHub)
{
    public static ContactResponse From(ContactDetails contact)
    {
        ArgumentNullException.ThrowIfNull(contact);
        return new(contact.Email, contact.LinkedIn, contact.GitHub);
    }
}

public sealed record ProblemsResponse(IReadOnlyList<ContentProblem> Problems);

public static class ContentEndpoints
{
    /// <summary>What visitors can read: only ever the published copy, and the ways to get in touch, which the footer shows.</summary>
    public static void MapPublicContent(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/contact", async (ContentService content, CancellationToken ct) => ContactResponse.From(await content.GetContactAsync(ct)));

        app.MapGet("/api/content/{key}", async (string key, ContentService content, CancellationToken ct) =>
        {
            if (!ContentPage.ShownWhole.Contains(key) || await content.GetAsync(key, ct) is not { Published: { } body, PublishedAt: { } at })
            {
                return Results.NotFound();
            }

            return Results.Ok(new PublicPage(body, await content.PhotosInAsync(body, ct), at));
        });

        // Ten versions at a time, the newest first. Nothing at all until a version with a date is published.
        app.MapGet("/api/changelog", async (int? page, ContentService content, CancellationToken ct) =>
            (await content.GetAsync(ContentPage.Changelog, ct)).Published is { } body && Changelog.Page(body, page ?? 1) is { } found
                ? Results.Ok(found)
                : Results.NotFound());
    }

    public static void MapAdminContent(this IEndpointRouteBuilder admin)
    {
        var pages = admin.MapGroup("/content/{key}").AddEndpointFilter(async (context, next) =>
            ContentPage.Keys.Contains((string)context.HttpContext.Request.RouteValues["key"]!) ? await next(context) : Results.NotFound());

        pages.MapGet("", async (string key, ContentService content, CancellationToken ct) =>
        {
            var page = await content.GetAsync(key, ct);
            return new DraftPage(page.Draft, await content.PhotosInAsync(page.Draft, ct), page.DraftVersion, page.PublishedVersion, page.PublishedAt);
        });

        pages.MapPut("", async (string key, SaveDraftRequest request, ContentService content, CancellationToken ct) =>
        {
            if (ContentRules.CheckDraft(key, request.Body) is { Count: > 0 } problems)
            {
                return Results.UnprocessableEntity(new ProblemsResponse(problems));
            }

            return await content.SaveDraftAsync(key, request.Body, request.Version, ct) is { } version
                ? Results.Ok(new VersionResponse(version))
                : Results.Conflict();
        });

        pages.MapPost("/publish", async (
            string key, PublishRequest request, ContentService content, PhotoService photos, CancellationToken ct) =>
        {
            var page = await content.GetAsync(key, ct);
            if (ContentRules.CheckForPublishing(key, page.Draft) is { Count: > 0 } problems)
            {
                return Results.UnprocessableEntity(new ProblemsResponse(problems));
            }

            if (!await content.PublishAsync(key, request.Version, ct))
            {
                return Results.Conflict();
            }

            await photos.RemoveUnusedAsync(ct);
            return Results.NoContent();
        });

        admin.MapGet("/contact", async (ContentService content, CancellationToken ct) =>
            ContactResponse.From(await content.GetContactAsync(ct)));

        admin.MapPut("/contact", async (ContactResponse request, ContentService content, CancellationToken ct) =>
        {
            var contact = new ContactDetails { Email = request.Email, LinkedIn = request.LinkedIn, GitHub = request.GitHub };
            if (ContentRules.CheckContact(contact) is { Count: > 0 } problems)
            {
                return Results.UnprocessableEntity(new ProblemsResponse(problems));
            }

            await content.SaveContactAsync(contact, ct);
            return Results.NoContent();
        });
    }
}
