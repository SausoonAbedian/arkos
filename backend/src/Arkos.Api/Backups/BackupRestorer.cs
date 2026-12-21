using System.Globalization;
using System.Text;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Photos;
using Arkos.Api.Visits;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace Arkos.Api.Backups;

/// <param name="MadeAt">The moment the backup shows the site at.</param>
/// <param name="Version">The site's version then.</param>
/// <param name="Older">Made before the site's last database update, so it is brought up to date before it is used.</param>
/// <param name="Rows">How many rows it holds in all.</param>
/// <param name="Photos">How many photos.</param>
public sealed record RestoreSummary(DateTimeOffset MadeAt, string Version, bool Older, long Rows, int Photos);

public sealed record Restored(BackupManifest Manifest, int LogEntriesAdded);

/// <summary>
/// Puts a backup's content in place of the site's. The backup is first loaded into a scratch corner of the database, as
/// the site's version of that day had it, and brought up to date there with the same updates the site itself went through.
/// Only then is the content swapped, in one step that happens whole or not at all.
/// </summary>
public sealed class BackupRestorer(IConfiguration config, IServiceScopeFactory scopes, PhotoStorage photos)
{
    private const string Scratch = "restore_";

    private string ConnectionString => config.GetConnectionString("Arkos") ?? throw new InvalidOperationException("The connection string 'Arkos' is not set.");

    /// <summary>Looks at an unlocked backup without changing anything. Throws <see cref="BackupRefusedException"/> when it can't be used.</summary>
    public async Task<RestoreSummary> CheckAsync(string path, CancellationToken ct)
    {
        await using var backup = await BackupFile.OpenAsync(path, ct);
        await using var scope = scopes.CreateAsyncScope();
        var updates = scope.ServiceProvider.GetRequiredService<ArkosDbContext>().Database.GetMigrations().ToList();
        Known(backup.Manifest, updates);
        Listed(backup);
        return new RestoreSummary(backup.Manifest.MadeAt, backup.Manifest.Version, backup.Manifest.Database != updates[^1], backup.Manifest.Tables.Values.Sum(), backup.Photos.Count);
    }

    /// <summary>
    /// Replaces the site's content. Kept as they are: the Admin account and sign-in. Never lowered or removed: visit counts
    /// (the higher number of each row stays) and log entries (missing ones are added).
    /// </summary>
    /// <param name="path">The unlocked backup.</param>
    /// <param name="source">Where it came from, for the log: "from the list" or "uploaded file".</param>
    /// <param name="ct">Stops it. Nothing is changed unless it runs to its end.</param>
    public async Task<Restored> ReplaceAsync(string path, string source, CancellationToken ct)
    {
        await using var backup = await BackupFile.OpenAsync(path, ct);
        var manifest = backup.Manifest;
        Listed(backup);
        var schema = $"{Scratch}{Guid.NewGuid():N}";
        var apart = new NpgsqlConnectionStringBuilder(ConnectionString) { SearchPath = schema, Pooling = false }.ConnectionString;
        var added = new List<Guid>();
        var listed = new List<Guid>();
        var swapped = false;
        try
        {
            await using (var work = new NpgsqlConnection(apart))
            {
                await work.OpenAsync(ct);
                await RunAsync(work, $"CREATE SCHEMA {BackupFile.Quoted(schema)}", ct);
                var options = new DbContextOptionsBuilder<ArkosDbContext>().UseNpgsql(apart, npgsql => npgsql.MigrationsHistoryTable("__EFMigrationsHistory", schema)).Options;
                await using var scratch = new ArkosDbContext(options);
                Known(manifest, [.. scratch.Database.GetMigrations()]);
                await scratch.GetService<IMigrator>().MigrateAsync(manifest.Database, ct);
                await FillAsync(work, backup, ct);
                await scratch.Database.MigrateAsync(ct);
                // Only the photos the backup's own table knows are stored, whatever else the file carries.
                await using var ids = new NpgsqlCommand("""SELECT "Id" FROM "Photos" """, work);
                await using var reader = await ids.ExecuteReaderAsync(ct);
                while (await reader.ReadAsync(ct))
                {
                    listed.Add(reader.GetGuid(0));
                }
            }

            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ArkosDbContext>();
            var before = await db.Photos.Select(photo => photo.Id).ToListAsync(ct);
            foreach (var id in backup.Photos.Intersect(listed).Except(before))
            {
                added.Add(id);
                foreach (var size in PhotoStorage.Sizes)
                {
                    await using var picture = await backup.OpenPhotoAsync(id, size, ct);
                    await photos.PutAsync(id, size, picture, ct);
                }
            }

            db.Database.SetCommandTimeout(TimeSpan.FromMinutes(30));
            int logEntries;
            await using (var change = await db.Database.BeginTransactionAsync(ct))
            {
                logEntries = await SwapAsync(db, schema, ct);
                var details = string.Create(
                    CultureInfo.InvariantCulture,
                    $"backup of {manifest.MadeAt.UtcDateTime:yyyy-MM-dd HH:mm} UTC, version {manifest.Version}, {source}; {logEntries:N0} log {(logEntries == 1 ? "entry" : "entries")} added");
                scope.ServiceProvider.GetRequiredService<EventLog>().Add(EntryLevel.Important, LogWords.Backups, LogWords.ContentReplaced, details);
                await db.SaveChangesAsync(ct);
                await change.CommitAsync(ct);
                swapped = true;
            }

            // Pictures that only the replaced content used. A failure here leaves a few unused files and nothing else.
            try
            {
                var kept = await db.Photos.Select(photo => photo.Id).ToListAsync(CancellationToken.None);
                foreach (var id in before.Except(kept))
                {
                    await photos.DeleteAsync(id, CancellationToken.None);
                }
            }
            catch (Exception exception) when (exception is Azure.RequestFailedException or IOException or NpgsqlException)
            {
                // The content is replaced. The unused files stay, which harms nothing.
            }

            return new Restored(manifest, logEntries);
        }
        catch (PostgresException exception) when (!swapped && exception.SqlState.StartsWith('2'))
        {
            // Class 22 and 23: a value that doesn't fit its column, or rows that contradict each other.
            throw new BackupRefusedException("the backup holds values that don't fit the site's tables", exception);
        }
        finally
        {
            if (!swapped)
            {
                foreach (var id in added)
                {
                    await photos.DeleteAsync(id, CancellationToken.None);
                }
            }

            await RemoveScratchAsync(schema, CancellationToken.None);
        }
    }

    /// <summary>Removes what an interrupted restore left behind. Run when the API starts.</summary>
    public async Task RemoveLeftoversAsync(CancellationToken ct)
    {
        var left = new List<string>();
        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync(ct);
            await using var command = new NpgsqlCommand($"SELECT nspname FROM pg_namespace WHERE nspname LIKE '{Scratch}%'", connection);
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                left.Add(reader.GetString(0));
            }
        }

        foreach (var schema in left)
        {
            await RemoveScratchAsync(schema, ct);
        }
    }

    private static void Known(BackupManifest manifest, List<string> updates)
    {
        if (!updates.Contains(manifest.Database))
        {
            throw new BackupRefusedException("the backup is newer than the site");
        }
    }

    private static void Listed(OpenedBackup backup)
    {
        if (backup.Manifest.Tables.Keys.Except(backup.Tables).Any() || backup.Tables.Except(backup.Manifest.Tables.Keys).Any() || backup.Tables.Any(BackupFile.IsKeptOut))
        {
            throw new BackupRefusedException("the backup's files are not the ones it lists");
        }
    }

    /// <summary>Loads every table's file into the scratch tables, which are as the site had them when the backup was made.</summary>
    private static async Task FillAsync(NpgsqlConnection work, OpenedBackup backup, CancellationToken ct)
    {
        var tables = await BackupFile.TablesAsync(work, ct);
        foreach (var table in backup.Tables)
        {
            if (!tables.Contains(table))
            {
                throw new BackupRefusedException($"the backup holds a table, {table}, that its version of the site didn't have");
            }

            var columns = await ColumnsAsync(work, table, ct);
            List<string> named;
            await using (var start = await backup.OpenTableAsync(table, ct))
            {
                named = [.. (await FirstLineAsync(start, ct)).Split(',').Select(name => name.Trim('"'))];
            }

            if (named.Count == 0 || named.Distinct(StringComparer.Ordinal).Count() != named.Count || named.Except(columns).Any())
            {
                throw new BackupRefusedException($"the table {table} in the backup has columns its version of the site didn't have");
            }

            await using var file = await backup.OpenTableAsync(table, ct);
            using var text = new StreamReader(file, Encoding.UTF8);
            try
            {
                await using var writer = await work.BeginTextImportAsync(
                    $"COPY {BackupFile.Quoted(table)} ({string.Join(", ", named.Select(BackupFile.Quoted))}) FROM STDIN (FORMAT csv, HEADER true)", ct);
                var buffer = new char[32 * 1024];
                for (int read; (read = await text.ReadAsync(buffer, ct)) > 0;)
                {
                    await writer.WriteAsync(buffer.AsMemory(0, read), ct);
                }
            }
            catch (PostgresException exception)
            {
                throw new BackupRefusedException($"the table {table} in the backup is damaged", exception);
            }

            if (await BackupFile.ValueAsync<long>(work, $"SELECT count(*) FROM {BackupFile.Quoted(table)}", ct) != backup.Manifest.Tables[table])
            {
                throw new BackupRefusedException($"the table {table} in the backup doesn't hold the rows it says");
            }
        }
    }

    /// <summary>The one step that changes the site. Returns how many log entries were added.</summary>
    private static async Task<int> SwapAsync(ArkosDbContext db, string schema, CancellationToken ct)
    {
        var live = (NpgsqlConnection)db.Database.GetDbConnection();
        var from = BackupFile.Quoted(schema);
        var visits = db.Model.FindEntityType(typeof(VisitCount))!;
        var (visitTable, logTable) = (visits.GetTableName()!, db.Model.FindEntityType(typeof(LogEntry))!.GetTableName()!);
        var replaced = (await BackupFile.TablesAsync(live, ct)).Where(table => table != visitTable && table != logTable).ToList();

        await RunAsync(live, $"TRUNCATE {string.Join(", ", replaced.Select(BackupFile.Quoted))}", ct);
        foreach (var table in await ParentsFirstAsync(live, replaced, ct))
        {
            var columns = string.Join(", ", (await ColumnsAsync(live, table, ct)).Select(BackupFile.Quoted));
            await RunAsync(live, $"INSERT INTO {BackupFile.Quoted(table)} ({columns}) SELECT {columns} FROM {from}.{BackupFile.Quoted(table)}", ct);
        }

        // Numbers the database hands out itself go on after the highest one now in use.
        foreach (var (table, column) in await CountersAsync(live, ct))
        {
            if (replaced.Contains(table))
            {
                var (t, c) = (BackupFile.Quoted(table), BackupFile.Quoted(column));
                await RunAsync(live, $"SELECT setval(pg_get_serial_sequence('{t}', '{column}'), COALESCE((SELECT MAX({c}) FROM {t}), 0) + 1, false)", ct);
            }
        }

        // Visits are never lost by going back to older content: each row keeps its higher number.
        var key = visits.FindPrimaryKey()!.Properties.Select(property => property.GetColumnName()).ToList();
        var visitColumns = await ColumnsAsync(live, visitTable, ct);
        var all = string.Join(", ", visitColumns.Select(BackupFile.Quoted));
        var higher = string.Join(", ", visitColumns.Except(key).Select(BackupFile.Quoted).Select(column => $"{column} = GREATEST(mine.{column}, EXCLUDED.{column})"));
        await RunAsync(
            live,
            $"INSERT INTO {BackupFile.Quoted(visitTable)} AS mine ({all}) SELECT {all} FROM {from}.{BackupFile.Quoted(visitTable)} ON CONFLICT ({string.Join(", ", key.Select(BackupFile.Quoted))}) DO UPDATE SET {higher}",
            ct);

        // The log only ever grows: entries the site doesn't have are added, none is changed or removed.
        var logColumns = string.Join(", ", (await ColumnsAsync(live, logTable, ct)).Select(BackupFile.Quoted));
        return await RunAsync(live, $"INSERT INTO {BackupFile.Quoted(logTable)} ({logColumns}) SELECT {logColumns} FROM {from}.{BackupFile.Quoted(logTable)} ON CONFLICT DO NOTHING", ct);
    }

    private static async Task<List<string>> ParentsFirstAsync(NpgsqlConnection connection, List<string> tables, CancellationToken ct)
    {
        var needs = new List<(string Child, string Parent)>();
        await using (var command = new NpgsqlCommand(
            """
            SELECT child.relname, parent.relname FROM pg_constraint c
            JOIN pg_class child ON child.oid = c.conrelid JOIN pg_class parent ON parent.oid = c.confrelid
            JOIN pg_namespace n ON n.oid = child.relnamespace
            WHERE c.contype = 'f' AND n.nspname = current_schema() AND child.oid <> parent.oid
            """,
            connection))
        {
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                needs.Add((reader.GetString(0), reader.GetString(1)));
            }
        }

        var (ordered, left) = (new List<string>(), tables.ToList());
        while (left.Count > 0)
        {
            var ready = left.Where(table => !needs.Any(need => need.Child == table && left.Contains(need.Parent))).ToList();
            if (ready.Count == 0)
            {
                throw new InvalidOperationException("The tables refer to each other in a circle.");
            }

            ordered.AddRange(ready);
            left.RemoveAll(ready.Contains);
        }

        return ordered;
    }

    private static async Task<List<(string Table, string Column)>> CountersAsync(NpgsqlConnection connection, CancellationToken ct)
    {
        var counters = new List<(string, string)>();
        await using var command = new NpgsqlCommand(
            "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema() AND (is_identity = 'YES' OR column_default LIKE 'nextval(%')", connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            counters.Add((reader.GetString(0), reader.GetString(1)));
        }

        return counters;
    }

    private static async Task<List<string>> ColumnsAsync(NpgsqlConnection connection, string table, CancellationToken ct)
    {
        var columns = new List<string>();
        await using var command = new NpgsqlCommand(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = @table ORDER BY ordinal_position", connection);
        command.Parameters.AddWithValue("table", table);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            columns.Add(reader.GetString(0));
        }

        return columns;
    }

    /// <summary>The names of a table file's columns: its first line.</summary>
    private static async Task<string> FirstLineAsync(Stream file, CancellationToken ct)
    {
        var line = new MemoryStream();
        var one = new byte[1];
        while (await file.ReadAsync(one, ct) == 1 && one[0] != (byte)'\n')
        {
            if (line.Length > 20_000)
            {
                throw new BackupRefusedException("a table in the backup doesn't start with its columns' names");
            }

            line.WriteByte(one[0]);
        }

        return Encoding.UTF8.GetString(line.ToArray()).TrimEnd('\r');
    }

    private static async Task<int> RunAsync(NpgsqlConnection connection, string sql, CancellationToken ct)
    {
#pragma warning disable CA2100 // Built from names that BackupFile.Quoted() checked, never from what a file or a person wrote.
        await using var command = new NpgsqlCommand(sql, connection) { CommandTimeout = 30 * 60 };
#pragma warning restore CA2100
        return await command.ExecuteNonQueryAsync(ct);
    }

    private async Task RemoveScratchAsync(string schema, CancellationToken ct)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync(ct);
        await RunAsync(connection, $"DROP SCHEMA IF EXISTS {BackupFile.Quoted(schema)} CASCADE", ct);
    }
}
