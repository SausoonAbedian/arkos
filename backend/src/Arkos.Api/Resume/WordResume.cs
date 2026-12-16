using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using A = DocumentFormat.OpenXml.Drawing;
using DW = DocumentFormat.OpenXml.Drawing.Wordprocessing;
using PIC = DocumentFormat.OpenXml.Drawing.Pictures;

namespace Arkos.Api.Resume;

/// <summary>Writes the resume with Word's own headings and lists, so it's easy to edit and to read by software.</summary>
public static class WordResume
{
    private const string Gold = "865E1B";
    private const string Soft = "5E5A52";
    private const int BulletList = 1;
    private const long MarkSide = 540_000;

    public static byte[] Write(ResumeDocument resume)
    {
        ArgumentNullException.ThrowIfNull(resume);
        using var output = new MemoryStream();
        using (var file = WordprocessingDocument.Create(output, WordprocessingDocumentType.Document))
        {
            file.PackageProperties.Title = $"{resume.Name} – Resume";
            file.PackageProperties.Creator = resume.Name;
            var main = file.AddMainDocumentPart();
            main.AddNewPart<StyleDefinitionsPart>().Styles = Styles();
            main.AddNewPart<NumberingDefinitionsPart>().Numbering = Bullets();
            var body = new Body();
            main.Document = new Document(body);

            body.Append(MarkParagraph(main));
            body.Append(Paragraph("Title", resume.Name));
            if (resume.Headline is { } headline)
            {
                body.Append(Paragraph("Subtitle", headline));
            }

            if (resume.Contact.Count > 0)
            {
                var contact = Paragraph("Details", null);
                foreach (var link in resume.Contact)
                {
                    if (contact.Elements<Hyperlink>().Any())
                    {
                        contact.Append(Text("  ·  "));
                    }

                    contact.Append(Link(main, link.Text, link.Address));
                }

                body.Append(contact);
            }

            Parts(body, resume.Summary);
            foreach (var section in resume.Sections)
            {
                Node(main, body, section, level: 1);
            }

            body.Append(new SectionProperties(
                new PageSize { Width = 11906, Height = 16838 },
                new PageMargin { Top = 1000, Bottom = 1000, Left = 1080, Right = 1080, Header = 500, Footer = 500 }));
        }

        return output.ToArray();
    }

    private static void Node(MainDocumentPart main, Body body, ResumeNode node, int level)
    {
        if (node.Title is { } title)
        {
            body.Append(Paragraph($"Heading{Math.Min(level, 4)}", title));
        }

        if (ResumeNode.Join(" · ", node.Subtitle, node.Details) is { } details)
        {
            body.Append(Paragraph("Details", details));
        }

        Parts(body, node.Text);
        if (node.Link is { } link)
        {
            var paragraph = Paragraph("Details", null);
            paragraph.Append(Link(main, ResumeDocument.Readable(link), link));
            body.Append(paragraph);
        }

        if (node.Tags.Count > 0)
        {
            body.Append(Paragraph("Details", string.Join(", ", node.Tags)));
        }

        foreach (var child in node.Children)
        {
            Node(main, body, child, level + 1);
        }
    }

    private static void Parts(Body body, IReadOnlyList<TextPart> parts)
    {
        foreach (var part in parts)
        {
            body.Append(Paragraph(part.IsBullet ? "ListBullet" : "Normal", part.Text));
        }
    }

    private static Paragraph Paragraph(string style, string? text)
    {
        var paragraph = new Paragraph(new ParagraphProperties(new ParagraphStyleId { Val = style }));
        if (text is not null)
        {
            paragraph.Append(Text(text));
        }

        return paragraph;
    }

    private static Run Text(string text) => new(new Text(text) { Space = SpaceProcessingModeValues.Preserve });

    private static Hyperlink Link(MainDocumentPart main, string text, string address) =>
        new(new Run(new RunProperties(new Color { Val = Gold }), new Text(text)))
        {
            Id = main.AddHyperlinkRelationship(new Uri(address), isExternal: true).Id,
        };

    private static Style NewStyle(string id, string name, int halfPoints, string? color = null, bool bold = false, int before = 0, int after = 60, bool keepNext = false, int? outline = null)
    {
        var paragraph = new StyleParagraphProperties();
        if (keepNext)
        {
            paragraph.Append(new KeepNext());
        }

        paragraph.Append(new SpacingBetweenLines { Before = $"{before}", After = $"{after}" });
        if (outline is { } level)
        {
            paragraph.Append(new OutlineLevel { Val = level });
        }

        var run = new StyleRunProperties();
        if (bold)
        {
            run.Append(new Bold());
        }

        if (color is not null)
        {
            run.Append(new Color { Val = color });
        }

        run.Append(new FontSize { Val = $"{halfPoints}" });
        var style = new Style(new StyleName { Val = name }) { Type = StyleValues.Paragraph, StyleId = id, Default = id == "Normal" };
        if (id != "Normal")
        {
            style.Append(new BasedOn { Val = "Normal" });
        }

        style.Append(new PrimaryStyle(), paragraph, run);
        return style;
    }

    private static Styles Styles()
    {
        var list = NewStyle("ListBullet", "List Bullet", 20, after: 30);
        list.StyleParagraphProperties!.PrependChild(new NumberingProperties(new NumberingId { Val = BulletList }));
        return new Styles(
            new DocDefaults(new RunPropertiesDefault(new RunPropertiesBaseStyle(
                new RunFonts { Ascii = "Calibri", HighAnsi = "Calibri", ComplexScript = "Calibri" }, new FontSize { Val = "20" }))),
            NewStyle("Normal", "Normal", 20, after: 80),
            NewStyle("Title", "Title", 48, bold: true, after: 20, keepNext: true),
            NewStyle("Subtitle", "Subtitle", 24, Gold, after: 60),
            NewStyle("Heading1", "heading 1", 27, Gold, bold: true, before: 280, after: 80, keepNext: true, outline: 0),
            NewStyle("Heading2", "heading 2", 22, bold: true, before: 140, after: 20, keepNext: true, outline: 1),
            NewStyle("Heading3", "heading 3", 21, bold: true, before: 100, after: 20, keepNext: true, outline: 2),
            NewStyle("Heading4", "heading 4", 20, bold: true, before: 80, after: 20, keepNext: true, outline: 3),
            NewStyle("Details", "Details", 18, Soft, after: 60),
            list);
    }

    private static Numbering Bullets() => new(
        new AbstractNum(new Level(
            new NumberingFormat { Val = NumberFormatValues.Bullet }, new LevelText { Val = "•" },
            new PreviousParagraphProperties(new Indentation { Left = "360", Hanging = "240" }))
        { LevelIndex = 0 })
        { AbstractNumberId = 0 },
        new NumberingInstance(new AbstractNumId { Val = 0 }) { NumberID = BulletList });

    private static Paragraph MarkParagraph(MainDocumentPart main)
    {
        var part = main.AddImagePart(ImagePartType.Png);
        using (var image = new MemoryStream(Assets.Read("mark.png")))
        {
            part.FeedData(image);
        }

        var picture = new PIC.Picture(
            new PIC.NonVisualPictureProperties(new PIC.NonVisualDrawingProperties { Id = 1, Name = "Arkos" }, new PIC.NonVisualPictureDrawingProperties()),
            new PIC.BlipFill(new A.Blip { Embed = main.GetIdOfPart(part) }, new A.Stretch(new A.FillRectangle())),
            new PIC.ShapeProperties(
                new A.Transform2D(new A.Offset { X = 0, Y = 0 }, new A.Extents { Cx = MarkSide, Cy = MarkSide }),
                new A.PresetGeometry(new A.AdjustValueList()) { Preset = A.ShapeTypeValues.Rectangle }));
        var inline = new DW.Inline(
            new DW.Extent { Cx = MarkSide, Cy = MarkSide },
            new DW.DocProperties { Id = 1, Name = "Arkos", Description = "Arkos logo" },
            new A.Graphic(new A.GraphicData(picture) { Uri = "http://schemas.openxmlformats.org/drawingml/2006/picture" }))
        { DistanceFromTop = 0, DistanceFromBottom = 0, DistanceFromLeft = 0, DistanceFromRight = 0 };
        return new Paragraph(new Run(new Drawing(inline)));
    }
}
