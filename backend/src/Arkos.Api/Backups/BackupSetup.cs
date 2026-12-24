using Azure.Core;
using Azure.Identity;

namespace Arkos.Api.Backups;

public static class BackupSetup
{
    public static void AddBackups(this IServiceCollection services)
    {
        services.AddSingleton<TokenCredential>(_ => new DefaultAzureCredential());
        services.AddSingleton<BackupStore>();
        services.AddSingleton<BackupRestorer>();
        services.AddSingleton<BackupService>();
        services.AddHostedService(provider => provider.GetRequiredService<BackupService>());
    }
}
