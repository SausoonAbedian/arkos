using SkiaSharp;

namespace Arkos.Api.Photos;

public sealed record ProcessedPhoto(byte[] Large, byte[] Small, int Width, int Height);

/// <summary>
/// Turns an upload into pictures that are safe to show. What is stored is drawn again from the pixels, so nothing
/// else in the file survives: no hidden code, and no camera details such as where it was taken.
/// </summary>
public static class PhotoProcessor
{
    public const int LargeSide = 1600;
    public const int SmallSide = 640;
    private const int MaxSide = 12_000;
    private const long MaxPixels = 60_000_000;
    private const int Quality = 84;

    /// <summary>Returns null when the file isn't a JPEG, PNG or WebP picture of a sensible size.</summary>
    public static ProcessedPhoto? Process(byte[] upload)
    {
        using var data = SKData.CreateCopy(upload);
        using var codec = SKCodec.Create(data);
        if (codec is null || codec.EncodedFormat is not (SKEncodedImageFormat.Jpeg or SKEncodedImageFormat.Png or SKEncodedImageFormat.Webp))
        {
            return null;
        }

        // Checked before unpacking: a tiny file can claim to be an enormous picture and use up all the memory.
        var info = codec.Info;
        if (info.Width < 1 || info.Height < 1 || info.Width > MaxSide || info.Height > MaxSide || (long)info.Width * info.Height > MaxPixels)
        {
            return null;
        }

        // Converted to the web's colors, because phones use a wider range. A file that breaks off halfway is refused.
        using var webColors = SKColorSpace.CreateSrgb();
        using var decoded = new SKBitmap(new SKImageInfo(info.Width, info.Height, SKColorType.Rgba8888, SKAlphaType.Premul, webColors));
        if (codec.GetPixels(decoded.Info, decoded.GetPixels()) != SKCodecResult.Success)
        {
            return null;
        }

        using var upright = TurnUpright(decoded, codec.EncodedOrigin);
        using var large = Shrink(upright, LargeSide);
        using var small = Shrink(upright, SmallSide);
        return new ProcessedPhoto(Encode(large), Encode(small), large.Width, large.Height);
    }

    /// <summary>Phones store photos sideways with a note on how to turn them. The note is about to be dropped.</summary>
    private static SKImage TurnUpright(SKBitmap bitmap, SKEncodedOrigin origin)
    {
        var (width, height) = (bitmap.Width, bitmap.Height);
        var swaps = origin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;
        // Each maps the stored picture's x and y to where they belong.
        var turn = origin switch
        {
            SKEncodedOrigin.TopRight => new SKMatrix(-1, 0, width, 0, 1, 0, 0, 0, 1),
            SKEncodedOrigin.BottomRight => new SKMatrix(-1, 0, width, 0, -1, height, 0, 0, 1),
            SKEncodedOrigin.BottomLeft => new SKMatrix(1, 0, 0, 0, -1, height, 0, 0, 1),
            SKEncodedOrigin.LeftTop => new SKMatrix(0, 1, 0, 1, 0, 0, 0, 0, 1),
            SKEncodedOrigin.RightTop => new SKMatrix(0, -1, height, 1, 0, 0, 0, 0, 1),
            SKEncodedOrigin.RightBottom => new SKMatrix(0, -1, height, -1, 0, width, 0, 0, 1),
            SKEncodedOrigin.LeftBottom => new SKMatrix(0, 1, 0, -1, 0, width, 0, 0, 1),
            _ => SKMatrix.Identity,
        };
        return Draw(bitmap, swaps ? height : width, swaps ? width : height, turn);
    }

    private static SKImage Draw(SKBitmap bitmap, int width, int height, SKMatrix turn)
    {
        using var surface = SKSurface.Create(new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul));
        using var source = SKImage.FromBitmap(bitmap);
        surface.Canvas.SetMatrix(turn);
        surface.Canvas.DrawImage(source, 0, 0, SKSamplingOptions.Default);
        return surface.Snapshot();
    }

    private static SKImage Shrink(SKImage image, int longestSide)
    {
        var scale = Math.Min(1f, (float)longestSide / Math.Max(image.Width, image.Height));
        var info = new SKImageInfo(
            Math.Max(1, (int)MathF.Round(image.Width * scale)), Math.Max(1, (int)MathF.Round(image.Height * scale)), SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        surface.Canvas.DrawImage(image, info.Rect, new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        return surface.Snapshot();
    }

    private static byte[] Encode(SKImage image)
    {
        using var data = image.Encode(SKEncodedImageFormat.Webp, Quality);
        return data.ToArray();
    }
}
