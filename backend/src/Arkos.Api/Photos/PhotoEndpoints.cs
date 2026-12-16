using Microsoft.AspNetCore.Http.Features;

namespace Arkos.Api.Photos;

public sealed record PhotoResponse(Guid Id, int Width, int Height);

public static class PhotoEndpoints
{
    public const int MaxUploadBytes = 10 * 1024 * 1024;

    /// <summary>
    /// A little more is still read before it's refused. Hanging up halfway through an upload would reach the
    /// browser as a broken connection instead of an explanation.
    /// </summary>
    private const int MaxReadBytes = 12 * 1024 * 1024;

    /// <summary>Unpacking a photo takes a lot of memory, so one at a time.</summary>
    private static readonly SemaphoreSlim OneAtATime = new(1);

    public static void MapPhotos(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/photos/{id:guid}/{size}", async (Guid id, string size, PhotoStorage storage, HttpContext http, CancellationToken ct) =>
        {
            if (!PhotoStorage.Sizes.Contains(size) || await storage.OpenAsync(id, size, ct) is not { } picture)
            {
                return Results.NotFound();
            }

            // A photo never changes: a new one gets a new id.
            http.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            return Results.Stream(picture, "image/webp");
        });

    /// <summary>The request's body is the file itself.</summary>
    public static void MapAdminPhotos(this IEndpointRouteBuilder admin) =>
        admin.MapPost("/photos", async (HttpContext http, PhotoService photos, CancellationToken ct) =>
        {
            if (http.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit)
            {
                limit.MaxRequestBodySize = MaxReadBytes;
            }

            if (http.Request.ContentLength > MaxReadBytes)
            {
                return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            }

            using var upload = new MemoryStream();
            await http.Request.Body.CopyToAsync(upload, ct);
            if (upload.Length > MaxUploadBytes)
            {
                return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            }

            await OneAtATime.WaitAsync(ct);
            ProcessedPhoto? picture;
            try
            {
                picture = PhotoProcessor.Process(upload.ToArray());
            }
            finally
            {
                OneAtATime.Release();
            }

            if (picture is null)
            {
                return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);
            }

            var photo = await photos.AddAsync(picture, ct);
            return Results.Ok(new PhotoResponse(photo.Id, photo.Width, photo.Height));
        });
}
