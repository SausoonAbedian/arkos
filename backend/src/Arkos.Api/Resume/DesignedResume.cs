using System.Globalization;
using SkiaSharp;

namespace Arkos.Api.Resume;

/// <summary>
/// The designed resume: dark pages in the site's look, with the crest, a circuit behind the name, gold headings and a
/// wire with a pad at each job. It is made to be looked at. The plain one, <see cref="PdfResume"/>, is the one for
/// software that reads resumes. The text here is real text too.
/// </summary>
public static class DesignedResume
{
    private const float Margin = 40;
    private const float Right = PdfPen.PageWidth - Margin;
    private const float Top = 34;
    private const float CrestSize = 72;
    private const float SectionHeight = 30;
    private const float EntryHeight = 30;
    /// <summary>Where the wire runs, and where the text beside it starts.</summary>
    private const float Wire = Margin + 4.5f;
    private const float EntryLeft = Margin + 17;
    private const float PadRadius = 3.6f;
    private const float ChipHeight = 13.6f;
    /// <summary>Headings are spaced out, by this share of their letter size.</summary>
    private const float Spaced = 0.13f;

    private static readonly SKColor Night = new(0x0B, 0x0B, 0x0D);
    private static readonly SKColor Ivory = new(0xF2, 0xED, 0xE4);
    private static readonly SKColor Words = new(0xD9, 0xD4, 0xCA);
    private static readonly SKColor Ash = new(0xA8, 0xA4, 0x9C);
    private static readonly SKColor Amber = new(0xFF, 0xC9, 0x68);
    private static readonly SKColor Gold = new(0xD4, 0xA2, 0x4C);
    private static readonly SKColor Heading = new(0xE3, 0xB2, 0x5A);

    // The site's two fonts, with Noto for the letters they don't have.
    private static readonly Lazy<PdfFace> Display = new(() => new("Tektur.ttf@600", "NotoSansArmenian-SemiBold.ttf", "NotoSans-SemiBold.ttf"));
    private static readonly Lazy<PdfFace> Text = new(() => new("Oxanium.ttf@400", "NotoSansArmenian-Regular.ttf", "NotoSans-Regular.ttf"));
    private static readonly Lazy<PdfFace> Strong = new(() => new("Oxanium.ttf@600", "NotoSansArmenian-SemiBold.ttf", "NotoSans-SemiBold.ttf"));
    private static readonly Lazy<SKImage> Crest = new(() => SKImage.FromEncodedData(Assets.Read("crest.png")));
    private static readonly Lazy<Circuit> Traces = new(Circuit.Read);

    private static readonly PdfStyle NameStyle = new(Display, 28, new(0xFF, 0xEF, 0xC8), 1.12f);
    private static readonly PdfStyle HeadlineStyle = new(Text, 11.2f, Amber);
    private static readonly PdfStyle DetailsStyle = new(Text, 8.2f, Ash, 1.4f);
    private static readonly PdfStyle SummaryStyle = new(Text, 9.1f, new(0xE8, 0xE3, 0xD9), 1.45f);
    private static readonly PdfStyle HeadingStyle = new(Display, 10, Heading, 1.3f);
    private static readonly PdfStyle LabelStyle = new(Display, 7.6f, Ash, 1.3f);
    private static readonly PdfStyle ChipStyle = new(Text, 8.2f, Ivory, 1.2f);
    private static readonly PdfStyle TitleStyle = new(Strong, 9.9f, Ivory, 1.4f);
    private static readonly PdfStyle SubtitleStyle = new(Text, 9.9f, Ivory, 1.4f);
    private static readonly PdfStyle WhenStyle = new(Text, 8.6f, Heading);
    private static readonly PdfStyle WhereStyle = new(Text, 8.4f, Ash, 1.4f);
    private static readonly PdfStyle BodyStyle = new(Text, 8.9f, Words, 1.42f);
    private static readonly PdfStyle LinkStyle = new(Text, 8.6f, Amber);
    private static readonly PdfStyle FootStyle = new(Display, 7, Ash);

    public static byte[] Write(ResumeDocument resume)
    {
        ArgumentNullException.ThrowIfNull(resume);
        using var pen = new PdfPen($"{resume.Name} – Resume", resume.Name, Top, PdfPen.PageHeight - 46, Right);
        // Where the wire beside the entries has been drawn up to, while a section has one.
        float? wireFrom = null;
        pen.PageStarts = PaintPage;
        pen.PageEnds = page =>
        {
            if (wireFrom is { } from)
            {
                DrawWire(page.Canvas, from, page.Y);
                wireFrom = Top;
            }

            page.Draw("ARKOS.AM", FootStyle, Margin, PdfPen.PageHeight - 31, spacing: Spaced);
            var number = page.Page.ToString(CultureInfo.InvariantCulture);
            page.Draw(number, FootStyle, Right - PdfPen.Measure(number, FootStyle), PdfPen.PageHeight - 31);
        };
        pen.Begin();
        WriteHeader(pen, resume);
        WriteParts(pen, resume.Summary, Margin, SummaryStyle);

        foreach (var section in resume.Sections)
        {
            // Never leave a heading alone at the foot of a page: there must be room for what comes first under it.
            pen.MakeRoom(SectionHeight + (section.Children.Count > 0 ? EntryHeight : PdfPen.LineHeight(BodyStyle)));
            pen.Y += 8;
            if (section.Title is { } title)
            {
                WriteHeading(pen, title);
            }

            WriteRest(pen, section, Margin);
            if (IsGroups(section))
            {
                WriteGroups(pen, section.Children);
                continue;
            }

            foreach (var entry in section.Children)
            {
                pen.MakeRoom(EntryHeight);
                var pad = pen.Y + 6.6f;
                if (wireFrom is { } from)
                {
                    DrawWire(pen.Canvas, from, pad - PadRadius - 1.5f);
                }

                DrawPad(pen.Canvas, pad);
                wireFrom = pad + PadRadius + 1.5f;
                WriteEntry(pen, entry, EntryLeft);
            }

            if (wireFrom is { } last)
            {
                DrawWire(pen.Canvas, last, pen.Y - 5.5f);
                wireFrom = null;
            }
        }

        return pen.Finish();
    }

    /// <summary>Under everything: the dark page, and on the first one the circuit behind the name, fading out to the left and down.</summary>
    private static void PaintPage(PdfPen pen)
    {
        var canvas = pen.Canvas;
        using var night = new SKPaint { Color = Night };
        canvas.DrawRect(0, 0, PdfPen.PageWidth, PdfPen.PageHeight, night);
        if (pen.Page > 1)
        {
            return;
        }

        var circuit = Traces.Value;
        canvas.Save();
        canvas.Translate(PdfPen.PageWidth - 216, 140);
        using (var line = new SKPaint { Color = Gold.WithAlpha(0x52), Style = SKPaintStyle.Stroke, StrokeWidth = 0.7f, StrokeJoin = SKStrokeJoin.Round, IsAntialias = true })
        using (var filled = new SKPaint { Color = Gold.WithAlpha(0x8C), IsAntialias = true })
        {
            canvas.DrawPath(circuit.Path, line);
            foreach (var (x, y, kind) in circuit.Pads)
            {
                if (kind == "ring")
                {
                    canvas.DrawCircle(x, y, 1.7f, night);
                    canvas.DrawCircle(x, y, 1.7f, line);
                }
                else if (kind == "square")
                {
                    canvas.DrawRect(x - 1.6f, y - 1.6f, 3.2f, 3.2f, filled);
                }
                else
                {
                    canvas.DrawCircle(x, y, 1.6f, filled);
                }
            }
        }

        canvas.Restore();
        SKColor[] toClear = [Night, Night.WithAlpha(0)];
        using var fromLeft = SKShader.CreateLinearGradient(new(150, 0), new(400, 0), toClear, SKShaderTileMode.Clamp);
        using var fromBelow = SKShader.CreateLinearGradient(new(0, 285), new(0, 110), toClear, SKShaderTileMode.Clamp);
        using var fade = new SKPaint { Shader = fromLeft };
        canvas.DrawRect(150, 0, PdfPen.PageWidth - 150, 290, fade);
        fade.Shader = fromBelow;
        canvas.DrawRect(150, 0, PdfPen.PageWidth - 150, 290, fade);
    }

    private static void WriteHeader(PdfPen pen, ResumeDocument resume)
    {
        const float left = Margin + CrestSize + 16;
        pen.Canvas.DrawImage(Crest.Value, SKRect.Create(Margin, Top - 2, CrestSize, CrestSize), new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        pen.Y = Top + 3;
        // One pale gold, not the gradient the site's headline has: PDF readers leave out text that is filled with one.
        pen.Write(resume.Name, NameStyle, left);

        if (resume.Headline is { } headline)
        {
            pen.Write(headline, HeadlineStyle, left);
        }

        if (resume.Details is { } details)
        {
            pen.Y += 2;
            pen.Write(details, DetailsStyle, left);
        }

        pen.Y = Math.Max(pen.Y, Top + CrestSize) + 10;
    }

    /// <summary>A section's name, spaced out, with a thin line running on from it to the edge.</summary>
    private static void WriteHeading(PdfPen pen, string title)
    {
        var text = title.ToUpperInvariant();
        var height = PdfPen.LineHeight(HeadingStyle);
        pen.Draw(text, HeadingStyle, Margin, pen.Y, spacing: Spaced);
        using var rule = new SKPaint { Color = Gold.WithAlpha(0x59), StrokeWidth = 0.75f };
        var from = Margin + PdfPen.Measure(text, HeadingStyle, Spaced) + 7;
        pen.Canvas.DrawLine(Math.Min(from, Right), pen.Y + (height / 2) + 0.5f, Right, pen.Y + (height / 2) + 0.5f, rule);
        pen.Y += height + 4;
    }

    /// <summary>Whether a section's parts are lists of words and nothing else, such as skills by kind.</summary>
    private static bool IsGroups(ResumeNode section) => section.Children.Count > 0
        && section.Children.All(child => child.Tags.Count > 0 && child.Text.Count == 0 && child.Details is null && child.Link is null && child.Children.Count == 0);

    /// <summary>Each group on a line of its own: its name on the left, its words as chips beside it.</summary>
    private static void WriteGroups(PdfPen pen, IReadOnlyList<ResumeNode> groups)
    {
        var names = groups.Select(group => (group.Title ?? "").ToUpperInvariant()).ToList();
        var chipsLeft = Margin + Math.Min(names.Max(name => PdfPen.Measure(name, LabelStyle, Spaced)) + 12, 150);
        for (var i = 0; i < groups.Count; i++)
        {
            pen.MakeRoom(ChipHeight + 4);
            pen.Draw(names[i], LabelStyle, Margin, pen.Y + ((ChipHeight - PdfPen.LineHeight(LabelStyle)) / 2), spacing: Spaced);
            WriteChips(pen, groups[i].Tags, chipsLeft);
            pen.Y += 3;
        }
    }

    /// <summary>Words in thin gold frames, one after the other, on as many lines as they need.</summary>
    private static void WriteChips(PdfPen pen, IReadOnlyList<string> words, float left)
    {
        using var frame = new SKPaint { Color = Gold.WithAlpha(0x73), Style = SKPaintStyle.Stroke, StrokeWidth = 0.7f, IsAntialias = true };
        var x = left;
        pen.MakeRoom(ChipHeight);
        foreach (var word in words)
        {
            var width = PdfPen.Measure(word, ChipStyle) + 12;
            if (x > left && x + width > Right)
            {
                x = left;
                pen.Y += ChipHeight + 3.5f;
                pen.MakeRoom(ChipHeight);
            }

            pen.Canvas.DrawRect(x, pen.Y, Math.Min(width, Right - x), ChipHeight, frame);
            pen.Draw(word, ChipStyle, x + 6, pen.Y + ((ChipHeight - PdfPen.LineHeight(ChipStyle)) / 2));
            x += width + 4;
        }

        pen.Y += ChipHeight;
    }

    private static void WriteEntry(PdfPen pen, ResumeNode node, float left)
    {
        var whenWidth = node.When is { } dates ? PdfPen.Measure(dates, WhenStyle) : 0;
        var room = Right - left - (whenWidth > 0 ? whenWidth + 12 : 0);
        if (node.When is { } when)
        {
            pen.Draw(when, WhenStyle, Right - whenWidth, pen.Y + 0.8f);
        }

        var joined = node.Title is not null && node.Subtitle is not null ? $" · {node.Subtitle}" : null;
        if (joined is not null && PdfPen.Measure(node.Title!, TitleStyle) + PdfPen.Measure(joined, SubtitleStyle) <= room)
        {
            // What they did and where, on one line.
            pen.Draw(node.Title!, TitleStyle, left, pen.Y);
            pen.Draw(joined, SubtitleStyle, left + PdfPen.Measure(node.Title!, TitleStyle), pen.Y);
            pen.Y += PdfPen.LineHeight(TitleStyle);
        }
        else
        {
            if (node.Title is { } title)
            {
                pen.Write(title, TitleStyle, left, room);
            }

            if (node.Subtitle is { } subtitle)
            {
                pen.Write(subtitle, SubtitleStyle, left, node.Title is null ? room : null);
            }

            if (node.Title is null && node.Subtitle is null && node.When is not null)
            {
                pen.Y += PdfPen.LineHeight(WhenStyle);
            }
        }

        if (node.Where is { } where)
        {
            pen.Write(where, WhereStyle, left);
        }

        pen.Y += 2;
        WriteRest(pen, node, left);
        foreach (var child in node.Children)
        {
            pen.Y += 4;
            pen.MakeRoom(EntryHeight);
            WriteEntry(pen, child, left + 12);
        }

        pen.Y += 5.5f;
    }

    private static void WriteRest(PdfPen pen, ResumeNode node, float left)
    {
        WriteParts(pen, node.Text, left, BodyStyle);
        if (node.Link is { } link)
        {
            var text = ResumeDocument.Readable(link);
            pen.MakeRoom(PdfPen.LineHeight(LinkStyle));
            if (PdfPen.Measure(text, LinkStyle) <= Right - left)
            {
                pen.Canvas.DrawUrlAnnotation(SKRect.Create(left, pen.Y, PdfPen.Measure(text, LinkStyle), PdfPen.LineHeight(LinkStyle)), link);
            }

            pen.Write(text, LinkStyle, left);
        }

        if (node.Tags.Count > 0)
        {
            pen.Y += 3;
            WriteChips(pen, node.Tags, left);
        }
    }

    private static void WriteParts(PdfPen pen, IReadOnlyList<TextPart> parts, float left, PdfStyle style)
    {
        using var mark = new SKPaint { Color = Gold, IsAntialias = true };
        foreach (var part in parts)
        {
            if (!part.IsBullet)
            {
                pen.Write(part.Text, style, left);
                pen.Y += 2.5f;
                continue;
            }

            pen.MakeRoom(PdfPen.LineHeight(style));
            // A small diamond, like the ones on the site.
            var (x, y) = (left + 2.6f, pen.Y + (PdfPen.LineHeight(style) / 2) + 0.4f);
            pen.Canvas.Save();
            pen.Canvas.RotateDegrees(45, x, y);
            pen.Canvas.DrawRect(x - 1.65f, y - 1.65f, 3.3f, 3.3f, mark);
            pen.Canvas.Restore();
            pen.Write(part.Text, style, left + 10);
            pen.Y += 0.6f;
        }
    }

    private static void DrawWire(SKCanvas canvas, float from, float to)
    {
        if (to <= from)
        {
            return;
        }

        using var wire = new SKPaint { Color = Gold.WithAlpha(0x66), StrokeWidth = 1 };
        canvas.DrawLine(Wire, from, Wire, to, wire);
    }

    private static void DrawPad(SKCanvas canvas, float y)
    {
        using var ring = new SKPaint { Color = Heading, Style = SKPaintStyle.Stroke, StrokeWidth = 1.1f, IsAntialias = true };
        canvas.DrawCircle(Wire, y, PadRadius, ring);
    }

    /// <summary>The circuit behind the name: its traces as one path, and where each one ends, with the kind of pad there.</summary>
    private sealed record Circuit(SKPath Path, IReadOnlyList<(float X, float Y, string Kind)> Pads)
    {
        /// <summary>
        /// From traces.txt, which the site's own way of growing circuits wrote: the path on the first line, then a line
        /// for each pad with where it is and whether it is a dot, a ring or a square.
        /// </summary>
        public static Circuit Read()
        {
            var lines = System.Text.Encoding.UTF8.GetString(Assets.Read("traces.txt")).Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            var pads = lines.Skip(1).Select(line => line.Split(' ')).Select(parts => (Number(parts[0]), Number(parts[1]), parts[2])).ToList();
            return new(SKPath.ParseSvgPathData(lines[0]) ?? throw new InvalidOperationException("traces.txt has no path."), pads);
        }

        private static float Number(string text) => float.Parse(text, CultureInfo.InvariantCulture);
    }
}
