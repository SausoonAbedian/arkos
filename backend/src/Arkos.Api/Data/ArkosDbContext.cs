using System.Text.Json;
using Arkos.Api.Content;
using Arkos.Api.Home;
using Arkos.Api.Languages;
using Arkos.Api.Photos;
using Arkos.Api.Trackers;
using Arkos.Api.Visits;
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

    public DbSet<HomeSettings> HomeSettings => Set<HomeSettings>();

    public DbSet<Photo> Photos => Set<Photo>();

    public DbSet<OfferedLanguage> OfferedLanguages => Set<OfferedLanguage>();

    public DbSet<ChangedText> ChangedTexts => Set<ChangedText>();

    public DbSet<LanguageRequest> LanguageRequests => Set<LanguageRequest>();

    public DbSet<VisitCount> VisitCounts => Set<VisitCount>();

    public DbSet<TrackerSettings> TrackerSettings => Set<TrackerSettings>();

    public DbSet<TrackerStatus> TrackerStatuses => Set<TrackerStatus>();

    public DbSet<Repository> Repositories => Set<Repository>();

    public DbSet<LeetCodeTotals> LeetCodeTotals => Set<LeetCodeTotals>();

    public DbSet<LeetCodeProblem> LeetCodeProblems => Set<LeetCodeProblem>();

    public DbSet<LeetCodeSubmission> LeetCodeSubmissions => Set<LeetCodeSubmission>();

    /// <summary>Removes everything one tracker has collected, for when it's about to follow someone else.</summary>
    public async Task ForgetTrackedAsync(TrackerKind kind, CancellationToken ct)
    {
        if (kind == TrackerKind.GitHub)
        {
            await Repositories.ExecuteDeleteAsync(ct);
        }
        else
        {
            await LeetCodeProblems.ExecuteDeleteAsync(ct);
            await LeetCodeTotals.ExecuteDeleteAsync(ct);
        }

        await TrackerStatuses.Where(status => status.Kind == kind).ExecuteDeleteAsync(ct);
    }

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
        builder.Entity<HomeSettings>(home =>
        {
            home.Property(h => h.Id).ValueGeneratedNever();
            home.Property(h => h.PrimaryTarget).HasMaxLength(20);
            home.Property(h => h.SecondaryTarget).HasMaxLength(20);
        });
        builder.Entity<OfferedLanguage>(language =>
        {
            language.HasKey(l => l.Code);
            language.Property(l => l.Code).HasMaxLength(3);
        });
        builder.Entity<ChangedText>(text =>
        {
            text.HasKey(t => new { t.Language, t.Key });
            text.Property(t => t.Language).HasMaxLength(3);
            text.Property(t => t.Key).HasMaxLength(100);
        });
        builder.Entity<LanguageRequest>(request =>
        {
            request.HasKey(r => new { r.Day, r.Language, r.Country, r.Chosen });
            request.Property(r => r.Language).HasMaxLength(3);
            request.Property(r => r.Country).HasMaxLength(2);
        });
        builder.Entity<VisitCount>(count =>
        {
            count.HasKey(c => new { c.Day, c.What, c.Country, c.Device });
            count.Property(c => c.What).HasMaxLength(40);
            count.Property(c => c.Country).HasMaxLength(2);
            count.Property(c => c.Device).HasConversion<string>().HasMaxLength(10);
        });
        builder.Entity<TrackerSettings>().Property(settings => settings.Id).ValueGeneratedNever();
        builder.Entity<LeetCodeTotals>().Property(totals => totals.Id).ValueGeneratedNever();
        builder.Entity<TrackerStatus>(status =>
        {
            status.HasKey(s => s.Kind);
            // Names rather than numbers, so adding one later can't change what the old rows mean.
            status.Property(s => s.Kind).HasConversion<string>().HasMaxLength(20);
            status.Property(s => s.Problem).HasConversion<string>().HasMaxLength(40);
        });
        builder.Entity<Repository>(repository =>
        {
            repository.Property(r => r.Id).ValueGeneratedNever();
            AsJson(repository.Property(r => r.Languages));
        });
        builder.Entity<LeetCodeProblem>(problem =>
        {
            problem.HasKey(p => p.Slug);
            problem.Property(p => p.Difficulty).HasConversion<string>().HasMaxLength(10);
            problem.HasMany(p => p.Submissions).WithOne().HasForeignKey(submission => submission.ProblemSlug);
        });
        builder.Entity<LeetCodeSubmission>().Property(submission => submission.Id).ValueGeneratedNever();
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
