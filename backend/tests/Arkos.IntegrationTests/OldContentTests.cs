using Arkos.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Arkos.IntegrationTests;

public sealed class OldContentTests(DatabaseServer server)
{
    /// <summary>The last database update of version 1.1.1.</summary>
    private const string Version111 = "20261221054811_LogEntries";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task What_was_written_in_Admin_stays_in_the_database_so_that_1_1_1_can_be_put_back()
    {
        await using var db = new ArkosDbContext(new DbContextOptionsBuilder<ArkosDbContext>().UseNpgsql(server.NewDatabase()).Options);
        await db.GetService<IMigrator>().MigrateAsync(Version111, Ct);
        await db.Database.ExecuteSqlRawAsync(
            """
            INSERT INTO "ContentPages" ("Key", "Draft", "DraftVersion", "PublishedVersion") VALUES ('about', '{{}}', 24, 24);
            INSERT INTO "ContactDetails" ("Id", "Email") VALUES (1, 'ani@example.test');
            INSERT INTO "ChangedTexts" ("Key", "Text") VALUES ('hero.title', 'Hello');
            INSERT INTO "Photos" ("Id", "Width", "Height", "AddedAt") VALUES (gen_random_uuid(), 1024, 1024, now());
            """,
            Ct);

        await db.Database.MigrateAsync(Ct);
        Assert.Equal(4, await RowsAsync(db));

        // Going back a step changes nothing there either.
        await db.GetService<IMigrator>().MigrateAsync(Version111, Ct);
        Assert.Equal(4, await RowsAsync(db));
    }

    private static Task<int> RowsAsync(ArkosDbContext db) => db.Database.SqlQuery<int>(
        $"""
        SELECT ((SELECT count(*) FROM "ContentPages") + (SELECT count(*) FROM "ContactDetails") + (SELECT count(*) FROM "ChangedTexts") + (SELECT count(*) FROM "Photos"))::int AS "Value"
        """).SingleAsync(Ct);
}
