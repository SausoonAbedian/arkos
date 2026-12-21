using Arkos.Api.Data;
using Arkos.Api.Logs;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using QRCoder;

namespace Arkos.Api.Admin;

/// <summary>
/// "admin create", "admin reset-password" and "admin reset-authenticator", run on the server's command line.
/// Passwords are typed at a prompt, never passed as arguments, so they don't end up in any history or log.
/// </summary>
public sealed class AdminCommands(UserManager<AdminUser> users, EventLog log, TextReader input, TextWriter output, Func<string> readSecret)
{
    private const int CodeAttempts = 5;

    public static async Task<int> RunAsync(IServiceProvider services, string[] command)
    {
        await DatabaseMigrator.MigrateAsync(services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);
        await using var scope = services.CreateAsyncScope();
        var commands = new AdminCommands(
            scope.ServiceProvider.GetRequiredService<UserManager<AdminUser>>(), scope.ServiceProvider.GetRequiredService<EventLog>(), Console.In, Console.Out, ReadSecretFromConsole);
        return await commands.RunAsync(command);
    }

    public async Task<int> RunAsync(string[] command)
    {
        ArgumentNullException.ThrowIfNull(command);
        var done = command switch
        {
            ["create"] => await CreateAsync(),
            ["reset-password"] => await ResetPasswordAsync(),
            ["reset-authenticator"] => await ResetAuthenticatorAsync(),
            _ => await SayAsync("Use: admin create | admin reset-password | admin reset-authenticator"),
        };
        return done ? 0 : 1;
    }

    private async Task<bool> CreateAsync()
    {
        if (await users.Users.SingleOrDefaultAsync() is { } existing)
        {
            if (existing.TwoFactorEnabled)
            {
                return await SayAsync("The admin account already exists. Use reset-password or reset-authenticator.");
            }

            // Left over from a setup that was never finished.
            await users.DeleteAsync(existing);
        }

        var email = await AskAsync("Email address: ");
        var user = new AdminUser { UserName = email, Email = email, EmailConfirmed = true };
        if (await AskNewPasswordAsync() is not { } password || !await SucceededAsync(users.CreateAsync(user, password)))
        {
            return false;
        }

        if (!await SetUpAuthenticatorAsync(user))
        {
            await users.DeleteAsync(user);
            return await SayAsync("No account was created.");
        }

        await users.SetTwoFactorEnabledAsync(user, true);
        await NoteAsync("account created");
        await output.WriteLineAsync("Done. Sign in at /admin.");
        return true;
    }

    private async Task<bool> ResetPasswordAsync()
    {
        if (await FindAdminAsync() is not { } user || await AskNewPasswordAsync() is not { } password)
        {
            return false;
        }

        var token = await users.GeneratePasswordResetTokenAsync(user);
        if (!await SucceededAsync(users.ResetPasswordAsync(user, token, password)))
        {
            return false;
        }

        await UnlockAsync(user);
        await NoteAsync("password reset");
        await output.WriteLineAsync("Password changed. Everyone who was signed in is signed out.");
        return true;
    }

    private async Task<bool> ResetAuthenticatorAsync()
    {
        if (await FindAdminAsync() is not { } user)
        {
            return false;
        }

        if (!await SetUpAuthenticatorAsync(user))
        {
            await NoteAsync("authenticator removed, the new one wasn't confirmed");
            return await SayAsync("The new authenticator wasn't confirmed, and the old one no longer works. Run this again.");
        }

        await UnlockAsync(user);
        await NoteAsync("authenticator reset");
        await output.WriteLineAsync("Authenticator changed. Everyone who was signed in is signed out.");
        return true;
    }

    private async Task<bool> SetUpAuthenticatorAsync(AdminUser user)
    {
        await users.ResetAuthenticatorKeyAsync(user);
        var key = (await users.GetAuthenticatorKeyAsync(user))!;
        var label = Uri.EscapeDataString($"Arkos:{user.Email}");
        using var qr = QRCodeGenerator.GenerateQrCode($"otpauth://totp/{label}?secret={key}&issuer=Arkos", QRCodeGenerator.ECCLevel.L);
        using var picture = new AsciiQRCode(qr);
        await output.WriteLineAsync("Scan this with your authenticator app:");
        await output.WriteLineAsync(picture.GetGraphicSmall());
        await output.WriteLineAsync($"Or type in this key: {string.Join(' ', key.Chunk(4).Select(part => new string(part)))}");

        for (var attempt = 0; attempt < CodeAttempts; attempt++)
        {
            var code = string.Concat((await AskAsync("The 6-digit code it shows: ")).Where(char.IsAsciiDigit));
            if (await users.VerifyTwoFactorTokenAsync(user, TokenOptions.DefaultAuthenticatorProvider, code))
            {
                return true;
            }

            await output.WriteLineAsync("That code isn't right. Check that the phone's clock is set automatically.");
        }

        return false;
    }

    private async Task<string?> AskNewPasswordAsync()
    {
        await output.WriteAsync($"New password, at least {users.Options.Password.RequiredLength} characters: ");
        var password = readSecret();
        await output.WriteAsync("The same password again: ");
        if (readSecret() == password)
        {
            return password;
        }

        await output.WriteLineAsync("The passwords don't match.");
        return null;
    }

    private async Task<AdminUser?> FindAdminAsync()
    {
        var user = await users.Users.SingleOrDefaultAsync();
        if (user is null)
        {
            await output.WriteLineAsync("There is no admin account yet. Use: admin create");
        }

        return user;
    }

    private async Task UnlockAsync(AdminUser user)
    {
        await users.SetLockoutEndDateAsync(user, null);
        await users.ResetAccessFailedCountAsync(user);
    }

    private Task NoteAsync(string what) => log.WriteAsync(EntryLevel.Important, LogWords.SignIn, LogWords.AccountCommand, what, CancellationToken.None);

    private async Task<string> AskAsync(string question)
    {
        await output.WriteAsync(question);
        return (await input.ReadLineAsync() ?? throw new EndOfStreamException("The input ended before setup was finished.")).Trim();
    }

    private async Task<bool> SucceededAsync(Task<IdentityResult> action)
    {
        var result = await action;
        foreach (var error in result.Errors)
        {
            await output.WriteLineAsync(error.Description);
        }

        return result.Succeeded;
    }

    private async Task<bool> SayAsync(string message)
    {
        await output.WriteLineAsync(message);
        return false;
    }

    private static string ReadSecretFromConsole()
    {
        if (Console.IsInputRedirected)
        {
            return Console.ReadLine() ?? "";
        }

        var typed = new Stack<char>();
        while (Console.ReadKey(intercept: true) is { Key: not ConsoleKey.Enter } key)
        {
            if (key.Key == ConsoleKey.Backspace)
            {
                typed.TryPop(out _);
            }
            else if (!char.IsControl(key.KeyChar))
            {
                typed.Push(key.KeyChar);
            }
        }

        Console.WriteLine();
        return string.Concat(typed.Reverse());
    }
}
