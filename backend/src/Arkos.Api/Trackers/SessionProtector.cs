using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;

namespace Arkos.Api.Trackers;

/// <summary>Encrypts the LeetCode session before it is stored, with the same keys that protect the sign-in cookies.</summary>
public sealed partial class SessionProtector(IDataProtectionProvider provider)
{
    private const int MaxLength = 4000;
    private readonly IDataProtector _protector = provider.CreateProtector("LeetCode session");

    public string Protect(string session) => _protector.Protect(session);

    /// <summary>Null when there is none, or when it can't be read any more because the keys are gone.</summary>
    public string? Reveal(TrackerSettings settings)
    {
        ArgumentNullException.ThrowIfNull(settings);
        try
        {
            return settings.ProtectedLeetCodeSession is { } secret ? _protector.Unprotect(secret) : null;
        }
        catch (CryptographicException)
        {
            return null;
        }
    }

    /// <summary>Accepts the value alone or a whole "LEETCODE_SESSION=...;" line, and nothing that could smuggle in more than a value.</summary>
    public static string? Clean(string? pasted)
    {
        var text = (pasted ?? "").Trim();
        var named = Named().Match(text);
        var value = named.Success ? named.Groups[1].Value : text;
        return value.Length is > 20 and <= MaxLength && Plain().IsMatch(value) ? value : null;
    }

    [GeneratedRegex(@"LEETCODE_SESSION\s*[=:]\s*""?([^;""\s]+)")]
    private static partial Regex Named();

    [GeneratedRegex(@"^[A-Za-z0-9._~+/=-]+\z")]
    private static partial Regex Plain();
}
