using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Admin;
using Arkos.Api.Backups;
using Arkos.Api.Content;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Photos;
using Arkos.Api.Visits;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using SkiaSharp;

namespace Arkos.IntegrationTests;

/// <summary>
/// Backups: one is made, opened with the key and restored, also one of an older version; and what must not happen
/// doesn't: nothing is replaced by a file that isn't a sound backup, without the code, or halfway.
/// </summary>
public sealed class BackupTests(DatabaseServer server)
{
    private const string Backups = "/api/admin/backups";
    private const string Version1 = "20261217092013_RemoveHomeSettings";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task A_backup_is_made_opened_with_the_key_and_restored_and_the_site_is_as_it_was()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        var key = new TestBackupKey();
        var first = await AddPhotoAsync(admin);
        await PublishAsync(admin, "Before", first, 0);
        var contact = new ContactResponse("before@example.test", null, null);
        (await admin.PutAsJsonAsync("/api/admin/contact", contact, Ct)).EnsureSuccessStatusCode();
        await SeedAsync(fixture, Count("2026-12-20", 9, "/", 5), Count("2026-12-20", 10, "/", 5), Count("2026-12-20", 11, "/", 5));

        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync(Address("/now"), null, Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(key.Recipient, fixture.NextCode()), Ct)).StatusCode);
        var since = (await StateAsync(admin)).Key.Since;
        var made = Assert.Single((await BackUpAsync(admin)).Backups);
        Assert.Equal((BackupBy.You, "1.1.0", 1), (made.By, made.Version, made.Photos));

        // What is stored is locked: it opens with the key, and holds the content but nothing that could sign anyone in.
        var locked = await admin.GetByteArrayAsync(Address($"/files/{made.Name}"), Ct);
        Assert.Equal(made.Size, locked.Length);
        var zip = key.Open(locked);
        var files = Files(zip);
        Assert.Contains("backup.json", files.Keys);
        Assert.Contains("tables/ContentPages.csv", files.Keys);
        Assert.Contains($"photos/{first:N}/large.webp", files.Keys);
        Assert.Contains($"photos/{first:N}/small.webp", files.Keys);
        Assert.DoesNotContain(files.Keys, name => name.Contains("AspNet", StringComparison.Ordinal) || name.Contains("DataProtection", StringComparison.Ordinal));
        Assert.DoesNotContain(files.Values, content => content.Contains(ApiFixture.Email, StringComparison.Ordinal) || content.Contains(fixture.AuthenticatorKey, StringComparison.Ordinal));
        Assert.Contains("Before", files["tables/ContentPages.csv"], StringComparison.Ordinal);

        // The site changes: other content, another photo, more visits, and one line of the log is lost.
        var second = await AddPhotoAsync(admin);
        await PublishAsync(admin, "After", second, 1);
        (await admin.PutAsJsonAsync("/api/admin/contact", new ContactResponse("after@example.test", null, null), Ct)).EnsureSuccessStatusCode();
        await fixture.WithDatabaseAsync(async db =>
        {
            await db.Photos.Where(photo => photo.Id == first).ExecuteDeleteAsync(Ct);
            await db.VisitCounts.Where(count => count.Hour == 9).ExecuteUpdateAsync(set => set.SetProperty(count => count.Count, 8), Ct);
            await db.VisitCounts.Where(count => count.Hour == 10).ExecuteUpdateAsync(set => set.SetProperty(count => count.Count, 1), Ct);
            await db.VisitCounts.Where(count => count.Hour == 11).ExecuteDeleteAsync(Ct);
            return await db.LogEntries.Where(entry => entry.Event == LogWords.BackupKeyChanged).ExecuteDeleteAsync(Ct);
        });
        await SeedAsync(fixture, Count("2026-12-21", 3, "/resume", 2));
        await fixture.Api.Services.GetRequiredService<PhotoStorage>().DeleteAsync(first, Ct);
        Assert.Equal(HttpStatusCode.NotFound, await PhotoAsync(admin, first));

        var id = await UploadAsync(admin, zip);
        var summary = await (await admin.PostAsync(Address($"/restore/{id}/check"), null, Ct)).Content.ReadFromJsonAsync<RestoreSummary>(Json, Ct);
        Assert.Equal((false, "1.1.0", 1), (summary!.Older, summary.Version, summary.Photos));
        var outcome = await ReplaceAsync(admin, fixture, id, fromList: false);
        Assert.Equal((true, 1, null), (outcome.Ok, outcome.LogEntriesAdded, outcome.Problem));

        Assert.Equal("Before", await TitleAsync(admin));
        Assert.Equal(contact, await admin.GetFromJsonAsync<ContactResponse>("/api/contact", Ct));
        Assert.Equal(HttpStatusCode.OK, await PhotoAsync(admin, first));
        Assert.Equal(HttpStatusCode.NotFound, await PhotoAsync(admin, second));
        // Each visit count kept its higher number, and counts the backup didn't know stayed.
        Assert.Equal(
            ["2026-12-20 9 / 8", "2026-12-20 10 / 5", "2026-12-20 11 / 5", "2026-12-21 3 /resume 2"],
            await fixture.WithDatabaseAsync(db => db.VisitCounts.OrderBy(count => count.Day).ThenBy(count => count.Hour)
                .Select(count => $"{count.Day:yyyy-MM-dd} {count.Hour} {count.What} {count.Count}").ToListAsync(Ct)));

        // The account and the backup key are as they were.
        using var again = await fixture.CreateSignedInClientAsync();
        var state = await StateAsync(again);
        Assert.Equal(since, state.Key.Since);
        Assert.Equal([BackupBy.BeforeRestore, BackupBy.You], state.Backups.Select(backup => backup.By));

        var day = made.MadeAt.UtcDateTime.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
        var lines = (await LinesAsync(fixture)).Where(line => line.Contains("|Backups|", StringComparison.Ordinal)).ToList();
        Assert.Equal(
            [
                "Important|Backups|Backup key changed|first key",
                "Important|Backups|Backup made|with the button, 0.0 MB, 1 photo",
                $"Important|Backups|Backup downloaded|backup of {day} UTC",
                "Info|Backups|Backup made automatically|before a restore, 0.0 MB, 1 photo",
                $"Important|Backups|Content replaced|backup of {day} UTC, version 1.1.0, uploaded file; 1 log entry added",
            ],
            lines);

        // And back again, with the backup that was made before the restore.
        var undo = key.Open(await again.GetByteArrayAsync(Address($"/files/{state.Backups[0].Name}"), Ct));
        outcome = await ReplaceAsync(again, fixture, await UploadAsync(again, undo), fromList: true);
        Assert.True(outcome.Ok, outcome.Problem);
        Assert.Equal("After", await TitleAsync(again));
        Assert.Equal(HttpStatusCode.OK, await PhotoAsync(again, second));
        Assert.EndsWith("from the list; 0 log entries added", (await LinesAsync(fixture))[^1], StringComparison.Ordinal);
        Assert.Equal(0, await ScratchAsync(fixture));
    }

    [Fact]
    public async Task A_backup_of_an_older_version_is_brought_up_to_date_and_restored()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        await SetKeyAsync(admin, fixture);
        await PublishAsync(admin, "Now", await AddPhotoAsync(admin), 0);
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
                INSERT INTO "ContactDetails" ("Id", "Email", "LinkedIn", "GitHub") VALUES (1, 'old@example.test', NULL, NULL);
                """,
                Ct);
        }

        var zip = new MemoryStream();
        var about = await BackupFile.WriteAsync(zip, old, fixture.Api.Services.GetRequiredService<PhotoStorage>(), "1.0.0", new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero), Ct);
        Assert.Equal(Version1, about.Database);
        Assert.DoesNotContain("LogEntries", about.Tables.Keys);

        var id = await UploadAsync(admin, zip.ToArray());
        var summary = await (await admin.PostAsync(Address($"/restore/{id}/check"), null, Ct)).Content.ReadFromJsonAsync<RestoreSummary>(Json, Ct);
        Assert.Equal((true, "1.0.0", 3L), (summary!.Older, summary.Version, summary.Rows));
        var outcome = await ReplaceAsync(admin, fixture, id, fromList: false);
        Assert.True(outcome.Ok, outcome.Problem);

        Assert.Equal(new ContactResponse("old@example.test", null, null), await admin.GetFromJsonAsync<ContactResponse>("/api/contact", Ct));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(new Uri("/api/content/about", UriKind.Relative), Ct)).StatusCode);
        // Its day counts became rows without an hour, as the site's own old days did when hours came.
        Assert.Equal(
            ["2026-12-18 -1 / AM 9", "2026-12-18 -1 /resume DE 2", "2026-12-21 7 / AM 1"],
            await fixture.WithDatabaseAsync(db => db.VisitCounts.OrderBy(count => count.Day).ThenBy(count => count.What)
                .Select(count => $"{count.Day:yyyy-MM-dd} {count.Hour} {count.What} {count.Country} {count.Count}").ToListAsync(Ct)));
        // It had no log, and the site's own lost none.
        var log = await LinesAsync(fixture);
        Assert.Equal(logBefore + 2, log.Count);
        Assert.Equal("Important|Backups|Content replaced|backup of 2026-12-18 12:00 UTC, version 1.0.0, uploaded file; 0 log entries added", log[^1]);
        Assert.Equal(0, await ScratchAsync(fixture));
    }

    [Fact]
    public async Task A_file_that_is_not_a_sound_backup_is_refused_before_anything_changes()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        await SetKeyAsync(admin, fixture);
        await PublishAsync(admin, "Mine", await AddPhotoAsync(admin), 0);
        var good = await PlainAsync(fixture);

        Assert.Equal("The file is not an opened backup; a wrong backup key leaves it unreadable.", await RefusedAsync(admin, Encoding.ASCII.GetBytes("age-encryption.org/v1 and so on")));
        Assert.Equal("The file holds something that doesn't belong in a backup.", await RefusedAsync(admin, Changed(good, files: new() { ["run.sql"] = "DROP TABLE \"ContentPages\"" })));
        Assert.Equal("The backup is newer than the site.", await RefusedAsync(admin, Changed(good, about => about with { Database = "20270101000000_Later" })));
        Assert.Equal("The backup is of a kind this version of the site doesn't know.", await RefusedAsync(admin, Changed(good, about => about with { Format = 2 })));
        Assert.Equal("The backup's files are not the ones it lists.", await RefusedAsync(admin, Changed(good, files: new() { ["tables/Photos.csv"] = null })));
        var withAccount = Changed(good, about => about with { Tables = new Dictionary<string, long>(about.Tables) { ["AspNetUsers"] = 1 } }, new() { ["tables/AspNetUsers.csv"] = "Id\n1\n" });
        Assert.Equal("The backup's files are not the ones it lists.", await RefusedAsync(admin, withAccount));

        // These look right until their tables are read. The restore stops, and the site is as it was.
        var page = Files(good)["tables/ContentPages.csv"];
        foreach (var (bad, problem) in new (byte[], string)[]
        {
            (Changed(good, files: new() { ["tables/ContentPages.csv"] = page.Replace("\"Key\"", "\"Key\",\"Extra\"", StringComparison.Ordinal).Replace("Key,", "Key,Extra,", StringComparison.Ordinal) }),
                "the table ContentPages in the backup has columns its version of the site didn't have"),
            (Changed(good, files: new() { ["tables/ContentPages.csv"] = page + "about,not json,1\n" }), "the table ContentPages in the backup is damaged"),
            (Changed(good, about => about with { Tables = new Dictionary<string, long>(about.Tables) { ["ContentPages"] = 5 } }), "the table ContentPages in the backup doesn't hold the rows it says"),
        })
        {
            var outcome = await ReplaceAsync(admin, fixture, await UploadAsync(admin, bad), fromList: false);
            Assert.Equal((false, problem), (outcome.Ok, outcome.Problem));
            Assert.Equal($"Warning|Backups|Restore failed|{problem}; nothing changed", (await LinesAsync(fixture))[^1]);
            Assert.Equal("Mine", await TitleAsync(admin));
        }

        Assert.Equal(0, await ScratchAsync(fixture));
        Assert.DoesNotContain(await LinesAsync(fixture), line => line.Contains(LogWords.ContentReplaced, StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_restore_and_a_new_key_ask_for_the_authenticator_code_again()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        var first = new TestBackupKey();
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest("age1pq1nonsense", null), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(first.Recipient, fixture.NextCode()), Ct)).StatusCode);
        await PublishAsync(admin, "Mine", await AddPhotoAsync(admin), 0);
        var old = Assert.Single((await BackUpAsync(admin)).Backups);

        var id = await UploadAsync(admin, await PlainAsync(fixture));
        foreach (var code in new[] { null, "000000", "12345" })
        {
            var refused = await admin.PostAsJsonAsync($"{Backups}/restore/{id}/replace", new ReplaceRequest(code, false), Ct);
            Assert.Equal(HttpStatusCode.UnprocessableEntity, refused.StatusCode);
            Assert.Equal("code", Assert.Single((await refused.Content.ReadFromJsonAsync<ProblemsResponse>(Ct))!.Problems).Field);
        }

        var second = new TestBackupKey();
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(second.Recipient, "000000"), Ct)).StatusCode);
        Assert.Null((await StateAsync(admin)).Working);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(second.Recipient, fixture.NextCode()), Ct)).StatusCode);

        // From now on the new key opens what is made, and the old key what was made before.
        var made = (await BackUpAsync(admin)).Backups[0];
        Assert.NotEmpty(second.Open(await admin.GetByteArrayAsync(Address($"/files/{made.Name}"), Ct)));
        Assert.ThrowsAny<Exception>(() => first.Open(admin.GetByteArrayAsync(Address($"/files/{made.Name}"), Ct).GetAwaiter().GetResult()));
        Assert.NotEmpty(first.Open(await admin.GetByteArrayAsync(Address($"/files/{old.Name}"), Ct)));

        var lines = await LinesAsync(fixture);
        Assert.Equal(3, lines.Count(line => line == "Warning|Backups|Wrong code for a restore or key change|restore"));
        Assert.Single(lines, line => line == "Warning|Backups|Wrong code for a restore or key change|key change");
        Assert.Single(lines, line => line == "Important|Backups|Backup key changed|replaced; older backups need the old key");
        Assert.DoesNotContain(lines, line => line.Contains(LogWords.ContentReplaced, StringComparison.Ordinal) || line.Contains("age1pq", StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_first_key_asks_for_a_code_too_and_no_code_is_taken_twice()
    {
        await using var fixture = await StartAsync();
        using var admin = fixture.CreateClient();
        var used = fixture.NextCode();
        (await admin.PostAsJsonAsync("/api/admin/sign-in", new SignInRequest(ApiFixture.Email, ApiFixture.Password), Ct)).EnsureSuccessStatusCode();
        (await admin.PostAsJsonAsync("/api/admin/sign-in/code", new CodeRequest(used), Ct)).EnsureSuccessStatusCode();
        var key = new TestBackupKey();

        // Being signed in is not enough to decide who opens the backups.
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(key.Recipient, null), Ct)).StatusCode);
        // Nor is the code that signed in: whoever saw it typed could use it.
        var twice = await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(key.Recipient, used), Ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, twice.StatusCode);
        Assert.Equal("That code was used already. Wait for the next one your authenticator app shows.", Assert.Single((await twice.Content.ReadFromJsonAsync<ProblemsResponse>(Ct))!.Problems).Message);
        Assert.False((await StateAsync(admin)).Key.Set);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(key.Recipient, fixture.NextCode()), Ct)).StatusCode);
        Assert.True((await StateAsync(admin)).Key.Set);

        var lines = await LinesAsync(fixture);
        Assert.Single(lines, line => line == "Warning|Backups|Wrong code for a restore or key change|first key");
        Assert.Single(lines, line => line == "Warning|Backups|Wrong code for a restore or key change|first key, a code that was used before");
        Assert.Single(lines, line => line == "Important|Backups|Backup key changed|first key");
    }

    [Fact]
    public async Task Wrong_codes_lock_the_account_so_that_being_signed_in_is_no_way_to_guess_the_code()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        await SetKeyAsync(admin, fixture);
        await PublishAsync(admin, "Mine", await AddPhotoAsync(admin), 0);
        var id = await UploadAsync(admin, await PlainAsync(fixture));

        async Task<string> TryAsync(string code)
        {
            var refused = await admin.PostAsJsonAsync($"{Backups}/restore/{id}/replace", new ReplaceRequest(code, false), Ct);
            Assert.Equal(HttpStatusCode.UnprocessableEntity, refused.StatusCode);
            return Assert.Single((await refused.Content.ReadFromJsonAsync<ProblemsResponse>(Ct))!.Problems).Message;
        }

        for (var i = 0; i < 4; i++)
        {
            Assert.Equal("That code isn't right. Type the one your authenticator app shows now.", await TryAsync("000000"));
        }

        Assert.Equal("Too many wrong codes. No code is taken for 15 minutes.", await TryAsync("000000"));
        // From here on even the right code is not taken, for the restore or for a new key.
        var right = fixture.NextCode();
        Assert.Equal("Too many wrong codes. No code is taken for 15 minutes.", await TryAsync(right));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(new TestBackupKey().Recipient, right), Ct)).StatusCode);
        Assert.Null((await StateAsync(admin)).Working);
        Assert.Equal("Mine", await TitleAsync(admin));

        var lines = await LinesAsync(fixture);
        Assert.Equal(5, lines.Count(line => line == "Warning|Backups|Wrong code for a restore or key change|restore"));
        Assert.Single(lines, line => line == "Warning|Sign-in|Account locked|15 minutes, after 5 wrong tries");
        Assert.Single(lines, line => line == "Warning|Backups|Wrong code for a restore or key change|restore, the account is locked");
        Assert.Single(lines, line => line == "Warning|Backups|Wrong code for a restore or key change|key change, the account is locked");
        Assert.DoesNotContain(lines, line => line.Contains(LogWords.ContentReplaced, StringComparison.Ordinal) || line.Contains("replaced; older backups", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Wrong_codes_fill_the_log_with_ten_lines_an_hour_at_most()
    {
        var clock = new MovableClock();
        await using var fixture = await StartAsync(clock);
        for (var i = 0; i < 14; i++)
        {
            await fixture.LogKeeper.WrongBackupCodeAsync("restore", Ct);
        }

        clock.Ahead += TimeSpan.FromHours(1);
        var lines = await LinesAsync(fixture);
        Assert.Equal(10, lines.Count(line => line == "Warning|Backups|Wrong code for a restore or key change|restore"));
        Assert.Matches(@"^Warning\|Backups\|More wrong codes for a restore or key change\|4 more wrong codes since \d\d:\d\d:\d\d UTC, not listed one by one$", lines[^1]);
    }

    [Fact]
    public async Task One_backup_is_made_each_day_and_old_ones_go_except_the_newest_seven()
    {
        var clock = new MovableClock();
        await using var fixture = await StartAsync(clock);
        using var admin = await fixture.CreateSignedInClientAsync();
        var service = fixture.Api.Services.GetRequiredService<BackupService>();
        var store = fixture.Api.Services.GetRequiredService<BackupStore>();

        // Without a key there is nothing to lock a backup with.
        await service.LookAsync(Ct);
        Assert.Empty((await StateAsync(admin)).Backups);

        await SetKeyAsync(admin, fixture);
        await service.LookAsync(Ct);
        await service.LookAsync(Ct);
        Assert.Equal(BackupBy.Daily, Assert.Single((await StateAsync(admin)).Backups).By);
        Assert.Equal("Info|Backups|Backup made automatically|daily, 0.0 MB, 0 photos", (await LinesAsync(fixture))[^1]);

        for (var day = 1; day <= 39; day++)
        {
            clock.Ahead += TimeSpan.FromDays(1);
            await service.LookAsync(Ct);
        }

        // 40 days of backups: those older than 30 days are gone.
        var kept = await store.ListAsync(Ct);
        Assert.InRange(kept.Count, 30, 32);
        Assert.All(kept, backup => Assert.True(clock.GetUtcNow() - backup.MadeAt <= BackupStore.KeptFor + TimeSpan.FromMinutes(1)));

        // After a long time without any, the newest seven are still there, however old.
        clock.Ahead += TimeSpan.FromDays(100);
        Assert.NotNull(await service.MakeAsync(BackupBy.You, Ct));
        kept = await store.ListAsync(Ct);
        Assert.Equal(BackupStore.AlwaysKept, kept.Count);
        Assert.Equal(BackupBy.You, kept[0].By);
    }

    [Fact]
    public async Task A_backup_that_fails_three_times_shows_as_failed_and_is_not_tried_again_that_day()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        await SetKeyAsync(admin, fixture);
        var service = fixture.Api.Services.GetRequiredService<BackupService>();

        await fixture.SetDatabaseReachableAsync(false);
        await service.LookAsync(Ct);
        await service.LookAsync(Ct);
        await fixture.SetDatabaseReachableAsync(true);

        var state = await StateAsync(admin);
        Assert.Empty(state.Backups);
        var failed = Assert.Single(state.Failed);
        Assert.Equal((BackupBy.Daily, "the database could not be reached"), (failed.By, failed.Reason));
        Assert.Single(await LinesAsync(fixture), line => line == "Warning|Backups|Backup failed|daily, the database could not be reached");

        // The button still works, and what failed stays listed.
        state = await BackUpAsync(admin);
        Assert.Single(state.Backups);
        Assert.Single(state.Failed);
    }

    [Fact]
    public async Task Nobody_reaches_a_backup_without_signing_in()
    {
        await using var fixture = await StartAsync();
        using var admin = await fixture.CreateSignedInClientAsync();
        await SetKeyAsync(admin, fixture);
        var made = Assert.Single((await BackUpAsync(admin)).Backups);
        using var visitor = fixture.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.GetAsync(Address(""), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.GetAsync(Address($"/files/{made.Name}"), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.PostAsync(Address("/now"), null, Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.PostAsync(Address("/restore"), null, Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(new TestBackupKey().Recipient, null), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(Address("/files/arkos-backup-20200101-000000.zip.age"), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(Address("/files/key.json"), Ct)).StatusCode);
    }

    private static Uri Address(string path) => new($"{Backups}{path}", UriKind.Relative);

    private async Task<ApiFixture> StartAsync(MovableClock? clock = null)
    {
        var fixture = new ApiFixture(server, settings: new Dictionary<string, string> { ["ARKOS_VERSION"] = "1.1.0" }, clock: clock);
        await fixture.InitializeAsync();
        return fixture;
    }

    private static async Task<BackupsResponse> StateAsync(HttpClient admin) => (await admin.GetFromJsonAsync<BackupsResponse>(Backups, Json, Ct))!;

    private static async Task<BackupsResponse> IdleAsync(HttpClient admin)
    {
        for (var i = 0; i < 1200; i++)
        {
            if (await StateAsync(admin) is { Working: null } state)
            {
                return state;
            }

            await Task.Delay(25, Ct);
        }

        throw new TimeoutException("The backup or the restore didn't end.");
    }

    private static async Task SetKeyAsync(HttpClient admin, ApiFixture fixture) =>
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync($"{Backups}/key", new NewKeyRequest(new TestBackupKey().Recipient, fixture.NextCode()), Ct)).StatusCode);

    private static async Task<BackupsResponse> BackUpAsync(HttpClient admin)
    {
        Assert.Equal(HttpStatusCode.Accepted, (await admin.PostAsync(Address("/now"), null, Ct)).StatusCode);
        return await IdleAsync(admin);
    }

    /// <summary>In small pieces, as the browser sends a large one.</summary>
    private static async Task<string> UploadAsync(HttpClient admin, byte[] zip)
    {
        var id = (await (await admin.PostAsync(Address("/restore"), null, Ct)).Content.ReadFromJsonAsync<UploadResponse>(Ct))!.Id;
        const int Piece = 700;
        for (var piece = 0; piece * Piece < zip.Length; piece++)
        {
            using var content = new ByteArrayContent(zip, piece * Piece, Math.Min(Piece, zip.Length - (piece * Piece)));
            Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsync(Address($"/restore/{id}/{piece}"), content, Ct)).StatusCode);
        }

        // A piece out of turn is not taken.
        using var late = new ByteArrayContent([1, 2, 3]);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsync(Address($"/restore/{id}/0"), late, Ct)).StatusCode);
        return id;
    }

    private static async Task<RestoreOutcome> ReplaceAsync(HttpClient admin, ApiFixture fixture, string id, bool fromList)
    {
        var started = await admin.PostAsJsonAsync($"{Backups}/restore/{id}/replace", new ReplaceRequest(fixture.NextCode(), fromList), Ct);
        Assert.Equal(HttpStatusCode.Accepted, started.StatusCode);
        return (await IdleAsync(admin)).LastRestore!;
    }

    private static async Task<string> RefusedAsync(HttpClient admin, byte[] file)
    {
        var answer = await admin.PostAsync(Address($"/restore/{await UploadAsync(admin, file)}/check"), null, Ct);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, answer.StatusCode);
        return Assert.Single((await answer.Content.ReadFromJsonAsync<ProblemsResponse>(Ct))!.Problems).Message;
    }

    /// <summary>The site's content as an unlocked backup, made the way the site makes one.</summary>
    private static async Task<byte[]> PlainAsync(ApiFixture fixture)
    {
        var zip = new MemoryStream();
        await BackupFile.WriteAsync(zip, fixture.ConnectionString, fixture.Api.Services.GetRequiredService<PhotoStorage>(), "1.1.0", DateTimeOffset.UtcNow, Ct);
        return zip.ToArray();
    }

    private static Dictionary<string, string> Files(byte[] zip)
    {
        using var archive = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read);
        return archive.Entries.ToDictionary(entry => entry.FullName, entry =>
        {
            using var reader = new StreamReader(entry.Open(), Encoding.Latin1);
            return reader.ReadToEnd();
        });
    }

    /// <summary>The same backup with its description changed, or with files replaced, added or (null) left out.</summary>
    private static byte[] Changed(byte[] zip, Func<BackupManifest, BackupManifest>? about = null, Dictionary<string, string?>? files = null)
    {
        using var from = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read);
        var to = new MemoryStream();
        using (var made = new ZipArchive(to, ZipArchiveMode.Create, leaveOpen: true))
        {
            void Add(string name, byte[] content)
            {
                using var file = made.CreateEntry(name).Open();
                file.Write(content);
            }

            foreach (var entry in from.Entries)
            {
                using var content = new MemoryStream();
                using (var file = entry.Open())
                {
                    file.CopyTo(content);
                }

                if (files is not null && files.TryGetValue(entry.FullName, out var other))
                {
                    if (other is not null)
                    {
                        Add(entry.FullName, Encoding.UTF8.GetBytes(other));
                    }
                }
                else if (entry.FullName == BackupManifest.FileName && about is not null)
                {
                    Add(entry.FullName, JsonSerializer.SerializeToUtf8Bytes(about(JsonSerializer.Deserialize<BackupManifest>(content.ToArray(), JsonSerializerOptions.Web)!), JsonSerializerOptions.Web));
                }
                else
                {
                    Add(entry.FullName, content.ToArray());
                }
            }

            foreach (var (name, text) in files ?? [])
            {
                if (text is not null && from.GetEntry(name) is null)
                {
                    Add(name, Encoding.UTF8.GetBytes(text));
                }
            }
        }

        return to.ToArray();
    }

    private static async Task<Guid> AddPhotoAsync(HttpClient admin)
    {
        using var bitmap = new SKBitmap(20, 20);
        bitmap.Erase(SKColors.Goldenrod);
        using var picture = bitmap.Encode(SKEncodedImageFormat.Png, 100);
        using var content = new ByteArrayContent(picture.ToArray());
        var response = await admin.PostAsync(new Uri("/api/admin/photos", UriKind.Relative), content, Ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<PhotoResponse>(Ct))!.Id;
    }

    private static async Task PublishAsync(HttpClient admin, string title, Guid photo, int basedOn)
    {
        var page = new ContentBody
        {
            Header = new Dictionary<string, HeaderText> { ["en"] = new() { Title = title } },
            Blocks = [new Block { Id = Guid.NewGuid(), PhotoId = photo, Text = new Dictionary<string, BlockText> { ["en"] = new() { Title = "Me", PhotoDescription = "A portrait" } } }],
        };
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/admin/content/about", new SaveDraftRequest(page, basedOn), Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync("/api/admin/content/about/publish", new PublishRequest(basedOn + 1), Ct)).StatusCode);
    }

    private static async Task<string?> TitleAsync(HttpClient client) => (await client.GetFromJsonAsync<PublicPage>("/api/content/about", Ct))!.Body.HeaderWords().Title;

    private static async Task<HttpStatusCode> PhotoAsync(HttpClient client, Guid id) =>
        (await client.GetAsync(new Uri($"/api/photos/{id}/small", UriKind.Relative), Ct)).StatusCode;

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
