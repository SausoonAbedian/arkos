using Arkos.Api.Data;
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

    public static RouteGroupBuilder MapAdmin(this IEndpointRouteBuilder app)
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

        var signedIn = all.MapGroup("").RequireAuthorization();
        signedIn.MapGet("/session", (HttpContext http) => new SessionResponse(http.User.Identity!.Name!));
        signedIn.MapPost("/sign-out", async (SignInManager<AdminUser> signIn) =>
        {
            await signIn.SignOutAsync();
            return Results.NoContent();
        });
        return signedIn;
    }

    /// <summary>
    /// Step one. Success only unlocks step two. Every failure gets the same answer, so nobody can learn whether
    /// an email address is right or the account is locked.
    /// </summary>
    private static async Task<IResult> SignInAsync(
        SignInRequest request, UserManager<AdminUser> users, SignInManager<AdminUser> signIn)
    {
        if (request is not { Email: { Length: > 0 and <= LongestInput } email, Password: { Length: > 0 and <= LongestInput } password })
        {
            return Refused();
        }

        var user = await users.FindByEmailAsync(email);
        if (user is null || !user.TwoFactorEnabled)
        {
            // Takes as long as checking a real password would.
            users.PasswordHasher.HashPassword(new AdminUser(), password);
            return Refused();
        }

        var result = await signIn.PasswordSignInAsync(user, password, isPersistent: false, lockoutOnFailure: true);
        return result.RequiresTwoFactor ? Results.NoContent() : Refused();
    }

    private static async Task<IResult> EnterCodeAsync(CodeRequest request, SignInManager<AdminUser> signIn)
    {
        var code = string.Concat((request.Code ?? "").Where(char.IsAsciiDigit));
        if (code.Length != 6 || await signIn.GetTwoFactorAuthenticationUserAsync() is null)
        {
            return Refused();
        }

        var result = await signIn.TwoFactorAuthenticatorSignInAsync(code, isPersistent: false, rememberClient: false);
        return result.Succeeded ? Results.NoContent() : Refused();
    }

    private static IResult Refused() => Results.StatusCode(StatusCodes.Status401Unauthorized);
}
