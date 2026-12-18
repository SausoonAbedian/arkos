using SkiaSharp;

namespace Arkos.Api.Resume;

/// <summary>
/// The plain resume: one column of text on white paper, with no pictures, for the software many employers use to read
/// resumes. Everything is real text, in the order it is read.
/// </summary>
public static class PdfResume
{
    private const float Margin = 52;
    private const float Right = PdfPen.PageWidth - Margin;
    private const float Indent = 14;
    private const float SectionHeight = 40;
    private const float EntryHeight = 46;

    private static readonly SKColor Ink = new(0x1C, 0x1B, 0x19);
    private static readonly SKColor Soft = new(0x5E, 0x5A, 0x52);
    /// <summary>The crest's gold, darkened until it reads well on white paper.</summary>
    private static readonly SKColor Gold = new(0x86, 0x5E, 0x1B);

    private static readonly Lazy<PdfFace> Regular = new(() => new("NotoSans-Regular.ttf", "NotoSansArmenian-Regular.ttf"));
    private static readonly Lazy<PdfFace> SemiBold = new(() => new("NotoSans-SemiBold.ttf", "NotoSansArmenian-SemiBold.ttf"));

    private static readonly PdfStyle NameStyle = new(SemiBold, 22, Ink, 1.2f);
    private static readonly PdfStyle HeadlineStyle = new(Regular, 11.5f, Gold);
    private static readonly PdfStyle DetailsStyle = new(Regular, 9, Soft);
    private static readonly PdfStyle SectionStyle = new(SemiBold, 12.5f, Gold);
    private static readonly PdfStyle TitleStyle = new(SemiBold, 10.5f, Ink);
    private static readonly PdfStyle SubtitleStyle = new(Regular, 10, Ink);
    private static readonly PdfStyle BodyStyle = new(Regular, 9.5f, Ink, 1.5f);
    private static readonly PdfStyle DetailStyle = new(Regular, 9, Soft);

    public static byte[] Write(ResumeDocument resume)
    {
        ArgumentNullException.ThrowIfNull(resume);
        using var pen = new PdfPen($"{resume.Name} – Resume", resume.Name, Margin, PdfPen.PageHeight - 56, Right);
        pen.PageEnds = page =>
        {
            if (page.Page > 1)
            {
                page.Draw($"{resume.Name} · {page.Page}", DetailStyle, Margin, PdfPen.PageHeight - 40);
            }
        };
        pen.Begin();

        pen.Y = Margin - 4;
        pen.Write(resume.Name, NameStyle, Margin);
        if (resume.Headline is { } headline)
        {
            pen.Write(headline, HeadlineStyle, Margin);
        }

        if (resume.Details is { } details)
        {
            pen.Y += 2;
            pen.Write(details, DetailsStyle, Margin);
        }

        pen.Y += 12;
        WriteParts(pen, resume.Summary, Margin);
        foreach (var section in resume.Sections)
        {
            WriteSection(pen, section);
        }

        return pen.Finish();
    }

    private static void WriteSection(PdfPen pen, ResumeNode section)
    {
        // Never leave a heading alone at the foot of a page: there must be room for the first entry under it, or for
        // the first line when the section has only text. Asking for an entry's room there would send a short last
        // section to a page of its own.
        pen.MakeRoom(SectionHeight + (section.Children.Count > 0 ? EntryHeight : PdfPen.LineHeight(BodyStyle)));
        pen.Y += 10;
        if (section.Title is { } title)
        {
            pen.Write(title, SectionStyle, Margin);
            using var line = new SKPaint { Color = Gold.WithAlpha(0x70), StrokeWidth = 0.8f };
            pen.Canvas.DrawLine(Margin, pen.Y + 1, Right, pen.Y + 1, line);
            pen.Y += 8;
        }

        WriteRest(pen, section, Margin);
        foreach (var child in section.Children)
        {
            WriteEntry(pen, child, Margin);
        }
    }

    private static void WriteEntry(PdfPen pen, ResumeNode node, float left)
    {
        pen.MakeRoom(EntryHeight);
        var details = node.Details;
        var detailsWidth = details is null ? 0 : PdfPen.Measure(details, DetailStyle);
        // Dates and place sit on the right of the title when there is room, and under it when there isn't.
        var beside = details is not null && detailsWidth < (Right - left) * 0.45f;
        var titleWidth = beside ? Right - left - detailsWidth - 14 : Right - left;
        if (beside)
        {
            pen.Draw(details!, DetailStyle, Right - detailsWidth, pen.Y + 1);
        }

        if (node.Title is { } title)
        {
            pen.Write(title, TitleStyle, left, titleWidth);
        }

        if (node.Subtitle is { } subtitle)
        {
            pen.Write(subtitle, SubtitleStyle, left, node.Title is null ? titleWidth : null);
        }

        if (details is not null && !beside)
        {
            pen.Write(details, DetailStyle, left);
        }
        else if (beside && node.Title is null && node.Subtitle is null)
        {
            pen.Y += PdfPen.LineHeight(DetailStyle);
        }

        pen.Y += 2;
        WriteRest(pen, node, left);
        pen.Y += node.Children.Count > 0 ? 5 : 0;
        foreach (var child in node.Children)
        {
            WriteEntry(pen, child, left + Indent);
        }

        pen.Y += 5;
    }

    private static void WriteRest(PdfPen pen, ResumeNode node, float left)
    {
        WriteParts(pen, node.Text, left);
        if (node.Link is { } link)
        {
            var text = ResumeDocument.Readable(link);
            pen.MakeRoom(PdfPen.LineHeight(DetailStyle));
            if (PdfPen.Measure(text, DetailStyle) <= Right - left)
            {
                pen.Canvas.DrawUrlAnnotation(SKRect.Create(left, pen.Y, PdfPen.Measure(text, DetailStyle), PdfPen.LineHeight(DetailStyle)), link);
            }

            pen.Write(text, DetailStyle with { Color = Gold }, left);
        }

        if (node.Tags.Count > 0)
        {
            pen.Write(string.Join(", ", node.Tags), DetailStyle, left);
        }
    }

    private static void WriteParts(PdfPen pen, IReadOnlyList<TextPart> parts, float left)
    {
        foreach (var part in parts)
        {
            if (part.IsBullet)
            {
                pen.MakeRoom(PdfPen.LineHeight(BodyStyle));
                pen.Draw("•", BodyStyle with { Color = Gold }, left + 2, pen.Y);
                pen.Write(part.Text, BodyStyle, left + Indent);
            }
            else
            {
                pen.Write(part.Text, BodyStyle, left);
                pen.Y += 3;
            }
        }
    }
}
