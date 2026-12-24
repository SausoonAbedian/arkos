using System.Data;
using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arkos.Api.Backups;

/// <summary>The small file in every backup that says what it is.</summary>
/// <param name="Format">How the zip is laid out. Only <see cref="CurrentFormat"/> is known here.</param>
/// <param name="MadeAt">The moment the backup shows the site at.</param>
/// <param name="Version">The site's version then.</param>
/// <param name="Database">The last database update the site had then. It decides which updates an older backup still needs.</param>
/// <param name="Tables">How many rows each table's file holds.</param>
public sealed record BackupManifest(int Format, DateTimeOffset MadeAt, string Version, string Database, IReadOnlyDictionary<string, long> Tables)
{
    /// <summary>The first format, of 1.1, also held photos and was locked with a key. No backup was ever made with it.</summary>
    public const int CurrentFormat = 2;
    public const string FileName = "backup.json";
}

/// <summary>A backup that can't be used or made, with the reason in words for the log and the command line.</summary>
public sealed class BackupRefusedException(string reason) : Exception(reason)
{
    public BackupRefusedException()
        : this("the file is not a backup")
    {
    }

    public BackupRefusedException(string reason, Exception inner)
        : this(reason) => _ = inner;
}

/// <summary>
/// What a backup's zip looks like: "backup.json", and one "tables/Name.csv" for each table. It holds data only, never
/// commands, so a forged file can't make the database do anything. The site's texts aren't in it: they are in the code.
/// </summary>
public static partial class BackupFile
{
    public const string TablesFolder = "tables/";

    /// <summary>Taken by whatever makes or restores a backup, so that the two never overlap, not even in two programs.</summary>
    public const string WaitForTurn = "SELECT pg_advisory_xact_lock(20261224)";

    /// <summary>
    /// Tables that never go into a backup and are never touched by a restore: the Admin account, the keys that protect the
    /// sign-in, the LeetCode session, and the list of database updates. A backup isn't locked, so nothing in it may open
    /// anything, and a restore can't sign the admin out.
    /// </summary>
    public static bool IsKeptOut(string table)
    {
        ArgumentNullException.ThrowIfNull(table);
        return table.StartsWith("AspNet", StringComparison.Ordinal) || table.StartsWith("__EF", StringComparison.Ordinal) || table is "DataProtectionKeys" or "TrackerSettings";
    }

    /// <summary>A table's or column's name as SQL takes it. Names come from the database itself; this refuses anything that isn't a plain name all the same.</summary>
    public static string Quoted(string name) =>
        name is not null && PlainName().IsMatch(name) ? $"\"{name}\"" : throw new BackupRefusedException("the file names something that is not a table or a column");

    /// <summary>The tables of the schema this connection works in, without those that are kept out.</summary>
    public static async Task<List<string>> TablesAsync(NpgsqlConnection connection, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(connection);
        var tables = new List<string>();
        await using var command = new NpgsqlCommand(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY table_name", connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            if (!IsKeptOut(reader.GetString(0)))
            {
                tables.Add(reader.GetString(0));
            }
        }

        return tables;
    }

    public static async Task<T> ValueAsync<T>(NpgsqlConnection connection, string sql, CancellationToken ct)
    {
#pragma warning disable CA2100 // Built from names that Quoted() checked, never from what a file or a person wrote.
        await using var command = new NpgsqlCommand(sql, connection);
#pragma warning restore CA2100
        return (T)Convert.ChangeType((await command.ExecuteScalarAsync(ct))!, typeof(T), CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// Writes the site's data as it is at one moment: every table as it was when this began, whatever changes meanwhile.
    /// </summary>
    /// <param name="output">Where the zip goes.</param>
    /// <param name="connectionString">The site's database.</param>
    /// <param name="version">The site's version.</param>
    /// <param name="madeAt">Now.</param>
    /// <param name="ct">Stops it.</param>
    public static async Task<BackupManifest> WriteAsync(Stream output, string connectionString, string version, DateTimeOffset madeAt, CancellationToken ct)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var turn = await connection.BeginTransactionAsync(ct);
        await RunAsync(connection, WaitForTurn, ct);
        // The moment starts only once it is this backup's turn, so it has its own connection.
        await using var frozen = new NpgsqlConnection(connectionString);
        await frozen.OpenAsync(ct);
        await using var moment = await frozen.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var database = await ValueAsync<string>(frozen, """SELECT "MigrationId" FROM "__EFMigrationsHistory" ORDER BY "MigrationId" DESC LIMIT 1""", ct);
        var rows = new SortedDictionary<string, long>(StringComparer.Ordinal);

        await using var zip = await ZipArchive.CreateAsync(output, ZipArchiveMode.Create, leaveOpen: true, entryNameEncoding: null, ct);
        foreach (var table in await TablesAsync(frozen, ct))
        {
            rows[table] = await ValueAsync<long>(frozen, $"SELECT count(*) FROM {Quoted(table)}", ct);
            await using var file = await zip.CreateEntry($"{TablesFolder}{table}.csv", CompressionLevel.Optimal).OpenAsync(ct);
            await using var text = new StreamWriter(file, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
            using var reader = await frozen.BeginTextExportAsync($"COPY {Quoted(table)} TO STDOUT (FORMAT csv, HEADER true)", ct);
            var buffer = new char[32 * 1024];
            for (int read; (read = await reader.ReadAsync(buffer, ct)) > 0;)
            {
                await text.WriteAsync(buffer.AsMemory(0, read), ct);
            }
        }

        var manifest = new BackupManifest(BackupManifest.CurrentFormat, madeAt.ToUniversalTime(), version, database, rows);
        await using var about = await zip.CreateEntry(BackupManifest.FileName, CompressionLevel.Optimal).OpenAsync(ct);
        await JsonSerializer.SerializeAsync(about, manifest, JsonSerializerOptions.Web, ct);
        return manifest;
    }

    /// <summary>Opens a backup and checks that it is laid out as one. What its tables hold is checked by reading them.</summary>
    public static async Task<OpenedBackup> OpenAsync(Stream file, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(file);
        file.Position = 0;
        ZipArchive zip;
        try
        {
            zip = await ZipArchive.CreateAsync(file, ZipArchiveMode.Read, leaveOpen: true, entryNameEncoding: null, ct);
        }
        catch (Exception exception) when (exception is InvalidDataException or IOException or NotSupportedException)
        {
            throw new BackupRefusedException("the file is not a backup, or it is damaged", exception);
        }

        try
        {
            var names = new HashSet<string>(StringComparer.Ordinal);
            if (zip.Entries.Count > OpenedBackup.MostFiles || zip.Entries.Any(entry => !EntryName().IsMatch(entry.FullName) || !names.Add(entry.FullName)))
            {
                throw new BackupRefusedException("the file holds something that doesn't belong in a backup");
            }

            if (zip.GetEntry(BackupManifest.FileName) is not { Length: < 1_000_000 } about)
            {
                throw new BackupRefusedException();
            }

            BackupManifest? manifest;
            await using (var content = await about.OpenAsync(ct))
            {
                manifest = await JsonSerializer.DeserializeAsync<BackupManifest>(content, JsonSerializerOptions.Web, ct);
            }

            if (manifest is not { Format: BackupManifest.CurrentFormat, Version.Length: <= 60, Database.Length: <= 150, Tables: not null })
            {
                throw new BackupRefusedException("the backup is of a kind this version of the site doesn't know");
            }

            var backup = new OpenedBackup(zip, manifest);
            return manifest.Tables.Keys.ToHashSet(StringComparer.Ordinal).SetEquals(backup.Tables) && !backup.Tables.Any(IsKeptOut)
                ? backup
                : throw new BackupRefusedException("the backup's files are not the ones it lists");
        }
        catch (Exception exception)
        {
            await zip.DisposeAsync();
            throw exception is JsonException ? new BackupRefusedException("the backup's description is damaged", exception) : exception;
        }
    }

    public static async Task<int> RunAsync(NpgsqlConnection connection, string sql, CancellationToken ct)
    {
#pragma warning disable CA2100 // Built from names that Quoted() checked, never from what a file or a person wrote.
        await using var command = new NpgsqlCommand(sql, connection) { CommandTimeout = 30 * 60 };
#pragma warning restore CA2100
        return await command.ExecuteNonQueryAsync(ct);
    }

    [GeneratedRegex(@"^[A-Za-z_][A-Za-z0-9_]{0,62}\z")]
    private static partial Regex PlainName();

    [GeneratedRegex(@"^(backup\.json|tables/[A-Za-z_][A-Za-z0-9_]{0,62}\.csv)\z")]
    private static partial Regex EntryName();
}

/// <summary>A backup that is laid out as it should be.</summary>
public sealed class OpenedBackup(ZipArchive zip, BackupManifest manifest) : IAsyncDisposable
{
    public const int MostFiles = 1000;

    /// <summary>More than any real backup unpacks to. A file that claims to be small and unpacks to more is refused.</summary>
    public const long MostUnpacked = 8L * 1024 * 1024 * 1024;

    private long _unpacked;

    public BackupManifest Manifest => manifest;

    /// <summary>The tables it has a file for.</summary>
    public IReadOnlyList<string> Tables { get; } =
        [.. zip.Entries.Where(entry => entry.FullName.StartsWith(BackupFile.TablesFolder, StringComparison.Ordinal)).Select(entry => Path.GetFileNameWithoutExtension(entry.Name))];

    public async Task<Stream> OpenTableAsync(string table, CancellationToken ct) =>
        new Counted(await (zip.GetEntry($"{BackupFile.TablesFolder}{table}.csv") ?? throw new BackupRefusedException("the backup lacks a file it lists")).OpenAsync(ct), this);

    /// <summary>Reads every table from its first to its last byte, as a restore would, and compares the rows with what the backup says it holds.</summary>
    public async Task ReadThroughAsync(CancellationToken ct)
    {
        var buffer = new byte[64 * 1024];
        foreach (var table in Tables)
        {
            var (lines, quoted) = (0L, false);
            try
            {
                await using var file = await OpenTableAsync(table, ct);
                for (int read; (read = await file.ReadAsync(buffer, ct)) > 0;)
                {
                    foreach (var letter in buffer.AsSpan(0, read))
                    {
                        // A line break inside quotes belongs to a value. A quote in a value is doubled, which changes nothing here.
                        quoted ^= letter == (byte)'"';
                        lines += letter == (byte)'\n' && !quoted ? 1 : 0;
                    }
                }
            }
            catch (InvalidDataException exception)
            {
                throw new BackupRefusedException($"the table {table} in the backup is damaged", exception);
            }

            // The first line has the columns' names.
            if (quoted || lines - 1 != Manifest.Tables[table])
            {
                throw new BackupRefusedException($"the table {table} in the backup doesn't hold the rows it says");
            }
        }
    }

    public ValueTask DisposeAsync() => zip.DisposeAsync();

    /// <summary>Counts what is really unpacked, whatever the zip says about itself.</summary>
    private sealed class Counted(Stream inner, OpenedBackup backup) : Stream
    {
        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count) => Note(inner.Read(buffer, offset, count));

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
            Note(await inner.ReadAsync(buffer, cancellationToken));

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            ReadAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override async ValueTask DisposeAsync()
        {
            await inner.DisposeAsync();
            await base.DisposeAsync();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                inner.Dispose();
            }

            base.Dispose(disposing);
        }

        private int Note(int read) =>
            Interlocked.Add(ref backup._unpacked, read) <= MostUnpacked ? read : throw new BackupRefusedException("the file unpacks to far more than a backup holds");
    }
}
