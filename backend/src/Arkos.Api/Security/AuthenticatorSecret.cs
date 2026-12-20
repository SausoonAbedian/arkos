using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Arkos.Api.Data;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Security;

/// <summary>
/// Encrypts the secret the authenticator app shares with the site before it is stored, with the same keys that protect
/// the sign-in cookies. A copy of the database alone can't make sign-in codes.
/// </summary>
public sealed partial class AuthenticatorSecret(IDataProtectionProvider provider)
{
    // Where the account store keeps the secret.
    private const string Store = "[AspNetUserStore]";
    private const string Name = "AuthenticatorKey";

    private readonly IDataProtector _protector = provider.CreateProtector("Authenticator secret");

    public string Protect(string secret) => _protector.Protect(secret);

    /// <summary>Null when it can't be read: stored by an older version and not converted yet, or the keys are gone.</summary>
    public string? Reveal(string stored)
    {
        try
        {
            return _protector.Unprotect(stored);
        }
        catch (CryptographicException)
        {
            return null;
        }
    }

    /// <summary>
    /// Versions before 1.1.0 stored the secret as the app shows it. This encrypts such a secret where it lies, so the
    /// same authenticator app keeps working. Run when the API starts; it finds nothing to do after the first time.
    /// </summary>
    public async Task ProtectStoredAsync(ArkosDbContext db, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(db);
        var stored = await db.UserTokens.Where(token => token.LoginProvider == Store && token.Name == Name).ToListAsync(ct);
        foreach (var token in stored.Where(token => token.Value is { } value && IsUnprotected(value)))
        {
            token.Value = Protect(token.Value!);
        }

        await db.SaveChangesAsync(ct);
    }

    /// <summary>Whether this is a secret as an authenticator app takes it. An encrypted one is longer and has other characters.</summary>
    public static bool IsUnprotected(string stored) => Unprotected().IsMatch(stored);

    [GeneratedRegex(@"^[A-Z2-7]{16,64}\z")]
    private static partial Regex Unprotected();
}

/// <summary>The account store, except that the authenticator's secret goes in encrypted and comes out readable.</summary>
public sealed class AdminUserStore(ArkosDbContext context, AuthenticatorSecret secret, IdentityErrorDescriber? describer = null)
    : UserOnlyStore<AdminUser, ArkosDbContext>(context, describer)
{
    public override Task SetAuthenticatorKeyAsync(AdminUser user, string key, CancellationToken cancellationToken) =>
        base.SetAuthenticatorKeyAsync(user, secret.Protect(key), cancellationToken);

    public override async Task<string?> GetAuthenticatorKeyAsync(AdminUser user, CancellationToken cancellationToken) =>
        await base.GetAuthenticatorKeyAsync(user, cancellationToken) is { } stored ? secret.Reveal(stored) : null;
}
