using Arkos.Api.Status;

namespace Arkos.UnitTests;

public class AppVersionTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    public void Missing_version_is_reported_as_local(string? version) =>
        Assert.Equal("local", AppVersion.Format(version));

    [Fact]
    public void Commit_hash_is_shortened() =>
        Assert.Equal("3d3c42e", AppVersion.Format("3d3c42e5aac5ba805825da76410c181273ba90b1"));

    [Fact]
    public void Release_version_is_kept() =>
        Assert.Equal("1.2.0", AppVersion.Format(" 1.2.0 "));
}
