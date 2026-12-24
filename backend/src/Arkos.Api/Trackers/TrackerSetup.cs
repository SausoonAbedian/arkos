using System.Net;

namespace Arkos.Api.Trackers;

public static class TrackerSetup
{
    public static void AddTrackers(this IServiceCollection services, IConfiguration config)
    {
        Client<GitHubClient>(services, config["Trackers:GitHubAddress"] ?? "https://api.github.com/");
        Client<LeetCodeClient>(services, config["Trackers:LeetCodeAddress"] ?? "https://leetcode.com/");
        services.AddSingleton(provider => TrackerOptions.From(provider.GetRequiredService<IConfiguration>()));
        services.AddSingleton<SessionProtector>();
        services.AddScoped<ITracker, GitHubTracker>();
        services.AddScoped<ITracker, LeetCodeTracker>();
        services.AddSingleton<TrackerScheduler>();
        services.AddHostedService(provider => provider.GetRequiredService<TrackerScheduler>());
    }

    private static void Client<T>(IServiceCollection services, string address)
        where T : class =>
        services.AddHttpClient<T>(client =>
            {
                client.BaseAddress = new Uri(address);
                client.Timeout = TimeSpan.FromSeconds(20);
                // GitHub requires a name. It says nothing about whose site this is.
                client.DefaultRequestHeaders.UserAgent.ParseAdd("profile-tracker/1.0");
                client.DefaultRequestHeaders.Accept.ParseAdd("application/json");
            })
            // Never follow a redirect with the session, and never keep cookies of its own.
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AllowAutoRedirect = false, UseCookies = false, AutomaticDecompression = DecompressionMethods.All,
                PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            })
            // The session travels in a header: keep headers out of the log, whatever the log level.
            .RedactLoggedHeaders(_ => true);
}
