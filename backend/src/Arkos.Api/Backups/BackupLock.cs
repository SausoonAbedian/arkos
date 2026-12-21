using System.Security.Cryptography;
using System.Text;
using Org.BouncyCastle.Crypto.Digests;
using Org.BouncyCastle.Crypto.Kems;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Math.EC.Rfc7748;
using Org.BouncyCastle.Security;

namespace Arkos.Api.Backups;

/// <summary>
/// Locks a file in the open format "age" (age-encryption.org/v1) for one post-quantum recipient, the kind its tools make
/// by default since 2026. This is the half that locks: nothing here can open a file, and the key that can never reaches
/// the server. The same file opens in the browser (the library "age-encryption") and with the program "age".
/// </summary>
public sealed class BackupLock
{
    /// <summary>How every such recipient starts.</summary>
    public const string Start = "age1pq1";

    private const int MlKemKey = 1184;
    private const int CurveKey = 32;
    private const string Letters = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
    private static readonly byte[] Suite = [.. "HPKE"u8, 0x64, 0x7a, 0x00, 0x01, 0x00, 0x03];

    private readonly byte[] _key;

    private BackupLock(string recipient, byte[] key) => (Recipient, _key) = (recipient, key);

    /// <summary>As the browser sent it: "age1pq1…".</summary>
    public string Recipient { get; }

    /// <summary>Null unless this is a whole, undamaged recipient of the expected kind.</summary>
    public static BackupLock? Parse(string? recipient)
    {
        if (recipient is null || recipient.Length > 2100 || !recipient.StartsWith(Start, StringComparison.Ordinal))
        {
            return null;
        }

        // Bech32: a name, "1", then five bits a letter, the last six letters a checksum over all of it.
        var name = Start[..^1];
        var words = new int[recipient.Length - Start.Length];
        for (var i = 0; i < words.Length; i++)
        {
            if ((words[i] = Letters.IndexOf(recipient[Start.Length + i], StringComparison.Ordinal)) < 0)
            {
                return null;
            }
        }

        var check = 1u;
        foreach (var value in name.Select(letter => letter >> 5).Append(0).Concat(name.Select(letter => letter & 31)).Concat(words))
        {
            var top = check >> 25;
            check = ((check & 0x1ffffff) << 5) ^ (uint)value;
            uint[] mix = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
            for (var bit = 0; bit < 5; bit++)
            {
                check ^= ((top >> bit) & 1) == 1 ? mix[bit] : 0;
            }
        }

        if (check != 1 || words.Length < 6)
        {
            return null;
        }

        var key = new byte[MlKemKey + CurveKey];
        var (held, bits, at) = (0, 0, 0);
        foreach (var word in words.AsSpan(0, words.Length - 6))
        {
            (held, bits) = ((held << 5) | word, bits + 5);
            if (bits >= 8)
            {
                if (at == key.Length)
                {
                    return null;
                }

                bits -= 8;
                key[at++] = (byte)(held >> bits);
                held &= (1 << bits) - 1;
            }
        }

        return at == key.Length && held == 0 && bits < 5 ? new BackupLock(recipient, key) : null;
    }

    /// <summary>Writes the file's head to <paramref name="output"/> and returns where its content is written, to be locked on the way.</summary>
    public async Task<LockedStream> StartAsync(Stream output, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(output);
        var fileKey = RandomNumberGenerator.GetBytes(16);
        var (share, secret) = Encapsulate();
        var (wrapKey, wrapNonce) = Context(secret, "age-encryption.org/mlkem768x25519"u8);
        var wrapped = new byte[32];
        using (var wrap = new ChaCha20Poly1305(wrapKey))
        {
            wrap.Encrypt(wrapNonce, fileKey, wrapped.AsSpan(0, 16), wrapped.AsSpan(16));
        }

        var head = Encoding.ASCII.GetBytes($"age-encryption.org/v1\n-> mlkem768x25519 {Text(share)}\n{Text(wrapped)}\n---");
        var seal = HMACSHA256.HashData(HKDF.DeriveKey(HashAlgorithmName.SHA256, fileKey, 32, info: "header"u8.ToArray()), head);
        var salt = RandomNumberGenerator.GetBytes(16);
        await output.WriteAsync(head, ct);
        await output.WriteAsync(Encoding.ASCII.GetBytes($" {Text(seal)}\n"), ct);
        await output.WriteAsync(salt, ct);
        return new LockedStream(output, HKDF.DeriveKey(HashAlgorithmName.SHA256, fileKey, 32, salt, "payload"u8.ToArray()));
    }

    /// <summary>
    /// A secret only the recipient can work out again, and what they need for it. Two methods at once (ML-KEM-768 and
    /// X25519, joined as "X-Wing"), so it holds while either one does.
    /// </summary>
    private (byte[] Share, byte[] Secret) Encapsulate()
    {
        var random = new SecureRandom();
        var mlKem = new MLKemEncapsulator(MLKemParameters.ml_kem_768);
        mlKem.Init(new ParametersWithRandom(MLKemPublicKeyParameters.FromEncoding(MLKemParameters.ml_kem_768, _key[..MlKemKey]), random));
        var share = new byte[mlKem.EncapsulationLength + CurveKey];
        var first = new byte[mlKem.SecretLength];
        mlKem.Encapsulate(share, 0, mlKem.EncapsulationLength, first, 0, first.Length);

        var theirs = _key[MlKemKey..];
        var (own, second) = (new byte[CurveKey], new byte[CurveKey]);
        X25519.GeneratePrivateKey(random, own);
        X25519.ScalarMultBase(own, 0, share, mlKem.EncapsulationLength);
        if (!X25519.CalculateAgreement(own, 0, theirs, 0, second, 0))
        {
            throw new CryptographicException("The backup key's public half is not usable.");
        }

        var hash = new Sha3Digest(256);
        foreach (var part in (byte[][])[first, second, share[mlKem.EncapsulationLength..], theirs, @"\.//^\"u8.ToArray()])
        {
            hash.BlockUpdate(part, 0, part.Length);
        }

        var secret = new byte[32];
        hash.DoFinal(secret, 0);
        return (share, secret);
    }

    /// <summary>The key and nonce that HPKE (RFC 9180, base mode) makes of a shared secret, for a single message.</summary>
    private static (byte[] Key, byte[] Nonce) Context(byte[] secret, ReadOnlySpan<byte> info)
    {
        var context = (byte[])[0, .. Extract(null, "psk_id_hash", []), .. Extract(null, "info_hash", info)];
        var from = Extract(secret, "secret", []);
        return (Expand(from, "key", context, 32), Expand(from, "base_nonce", context, 12));
    }

    private static byte[] Extract(byte[]? salt, string label, ReadOnlySpan<byte> input) =>
        HKDF.Extract(HashAlgorithmName.SHA256, [.. "HPKE-v1"u8, .. Suite, .. Encoding.ASCII.GetBytes(label), .. input], salt);

    private static byte[] Expand(byte[] from, string label, byte[] context, int length) =>
        HKDF.Expand(HashAlgorithmName.SHA256, from, length, [(byte)(length >> 8), (byte)length, .. "HPKE-v1"u8, .. Suite, .. Encoding.ASCII.GetBytes(label), .. context]);

    private static string Text(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=');
}

/// <summary>
/// Locks what is written to it, 64 KiB at a time, each piece sealed and numbered, so nothing can be cut off, swapped or
/// changed unnoticed. <see cref="FinishAsync"/> marks the last piece; without it the file is refused as incomplete.
/// </summary>
public sealed class LockedStream(Stream output, byte[] key) : Stream
{
    private const int Piece = 64 * 1024;
    private const int Seal = 16;

    private readonly ChaCha20Poly1305 _cipher = new(key);
    private readonly byte[] _open = new byte[Piece];
    private readonly byte[] _locked = new byte[Piece + Seal];
    private readonly byte[] _number = new byte[12];
    private int _filled;
    private bool _finished;

    public override bool CanRead => false;

    public override bool CanSeek => false;

    public override bool CanWrite => !_finished;

    public override long Length => throw new NotSupportedException();

    public override long Position
    {
        get => throw new NotSupportedException();
        set => throw new NotSupportedException();
    }

    public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_finished, this);
        while (!buffer.IsEmpty)
        {
            // A full piece waits until more comes, because only then is it known not to be the last.
            if (_filled == Piece)
            {
                await output.WriteAsync(Lock(last: false), cancellationToken);
            }

            var take = Math.Min(Piece - _filled, buffer.Length);
            buffer[..take].CopyTo(_open.AsMemory(_filled));
            (_filled, buffer) = (_filled + take, buffer[take..]);
        }
    }

    public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
        WriteAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

    public override void Write(ReadOnlySpan<byte> buffer)
    {
        ObjectDisposedException.ThrowIf(_finished, this);
        while (!buffer.IsEmpty)
        {
            if (_filled == Piece)
            {
                output.Write(Lock(last: false).Span);
            }

            var take = Math.Min(Piece - _filled, buffer.Length);
            buffer[..take].CopyTo(_open.AsSpan(_filled));
            _filled += take;
            buffer = buffer[take..];
        }
    }

    public override void Write(byte[] buffer, int offset, int count) => Write(buffer.AsSpan(offset, count));

    /// <summary>Writes the last piece. Nothing can be written afterwards.</summary>
    public async Task FinishAsync(CancellationToken ct)
    {
        ObjectDisposedException.ThrowIf(_finished, this);
        await output.WriteAsync(Lock(last: true), ct);
        await output.FlushAsync(ct);
        _finished = true;
    }

    public override void Flush()
    {
    }

    public override Task FlushAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _cipher.Dispose();
            CryptographicOperations.ZeroMemory(_open);
        }

        base.Dispose(disposing);
    }

    private ReadOnlyMemory<byte> Lock(bool last)
    {
        _number[11] = last ? (byte)1 : (byte)0;
        _cipher.Encrypt(_number, _open.AsSpan(0, _filled), _locked.AsSpan(0, _filled), _locked.AsSpan(_filled, Seal));
        var written = _locked.AsMemory(0, _filled + Seal);
        _filled = 0;
        // The piece's number, counted up in the first eleven bytes.
        for (var i = 10; i >= 0 && ++_number[i] == 0; i--)
        {
        }

        return written;
    }
}
