using System.Data;
using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Arkos.Api.Photos;
using Npgsql;

namespace Arkos.Api.Backups;

/// <summary>The small file in every backup that says what it is.</summary>
/// <param name="Format">How the zip is laid out. Only <see cref="CurrentFormat"/> exists so far.</param>
/// <param name="MadeAt">The moment the backup shows the site at.</param>
/// <param name="Version">The site's version then, as its footer showed it.</param>
/// <param name="Database">The last database update the site had then. It decides which updates an older backup still needs.</param>
/// <param name="Tables">How many rows each table's file holds.</param>
/// <param name="Photos">How many photos it holds, each in two sizes.</param>
public sealed record BackupManifest(int Format, DateTimeOffset MadeAt, string Version, string Database, IReadOnlyDictionary<string, long> Tables, int Photos)
{
    public const int CurrentFormat = 1;
    public const string FileName = "backup.json";
}

/// <summary>A backup that can't be used, with the reason in words for the page and the log.</summary>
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
/// What a backup's zip looks like: "backup.json", one "tables/Name.csv" for each table, and "photos/id/size.webp". It
/// holds data only, never commands, so a forged file can't make the database do anything.
/// </summary>
public static partial class BackupFile
{
    public const string TablesFolder = "tables/";
    public const string PhotosFolder = "photos/";

    /// <summary>
    /// Tables that never go into a backup and are never touched by a restore: the Admin account, the keys that protect
    /// the sign-in, and the list of database updates. So a backup can't sign anyone in, and a restore can't sign the admin out.
    /// </summary>
    public static bool IsKeptOut(string table)
    {
        ArgumentNullException.ThrowIfNull(table);
        return table.StartsWith("AspNet", StringComparison.Ordinal) || table == "DataProtectionKeys" || table.StartsWith("__EF", StringComparison.Ordinal);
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
    /// Writes the site as it is at one moment: every table as it was when this began, whatever changes meanwhile.
    /// </summary>
    /// <param name="output">Where the zip goes. It is written from start to end, never backwards.</param>
    /// <param name="connectionString">The site's database.</param>
    /// <param name="photos">Where the pictures are.</param>
    /// <param name="version">The site's version.</param>
    /// <param name="madeAt">Now.</param>
    /// <param name="ct">Stops it.</param>
    public static async Task<BackupManifest> WriteAsync(Stream output, string connectionString, PhotoStorage photos, string version, DateTimeOffset madeAt, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(photos);
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var moment = await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var database = await ValueAsync<string>(connection, """SELECT "MigrationId" FROM "__EFMigrationsHistory" ORDER BY "MigrationId" DESC LIMIT 1""", ct);
        var rows = new SortedDictionary<string, long>(StringComparer.Ordinal);
        var stored = 0;

        await using (var zip = await ZipArchive.CreateAsync(output, ZipArchiveMode.Create, leaveOpen: true, entryNameEncoding: null, ct))
        {
            foreach (var table in await TablesAsync(connection, ct))
            {
                rows[table] = await ValueAsync<long>(connection, $"SELECT count(*) FROM {Quoted(table)}", ct);
                await using var file = await zip.CreateEntry($"{TablesFolder}{table}.csv", CompressionLevel.Optimal).OpenAsync(ct);
                await using var text = new StreamWriter(file, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
                using var reader = await connection.BeginTextExportAsync($"COPY {Quoted(table)} TO STDOUT (FORMAT csv, HEADER true)", ct);
                var buffer = new char[32 * 1024];
                for (int read; (read = await reader.ReadAsync(buffer, ct)) > 0;)
                {
                    await text.WriteAsync(buffer.AsMemory(0, read), ct);
                }
            }

            foreach (var id in rows.ContainsKey("Photos") ? await IdsAsync(connection, ct) : [])
            {
                // Both sizes or none: half a photo is of no use.
                var sizes = new List<(string Size, Stream Content)>();
                try
                {
                    foreach (var size in PhotoStorage.Sizes)
                    {
                        if (await photos.OpenAsync(id, size, ct) is { } content)
                        {
                            sizes.Add((size, content));
                        }
                    }

                    if (sizes.Count != PhotoStorage.Sizes.Count)
                    {
                        continue;
                    }

                    foreach (var (size, content) in sizes)
                    {
                        await using var file = await zip.CreateEntry($"{PhotosFolder}{id:N}/{size}.webp", CompressionLevel.NoCompression).OpenAsync(ct);
                        await content.CopyToAsync(file, ct);
                    }

                    stored++;
                }
                finally
                {
                    foreach (var (_, content) in sizes)
                    {
                        await content.DisposeAsync();
                    }
                }
            }

            var manifest = new BackupManifest(BackupManifest.CurrentFormat, madeAt.ToUniversalTime(), version, database, rows, stored);
            await using var about = await zip.CreateEntry(BackupManifest.FileName, CompressionLevel.Optimal).OpenAsync(ct);
            await JsonSerializer.SerializeAsync(about, manifest, JsonSerializerOptions.Web, ct);
            return manifest;
        }
    }

    /// <summary>Opens an unlocked backup and checks that it is laid out as one. Its tables' content is checked when it is read.</summary>
    public static async Task<OpenedBackup> OpenAsync(string path, CancellationToken ct)
    {
        ZipArchive zip;
        try
        {
            zip = await ZipFile.OpenReadAsync(path, ct);
        }
        catch (Exception exception) when (exception is InvalidDataException or IOException or NotSupportedException)
        {
            throw new BackupRefusedException("the file is not an opened backup; a wrong backup key leaves it unreadable", exception);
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

            if (manifest is not { Format: BackupManifest.CurrentFormat, Version.Length: <= 60, Database.Length: <= 150, Tables: not null, Photos: >= 0 })
            {
                throw new BackupRefusedException("the backup is of a kind this version of the site doesn't know");
            }

            return new OpenedBackup(zip, manifest);
        }
        catch (Exception exception)
        {
            await zip.DisposeAsync();
            throw exception is JsonException ? new BackupRefusedException("the backup's description is damaged", exception) : exception;
        }
    }

    private static async Task<List<Guid>> IdsAsync(NpgsqlConnection connection, CancellationToken ct)
    {
        var ids = new List<Guid>();
        await using var command = new NpgsqlCommand("""SELECT "Id" FROM "Photos" ORDER BY "Id" """, connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            ids.Add(reader.GetGuid(0));
        }

        return ids;
    }

    [GeneratedRegex(@"^[A-Za-z_][A-Za-z0-9_]{0,62}\z")]
    private static partial Regex PlainName();

    [GeneratedRegex(@"^(backup\.json|tables/[A-Za-z_][A-Za-z0-9_]{0,62}\.csv|photos/[0-9a-f]{32}/(large|small)\.webp)\z")]
    private static partial Regex EntryName();
}

/// <summary>An unlocked backup that is laid out as it should be.</summary>
public sealed class OpenedBackup(ZipArchive zip, BackupManifest manifest) : IAsyncDisposable
{
    public const int MostFiles = 200_000;

    /// <summary>More than any real backup unpacks to. A file that claims to be small and unpacks to more is refused.</summary>
    public const long MostUnpacked = 8L * 1024 * 1024 * 1024;

    private long _unpacked;

    public BackupManifest Manifest => manifest;

    /// <summary>The tables it has a file for.</summary>
    public IReadOnlyList<string> Tables { get; } =
        [.. zip.Entries.Where(entry => entry.FullName.StartsWith(BackupFile.TablesFolder, StringComparison.Ordinal)).Select(entry => Path.GetFileNameWithoutExtension(entry.Name))];

    /// <summary>The photos it has both sizes of.</summary>
    public IReadOnlyList<Guid> Photos { get; } =
        [.. zip.Entries.Where(entry => entry.FullName.StartsWith(BackupFile.PhotosFolder, StringComparison.Ordinal))
            .GroupBy(entry => entry.FullName.Split('/')[1]).Where(sizes => sizes.Count() == PhotoStorage.Sizes.Count)
            .Select(sizes => Guid.ParseExact(sizes.Key, "N"))];

    public Task<Stream> OpenTableAsync(string table, CancellationToken ct) => OpenAsync($"{BackupFile.TablesFolder}{table}.csv", ct);

    public Task<Stream> OpenPhotoAsync(Guid id, string size, CancellationToken ct) => OpenAsync($"{BackupFile.PhotosFolder}{id:N}/{size}.webp", ct);

    public ValueTask DisposeAsync() => zip.DisposeAsync();

    private async Task<Stream> OpenAsync(string name, CancellationToken ct) =>
        new Counted(await (zip.GetEntry(name) ?? throw new BackupRefusedException("the backup lacks a file it lists")).OpenAsync(ct), this);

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
