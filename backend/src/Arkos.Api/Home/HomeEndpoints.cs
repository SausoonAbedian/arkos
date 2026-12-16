using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Home;

/// <param name="Target">A page, or a section of the homepage. One of <see cref="HomeEndpoints.Targets"/>.</param>
public sealed record HomeButton(bool Show, string Target);

/// <param name="ShowText">Whether the text under the headline shows.</param>
/// <param name="Primary">The filled button.</param>
/// <param name="Secondary">The plain one beside it.</param>
public sealed record HomeResponse(bool ShowText, HomeButton Primary, HomeButton Secondary)
{
    public static HomeResponse From(HomeSettings home)
    {
        ArgumentNullException.ThrowIfNull(home);
        return new(home.ShowText, new(home.ShowPrimary, home.PrimaryTarget), new(home.ShowSecondary, home.SecondaryTarget));
    }
}

public static class HomeEndpoints
{
    /// <summary>Names rather than addresses, so a button can never lead off the site. The website knows where each one is.</summary>
    public static readonly IReadOnlySet<string> Targets = new HashSet<string> { "about", "resume", "projects", "leetcode", "what", "explore" };

    public static void MapHome(this IEndpointRouteBuilder app) => app.MapGet("/api/home", GetAsync);

    public static void MapAdminHome(this IEndpointRouteBuilder admin)
    {
        admin.MapGet("/home", GetAsync);

        admin.MapPut("/home", async (HomeResponse request, ArkosDbContext db, CancellationToken ct) =>
        {
            if (request.Primary is not { Target: { } primary } || request.Secondary is not { Target: { } secondary }
                || !Targets.Contains(primary) || !Targets.Contains(secondary))
            {
                return Results.BadRequest();
            }

            var home = await db.HomeSettings.SingleOrDefaultAsync(ct);
            if (home is null)
            {
                home = new HomeSettings();
                db.Add(home);
            }

            home.ShowText = request.ShowText;
            (home.ShowPrimary, home.PrimaryTarget) = (request.Primary.Show, primary);
            (home.ShowSecondary, home.SecondaryTarget) = (request.Secondary.Show, secondary);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static async Task<HomeResponse> GetAsync(ArkosDbContext db, CancellationToken ct) =>
        HomeResponse.From(await db.HomeSettings.AsNoTracking().SingleOrDefaultAsync(ct) ?? new HomeSettings());
}
