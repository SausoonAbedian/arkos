using SkiaSharp;

namespace Arkos.Api.Resume;

/// <summary>
/// A font for the text, with the fonts that take over for letters it doesn't have: Armenian ones, and anything else
/// Noto Sans knows, such as Cyrillic. A file that holds every weight of a font is asked for one with "@", as in
/// "Oxanium.ttf@600".
/// </summary>
internal sealed class PdfFace(params string[] files)
{
    private readonly SKFont[] _fonts = [.. files.Select(file => new SKFont(Load(file)))];

    /// <summary>The first of the fonts that has the letter, or the main one if none does.</summary>
    public SKTypeface For(int letter) => (Array.Find(_fonts, font => font.GetGlyph(letter) != 0) ?? _fonts[0]).Typeface;

    private static SKTypeface Load(string file)
    {
        var at = file.IndexOf('@', StringComparison.Ordinal);
        var (name, weight) = at < 0 ? (file, "") : (file[..at], file[(at + 1)..]);
        using var data = SKData.CreateCopy(Assets.Read(name));
        var face = SKTypeface.FromData(data) ?? throw new InvalidOperationException($"{name} isn't a usable font.");
        if (weight.Length == 0)
        {
            return face;
        }

        using (face)
        {
            SKFontVariationPositionCoordinate[] position = [new() { Axis = SKFourByteTag.Parse("wght"), Value = float.Parse(weight, System.Globalization.CultureInfo.InvariantCulture) }];
            return face.Clone(position);
        }
    }
}

internal sealed record PdfStyle(Lazy<PdfFace> Face, float Size, SKColor Color, float LineHeight = 1.42f);

/// <summary>
/// Writes text down A4 pages and starts a new page when one is full. The text stays real text: it can be selected,
/// searched and read by the software employers use.
/// </summary>
internal sealed class PdfPen : IDisposable
{
    public const float PageWidth = 595;
    public const float PageHeight = 842;

    private readonly MemoryStream _output = new();
    private readonly SKDocument _document;
    private readonly float _top;
    private readonly float _bottom;
    private readonly float _right;

    /// <param name="title">The file's title, as PDF readers show it.</param>
    /// <param name="author">Whose resume it is.</param>
    /// <param name="top">Where writing starts on a page.</param>
    /// <param name="bottom">Where a page is full.</param>
    /// <param name="right">Where lines end.</param>
    public PdfPen(string title, string author, float top, float bottom, float right)
    {
        (_top, _bottom, _right) = (top, bottom, right);
        _document = SKDocument.CreatePdf(_output, new SKDocumentPdfMetadata { Title = title, Author = author, Creator = "arkos.am" });
        Canvas = _document.BeginPage(PageWidth, PageHeight);
        Y = top;
    }

    public SKCanvas Canvas { get; private set; }

    /// <summary>How far down the page the writing has come.</summary>
    public float Y { get; set; }

    public int Page { get; private set; } = 1;

    /// <summary>Called when a page begins, the first one included, to paint what lies under the text.</summary>
    public Action<PdfPen>? PageStarts { get; set; }

    /// <summary>Called before a page ends, the last one included, to finish what is drawn beside the text.</summary>
    public Action<PdfPen>? PageEnds { get; set; }

    public void Dispose()
    {
        _document.Dispose();
        _output.Dispose();
    }

    public void Begin() => PageStarts?.Invoke(this);

    public byte[] Finish()
    {
        PageEnds?.Invoke(this);
        _document.EndPage();
        _document.Close();
        return _output.ToArray();
    }

    /// <summary>Moves on to a new page if what comes next doesn't fit on this one.</summary>
    public void MakeRoom(float height)
    {
        if (Y + height <= _bottom)
        {
            return;
        }

        PageEnds?.Invoke(this);
        _document.EndPage();
        Page++;
        Canvas = _document.BeginPage(PageWidth, PageHeight);
        Y = _top;
        PageStarts?.Invoke(this);
    }

    /// <summary>Writes text over as many lines and pages as it needs.</summary>
    public void Write(string text, PdfStyle style, float left, float? width = null)
    {
        foreach (var line in Wrap(text, style, width ?? _right - left))
        {
            MakeRoom(LineHeight(style));
            Draw(line, style, left, Y);
            Y += LineHeight(style);
        }
    }

    public static IEnumerable<string> Wrap(string text, PdfStyle style, float width)
    {
        ArgumentNullException.ThrowIfNull(text);
        var line = "";
        foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries).SelectMany(word => Break(word, style, width)))
        {
            var longer = line.Length == 0 ? word : $"{line} {word}";
            if (line.Length > 0 && Measure(longer, style) > width)
            {
                yield return line;
                line = word;
            }
            else
            {
                line = longer;
            }
        }

        if (line.Length > 0)
        {
            yield return line;
        }
    }

    public static float LineHeight(PdfStyle style) => style.Size * style.LineHeight;

    /// <param name="text">The words to measure.</param>
    /// <param name="style">How they are written.</param>
    /// <param name="spacing">Room added after each letter, as a share of the letter size.</param>
    public static float Measure(string text, PdfStyle style, float spacing = 0)
    {
        var width = text.Length * spacing * style.Size;
        foreach (var (run, font) in Runs(text, style))
        {
            using (font)
            {
                width += font.MeasureText(run);
            }
        }

        return width;
    }

    /// <param name="text">The words to draw.</param>
    /// <param name="style">How they are written.</param>
    /// <param name="x">Where they start.</param>
    /// <param name="top">The top of their line.</param>
    /// <param name="spacing">Room added after each letter, as a share of the letter size.</param>
    public void Draw(string text, PdfStyle style, float x, float top, float spacing = 0)
    {
        using var paint = new SKPaint { Color = style.Color, IsAntialias = true };
        var baseline = top + (LineHeight(style) * 0.5f) + (style.Size * 0.36f);
        foreach (var (run, font) in Runs(text, style))
        {
            using (font)
            {
                if (spacing == 0)
                {
                    Canvas.DrawText(run, x, baseline, SKTextAlign.Left, font, paint);
                    x += font.MeasureText(run);
                    continue;
                }

                foreach (var letter in run.EnumerateRunes().Select(rune => rune.ToString()))
                {
                    Canvas.DrawText(letter, x, baseline, SKTextAlign.Left, font, paint);
                    x += font.MeasureText(letter) + (spacing * style.Size);
                }
            }
        }
    }

    /// <summary>Cuts a word, such as a long address, that is wider than the line.</summary>
    private static IEnumerable<string> Break(string word, PdfStyle style, float width)
    {
        while (word.Length > 1 && Measure(word, style) > width)
        {
            var fits = word.Length - 1;
            while (fits > 1 && Measure(word[..fits], style) > width)
            {
                fits--;
            }

            yield return word[..fits];
            word = word[fits..];
        }

        yield return word;
    }

    /// <summary>A letter, whole even when it takes two places in the text.</summary>
    private static int LetterAt(string text, int index) => char.IsSurrogatePair(text, index) ? char.ConvertToUtf32(text, index) : text[index];

    /// <summary>The text in stretches that one font can write.</summary>
    private static IEnumerable<(string Run, SKFont Font)> Runs(string text, PdfStyle style)
    {
        var face = style.Face.Value;
        for (var start = 0; start < text.Length;)
        {
            var typeface = face.For(LetterAt(text, start));
            var end = start + (char.IsSurrogatePair(text, start) ? 2 : 1);
            while (end < text.Length && face.For(LetterAt(text, end)) == typeface)
            {
                end += char.IsSurrogatePair(text, end) ? 2 : 1;
            }

            // Exact letter widths. Rounding them to whole dots, as screens do, squeezes some words together.
            yield return (text[start..end], new SKFont(typeface, style.Size)
            {
                Subpixel = true, LinearMetrics = true, Hinting = SKFontHinting.None,
            });
            start = end;
        }
    }
}
