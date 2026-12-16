using System.Text.Json;
using Arkos.Api.Content;
using Arkos.Api.Photos;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Arkos.Api.Data;

public sealed class ArkosDbContext(DbContextOptions<ArkosDbContext> options)
    : IdentityUserContext<AdminUser>(options), IDataProtectionKeyContext
{
    /// <summary>The keys that protect the sign-in cookies. Kept here so a deployment doesn't sign the admin out.</summary>
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

    public DbSet<ContentPage> ContentPages => Set<ContentPage>();

    public DbSet<ContactDetails> ContactDetails => Set<ContactDetails>();

    public DbSet<Photo> Photos => Set<Photo>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        base.OnModelCreating(builder);
        builder.Entity<ContentPage>(page =>
        {
            page.HasKey(p => p.Key);
            page.Property(p => p.Key).HasMaxLength(20);
            page.Property(p => p.DraftVersion).IsConcurrencyToken();
            AsJson(page.Property(p => p.Draft));
            AsJson(page.Property(p => p.Published));
        });
        builder.Entity<ContactDetails>().Property(contact => contact.Id).ValueGeneratedNever();
    }

    /// <summary>A page is always read and saved whole, so its blocks are one document rather than many rows.</summary>
    private static void AsJson<T>(PropertyBuilder<T> property)
    {
        var json = JsonSerializerOptions.Web;
        property.HasColumnType("jsonb").HasConversion(
            value => JsonSerializer.Serialize(value, json),
            text => JsonSerializer.Deserialize<T>(text, json)!,
            new ValueComparer<T>(
                (a, b) => JsonSerializer.Serialize(a, json) == JsonSerializer.Serialize(b, json),
                value => JsonSerializer.Serialize(value, json).GetHashCode(StringComparison.Ordinal),
                value => value));
    }
}
