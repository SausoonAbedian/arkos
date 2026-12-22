using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Security;
using Microsoft.AspNetCore.Identity;

namespace Arkos.Api.Admin;

public sealed record SignInRequest(string? Email, string? Password);

public sealed record CodeRequest(string? Code);

public sealed record SessionResponse(string Email);

public static class AdminEndpoints
{
    /// <summary>
    /// Every admin request must carry this header. Another website can make a browser send a plain request here,
    /// but it can't add a header without this site's permission, which is never given.
    /// </summary>
    public const string RequiredHeader = "X-Arkos-Admin";

    private const int LongestInput = 256;

    public static RouteGroupBuilder MapAdmin(this IEndpointRouteBuilder app, bool automaticSignIn)
    {
        var all = app.MapGroup("/api/admin").AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            http.Response.Headers.CacheControl = "no-store";
            return http.Request.Headers.ContainsKey(RequiredHeader)
                ? await next(context)
                : Results.StatusCode(StatusCodes.Status403Forbidden);
        });

        all.MapPost("/sign-in", SignInAsync).RequireRateLimiting(SecuritySetup.SignInLimit);
        all.MapPost("/sign-in/code", EnterCodeAsync).RequireRateLimiting(SecuritySetup.SignInLimit);
        if (automaticSignIn)
        {
            all.MapAutomaticSignIn();
        }

        var signedIn = all.MapGroup("").RequireAuthorization();
        signedIn.MapGet("/session", (HttpContext http) => new SessionResponse(http.User.Identity!.Name!));
        signedIn.MapPost("/sign-out", async (SignInManager<AdminUser> signIn, EventLog log) =>
        {
            await signIn.SignOutAsync();
            await log.WriteAsync(EntryLevel.Important, LogWords.SignIn, LogWords.SignedOut, "", CancellationToken.None);
            return Results.NoContent();
        });
        return signedIn;
    }

    /// <summary>
    /// Step one. Success only unlocks step two. Every failure gets the same answer, so nobody can learn whether
    /// an email address is right or the account is locked. The log gets the reason, and never what was typed or where
    /// it came from. Its lines don't stop when the browser hangs up, or a failed try could hide itself.
    /// </summary>
    private static async Task<IResult> SignInAsync(
        SignInRequest request, UserManager<AdminUser> users, SignInManager<AdminUser> signIn, EventLog log)
    {
        if (request is not { Email: { Length: > 0 and <= LongestInput } email, Password: { Length: > 0 and <= LongestInput } password })
        {
            return await RefusedAsync(log, "nothing usable was sent");
        }

        var user = await users.FindByEmailAsync(email);
        if (user is null || !user.TwoFactorEnabled)
        {
            // Takes as long as checking a real password would.
            users.PasswordHasher.HashPassword(new AdminUser(), password);
            return await RefusedAsync(log, user is null ? "wrong email address" : "the account isn't set up yet");
        }

        var wasLocked = await users.IsLockedOutAsync(user);
        var result = await signIn.PasswordSignInAsync(user, password, isPersistent: false, lockoutOnFailure: true);
        if (result.RequiresTwoFactor)
        {
            return Results.NoContent();
        }

        await log.SignInFailedAsync(LogWords.SignInFailed, wasLocked ? "the account is locked" : "wrong password", CancellationToken.None);
        await NoteLockAsync(log, users, result.IsLockedOut && !wasLocked);
        return Refused();
    }

    private static async Task<IResult> EnterCodeAsync(CodeRequest request, SignInManager<AdminUser> signIn, UsedCodes used, EventLog log)
    {
        var code = string.Concat((request.Code ?? "").Where(char.IsAsciiDigit));
        if (code.Length != 6)
        {
            return await RefusedAsync(log, "not a 6-digit code");
        }

        if (await signIn.GetTwoFactorAuthenticationUserAsync() is not { } user)
        {
            return await RefusedAsync(log, "a code without the password before it");
        }

        // No wrong try is counted: this code can never work again, so it is no way to guess.
        if (used.WasUsed(user.Id, code))
        {
            return await RefusedAsync(log, "a code that was used before");
        }

        var wasLocked = await signIn.UserManager.IsLockedOutAsync(user);
        var result = await signIn.TwoFactorAuthenticatorSignInAsync(code, isPersistent: false, rememberClient: false);
        if (result.Succeeded)
        {
            await log.WriteAsync(EntryLevel.Important, LogWords.SignIn, LogWords.SignedIn, "", CancellationToken.None);
            return Results.NoContent();
        }

        if (wasLocked)
        {
            return await RefusedAsync(log, "the account is locked");
        }

        await log.SignInFailedAsync(LogWords.WrongCode, "someone may know the password", CancellationToken.None);
        await NoteLockAsync(log, signIn.UserManager, result.IsLockedOut);
        return Refused();
    }

    private static async Task NoteLockAsync(EventLog log, UserManager<AdminUser> users, bool lockedNow)
    {
        if (lockedNow)
        {
            var rule = users.Options.Lockout;
            await log.WriteAsync(
                EntryLevel.Warning, LogWords.SignIn, LogWords.AccountLocked,
                $"{(int)rule.DefaultLockoutTimeSpan.TotalMinutes} minutes, after {rule.MaxFailedAccessAttempts} wrong tries", CancellationToken.None);
        }
    }

    private static async Task<IResult> RefusedAsync(EventLog log, string reason)
    {
        await log.SignInFailedAsync(LogWords.SignInFailed, reason, CancellationToken.None);
        return Refused();
    }

    private static IResult Refused() => Results.StatusCode(StatusCodes.Status401Unauthorized);
}
