using Arkos.Api.Data;
using Arkos.Api.Logs;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Admin;

/// <summary>
/// Opens Admin without a password or a code, for staging and previews on the owner's own computer. The address exists only
/// where the setting is on, and the live site never sets it: see <see cref="IsOn"/>.
/// </summary>
public static class AutomaticSignIn
{
    public const string Setting = "Admin:AutomaticSignIn";

    /// <summary>
    /// The address the browser asked for. The website writes it over whatever the browser sent under this name (proxy.ts).
    /// </summary>
    public const string HostHeader = "X-Arkos-Host";

    /// <summary>
    /// The live site is known by its key in Azure. With both, the API doesn't start: Azure then keeps the version before it
    /// running, and Admin is never open to everyone.
    /// </summary>
    public static bool IsOn(IConfiguration config)
    {
        var isOn = config.GetValue(Setting, false);
        if (isOn && config["DataProtection:KeyVaultKey"] is { Length: > 0 })
        {
            throw new InvalidOperationException($"'{Setting}' opens Admin to everyone, so it must never be set on the live site.");
        }

        return isOn;
    }

    public static void MapAutomaticSignIn(this IEndpointRouteBuilder admin) =>
        admin.MapPost("/automatic-sign-in", async (HttpContext http, SignInManager<AdminUser> signIn, EventLog log, CancellationToken ct) =>
        {
            // Another website can point its own name at this computer, and its pages may then call this one. They can't
            // change the address they were opened at.
            if (!IsThisComputer(http.Request.Headers[HostHeader]))
            {
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            }

            if (await signIn.UserManager.Users.SingleOrDefaultAsync(ct) is not { TwoFactorEnabled: true } user)
            {
                return Results.NotFound();
            }

            await signIn.SignInAsync(user, isPersistent: false);
            await log.WriteAsync(EntryLevel.Important, LogWords.SignIn, LogWords.SignedIn, "automatically, on this computer", CancellationToken.None);
            return Results.Ok(new SessionResponse(user.UserName!));
        });

    private static bool IsThisComputer(string? address)
    {
        var name = new HostString(address ?? "").Host;
        return name.Equals("localhost", StringComparison.OrdinalIgnoreCase) || name.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase);
    }
}
