using System.Collections.Concurrent;
using Arkos.Api.Data;
using Microsoft.AspNetCore.Identity;

namespace Arkos.Api.Security;

/// <summary>
/// Remembers the authenticator codes that were taken, so that each one works once. A code stays valid for a minute or
/// two, and without this, someone who saw it being typed could use it again in that time. Kept in memory: there is one
/// copy of the API, and after a restart the few codes of the last minutes are the only ones that could be used twice.
/// </summary>
public sealed class UsedCodes(TimeProvider clock)
{
    /// <summary>Longer than any code stays valid.</summary>
    private static readonly TimeSpan Kept = TimeSpan.FromMinutes(5);

    private readonly ConcurrentDictionary<(string User, string Code), DateTimeOffset> _used = new();

    public bool WasUsed(string user, string code) => _used.TryGetValue((user, code), out var at) && clock.GetUtcNow() - at < Kept;

    /// <summary>Notes that a right code was taken. False when it was taken before, also by a request at the same moment.</summary>
    public bool TryUse(string user, string code)
    {
        var now = clock.GetUtcNow();
        foreach (var old in _used.Where(entry => now - entry.Value >= Kept))
        {
            _used.TryRemove(old);
        }

        return _used.TryAdd((user, code), now);
    }

    /// <summary>As if the app showed its next code already. Tests use it instead of waiting half a minute.</summary>
    public void Forget() => _used.Clear();
}

/// <summary>Checks a code from the authenticator app as usual, and takes a right one only once.</summary>
public sealed class OnceOnlyAuthenticator(UsedCodes used) : AuthenticatorTokenProvider<AdminUser>
{
    public override async Task<bool> ValidateAsync(string purpose, string token, UserManager<AdminUser> manager, AdminUser user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return !used.WasUsed(user.Id, token) && await base.ValidateAsync(purpose, token, manager, user) && used.TryUse(user.Id, token);
    }
}
