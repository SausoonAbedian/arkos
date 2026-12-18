using System.Net;
using System.Net.Http.Json;
using System.Text;
using Arkos.Api.Content;
using Arkos.Api.Photos;
using Microsoft.EntityFrameworkCore;
using SkiaSharp;

namespace Arkos.IntegrationTests;

public sealed class PhotoTests(DatabaseServer server) : IAsyncLifetime
{
    private static readonly Uri Upload = new("/api/admin/photos", UriKind.Relative);

    private readonly ApiFixture _fixture = new(server);
    private HttpClient _admin = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await _fixture.InitializeAsync();
        _admin = await _fixture.CreateSignedInClientAsync();
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        await _fixture.DisposeAsync();
    }

    [Fact]
    public async Task A_photo_is_shrunk_redrawn_and_shown_to_visitors()
    {
        var photo = await AddAsync(Picture(3200, 1600, SKEncodedImageFormat.Png));
        Assert.Equal((1600, 800), (photo.Width, photo.Height));

        using var visitor = _fixture.CreateClient(asWebsite: false);
        foreach (var (size, width) in new[] { ("large", 1600), ("small", 640) })
        {
            var response = await visitor.GetAsync(new Uri($"/api/photos/{photo.Id}/{size}", UriKind.Relative), Ct);
            Assert.Equal("image/webp", response.Content.Headers.ContentType?.MediaType);
            Assert.Contains("immutable", response.Headers.CacheControl!.ToString(), StringComparison.Ordinal);
            using var shown = SKBitmap.Decode(await response.Content.ReadAsByteArrayAsync(Ct));
            Assert.Equal(width, shown.Width);
        }
    }

    [Fact]
    public async Task Hidden_details_are_dropped_and_a_sideways_photo_is_turned_upright()
    {
        // Stored 400 x 200 with red on the left, and a note saying it has to be turned a quarter clockwise.
        var photo = await AddAsync(WithExif(Picture(400, 200, SKEncodedImageFormat.Jpeg), orientation: 6, "SECRET-PLACE"));
        Assert.Equal((200, 400), (photo.Width, photo.Height));

        var stored = await _admin.GetByteArrayAsync(new Uri($"/api/photos/{photo.Id}/large", UriKind.Relative), Ct);
        Assert.DoesNotContain("SECRET-PLACE", Encoding.Latin1.GetString(stored), StringComparison.Ordinal);
        using var shown = SKBitmap.Decode(stored);
        Assert.True(shown.GetPixel(100, 50).Red > 200, "red belongs at the top");
        Assert.True(shown.GetPixel(100, 350).Blue > 200, "blue belongs at the bottom");
    }

    public static TheoryData<string, byte[]> NotPhotos => new()
    {
        { "a drawing that can carry code", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"u8.ToArray() },
        { "a page renamed to .jpg", "<!doctype html><script>alert(1)</script>"u8.ToArray() },
        { "an unsupported picture type", "GIF89a\x01\0\x01\0\0\0\0,\0\0\0\0\x01\0\x01\0\0\x02\x02D\x01\0;"u8.ToArray() },
        { "a broken photo", Picture(50, 50, SKEncodedImageFormat.Png)[..60] },
        { "nothing", [] },
        { "a tiny file claiming to be enormous", EnormousPng() },
    };

    [Theory]
    [MemberData(nameof(NotPhotos))]
    public async Task Anything_that_is_not_a_photo_is_refused(string what, byte[] file)
    {
        var response = await SendAsync(_admin, file);
        Assert.True(response.StatusCode == HttpStatusCode.UnsupportedMediaType, $"{what}: {response.StatusCode}");
    }

    [Fact]
    public async Task Files_over_ten_megabytes_are_refused() =>
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await SendAsync(_admin, new byte[PhotoEndpoints.MaxUploadBytes + 1])).StatusCode);

    [Fact]
    public async Task Only_the_admin_can_add_photos()
    {
        using var visitor = _fixture.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await SendAsync(visitor, Picture(10, 10, SKEncodedImageFormat.Png))).StatusCode);
    }

    [Fact]
    public async Task Publishing_removes_old_photos_that_no_page_uses()
    {
        var used = await AddAsync(Picture(20, 20, SKEncodedImageFormat.Png));
        var unused = await AddAsync(Picture(20, 20, SKEncodedImageFormat.Png));
        await _fixture.WithDatabaseAsync(db => db.Photos.ExecuteUpdateAsync(set => set.SetProperty(photo => photo.AddedAt, DateTimeOffset.UtcNow.AddDays(-2)), Ct));
        var fresh = await AddAsync(Picture(20, 20, SKEncodedImageFormat.Png));

        var page = new ContentBody
        {
            Header = new Dictionary<string, HeaderText> { ["en"] = new() { Title = "About" } },
            Blocks = [new Block { Id = Guid.NewGuid(), PhotoId = used.Id, Text = new Dictionary<string, BlockText> { ["en"] = new() { Title = "Me", PhotoDescription = "A portrait" } } }],
        };
        await _admin.PutAsJsonAsync("/api/admin/content/about", new SaveDraftRequest(page, 0), Ct);
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PostAsJsonAsync("/api/admin/content/about/publish", new PublishRequest(1), Ct)).StatusCode);

        Assert.Equal(HttpStatusCode.OK, await ShownAsync(used));
        Assert.Equal(HttpStatusCode.NotFound, await ShownAsync(unused));
        Assert.Equal(HttpStatusCode.OK, await ShownAsync(fresh));
        Assert.Equal(new PhotoSize(20, 20), (await _admin.GetFromJsonAsync<PublicPage>("/api/content/about", Ct))!.Photos[used.Id]);
    }

    private async Task<HttpStatusCode> ShownAsync(PhotoResponse photo) =>
        (await _admin.GetAsync(new Uri($"/api/photos/{photo.Id}/small", UriKind.Relative), Ct)).StatusCode;

    private async Task<PhotoResponse> AddAsync(byte[] file)
    {
        var response = await SendAsync(_admin, file);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<PhotoResponse>(Ct))!;
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, byte[] file)
    {
        using var content = new ByteArrayContent(file);
        return await client.PostAsync(Upload, content, Ct);
    }

    /// <summary>Left half red, right half blue.</summary>
    private static byte[] Picture(int width, int height, SKEncodedImageFormat format)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        using (var blue = new SKPaint { Color = SKColors.Blue })
        {
            canvas.Clear(SKColors.Red);
            canvas.DrawRect(width / 2f, 0, width / 2f, height, blue);
        }

        using var data = bitmap.Encode(format, 90);
        return data.ToArray();
    }

    private static byte[] WithExif(byte[] jpeg, byte orientation, string note)
    {
        byte[] exif =
        [
            .. "Exif\0\0"u8, .. "MM\0*"u8, 0, 0, 0, 8, 0, 1,
            0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0, .. Encoding.ASCII.GetBytes(note),
        ];
        var length = exif.Length + 2;
        return [.. jpeg[..2], 0xFF, 0xE1, (byte)(length >> 8), (byte)length, .. exif, .. jpeg[2..]];
    }

    /// <summary>A valid PNG start that says it is 30,000 x 30,000.</summary>
    private static byte[] EnormousPng()
    {
        var png = Picture(8, 8, SKEncodedImageFormat.Png);
        (png[18], png[19], png[22], png[23]) = (0x75, 0x30, 0x75, 0x30);
        var crc = System.IO.Hashing.Crc32.Hash(png[12..29]);
        Array.Reverse(crc);
        crc.CopyTo(png, 29);
        return png;
    }
}
