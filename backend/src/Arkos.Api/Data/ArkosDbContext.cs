using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Data;

public sealed class ArkosDbContext(DbContextOptions<ArkosDbContext> options)
    : IdentityUserContext<AdminUser>(options), IDataProtectionKeyContext
{
    /// <summary>The keys that protect the sign-in cookies. Kept here so a deployment doesn't sign the admin out.</summary>
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();
}
