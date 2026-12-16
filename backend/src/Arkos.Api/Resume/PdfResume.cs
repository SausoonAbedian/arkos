using SkiaSharp;

namespace Arkos.Api.Resume;

/// <summary>
/// Draws the resume on A4 pages. The text stays real text: it can be selected, searched and read by the software
/// employers use.
/// </summary>
public sealed class PdfResume : IDisposable
{
    private const float PageWidth = 595;
    private const float PageHeight = 842;
    private const float Margin = 52;
    private const float Bottom = PageHeight - 56;
    private const float TextWidth = PageWidth - (2 * Margin);
    private const float MarkSize = 46;
    private const float Indent = 14;
    private const float SectionHeight = 40;
    private const float EntryHeight = 46;

    private static readonly SKColor Ink = new(0x1C, 0x1B, 0x19);
    private static readonly SKColor Soft = new(0x5E, 0x5A, 0x52);
    /// <summary>The crest's gold, darkened until it reads well on white paper.</summary>
    private static readonly SKColor Gold = new(0x86, 0x5E, 0x1B);

    private static readonly Lazy<Face> Regular = new(() => new("NotoSans-Regular.ttf", "NotoSansArmenian-Regular.ttf"));
    private static readonly Lazy<Face> SemiBold = new(() => new("NotoSans-SemiBold.ttf", "NotoSansArmenian-SemiBold.ttf"));
    private static readonly Lazy<SKImage> Mark = new(() => SKImage.FromEncodedData(Assets.Read("mark.png")));

    private readonly MemoryStream _output = new();
    private readonly SKDocument _document;
    private readonly string _name;
    private SKCanvas _canvas;
    private float _y = Margin;
    private int _page = 1;

    private PdfResume(ResumeDocument resume)
    {
        _name = resume.Name;
        _document = SKDocument.CreatePdf(_output, new SKDocumentPdfMetadata { Title = $"{resume.Name} – Resume", Author = resume.Name, Creator = "arkos.am" });
        _canvas = _document.BeginPage(PageWidth, PageHeight);
    }

    /// <summary>A weight of the text font, with the matching font for Armenian letters.</summary>
    private sealed class Face(string main, string armenian)
    {
        private readonly SKTypeface _main = Load(main);
        private readonly SKTypeface _armenian = Load(armenian);

        public SKTypeface For(char letter) => IsArmenian(letter) ? _armenian : _main;

        private static SKTypeface Load(string name)
        {
            using var data = SKData.CreateCopy(Assets.Read(name));
            return SKTypeface.FromData(data) ?? throw new InvalidOperationException($"{name} isn't a usable font.");
        }
    }

    private sealed record Style(Lazy<Face> Face, float Size, SKColor Color, float LineHeight = 1.42f);

    private static readonly Style NameStyle = new(SemiBold, 22, Ink, 1.2f);
    private static readonly Style HeadlineStyle = new(Regular, 11.5f, Gold);
    private static readonly Style ContactStyle = new(Regular, 9, Soft);
    private static readonly Style SectionStyle = new(SemiBold, 12.5f, Gold);
    private static readonly Style TitleStyle = new(SemiBold, 10.5f, Ink);
    private static readonly Style SubtitleStyle = new(Regular, 10, Ink);
    private static readonly Style BodyStyle = new(Regular, 9.5f, Ink, 1.5f);
    private static readonly Style DetailStyle = new(Regular, 9, Soft);

    public static byte[] Write(ResumeDocument resume)
    {
        ArgumentNullException.ThrowIfNull(resume);
        using var writer = new PdfResume(resume);
        return writer.WriteAll(resume);
    }

    public void Dispose()
    {
        _document.Dispose();
        _output.Dispose();
    }

    private byte[] WriteAll(ResumeDocument resume)
    {
        WriteHeader(resume);
        WriteParts(resume.Summary, Margin);
        foreach (var section in resume.Sections)
        {
            WriteSection(section);
        }

        EndPage();
        _document.Close();
        return _output.ToArray();
    }

    private void WriteHeader(ResumeDocument resume)
    {
        const float textLeft = Margin + MarkSize + 16;
        _canvas.DrawImage(Mark.Value, SKRect.Create(Margin, Margin, MarkSize, MarkSize), new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        _y = Margin - 4;
        Write(resume.Name, NameStyle, textLeft);
        if (resume.Headline is { } headline)
        {
            Write(headline, HeadlineStyle, textLeft);
        }

        _y = Math.Max(_y, Margin + MarkSize) + 8;
        var x = Margin;
        foreach (var link in resume.Contact)
        {
            var width = Measure(link.Text, ContactStyle);
            if (x > Margin && x + width > PageWidth - Margin)
            {
                x = Margin;
                _y += LineHeight(ContactStyle);
            }

            Draw(link.Text, ContactStyle, x, _y);
            _canvas.DrawUrlAnnotation(SKRect.Create(x, _y, width, LineHeight(ContactStyle)), link.Address);
            x += width + 16;
        }

        _y += (resume.Contact.Count > 0 ? LineHeight(ContactStyle) : 0) + 10;
    }

    private void WriteSection(ResumeNode section)
    {
        // Never leave a heading alone at the foot of a page: there must be room for the first entry under it.
        MakeRoom(SectionHeight + EntryHeight);
        _y += 10;
        if (section.Title is { } title)
        {
            Write(title, SectionStyle, Margin);
            using var line = new SKPaint { Color = Gold.WithAlpha(0x70), StrokeWidth = 0.8f };
            _canvas.DrawLine(Margin, _y + 1, PageWidth - Margin, _y + 1, line);
            _y += 8;
        }

        WriteRest(section, Margin);
        foreach (var child in section.Children)
        {
            WriteEntry(child, Margin);
        }
    }

    private void WriteEntry(ResumeNode node, float left)
    {
        MakeRoom(EntryHeight);
        var details = node.Details;
        var detailsWidth = details is null ? 0 : Measure(details, DetailStyle);
        var right = PageWidth - Margin;
        // Dates and place sit on the right of the title when there is room, and under it when there isn't.
        var beside = details is not null && detailsWidth < (right - left) * 0.45f;
        var titleWidth = beside ? right - left - detailsWidth - 14 : right - left;
        if (beside)
        {
            Draw(details!, DetailStyle, right - detailsWidth, _y + 1);
        }

        if (node.Title is { } title)
        {
            Write(title, TitleStyle, left, titleWidth);
        }

        if (node.Subtitle is { } subtitle)
        {
            Write(subtitle, SubtitleStyle, left, node.Title is null ? titleWidth : null);
        }

        if (details is not null && !beside)
        {
            Write(details, DetailStyle, left);
        }
        else if (beside && node.Title is null && node.Subtitle is null)
        {
            _y += LineHeight(DetailStyle);
        }

        _y += 2;
        WriteRest(node, left);
        _y += node.Children.Count > 0 ? 5 : 0;
        foreach (var child in node.Children)
        {
            WriteEntry(child, left + Indent);
        }

        _y += 5;
    }

    private void WriteRest(ResumeNode node, float left)
    {
        WriteParts(node.Text, left);
        if (node.Link is { } link)
        {
            var text = ResumeDocument.Readable(link);
            MakeRoom(LineHeight(DetailStyle));
            if (Measure(text, DetailStyle) <= PageWidth - Margin - left)
            {
                _canvas.DrawUrlAnnotation(SKRect.Create(left, _y, Measure(text, DetailStyle), LineHeight(DetailStyle)), link);
            }

            Write(text, DetailStyle with { Color = Gold }, left);
        }

        if (node.Tags.Count > 0)
        {
            Write(string.Join(", ", node.Tags), DetailStyle, left);
        }
    }

    private void WriteParts(IReadOnlyList<TextPart> parts, float left)
    {
        foreach (var part in parts)
        {
            if (part.IsBullet)
            {
                MakeRoom(LineHeight(BodyStyle));
                Draw("•", BodyStyle with { Color = Gold }, left + 2, _y);
                Write(part.Text, BodyStyle, left + Indent);
            }
            else
            {
                Write(part.Text, BodyStyle, left);
                _y += 3;
            }
        }
    }

    /// <summary>Writes text over as many lines and pages as it needs.</summary>
    private void Write(string text, Style style, float left, float? width = null)
    {
        foreach (var line in Wrap(text, style, width ?? PageWidth - Margin - left))
        {
            MakeRoom(LineHeight(style));
            Draw(line, style, left, _y);
            _y += LineHeight(style);
        }
    }

    private static IEnumerable<string> Wrap(string text, Style style, float width)
    {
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

    /// <summary>Cuts a word, such as a long address, that is wider than the page.</summary>
    private static IEnumerable<string> Break(string word, Style style, float width)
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

    private void MakeRoom(float height)
    {
        if (_y + height <= Bottom)
        {
            return;
        }

        EndPage();
        _page++;
        _canvas = _document.BeginPage(PageWidth, PageHeight);
        _y = Margin;
    }

    private void EndPage()
    {
        if (_page > 1)
        {
            Draw($"{_name} · {_page}", DetailStyle, Margin, PageHeight - 40);
        }

        _document.EndPage();
    }

    private static float LineHeight(Style style) => style.Size * style.LineHeight;

    private static float Measure(string text, Style style)
    {
        var width = 0f;
        foreach (var (run, font) in Runs(text, style))
        {
            using (font)
            {
                width += font.MeasureText(run);
            }
        }

        return width;
    }

    private void Draw(string text, Style style, float x, float top)
    {
        using var paint = new SKPaint { Color = style.Color, IsAntialias = true };
        var baseline = top + (LineHeight(style) * 0.5f) + (style.Size * 0.36f);
        foreach (var (run, font) in Runs(text, style))
        {
            using (font)
            {
                _canvas.DrawText(run, x, baseline, SKTextAlign.Left, font, paint);
                x += font.MeasureText(run);
            }
        }
    }

    private static IEnumerable<(string Run, SKFont Font)> Runs(string text, Style style)
    {
        for (var start = 0; start < text.Length;)
        {
            var armenian = IsArmenian(text[start]);
            var end = start + 1;
            while (end < text.Length && IsArmenian(text[end]) == armenian)
            {
                end++;
            }

            // Exact letter widths. Rounding them to whole dots, as screens do, squeezes some words together.
            yield return (text[start..end], new SKFont(style.Face.Value.For(text[start]), style.Size)
            {
                Subpixel = true, LinearMetrics = true, Hinting = SKFontHinting.None,
            });
            start = end;
        }
    }

    private static bool IsArmenian(char letter) => letter is (>= '԰' and <= '֏') or (>= 'ﬓ' and <= 'ﬗ');
}
