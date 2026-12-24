using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Arkos.Api.Resume;
using UglyToad.PdfPig;

namespace Arkos.UnitTests;

/// <summary>What Admin's form used to check when the resume was written there: resume.json has to make sense before it goes online.</summary>
[Collection("Resume files")]
public sealed partial class OwnResumeTests
{
    private static readonly List<ResumeEntry> Everything = [.. ResumeContent.Own.Sections.SelectMany(section => section.WithAllInside())];

    [Fact]
    public void It_says_whose_it_is_and_every_part_has_words()
    {
        Assert.False(string.IsNullOrWhiteSpace(ResumeContent.Own.Name));
        Assert.NotEmpty(ResumeContent.Own.Sections);
        Assert.All(Everything, entry => Assert.False(string.IsNullOrWhiteSpace(entry.Title) && entry.Text.All(string.IsNullOrWhiteSpace), "A part has neither a title nor a text."));
        // Spaces or empty lines at an end are left over from editing.
        Assert.All(Everything.SelectMany(entry => new[] { entry.Title, entry.Subtitle, entry.Place }.OfType<string>().Concat(entry.Tags).Concat(entry.Text)), words => Assert.Equal(words.Trim(), words));
        Assert.All(Everything.Where(entry => entry.Text.Count > 0), entry => Assert.True(entry.Text[0].Length > 0 && entry.Text[^1].Length > 0));
        Assert.All(Everything.SelectMany(entry => entry.Tags), Assert.NotEmpty);
    }

    [Fact]
    public void Its_dates_make_sense()
    {
        Assert.All(Everything.SelectMany(entry => new[] { entry.Start, entry.End }).OfType<string>(), date => Assert.Matches(Date(), date));
        // "2021" and "2021-03" can be mixed, so only what both have is compared.
        Assert.All(Everything.Where(entry => entry is { Start: not null, End: not null }), entry =>
        {
            var length = Math.Min(entry.Start!.Length, entry.End!.Length);
            Assert.True(string.CompareOrdinal(entry.End[..length], entry.Start[..length]) >= 0, $"{entry.Title} ends before it starts.");
        });
        Assert.All(Everything.Where(entry => entry.Ongoing), entry => Assert.Null(entry.End));
    }

    /// <summary>Anything else, such as "javascript:", could run code in a visitor's browser.</summary>
    [Fact]
    public void Its_links_are_ordinary_ones() =>
        Assert.All(Everything.Select(entry => entry.Link).OfType<string>(), link => Assert.True(
            Uri.TryCreate(link, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeMailto), link));

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Both_files_have_all_of_it(bool designed)
    {
        var resume = ResumeDocument.From(ResumeContent.Own);
        using var pdf = PdfDocument.Open(designed ? DesignedResume.Write(resume) : PdfResume.Write(resume));
        // Without spaces, because a line can break anywhere.
        static string Letters(string text) => string.Concat(text.Where(letter => !char.IsWhiteSpace(letter)));
        var inFile = Letters(string.Concat(pdf.GetPages().SelectMany(page => page.Letters).Select(letter => letter.Value)));
        Assert.All(
            Everything.SelectMany(entry => entry.Tags.Concat(entry.Text.SelectMany(line => line.Split(' '))).Append(entry.Title ?? "").Append(entry.Subtitle ?? "")).Where(words => words != "-"),
            words => Assert.Contains(Letters(words), inFile, StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void A_misspelled_name_in_the_file_is_an_error() =>
        Assert.Throws<JsonException>(() => ResumeContent.Read(Encoding.UTF8.GetBytes("""{ "name": "Ani", "sections": [{ "titel": "Work" }] }""")));

    [GeneratedRegex(@"^(19|20)\d{2}(-(0[1-9]|1[0-2]))?\z")]
    private static partial Regex Date();
}
