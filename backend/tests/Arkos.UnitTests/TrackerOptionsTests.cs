using Arkos.Api.Trackers;
using Microsoft.Extensions.Configuration;

namespace Arkos.UnitTests;

public sealed class TrackerOptionsTests
{
    [Fact]
    public void The_sites_own_settings_can_be_used()
    {
        // The file as it goes online, copied beside the tests by the build.
        var options = TrackerOptions.From(new ConfigurationBuilder().AddJsonFile(Path.Combine(AppContext.BaseDirectory, "appsettings.json")).Build());
        Assert.NotNull(options.GitHubUser);
        Assert.NotNull(options.LeetCodeUser);
        Assert.NotEmpty(options.Projects);
        Assert.Equal(0, options.PlaceOf(options.Projects[0].ToUpperInvariant()));
        Assert.Null(options.PlaceOf("something-else"));
    }

    [Fact]
    public void Nobody_is_followed_where_nobody_is_named()
    {
        var options = Read(new() { ["Trackers:GitHubUser"] = "" });
        Assert.Equal((null, null, 60, 0), (options.UserFor(TrackerKind.GitHub), options.UserFor(TrackerKind.LeetCode), options.IntervalMinutes, options.Projects.Count));
    }

    [Theory]
    [InlineData("GitHubUser", "not a name")]
    [InlineData("GitHubUser", "https://github.com/ani")]
    [InlineData("LeetCodeUser", "../../graphql")]
    [InlineData("IntervalMinutes", "5")]
    [InlineData("IntervalMinutes", "999999")]
    [InlineData("Projects:1", "")]
    [InlineData("Projects:1", "Arkos")]
    public void Settings_that_make_no_sense_stop_the_start(string key, string value)
    {
        var problem = Assert.Throws<InvalidOperationException>(() => Read(new() { ["Trackers:Projects:0"] = "arkos", [$"Trackers:{key}"] = value }));
        Assert.Contains($"Trackers:{key.Split(':')[0]}", problem.Message, StringComparison.Ordinal);
    }

    private static TrackerOptions Read(Dictionary<string, string?> settings) => TrackerOptions.From(new ConfigurationBuilder().AddInMemoryCollection(settings).Build());
}
