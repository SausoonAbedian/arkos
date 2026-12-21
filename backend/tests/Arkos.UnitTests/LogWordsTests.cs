using Arkos.Api.Logs;

namespace Arkos.UnitTests;

public sealed class LogWordsTests
{
    [Theory]
    [InlineData(0, "less than a minute")]
    [InlineData(59, "less than a minute")]
    [InlineData(60, "1 minute")]
    [InlineData(150, "2 minutes")]
    [InlineData(3600, "1 hour")]
    [InlineData((5 * 3600) + 600, "5 hours 10 minutes")]
    [InlineData((23 * 3600) + (59 * 60), "23 hours 59 minutes")]
    [InlineData(86400, "1 day")]
    // Past a day the minutes say nothing.
    [InlineData((2 * 86400) + (3 * 3600) + 240, "2 days 3 hours")]
    public void A_stretch_of_time_reads_as_a_person_would_say_it(int seconds, string expected) =>
        Assert.Equal(expected, LogWords.Lasting(TimeSpan.FromSeconds(seconds)));

    [Fact]
    public void Details_that_are_too_long_are_cut_and_say_so()
    {
        var entry = LogEntry.Create(DateTimeOffset.UnixEpoch, EntryLevel.Warning, LogWords.Trackers, LogWords.UpdateFailed, new string('x', 400));
        Assert.Equal(LogEntry.LongestDetails, entry.Details.Length);
        Assert.EndsWith("x…", entry.Details, StringComparison.Ordinal);
        Assert.Equal(new string('y', 300), LogEntry.Create(DateTimeOffset.UnixEpoch, EntryLevel.Info, LogWords.Server, LogWords.Restarted, new string('y', 300)).Details);
    }

    [Fact]
    public void An_entry_keeps_its_moment_in_UTC_whatever_clock_it_came_from()
    {
        var entry = LogEntry.Create(new DateTimeOffset(2026, 12, 21, 15, 10, 0, TimeSpan.FromHours(4)), EntryLevel.Info, LogWords.Server, LogWords.Restarted);
        Assert.Equal(new DateTimeOffset(2026, 12, 21, 11, 10, 0, TimeSpan.Zero), entry.At);
        Assert.Equal(TimeSpan.Zero, entry.At.Offset);
    }
}
