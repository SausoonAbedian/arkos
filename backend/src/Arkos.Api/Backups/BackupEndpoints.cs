using System.Globalization;
using Arkos.Api.Content;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Security;
using Microsoft.AspNetCore.Identity;

namespace Arkos.Api.Backups;

/// <param name="Set">Whether a backup key exists. Without one no backup can be made.</param>
/// <param name="Since">When the current key was set.</param>
public sealed record BackupKeyState(bool Set, DateTimeOffset? Since);

/// <param name="Key">About the backup key. Its locking half itself is of no use to the page.</param>
/// <param name="Backups">The good backups, newest first.</param>
/// <param name="Failed">Backups that failed, newest first.</param>
/// <param name="Working">"backup" or "restore" while one is going on.</param>
/// <param name="LastRestore">How the last restore since the server started went.</param>
/// <param name="KeptDays">How long a backup is kept.</param>
/// <param name="PieceBytes">How large one piece of an upload may be.</param>
/// <param name="MostBytes">How large an unlocked backup may be.</param>
public sealed record BackupsResponse(
    BackupKeyState Key, IReadOnlyList<StoredBackup> Backups, IReadOnlyList<FailedBackup> Failed, string? Working, RestoreOutcome? LastRestore,
    int KeptDays, int PieceBytes, long MostBytes);

public sealed record NewKeyRequest(string? Recipient, string? Code);

public sealed record UploadResponse(string Id);

/// <param name="Code">From the authenticator app, asked again for this.</param>
/// <param name="FromList">True when the backup was picked from the list, false when it was a file from the computer. For the log only.</param>
public sealed record ReplaceRequest(string? Code, bool FromList);

public static class BackupEndpoints
{
    public static void AddBackups(this IServiceCollection services)
    {
        services.AddSingleton<BackupStore>();
        services.AddSingleton<BackupRestorer>();
        services.AddSingleton<RestoreUploads>();
        services.AddSingleton<BackupService>();
        services.AddHostedService(provider => provider.GetRequiredService<BackupService>());
    }

    public static void MapAdminBackups(this IEndpointRouteBuilder admin)
    {
        var backups = admin.MapGroup("/backups");

        backups.MapGet("", async (BackupStore store, BackupService service, RestoreUploads uploads, CancellationToken ct) =>
        {
            var key = await store.KeyAsync(ct);
            return new BackupsResponse(
                new BackupKeyState(key is not null, key?.Since), await store.ListAsync(ct), await store.FailedAsync(ct), service.Working, service.LastRestore,
                (int)BackupStore.KeptFor.TotalDays, RestoreUploads.PieceBytes, uploads.MostBytes);
        });

        // The browser makes the key and sends only the half that locks. Every key asks for the authenticator code again, the
        // first one too: otherwise a stolen session could decide who opens the backups of a site that has no key yet.
        backups.MapPost("/key", async (NewKeyRequest request, BackupStore store, EventLog log, HttpContext http, UserManager<AdminUser> users, UsedCodes used, TimeProvider clock, CancellationToken ct) =>
        {
            if (BackupLock.Parse(request.Recipient) is not { } key)
            {
                return Results.BadRequest();
            }

            var first = await store.KeyAsync(ct) is null;
            if (await CodeProblemAsync(request.Code, first ? "first key" : "key change", http, users, used, log) is { } wrong)
            {
                return wrong;
            }

            await store.SetKeyAsync(new BackupKey(key.Recipient, clock.GetUtcNow()), ct);
            await log.WriteAsync(EntryLevel.Important, LogWords.Backups, LogWords.BackupKeyChanged, first ? "first key" : "replaced; older backups need the old key", CancellationToken.None);
            return Results.NoContent();
        }).RequireRateLimiting(SecuritySetup.SignInLimit);

        backups.MapPost("/now", async (BackupStore store, BackupService service, CancellationToken ct) =>
            await store.KeyAsync(ct) is not null && service.StartBackup() ? Results.Accepted() : Results.Conflict());

        // The locked file, which is of no use without the key. So it asks for no code.
        backups.MapGet("/files/{name}", async (string name, BackupStore store, EventLog log, HttpContext http, CancellationToken ct) =>
        {
            if (await store.OpenAsync(name, ct) is not { } file)
            {
                return Results.NotFound();
            }

            var made = DateTime.ParseExact(name.AsSpan(13, 15), "yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
            await log.WriteAsync(EntryLevel.Important, LogWords.Backups, LogWords.BackupDownloaded, $"backup of {made:yyyy-MM-dd HH:mm} UTC", CancellationToken.None);
            http.Response.ContentLength = file.Size;
            return Results.Stream(file.Content, "application/octet-stream", name);
        });

        // A restore: the browser unlocks the backup with the key, which never leaves it, and sends the content in pieces.
        backups.MapPost("/restore", (RestoreUploads uploads, BackupService service) =>
            service.Working is null ? Results.Ok(new UploadResponse(uploads.Start())) : Results.Conflict());

        backups.MapPut("/restore/{id}/{piece:int}", async (string id, int piece, HttpRequest request, RestoreUploads uploads, CancellationToken ct) =>
            await uploads.AddAsync(id, piece, request.Body, ct) ? Results.NoContent() : Results.Conflict());

        backups.MapPost("/restore/{id}/check", async (string id, RestoreUploads uploads, BackupRestorer restorer, CancellationToken ct) =>
        {
            if (uploads.PathOf(id) is not { } path)
            {
                return Results.NotFound();
            }

            try
            {
                return Results.Ok(await restorer.CheckAsync(path, ct));
            }
            catch (BackupRefusedException refused)
            {
                uploads.Remove(path);
                return Problem("file", Sentence(refused.Message));
            }
        });

        backups.MapPost("/restore/{id}/replace", async (
            string id, ReplaceRequest request, RestoreUploads uploads, BackupStore store, BackupService service, EventLog log, HttpContext http, UserManager<AdminUser> users, UsedCodes used, CancellationToken ct) =>
        {
            if (uploads.PathOf(id) is not { } path)
            {
                return Results.NotFound();
            }

            if (await CodeProblemAsync(request.Code, "restore", http, users, used, log) is { } wrong)
            {
                return wrong;
            }

            if (await store.KeyAsync(ct) is null)
            {
                return Problem("file", "Create a backup key first: the site as it is now is backed up before anything is replaced.");
            }

            return service.StartRestore(path, request.FromList ? "from the list" : "uploaded file") ? Results.Accepted() : Results.Conflict();
        }).RequireRateLimiting(SecuritySetup.SignInLimit);
    }

    /// <summary>
    /// Checks the code the authenticator app shows now; null when it is right. Wrong ones count like wrong tries at the
    /// sign-in: after a few the account locks for a while, and no code is taken until then, so being signed in is no way
    /// to guess the code. Each wrong one is logged, at most ten times an hour. A code that was taken once, here or at the
    /// sign-in, is not taken again: whoever saw it being typed can't use it.
    /// </summary>
    private static async Task<IResult?> CodeProblemAsync(string? code, string what, HttpContext http, UserManager<AdminUser> users, UsedCodes used, EventLog log)
    {
        var rule = users.Options.Lockout;
        var minutes = (int)rule.DefaultLockoutTimeSpan.TotalMinutes;
        if (await users.GetUserAsync(http.User) is not { } user)
        {
            return Results.Unauthorized();
        }

        if (await users.IsLockedOutAsync(user))
        {
            await log.WrongBackupCodeAsync($"{what}, the account is locked", CancellationToken.None);
            return Problem("code", $"Too many wrong codes. No code is taken for {minutes} minutes.");
        }

        var digits = string.Concat((code ?? "").Where(char.IsAsciiDigit));
        if (used.WasUsed(user.Id, digits))
        {
            // No wrong try is counted: this code can never work again, so it is no way to guess.
            await log.WrongBackupCodeAsync($"{what}, a code that was used before", CancellationToken.None);
            return Problem("code", "That code was used already. Wait for the next one your authenticator app shows.");
        }

        if (digits.Length == 6 && await users.VerifyTwoFactorTokenAsync(user, users.Options.Tokens.AuthenticatorTokenProvider, digits))
        {
            await users.ResetAccessFailedCountAsync(user);
            return null;
        }

        await users.AccessFailedAsync(user);
        await log.WrongBackupCodeAsync(what, CancellationToken.None);
        if (await users.IsLockedOutAsync(user))
        {
            await log.WriteAsync(EntryLevel.Warning, LogWords.SignIn, LogWords.AccountLocked, $"{minutes} minutes, after {rule.MaxFailedAccessAttempts} wrong tries", CancellationToken.None);
            return Problem("code", $"Too many wrong codes. No code is taken for {minutes} minutes.");
        }

        return Problem("code", "That code isn't right. Type the one your authenticator app shows now.");
    }

    private static IResult Problem(string field, string message) => Results.UnprocessableEntity(new ProblemsResponse([new ContentProblem(null, field, message)]));

    private static string Sentence(string reason) => $"{char.ToUpperInvariant(reason[0])}{reason[1..]}.";
}
