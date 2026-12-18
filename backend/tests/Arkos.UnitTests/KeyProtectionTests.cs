using Arkos.Api.Security;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Arkos.UnitTests;

public class KeyProtectionTests
{
    [Fact]
    public void Keys_are_stored_as_they_are_on_a_development_machine()
    {
        Assert.Null(KeyManagement([]).XmlEncryptor);
    }

    [Fact]
    public void Keys_are_locked_with_the_Key_Vault_key_when_one_is_set()
    {
        var options = KeyManagement(new() { ["DataProtection:KeyVaultKey"] = "https://example.vault.azure.net/keys/site-keys" });

        // Nothing is asked of Azure until a key is written or read.
        Assert.Contains("KeyVault", options.XmlEncryptor?.GetType().Name, StringComparison.Ordinal);
    }

    private static KeyManagementOptions KeyManagement(Dictionary<string, string?> settings)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddArkosSecurity(config);
        using var provider = services.BuildServiceProvider();
        return provider.GetRequiredService<IOptions<KeyManagementOptions>>().Value;
    }
}
