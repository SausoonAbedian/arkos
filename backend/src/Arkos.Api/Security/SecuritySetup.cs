using System.Globalization;
using System.Threading.RateLimiting;
using Arkos.Api.Data;
using Azure.Identity;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Arkos.Api.Security;

public static class SecuritySetup
{
    /// <summary>The limit for resume downloads from one address.</summary>
    public const string DownloadLimit = "download";

    /// <summary>The limit for counted page views from one address.</summary>
    public const string VisitLimit = "visit";

    /// <summary>From one address. Wrong codes also lock the account; see below.</summary>
    private const int SignInAttemptsPerMinute = 10;
    private const int DownloadsPerMinute = 30;
    private const int VisitsPerMinute = 60;

    /// <summary>For everyone together, so faking addresses doesn't get around the limit per address.</summary>
    private const int AllSignInAttemptsPerMinute = 40;

    public static void AddArkosSecurity(this IServiceCollection services, IConfiguration config)
    {
        var keys = services.AddDataProtection().SetApplicationName("arkos").PersistKeysToDbContext<ArkosDbContext>();
        // In production the keys kept in the database are locked with a key that never leaves Azure Key Vault, so a
        // copy of the database alone can't forge a sign-in or read the LeetCode session. The site's own identity in
        // Azure opens it. Without this setting, as on a development machine, the keys are stored as they are.
        if (config["DataProtection:KeyVaultKey"] is { Length: > 0 } key)
        {
            keys.ProtectKeysWithAzureKeyVault(new Uri(key), new DefaultAzureCredential());
        }

        services.AddIdentityCore<AdminUser>(options =>
            {
                // Length beats forced symbols.
                options.Password.RequiredLength = 14;
                options.Password.RequireDigit = false;
                options.Password.RequireLowercase = false;
                options.Password.RequireUppercase = false;
                options.Password.RequireNonAlphanumeric = false;
                options.Password.RequiredUniqueChars = 6;
                options.User.RequireUniqueEmail = true;
                options.Lockout.MaxFailedAccessAttempts = 5;
                options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
            })
            .AddEntityFrameworkStores<ArkosDbContext>()
            .AddSignInManager()
            .AddDefaultTokenProviders()
            // In place of the usual check of an authenticator code: the same check, but each code works once.
            .AddTokenProvider<OnceOnlyAuthenticator>(TokenOptions.DefaultAuthenticatorProvider);
        services.AddSingleton<UsedCodes>();
        services.AddSingleton<AuthenticatorSecret>();
        services.Replace(ServiceDescriptor.Scoped<IUserStore<AdminUser>, AdminUserStore>());

        // Resetting the password or authenticator changes the stamp, which ends every session within a minute.
        services.Configure<SecurityStampValidatorOptions>(options => options.ValidationInterval = TimeSpan.FromMinutes(1));

        services.AddAuthentication(IdentityConstants.ApplicationScheme).AddIdentityCookies(cookies =>
        {
            cookies.ApplicationCookie!.Configure(options => Harden(options, "__Host-arkos-admin", TimeSpan.FromHours(8)));
            cookies.TwoFactorUserIdCookie!.Configure(options => Harden(options, "__Host-arkos-code", TimeSpan.FromMinutes(5)));
        });
        services.AddAuthorization();

        services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders = ForwardedHeaders.XForwardedFor;
            // One proxy in front of the API adds the visitor's address, in Azure too. Anything further left was sent by the
            // visitor, who can write what they like there.
            options.ForwardLimit = 1;
            // The API isn't reachable from outside, so whatever calls it is our own website.
            options.KnownIPNetworks.Clear();
            options.KnownProxies.Clear();
        });

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.OnRejected = (context, _) =>
            {
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait))
                {
                    context.HttpContext.Response.Headers.RetryAfter =
                        ((int)Math.Ceiling(wait.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                }

                return ValueTask.CompletedTask;
            };
            // In this order: what one address has too many of must not use up what everyone shares, or it could keep the owner out.
            options.GlobalLimiter = PartitionedRateLimiter.CreateChained(
                ForSignIn(context => PerAddress(context, SignInAttemptsPerMinute)),
                ForSignIn(_ => RateLimitPartition.GetFixedWindowLimiter("everyone", _ => PerMinute(AllSignInAttemptsPerMinute))));
            options.AddPolicy(DownloadLimit, context => PerAddress(context, DownloadsPerMinute));
            options.AddPolicy(VisitLimit, context => PerAddress(context, config.GetValue("Limits:VisitsPerMinute", VisitsPerMinute)));
        });
    }

    public static RateLimitPartition<string> PerAddress(HttpContext context, int perMinute) =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => PerMinute(perMinute));

    /// <summary>A limit for signing in alone. Everything else shares the name "", so no limit may have it.</summary>
    private static PartitionedRateLimiter<HttpContext> ForSignIn(Func<HttpContext, RateLimitPartition<string>> limit) =>
        PartitionedRateLimiter.Create<HttpContext, string>(context =>
            context.Request.Path.StartsWithSegments("/api/admin/sign-in", StringComparison.OrdinalIgnoreCase) ? limit(context) : RateLimitPartition.GetNoLimiter(""));

    private static FixedWindowRateLimiterOptions PerMinute(int permits) =>
        new() { PermitLimit = permits, Window = TimeSpan.FromMinutes(1) };

    private static void Harden(CookieAuthenticationOptions options, string name, TimeSpan lifetime)
    {
        options.Cookie.Name = name;
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        // Always, because the API itself only ever sees plain http from the website in front of it.
        options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
        options.ExpireTimeSpan = lifetime;
        // This is an API: answer with a status, not a redirect to a sign-in page.
        options.Events.OnRedirectToLogin = context => Answer(context, StatusCodes.Status401Unauthorized);
        options.Events.OnRedirectToAccessDenied = context => Answer(context, StatusCodes.Status403Forbidden);
    }

    private static Task Answer(RedirectContext<CookieAuthenticationOptions> context, int status)
    {
        context.Response.StatusCode = status;
        return Task.CompletedTask;
    }
}
