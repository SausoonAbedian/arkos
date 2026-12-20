using Arkos.Api.Content;

namespace Arkos.UnitTests;

public class ChangelogTests
{
    [Fact]
    public void Visitors_get_only_versions_with_a_date_the_newest_first()
    {
        var body = Log(Version("1.0.0", "2026-12-19"), Version("1.2.0", null), Version("1.1.0", "2027-01-05"), Version("1.0.1", "2026-12-19"));
        Assert.Equal(["1.1.0", "1.0.1", "1.0.0"], Changelog.Released(body).Select(version => version.Number));
    }

    [Fact]
    public void On_the_same_day_the_higher_number_is_the_newer_one_whatever_its_digits()
    {
        var body = Log(Version("1.9.0", "2027-01-05"), Version("1.10.0", "2027-01-05"), Version("1.2.0", "2027-01-05"));
        Assert.Equal(["1.10.0", "1.9.0", "1.2.0"], Changelog.Released(body).Select(version => version.Number));
    }

    [Fact]
    public void A_version_shows_its_sentence_and_its_changes_in_their_order()
    {
        var body = Log(Version("1.0.0", "2026-12-19", Change(Changelog.Fixed, "Resume", " The line fills. "), Change(Changelog.New, "Homepage", null)) with
        {
            Text = Words("1.0.0", subtitle: "The first release"),
        });
        var version = Assert.Single(Changelog.Released(body));
        Assert.Equal(("1.0.0", "2026-12-19", "The first release"), (version.Number, version.Date, version.Summary));
        Assert.Equal([(Changelog.Fixed, "Resume", "The line fills."), (Changelog.New, "Homepage", null)], version.Changes.Select(change => (change.Kind, change.Title!, change.Text)));
    }

    [Fact]
    public void Ten_versions_make_a_page_and_there_is_no_page_without_versions()
    {
        var body = Log([.. Enumerable.Range(1, 21).Select(day => Version($"1.{day}.0", $"2027-01-{day:00}"))]);
        var first = Changelog.Page(body, 1)!;
        Assert.Equal((10, 1, 3, "1.21.0"), (first.Versions.Count, first.Page, first.Pages, first.Versions[0].Number));
        Assert.Equal("1.1.0", Assert.Single(Changelog.Page(body, 3)!.Versions).Number);
        Assert.Null(Changelog.Page(body, 4));
        Assert.Null(Changelog.Page(body, 0));
        Assert.Null(Changelog.Page(Log(Version("1.0.0", null)), 1));
        Assert.Null(Changelog.Page(new ContentBody(), 1));
    }

    [Theory]
    [InlineData("2026-12-19", true)]
    [InlineData("2028-02-29", true)]
    [InlineData("2027-02-29", false)]
    [InlineData("2026-12", false)]
    [InlineData("2026", false)]
    [InlineData("19 December 2026", false)]
    [InlineData("2026-12-19T00:00", false)]
    public void A_version_takes_a_whole_date_or_none(string date, bool accepted) =>
        Assert.Equal(accepted ? [] : ["start"], ContentRules.CheckDraft(ContentPage.Changelog, Log(Version("1.0.0", date))).Select(problem => problem.Field));

    [Fact]
    public void The_exact_day_and_the_kind_belong_to_the_changelog_only()
    {
        Assert.Equal("start", Assert.Single(ContentRules.CheckDraft(ContentPage.Resume, Log(Version("Work", "2026-12-19")))).Field);
        Assert.Equal("kind", Assert.Single(ContentRules.CheckDraft(ContentPage.Resume, Log(Change(Changelog.New, "Work", null)))).Field);
        // In the changelog only a change has a kind, and a change has no exact day.
        Assert.Equal("kind", Assert.Single(ContentRules.CheckDraft(ContentPage.Changelog, Log(Version("1.0.0", null) with { Kind = Changelog.New }))).Field);
        Assert.Equal("kind", Assert.Single(ContentRules.CheckDraft(ContentPage.Changelog, Log(Version("1.0.0", null, Change("improved", "Resume", null))))).Field);
        Assert.Equal("start", Assert.Single(ContentRules.CheckDraft(ContentPage.Changelog, Log(Version("1.0.0", null, Change(Changelog.New, "Resume", null) with { Start = "2026-12-19" })))).Field);
    }

    [Fact]
    public void The_changelog_has_room_for_many_versions_but_only_two_levels()
    {
        var versions = Enumerable.Range(0, 250).Select(i => Version($"1.{i}.0", null, [.. Enumerable.Range(0, 7).Select(_ => Change(Changelog.New, "Something", null))])).ToArray();
        Assert.Equal(ContentRules.MaxChangelogBlocks, Log(versions).AllBlocks().Count());
        Assert.Empty(ContentRules.CheckDraft(ContentPage.Changelog, Log(versions)));
        Assert.Equal("blocks", Assert.Single(ContentRules.CheckDraft(ContentPage.Changelog, Log([.. versions, Version("2.0.0", null)]))).Field);
        // The other pages keep their limit.
        Assert.Equal("blocks", Assert.Single(ContentRules.CheckDraft(ContentPage.Resume, Log([.. versions.Take(58)]))).Field);

        var nested = Version("1.0.0", null, Change(Changelog.New, "Resume", null) with { Blocks = [Change(Changelog.New, "Deeper", null)] });
        Assert.Contains(ContentRules.CheckDraft(ContentPage.Changelog, Log(nested)), problem => problem.Field == "blocks");
    }

    [Theory]
    [InlineData("1.0", "title")]
    [InlineData("v1.0.0", "title")]
    [InlineData("", "title")]
    [InlineData("1.0.0", null)]
    [InlineData("12.345.6789", null)]
    public void A_version_needs_three_numbers_before_publishing(string number, string? field) =>
        Assert.Equal(field is null ? [] : [field], Publishing(Version(number, "2026-12-19")).Select(problem => problem.Field));

    [Fact]
    public void Two_versions_cannot_share_a_number()
    {
        var second = Version("1.0.0", null);
        Assert.Equal((second.Id, "title"), Assert.Single(Publishing(Version("1.0.0", "2026-12-19"), second).Select(problem => (problem.BlockId!.Value, problem.Field))));
    }

    [Fact]
    public void A_version_with_a_date_must_be_finished_and_one_without_may_wait()
    {
        var noKind = Change(null, "Resume", null);
        var noWords = Change(Changelog.Fixed, " ", null);
        Assert.Equal([(noKind.Id, "kind"), (noWords.Id, "title")], Publishing(Version("1.0.0", "2026-12-19", noKind, noWords)).Select(problem => (problem.BlockId!.Value, problem.Field)));
        Assert.Empty(Publishing(Version("1.1.0", null, noKind, noWords)));
        // The page itself needs no title: the site has it.
        Assert.Empty(Publishing());
    }

    private static IReadOnlyList<ContentProblem> Publishing(params Block[] versions) => ContentRules.CheckForPublishing(ContentPage.Changelog, Log(versions));

    private static ContentBody Log(params Block[] versions) => new() { Blocks = versions };

    private static Dictionary<string, BlockText> Words(string? title, string? subtitle = null, string? body = null) =>
        new() { ["en"] = new() { Title = title, Subtitle = subtitle, Body = body } };

    private static Block Version(string number, string? date, params Block[] changes) =>
        new() { Id = Guid.NewGuid(), Text = Words(number), Start = date, Blocks = changes };

    private static Block Change(string? kind, string? title, string? text) => new() { Id = Guid.NewGuid(), Text = Words(title, body: text), Kind = kind };
}
