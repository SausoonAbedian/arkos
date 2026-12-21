using Arkos.Api.Content;

namespace Arkos.UnitTests;

public class ContentRulesTests
{
    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("data:text/html,<script>")]
    [InlineData("//example.com")]
    [InlineData("example.com")]
    public void Links_that_could_run_code_or_lead_nowhere_are_refused(string link) =>
        Assert.Equal("link", Assert.Single(Check(Titled() with { Link = link })).Field);

    [Theory]
    [InlineData("https://example.com/a?b=c")]
    [InlineData("mailto:someone@example.com")]
    public void Ordinary_links_are_accepted(string link) => Assert.Empty(Check(Titled() with { Link = link }));

    [Theory]
    [InlineData("2021-13", null, "start")]
    [InlineData("March 2021", null, "start")]
    [InlineData("2021-05", "2021-03", "end")]
    [InlineData("2021", "2020", "end")]
    public void Dates_that_make_no_sense_are_refused(string start, string? end, string field) =>
        Assert.Equal(field, Assert.Single(Check(Titled() with { Start = start, End = end })).Field);

    [Theory]
    [InlineData("2021", "2021-03")]
    [InlineData("2021-03", "2021")]
    public void A_year_and_a_month_in_it_can_be_mixed(string start, string end) =>
        Assert.Empty(Check(Titled() with { Start = start, End = end }));

    [Fact]
    public void Blocks_can_be_nested_only_so_deep()
    {
        var block = Titled();
        for (var depth = 1; depth < ContentRules.MaxDepth; depth++)
        {
            block = Titled() with { Blocks = [block] };
        }

        Assert.Empty(Check(block));
        Assert.Equal("blocks", Assert.Single(Check(Titled() with { Blocks = [block] })).Field);
    }

    [Fact]
    public void An_unfinished_block_can_be_saved_but_not_published()
    {
        var page = Page(new Block { Id = Guid.NewGuid() });
        Assert.Empty(ContentRules.CheckDraft(ContentPage.Resume, page));
        Assert.Equal(page.Blocks[0].Id, Assert.Single(ContentRules.CheckForPublishing(ContentPage.Resume, page)).BlockId);
    }

    [Fact]
    public void About_needs_no_title_and_may_have_empty_parts_but_not_only_those()
    {
        var empty = new Block { Id = Guid.NewGuid() };
        Assert.Empty(ContentRules.CheckForPublishing(ContentPage.About, new ContentBody { Blocks = [Titled(), empty] }));
        Assert.Equal("blocks", Assert.Single(ContentRules.CheckForPublishing(ContentPage.About, new ContentBody { Blocks = [empty] })).Field);
        Assert.Equal("title", Assert.Single(ContentRules.CheckForPublishing(ContentPage.Resume, new ContentBody { Blocks = [Titled()] })).Field);
    }

    [Fact]
    public void A_photo_needs_a_description_before_publishing()
    {
        var problem = Assert.Single(ContentRules.CheckForPublishing(ContentPage.Resume, Page(Titled() with { PhotoId = Guid.NewGuid() })));
        Assert.Equal("photoDescription", problem.Field);
    }

    [Theory]
    [InlineData("you@arkos.am", null, null, 0)]
    [InlineData("not an address", null, null, 1)]
    [InlineData(null, "https://www.linkedin.com/in/someone", "https://github.com/someone", 0)]
    [InlineData(null, "https://linkedin.com.example.net/in/someone", null, 1)]
    [InlineData(null, null, "http://github.com/someone", 1)]
    public void Contact_details_must_lead_where_they_say(string? email, string? linkedIn, string? gitHub, int problems) =>
        Assert.Equal(problems, ContentRules.CheckContact(new ContactDetails { Email = email, LinkedIn = linkedIn, GitHub = gitHub }).Count);

    private static Block Titled() => new() { Id = Guid.NewGuid(), Text = new Dictionary<string, BlockText> { ["en"] = new() { Title = "A title" } } };

    private static ContentBody Page(params Block[] blocks) =>
        new() { Header = new Dictionary<string, HeaderText> { ["en"] = new() { Title = "A page" } }, Blocks = blocks };

    private static IReadOnlyList<ContentProblem> Check(Block block) => ContentRules.CheckForPublishing(ContentPage.Resume, Page(block));
}
