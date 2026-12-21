using Arkos.Api.Backups;

namespace Arkos.IntegrationTests;

/// <summary>The lock on a backup file: what the site locks, the key opens, and nothing else does.</summary>
public sealed class BackupLockTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(65535)]
    [InlineData(65536)]
    [InlineData(65537)]
    [InlineData(131072)]
    [InlineData(300000)]
    public async Task A_locked_file_of_any_size_opens_with_its_key_and_holds_what_went_in(int size)
    {
        var key = new TestBackupKey();
        var content = Enumerable.Range(0, size).Select(i => (byte)(i % 251)).ToArray();

        Assert.Equal(content, key.Open(await LockAsync(key.Recipient, content)));
    }

    [Fact]
    public async Task Another_key_a_changed_file_and_a_file_that_was_cut_short_do_not_open()
    {
        var key = new TestBackupKey();
        var locked = await LockAsync(key.Recipient, new byte[100_000]);

        Assert.ThrowsAny<Exception>(() => new TestBackupKey().Open(locked));
        var changed = locked.ToArray();
        changed[^20_000] ^= 1;
        Assert.ThrowsAny<Exception>(() => key.Open(changed));
        Assert.ThrowsAny<Exception>(() => key.Open(locked[..^40_000]));
        // The file itself shows nothing of what it holds.
        Assert.Equal(-1, locked.AsSpan(2000).IndexOf(new byte[64]));
    }

    [Fact]
    public async Task Two_backups_of_the_same_content_are_locked_differently()
    {
        var key = new TestBackupKey();
        var content = new byte[1000];

        Assert.NotEqual(await LockAsync(key.Recipient, content), await LockAsync(key.Recipient, content));
    }

    [Fact]
    public void Only_a_whole_key_of_the_expected_kind_is_taken()
    {
        var recipient = new TestBackupKey().Recipient;

        Assert.Equal(recipient, BackupLock.Parse(recipient)?.Recipient);
        Assert.Null(BackupLock.Parse(null));
        Assert.Null(BackupLock.Parse(""));
        Assert.Null(BackupLock.Parse(recipient[..^1]));
        Assert.Null(BackupLock.Parse(recipient[..^1] + (recipient[^1] == 'q' ? 'p' : 'q')));
        Assert.Null(BackupLock.Parse(recipient.ToUpperInvariant()));
        Assert.Null(BackupLock.Parse(" " + recipient));
        // A key of the older kind, which the newest tools no longer make.
        Assert.Null(BackupLock.Parse("age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p"));
        // The key that opens, pasted by mistake where the locking half belongs.
        Assert.Null(BackupLock.Parse("AGE-SECRET-KEY-PQ-1QQPZRY9X8GF2TVDW0S3JN54KHCE6MUA7LQQPZRY9X8GF2TVDW0S3JN54KH"));
    }

    private static async Task<byte[]> LockAsync(string recipient, byte[] content)
    {
        using var file = new MemoryStream();
        await using var locked = await BackupLock.Parse(recipient)!.StartAsync(file, Ct);
        // In uneven pieces, some the way a zip writer hands them over.
        for (var at = 0; at < content.Length;)
        {
            var take = Math.Min(content.Length - at, 1 + (int)((at * 7919L) % 30000));
            if (take % 2 == 0)
            {
                await locked.WriteAsync(content.AsMemory(at, take), Ct);
            }
            else
            {
                locked.Write(content, at, take);
            }

            at += take;
        }

        await locked.FinishAsync(Ct);
        return file.ToArray();
    }
}
