using System.Buffers.Binary;
using System.Globalization;
using System.IO.Compression;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Arkos.Api.Backups;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Trackers;
using Arkos.Api.Visits;
using Azure;
using Azure.Storage.Blobs.Models;
using Azure.Storage.Blobs.Specialized;
using Azure.Storage.Sas;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Arkos.IntegrationTests;

/// <summary>
/// Backups: one is made each day and restored, also one of an older version; and what must not happen doesn't: nothing is
/// replaced by a file that isn't a sound backup, or halfway, and nothing that could open anything is in one.
/// </summary>
public sealed class BackupTests(DatabaseServer server)
{
    private const string Version1 = "20261217092013_RemoveHomeSettings";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task The_daily_backup_is_restored_and_the_site_is_as_it_was()
    {
        await using var fixture = await StartAsync();
        await SeedAsync(fixture, Count("2026-12-20", 9, "/", 5), Count("2026-12-20", 10, "/", 5), Count("2026-12-20", 11, "/", 5));
        await fixture.WithDatabaseAsync(async db =>
        {
            db.Add(Problem("two-sum", new LeetCodeSubmission { Id = 1, ProblemSlug = "two-sum", At = DateTimeOffset.UnixEpoch, Result = "Accepted, \"at last\"\nafter a break" }));
            (await db.TrackerSettings.SingleAsync(Ct)).ProtectedLeetCodeSession = "a session that opens a whole account";
            return await db.SaveChangesAsync(Ct);
        });
        await LookAsync(fixture);
        var name = Assert.Single(await NamesAsync(fixture));
        Assert.Matches(@"^arkos-\d{4}-\d\d-\d\d-\d{6}\.zip$", name);

        // It opens like any zip, because it isn't locked. So nothing in it may sign anyone in or open an account.
        var zip = await DownloadAsync(fixture, name);
        var files = Files(zip);
        // All of them by name, so that a new table gets into the unlocked file only on purpose.
        Assert.Equal(
            [
                "backup.json", "tables/ChangedTexts.csv", "tables/ContactDetails.csv", "tables/ContentPages.csv", "tables/LeetCodeProblems.csv", "tables/LeetCodeSubmissions.csv",
                "tables/LeetCodeTotals.csv", "tables/LogEntries.csv", "tables/Photos.csv", "tables/Repositories.csv", "tables/TrackerStatuses.csv", "tables/VisitCounts.csv",
            ],
            files.Keys.Order(StringComparer.Ordinal));
        Assert.DoesNotContain(files.Keys, file => file.Contains("AspNet", StringComparison.Ordinal) || file.Contains("DataProtection", StringComparison.Ordinal) || file.Contains("TrackerSettings", StringComparison.Ordinal));
        Assert.DoesNotContain(files.Values, content => new[] { ApiFixture.Email, fixture.AuthenticatorKey, "a session that opens" }.Any(secret => content.Contains(secret, StringComparison.Ordinal)));

        // The site changes: other problems, more visits, and one line of the log is lost.
        await fixture.WithDatabaseAsync(async db =>
        {
            await db.LeetCodeProblems.ExecuteDeleteAsync(Ct);
            db.Add(Problem("lru-cache"));
            await db.SaveChangesAsync(Ct);
            await db.VisitCounts.Where(count => count.Hour == 9).ExecuteUpdateAsync(set => set.SetProperty(count => count.Count, 8), Ct);
            await db.VisitCounts.Where(count => count.Hour == 10).ExecuteUpdateAsync(set => set.SetProperty(count => count.Count, 1), Ct);
            await db.VisitCounts.Where(count => count.Hour == 11).ExecuteDeleteAsync(Ct);
            return await db.LogEntries.Where(entry => entry.Event == LogWords.AccountCommand).ExecuteDeleteAsync(Ct);
        });
        await SeedAsync(fixture, Count("2026-12-21", 3, "/resume", 2));

        var (exitCode, output) = await RunAsync(fixture, "restore", Save(zip));
        Assert.True(exitCode == 0, output);
        Assert.Matches(@"^A good backup of \d{4}-\d\d-\d\d \d\d:\d\d UTC, made by version 1\.2\.0:", output);
        Assert.Contains("  VisitCounts: 3 rows", output, StringComparison.Ordinal);
        Assert.EndsWith($"Done. The site has the backup's data; 1 log entry was added.{Environment.NewLine}", output, StringComparison.Ordinal);

        Assert.Equal("Accepted, \"at last\"\nafter a break", await fixture.WithDatabaseAsync(db => db.LeetCodeSubmissions.Select(submission => submission.Result).SingleAsync(Ct)));
        Assert.Equal(["two-sum"], await SlugsAsync(fixture));
        // Each visit count kept its higher number, and counts the backup didn't know stayed.
        Assert.Equal(
            ["2026-12-20 9 / 8", "2026-12-20 10 / 5", "2026-12-20 11 / 5", "2026-12-21 3 /resume 2"],
            await fixture.WithDatabaseAsync(db => db.VisitCounts.OrderBy(count => count.Day).ThenBy(count => count.Hour)
                .Select(count => $"{count.Day:yyyy-MM-dd} {count.Hour} {count.What} {count.Count}").ToListAsync(Ct)));
        // The account and the LeetCode session are as they were.
        using (await fixture.CreateSignedInClientAsync())
        {
        }

        Assert.Equal("a session that opens a whole account", await fixture.WithDatabaseAsync(db => db.TrackerSettings.Select(settings => settings.ProtectedLeetCodeSession).SingleAsync(Ct)));

        // The site as it was before the restore is kept too, and brings back what the restore replaced.
        var names = await NamesAsync(fixture);
        Assert.Equal(2, names.Count);
        var day = $"{name[6..16]} {name[17..19]}:{name[19..21]}";
        Assert.Equal(
            [
                $"Info|Backups|Backup made|{name}, {BackupService.Size(zip.Length)}",
                $"Info|Backups|Backup made|{names.Single(other => other != name)}, {BackupService.Size((await DownloadAsync(fixture, names.Single(other => other != name))).Length)}, before a restore",
                $"Important|Backups|Backup restored|backup of {day} UTC, version 1.2.0; 1 log entry added",
            ],
            (await LinesAsync(fixture)).Where(line => line.Contains("|Backups|", StringComparison.Ordinal)));
        (exitCode, output) = await RunAsync(fixture, "restore", Save(await DownloadAsync(fixture, names.Single(other => other != name))));
        Assert.True(exitCode == 0, output);
        Assert.Equal(["lru-cache"], await SlugsAsync(fixture));
        Assert.Equal(0, await ScratchAsync(fixture));
    }

    [Fact]
    public async Task There_is_one_backup_a_day_also_across_a_restart()
    {
        var clock = new MovableClock();
        await using var fixture = await StartAsync(clock: clock);
        await LookAsync(fixture);
        await LookAsync(fixture);
        await fixture.RestartAsync();
        await LookAsync(fixture);
        Assert.Single(await NamesAsync(fixture));

        // The next day begins at 00:00 UTC.
        clock.Ahead += clock.GetUtcNow().UtcDateTime.Date.AddDays(1) - clock.GetUtcNow().UtcDateTime + TimeSpan.FromSeconds(1);
        await LookAsync(fixture);
        await LookAsync(fixture);
        Assert.Equal(2, (await NamesAsync(fixture)).Count);
    }

    [Fact]
    public async Task A_backup_that_fails_shows_in_Admin_leaves_one_line_a_day_and_is_tried_again_every_hour()
    {
        var clock = new MovableClock();
        // Nothing listens there.
        await using var fixture = await StartAsync(new() { ["ConnectionStrings:Blobs"] = "" }, clock);
        using var admin = await fixture.CreateSignedInClientAsync();
        Assert.Equal(new LastBackup(null, null, true), await LastAsync(admin));

        await LookAsync(fixture);
        await LookAsync(fixture);
        clock.Ahead += BackupService.NextRound;
        await LookAsync(fixture);
        Assert.Single(await LinesAsync(fixture), line => line == "Warning|Backups|Backup failed|no backup storage is set");
        var last = await LastAsync(admin);
        Assert.Equal((null, "no backup storage is set", true), (last.Made, last.Failed!.Details, last.NeedsLook));

        // The storage is back. The next round makes today's, and all is well.
        await fixture.RestartAsync(changed: new Dictionary<string, string> { ["ConnectionStrings:Blobs"] = server.Blobs });
        await LookAsync(fixture);
        using var again = await fixture.CreateSignedInClientAsync();
        last = await LastAsync(again);
        Assert.Equal((Assert.Single(await NamesAsync(fixture)), null, false), (last.Made!.Details.Split(',')[0], last.Failed, last.NeedsLook));

        // None for two days is worth a look too, whatever the reason.
        clock.Ahead += TimeSpan.FromDays(2);
        using var later = await fixture.CreateSignedInClientAsync();
        Assert.True((await LastAsync(later)).NeedsLook);
    }

    [Fact]
    public async Task A_file_goes_out_in_one_request_and_never_over_another()
    {
        await using var fixture = await StartAsync();
        var store = fixture.Api.Services.GetRequiredService<BackupStore>();
        using var first = new MemoryStream(new byte[5000]);
        await store.AddAsync("arkos-first.zip", first, Ct);
        // The live storage takes a whole file and no pieces of one: putting pieces together needs the right to overwrite.
        Assert.Empty((await fixture.Backups.GetBlockBlobClient("arkos-first.zip").GetBlockListAsync(BlockListTypes.All, cancellationToken: Ct)).Value.CommittedBlocks);

        using var second = new MemoryStream([1, 2, 3]);
        Assert.Equal(409, (await Assert.ThrowsAsync<RequestFailedException>(() => store.AddAsync("arkos-first.zip", second, Ct))).Status);
        Assert.Equal(5000, (await fixture.Backups.GetBlobClient("arkos-first.zip").GetPropertiesAsync(cancellationToken: Ct)).Value.ContentLength);
    }

    [Fact]
    public async Task A_backup_of_an_older_version_is_brought_up_to_date_and_restored()
    {
        await using var fixture = await StartAsync();
        await SeedAsync(fixture, Count("2026-12-18", VisitCount.NoHour, "/", 4), Count("2026-12-21", 7, "/", 1));
        var logBefore = (await LinesAsync(fixture)).Count;

        // The site as version 1.0.0 had it: visits knew no hour yet, and there was no log.
        var old = server.NewDatabase();
        await using (var db = new ArkosDbContext(new DbContextOptionsBuilder<ArkosDbContext>().UseNpgsql(old).Options))
        {
            await db.GetService<IMigrator>().MigrateAsync(Version1, Ct);
            await db.Database.ExecuteSqlRawAsync(
                """
                INSERT INTO "VisitCounts" ("Day", "What", "Country", "Device", "Count") VALUES ('2026-12-18', '/', 'AM', 'Desktop', 9), ('2026-12-18', '/resume', 'DE', 'Phone', 2);
                INSERT INTO "LeetCodeTotals" ("Id", "SolvedEasy", "SolvedMedium", "SolvedHard", "AllEasy", "AllMedium", "AllHard") VALUES (1, 28, 22, 1, 982, 2166, 1004);
                """,
                Ct);
        }

        var zip = new MemoryStream();
        var about = await BackupFile.WriteAsync(zip, old, "1.0.0", new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero), Ct);
        Assert.Equal(Version1, about.Database);
        Assert.DoesNotContain("LogEntries", about.Tables.Keys);

        var (exitCode, output) = await RunAsync(fixture, "restore", Save(zip.ToArray()));
        Assert.True(exitCode == 0, output);
        Assert.StartsWith("A good backup of 2026-12-18 12:00 UTC, made by version 1.0.0, from before the last database update:", output, StringComparison.Ordinal);
        Assert.Equal(28, await fixture.WithDatabaseAsync(db => db.LeetCodeTotals.Select(totals => totals.SolvedEasy).SingleAsync(Ct)));
        // Its day counts became rows without an hour, as the site's own old days did when hours came.
        Assert.Equal(
            ["2026-12-18 -1 / AM 9", "2026-12-18 -1 /resume DE 2", "2026-12-21 7 / AM 1"],
            await fixture.WithDatabaseAsync(db => db.VisitCounts.OrderBy(count => count.Day).ThenBy(count => count.What)
                .Select(count => $"{count.Day:yyyy-MM-dd} {count.Hour} {count.What} {count.Country} {count.Count}").ToListAsync(Ct)));
        // It had no log, and the site's own lost none.
        var log = await LinesAsync(fixture);
        Assert.Equal(logBefore + 2, log.Count);
        Assert.Equal("Important|Backups|Backup restored|backup of 2026-12-18 12:00 UTC, version 1.0.0; 0 log entries added", log[^1]);
        Assert.Equal(0, await ScratchAsync(fixture));
    }

    [Fact]
    public async Task A_file_that_is_not_a_sound_backup_is_refused_before_anything_changes()
    {
        await using var fixture = await StartAsync();
        await fixture.WithDatabaseAsync(db =>
        {
            db.Add(Problem("mine"));
            return db.SaveChangesAsync(Ct);
        });
        var good = await PlainAsync(fixture);
        var page = Files(good)["tables/LeetCodeProblems.csv"];
        BackupManifest With(BackupManifest about, string table, long rows) => about with { Tables = new Dictionary<string, long>(about.Tables) { [table] = rows } };

        foreach (var (bad, problem) in new (byte[], string)[]
        {
            (Encoding.ASCII.GetBytes("not a zip at all"), "the file is not a backup, or it is damaged"),
            (Boasting(good), "the file unpacks to far more than a backup holds"),
            (Changed(good, files: new() { ["run.sql"] = "DROP TABLE \"LogEntries\"" }), "the file holds something that doesn't belong in a backup"),
            (Changed(good, about => about with { Database = "20270101000000_Later" }), "the backup is newer than the site"),
            (Changed(good, about => about with { Format = 1 }), "the backup is of a kind this version of the site doesn't know"),
            (Changed(good, files: new() { ["tables/VisitCounts.csv"] = null }), "the backup's files are not the ones it lists"),
            // Nobody can bring an account or a session along.
            (Changed(good, about => With(about, "AspNetUsers", 1), new() { ["tables/AspNetUsers.csv"] = "Id\n1\n" }), "the backup's files are not the ones it lists"),
            (Changed(good, about => With(about, "TrackerSettings", 1), new() { ["tables/TrackerSettings.csv"] = "Id\n1\n" }), "the backup's files are not the ones it lists"),
            (Changed(good, about => With(about, "LeetCodeProblems", 5)), "the table LeetCodeProblems in the backup doesn't hold the rows it says"),
            (Changed(good, files: new() { ["tables/LeetCodeProblems.csv"] = page + "\"half a row" }), "the table LeetCodeProblems in the backup doesn't hold the rows it says"),
        })
        {
            foreach (var command in new[] { "check", "restore" })
            {
                Assert.Equal((1, $"Nothing was changed: {problem}.{Environment.NewLine}"), await RunAsync(fixture, command, Save(bad)));
            }
        }

        // These look right until their tables are loaded. The restore stops, and the site is as it was.
        foreach (var (bad, problem) in new (byte[], string)[]
        {
            (Changed(good, files: new() { ["tables/LeetCodeProblems.csv"] = page.Replace("Slug,", "Slug,Extra,", StringComparison.Ordinal).Replace("mine,", "mine,1,", StringComparison.Ordinal) }),
                "the table LeetCodeProblems in the backup has columns its version of the site didn't have"),
            (Changed(good, files: new() { ["tables/LeetCodeProblems.csv"] = page.Replace(",7,", ",seven,", StringComparison.Ordinal) }), "the table LeetCodeProblems in the backup is damaged"),
        })
        {
            var (exitCode, output) = await RunAsync(fixture, "restore", Save(bad));
            Assert.Equal(1, exitCode);
            Assert.EndsWith($"Nothing was changed: {problem}.{Environment.NewLine}", output, StringComparison.Ordinal);
            Assert.Equal($"Warning|Backups|Restore failed|{problem}; nothing changed", (await LinesAsync(fixture))[^1]);
        }

        Assert.Equal(["mine"], await SlugsAsync(fixture));
        Assert.Equal(0, await ScratchAsync(fixture));
        Assert.DoesNotContain(await LinesAsync(fixture), line => line.Contains(LogWords.BackupRestored, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("DROP TABLE \"LeetCodeTotals\"")]
    [InlineData("ALTER TABLE \"LeetCodeProblems\" DROP COLUMN \"Title\"")]
    public async Task A_restore_that_could_not_bring_everything_back_does_not_say_it_did(string loss)
    {
        await using var fixture = await StartAsync();
        var zip = await PlainAsync(fixture);
        await fixture.WithDatabaseAsync(db => db.Database.ExecuteSqlRawAsync(loss, Ct));
        var (exitCode, output) = await RunAsync(fixture, "restore", Save(zip));
        Assert.Equal(1, exitCode);
        Assert.EndsWith($"Nothing was changed: the site's database has lost a table or a column, so restore into a new, empty one.{Environment.NewLine}", output, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_start_removes_what_an_interrupted_restore_left_and_nothing_with_a_similar_name()
    {
        await using var fixture = await StartAsync();
        await fixture.WithDatabaseAsync(db => db.Database.ExecuteSqlRawAsync("CREATE SCHEMA restore_0123456789abcdef0123456789abcdef; CREATE SCHEMA restored; CREATE SCHEMA restore_notes", Ct));
        await fixture.Api.Services.GetRequiredService<BackupRestorer>().RemoveLeftoversAsync(Ct);
        Assert.Equal(["restore_notes", "restored"], await fixture.WithDatabaseAsync(db =>
            db.Database.SqlQuery<string>($"SELECT nspname::text AS \"Value\" FROM pg_namespace WHERE nspname LIKE 'restore%' ORDER BY nspname").ToListAsync(Ct)));
    }

    [Fact]
    public async Task A_backup_from_before_the_username_changed_does_not_bring_the_old_ones_problems_back()
    {
        await using var fixture = await StartAsync(new() { ["Trackers:LeetCodeUser"] = "ani" });
        await fixture.WaitForTrackersAsync();
        await fixture.WithDatabaseAsync(db =>
        {
            db.Add(Problem("two-sum"));
            return db.SaveChangesAsync(Ct);
        });
        var zip = await PlainAsync(fixture);
        await fixture.RestartAsync(changed: new Dictionary<string, string> { ["Trackers:LeetCodeUser"] = "bela" });
        await fixture.WaitForTrackersAsync();

        var (exitCode, output) = await RunAsync(fixture, "restore", Save(zip));
        Assert.True(exitCode == 0, output);
        Assert.Empty(await SlugsAsync(fixture));
        Assert.Contains("Important|Trackers|Collected data removed|LeetCode, the username changed since the backup", await LinesAsync(fixture));
    }

    [Fact]
    public async Task Nothing_is_replaced_when_the_site_as_it_is_cannot_be_backed_up_first()
    {
        await using var fixture = await StartAsync(new() { ["ConnectionStrings:Blobs"] = "" });
        await SeedAsync(fixture, Count("2026-12-20", 9, "/", 5));
        var zip = await PlainAsync(fixture);
        await SeedAsync(fixture, Count("2026-12-20", 10, "/", 5));

        var (exitCode, output) = await RunAsync(fixture, "restore", Save(zip));
        Assert.Equal(1, exitCode);
        Assert.EndsWith($"Nothing was changed: the site as it is now has to be backed up first.{Environment.NewLine}", output, StringComparison.Ordinal);
        Assert.DoesNotContain(await LinesAsync(fixture), line => line.Contains(LogWords.BackupRestored, StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_link_opens_one_file_for_a_while_and_is_never_shown()
    {
        await using var fixture = await StartAsync();
        var (exitCode, output) = await RunAsync(fixture, "make");
        Assert.True(exitCode == 0, output);
        var name = Assert.Single(await NamesAsync(fixture));
        Assert.Equal($"Backup made: {name}{Environment.NewLine}", output);
        Assert.EndsWith(", by hand", (await LinesAsync(fixture))[^1], StringComparison.Ordinal);

        var link = fixture.Backups.GetBlobClient(name).GenerateSasUri(BlobSasPermissions.Read, DateTimeOffset.UtcNow.AddHours(1)).AbsoluteUri;
        (exitCode, output) = await RunAsync(fixture, "check", link);
        Assert.True(exitCode == 0, output);
        Assert.StartsWith("A good backup of ", output, StringComparison.Ordinal);

        // One that no longer works, or that others could read along, says so without showing the link.
        foreach (var bad in new[] { link.Replace("sig=", "sig=x", StringComparison.Ordinal), "http://storage.example.test/arkos.zip?sig=secret" })
        {
            (exitCode, output) = await RunAsync(fixture, "check", bad);
            Assert.Equal(1, exitCode);
            Assert.StartsWith("Nothing was changed: ", output, StringComparison.Ordinal);
            Assert.DoesNotContain("sig=", output, StringComparison.Ordinal);
        }

        Assert.StartsWith("Use: backup make", (await RunAsync(fixture)).Output, StringComparison.Ordinal);
    }

    private async Task<ApiFixture> StartAsync(Dictionary<string, string>? settings = null, MovableClock? clock = null)
    {
        var fixture = new ApiFixture(server, settings: new Dictionary<string, string>(settings ?? []) { ["ARKOS_VERSION"] = "1.2.0" }, clock: clock);
        await fixture.InitializeAsync();
        // The row the trackers make at a start is there.
        for (var i = 0; i < 200 && !await fixture.WithDatabaseAsync(db => db.TrackerSettings.AnyAsync(Ct)); i++)
        {
            await Task.Delay(25, Ct);
        }

        return fixture;
    }

    private static Task LookAsync(ApiFixture fixture) => fixture.Api.Services.GetRequiredService<BackupService>().LookAsync(Ct);

    private static async Task<LastBackup> LastAsync(HttpClient admin) => (await admin.GetFromJsonAsync<LastBackup>("/api/admin/last-backup", Ct))!;

    private static async Task<(int ExitCode, string Output)> RunAsync(ApiFixture fixture, params string[] command)
    {
        var services = fixture.Api.Services;
        using var http = new HttpClient();
        await using var output = new StringWriter();
        var commands = new BackupCommands(
            services.GetRequiredService<BackupService>(), services.GetRequiredService<BackupRestorer>(), services.GetRequiredService<LogKeeper>(), TimeProvider.System, http, output);
        return (await commands.RunAsync(command, Ct), output.ToString());
    }

    private static async Task<List<string>> NamesAsync(ApiFixture fixture)
    {
        var names = new List<string>();
        await foreach (var blob in fixture.Backups.GetBlobsAsync(cancellationToken: Ct))
        {
            names.Add(blob.Name);
        }

        return names;
    }

    private static async Task<byte[]> DownloadAsync(ApiFixture fixture, string name) =>
        (await fixture.Backups.GetBlobClient(name).DownloadContentAsync(Ct)).Value.Content.ToArray();

    /// <summary>The backup as a file on this machine, for a command. Windows and Linux clean their temporary folders themselves.</summary>
    private static string Save(byte[] zip)
    {
        var path = Path.Combine(Path.GetTempPath(), $"arkos-test-{Guid.NewGuid():N}.zip");
        File.WriteAllBytes(path, zip);
        return path;
    }

    /// <summary>The site's data as a backup, made the way the site makes one.</summary>
    private static async Task<byte[]> PlainAsync(ApiFixture fixture)
    {
        var zip = new MemoryStream();
        await BackupFile.WriteAsync(zip, fixture.ConnectionString, "1.2.0", DateTimeOffset.UtcNow, Ct);
        return zip.ToArray();
    }

    private static Dictionary<string, string> Files(byte[] zip)
    {
        using var archive = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read);
        return archive.Entries.ToDictionary(entry => entry.FullName, entry =>
        {
            using var reader = new StreamReader(entry.Open(), Encoding.UTF8);
            return reader.ReadToEnd();
        });
    }

    /// <summary>The same backup with its description changed, or with files replaced, added or (null) left out.</summary>
    private static byte[] Changed(byte[] zip, Func<BackupManifest, BackupManifest>? about = null, Dictionary<string, string?>? files = null)
    {
        var all = Files(zip).ToDictionary(file => file.Key, file => (string?)file.Value);
        foreach (var (name, content) in files ?? [])
        {
            all[name] = content;
        }

        if (about is not null)
        {
            all[BackupManifest.FileName] = JsonSerializer.Serialize(about(JsonSerializer.Deserialize<BackupManifest>(all[BackupManifest.FileName]!, JsonSerializerOptions.Web)!), JsonSerializerOptions.Web);
        }

        var to = new MemoryStream();
        using (var made = new ZipArchive(to, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, content) in all.Where(file => file.Value is not null))
            {
                using var file = new StreamWriter(made.CreateEntry(name).Open(), new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
                file.Write(content);
            }
        }

        return to.ToArray();
    }

    /// <summary>The same file, claiming that everything in it unpacks to 4 GB.</summary>
    private static byte[] Boasting(byte[] zip)
    {
        var bytes = zip.ToArray();
        for (var i = 0; i < bytes.Length - 28; i++)
        {
            // An entry in the zip's list of files. Its unpacked size stands 24 bytes further on.
            if (bytes.AsSpan(i).StartsWith("PK\u0001\u0002"u8))
            {
                BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(i + 24), uint.MaxValue - 1);
            }
        }

        return bytes;
    }

    private static LeetCodeProblem Problem(string slug, params LeetCodeSubmission[] submissions)
    {
        var problem = new LeetCodeProblem { Slug = slug, Number = 7, Title = slug, Difficulty = Difficulty.Easy, LastSolvedAt = DateTimeOffset.UnixEpoch };
        problem.Submissions.AddRange(submissions);
        return problem;
    }

    private static Task<List<string>> SlugsAsync(ApiFixture fixture) => fixture.WithDatabaseAsync(db => db.LeetCodeProblems.Select(problem => problem.Slug).ToListAsync(Ct));

    private static VisitCount Count(string day, short hour, string what, int count) =>
        new() { Day = DateOnly.Parse(day, CultureInfo.InvariantCulture), Hour = hour, What = what, Country = "AM", Device = Device.Desktop, Count = count };

    private static Task<int> SeedAsync(ApiFixture fixture, params VisitCount[] counts) => fixture.WithDatabaseAsync(db =>
    {
        db.AddRange(counts);
        return db.SaveChangesAsync(Ct);
    });

    private static async Task<List<string>> LinesAsync(ApiFixture fixture) =>
        [.. (await fixture.LogAsync()).Select(entry => $"{entry.Level}|{entry.Area}|{entry.Event}|{entry.Details}")];

    /// <summary>How many scratch corners a restore left in the database. There should be none.</summary>
    private static async Task<long> ScratchAsync(ApiFixture fixture)
    {
        await using var connection = new NpgsqlConnection(fixture.ConnectionString);
        await connection.OpenAsync(Ct);
        await using var command = new NpgsqlCommand("SELECT count(*) FROM pg_namespace WHERE nspname LIKE 'restore_%'", connection);
        return (long)(await command.ExecuteScalarAsync(Ct))!;
    }
}
