namespace Arkos.Api.Status;

public static class AppVersion
{
    private const int ShortCommitLength = 7;

    /// <summary>Shortens a full commit hash; leaves release versions such as "1.2.0" alone.</summary>
    public static string Format(string? version)
    {
        if (string.IsNullOrWhiteSpace(version))
        {
            return "local";
        }

        var trimmed = version.Trim();
        var isCommitHash = trimmed.Length == 40 && trimmed.All(char.IsAsciiHexDigit);
        return isCommitHash ? trimmed[..ShortCommitLength] : trimmed;
    }
}
