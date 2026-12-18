using System.Text;
using Arkos.Api.Content;
using Arkos.Api.Resume;
using UglyToad.PdfPig;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

namespace Arkos.UnitTests;

public class ResumeFileTests
{
    [Fact]
    public void Pdf_keeps_every_language_as_text_that_can_be_read_and_searched()
    {
        using var pdf = PdfDocument.Open(PdfResume.Write(Resume()));
        var text = ContentOrderTextExtractor.GetText(pdf.GetPage(1));
        foreach (var expected in new[] { "Ani Petrosyan", "Backend engineer", "Yerevan, Armenia | ani@example.test | github.com/ani-example", "Mar 2021 – Present", "Cut costs by 40%", "Պահեստի համակարգ", "Система склада" })
        {
            Assert.Contains(expected, text, StringComparison.Ordinal);
        }

        Assert.Equal("Ani Petrosyan – Resume", pdf.Information.Title);
    }

    [Fact]
    public void Pdf_keeps_the_spaces_between_words()
    {
        const string text = "Built the routing service. I care about honest tests, and the support team still uses it at four times the load.";
        var body = Body() with { Blocks = [new Block { Id = Guid.NewGuid(), Text = En(new() { Body = text }) }] };
        using var pdf = PdfDocument.Open(PdfResume.Write(ResumeDocument.From(body)));
        var words = pdf.GetPage(1).GetWords().Select(word => word.Text).ToList();
        Assert.Equal(text.Split(' '), words[^text.Split(' ').Length..]);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Pdf_runs_on_to_more_pages_without_losing_anything(bool designed)
    {
        var entries = Enumerable.Range(1, 60).Select(i => new Block { Id = Guid.NewGuid(), Text = En(new() { Title = $"Entry number {i}", Body = "Some words about it." }) });
        var body = Body() with { Blocks = [new Block { Id = Guid.NewGuid(), Text = En(new() { Title = "Many" }), Blocks = [.. entries] }] };
        var resume = ResumeDocument.From(body);
        using var pdf = PdfDocument.Open(designed ? DesignedResume.Write(resume) : PdfResume.Write(resume));
        var text = string.Join('\n', pdf.GetPages().Select(page => ContentOrderTextExtractor.GetText(page)));
        Assert.True(pdf.NumberOfPages > 2);
        Assert.All(Enumerable.Range(1, 60), i => Assert.Contains($"Entry number {i}", text, StringComparison.Ordinal));
    }

    [Fact]
    public void The_plain_file_is_only_text_in_the_order_it_is_read()
    {
        // What software that reads resumes needs: the words come out in order, and there is no picture to trip over.
        using var pdf = PdfDocument.Open(PdfResume.Write(Resume()));
        var text = ContentOrderTextExtractor.GetText(pdf.GetPage(1));
        string[] inOrder =
        [
            "Ani Petrosyan", "Backend engineer", "Yerevan, Armenia | ani@example.test | github.com/ani-example", "Builds systems that stay up.",
            "Experience", "Example Works", "Led the payments team.", "Cut costs by 40%",
        ];
        var found = inOrder.Select(part => text.IndexOf(part, StringComparison.Ordinal)).ToList();
        Assert.DoesNotContain(-1, found);
        Assert.Equal(found.Order(), found);
        Assert.Empty(pdf.GetPage(1).GetImages());
    }

    [Fact]
    public void The_designed_file_keeps_every_language_as_text_too()
    {
        using var pdf = PdfDocument.Open(DesignedResume.Write(Resume()));
        var text = ContentOrderTextExtractor.GetText(pdf.GetPage(1));
        foreach (var expected in new[] { "Ani Petrosyan", "Backend engineer", "ani@example.test", "Mar 2021 – Present", "Example Works", "Cut costs by 40%", "PostgreSQL", "Պահեստի համակարգ", "Система склада" })
        {
            Assert.Contains(expected, text, StringComparison.Ordinal);
        }

        // The crest is its one picture.
        Assert.Single(pdf.GetPage(1).GetImages());
    }

    [Fact]
    public void Pdf_never_leaves_a_heading_alone_at_the_foot_of_a_page()
    {
        // Pushes the last section down one line at a time, across the end of the page.
        for (var lines = 25; lines < 50; lines++)
        {
            var filler = new Block { Id = Guid.NewGuid(), Text = En(new() { Title = "Filler", Body = string.Join('\n', Enumerable.Repeat("- a line", lines)) }) };
            var child = new Block { Id = Guid.NewGuid(), Text = En(new() { Title = "Firstentry" }) };
            var last = new Block { Id = Guid.NewGuid(), Text = En(new() { Title = "Lastsection" }), Blocks = [child] };
            using var pdf = PdfDocument.Open(PdfResume.Write(ResumeDocument.From(Body() with { Blocks = [filler, last] })));
            int PageOf(string word) => pdf.GetPages().Single(page => page.GetWords().Any(w => w.Text == word)).Number;
            Assert.Equal(PageOf("Lastsection"), PageOf("Firstentry"));
        }
    }

    [Fact]
    public void Pdf_keeps_a_heading_with_the_text_under_it()
    {
        // The same, for a section that has only a line of text and no entries.
        for (var lines = 25; lines < 50; lines++)
        {
            var filler = new Block { Id = Guid.NewGuid(), Text = En(new() { Title = "Filler", Body = string.Join('\n', Enumerable.Repeat("- a line", lines)) }) };
            var last = new Block { Id = Guid.NewGuid(), Text = En(new() { Title = "Lastsection", Body = "Firstline" }) };
            using var pdf = PdfDocument.Open(PdfResume.Write(ResumeDocument.From(Body() with { Blocks = [filler, last] })));
            int PageOf(string word) => pdf.GetPages().Single(page => page.GetWords().Any(w => w.Text == word)).Number;
            Assert.Equal(PageOf("Lastsection"), PageOf("Firstline"));
        }
    }

    [Fact]
    public void Pdf_breaks_a_word_that_is_wider_than_the_page()
    {
        var body = Body() with { Blocks = [new Block { Id = Guid.NewGuid(), Text = En(new() { Body = new string('w', 500) }) }] };
        using var pdf = PdfDocument.Open(PdfResume.Write(ResumeDocument.From(body)));
        var letters = pdf.GetPage(1).Letters.Where(letter => letter.Value == "w").ToList();
        Assert.Equal(500, letters.Count - CountInHeader('w'));
        Assert.All(letters, letter => Assert.InRange(letter.BoundingBox.Right, 0, 595 - 50));
    }

    [Fact]
    public void An_empty_resume_still_makes_both_files()
    {
        var resume = ResumeDocument.From(new ContentBody());
        Assert.NotEmpty(PdfResume.Write(resume));
        Assert.NotEmpty(DesignedResume.Write(resume));
        Assert.Equal("Resume", resume.FileName);
    }

    [Fact]
    public void File_name_comes_from_the_name_and_is_safe() =>
        Assert.Equal("Ani-O-Petrosyan-Resume", (Resume() with { Name = "Ani O'Petrosyan / " }).FileName);

    [Theory]
    [InlineData("2021-03", "2023-11", false, "Mar 2021 – Nov 2023")]
    [InlineData("2021", null, true, "2021 – Present")]
    [InlineData("2021", "2021", false, "2021")]
    [InlineData(null, "2021", false, "2021")]
    [InlineData(null, null, false, null)]
    public void Dates_read_naturally(string? start, string? end, bool ongoing, string? expected) =>
        Assert.Equal(expected, ResumeDocument.Dates(start, end, ongoing));

    [Fact]
    public void Text_splits_into_paragraphs_and_lists()
    {
        TextPart[] expected = [new("One line joined.", false), new("first", true), new("second", true), new("After.", false)];
        Assert.Equal(expected, ResumeDocument.Split("One line\r\njoined.\r\n- first\r\n- second\r\n\r\nAfter."));
    }

    private static int CountInHeader(char letter)
    {
        using var pdf = PdfDocument.Open(PdfResume.Write(ResumeDocument.From(Body() with { Blocks = [] })));
        return pdf.GetPage(1).Letters.Count(l => l.Value == letter.ToString());
    }

    private static Dictionary<string, BlockText> En(BlockText text) => new() { ["en"] = text };

    private static ContentBody Body() => new()
    {
        Header = new Dictionary<string, HeaderText>
        {
            ["en"] = new() { Title = "Ani Petrosyan", Subtitle = "Backend engineer", Details = "Yerevan, Armenia | ani@example.test | github.com/ani-example", Summary = "Builds systems that stay up." },
        },
        Blocks =
        [
            new Block
            {
                Id = Guid.NewGuid(),
                Text = En(new() { Title = "Experience" }),
                Blocks =
                [
                    new Block
                    {
                        Id = Guid.NewGuid(),
                        Text = En(new() { Title = "Example Works", Subtitle = "Senior engineer", Location = "Yerevan", Body = "Led the payments team.\n\n- Cut costs by 40%\n- Wrote *the* guide" }),
                        Start = "2021-03",
                        Ongoing = true,
                        Link = "https://example.com/work",
                        Tags = ["C#", "PostgreSQL"],
                        Blocks = [new Block { Id = Guid.NewGuid(), Text = En(new() { Title = "Պահեստի համակարգ", Body = "Система склада" }) }],
                    },
                ],
            },
        ],
    };

    private static ResumeDocument Resume() => ResumeDocument.From(Body());
}
