using System.Security.Cryptography;
using System.Text;
using Org.BouncyCastle.Crypto.Digests;
using Org.BouncyCastle.Crypto.Kems;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Math.EC.Rfc7748;

namespace Arkos.IntegrationTests;

/// <summary>
/// What the person's side of a backup key does, which the site itself never can: it makes a key, and opens a file that was
/// locked with it (the format "age" with a post-quantum key). Written apart from the site's own code, from the format's rules.
/// </summary>
public sealed class TestBackupKey
{
    private const string Letters = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
    private const int Piece = 64 * 1024;
    private static readonly byte[] Suite = [.. "HPKE"u8, 0x64, 0x7a, 0x00, 0x01, 0x00, 0x03];

    private readonly MLKemPrivateKeyParameters _mlKem;
    private readonly byte[] _curve;
    private readonly byte[] _curvePublic = new byte[32];

    public TestBackupKey()
    {
        // The secret key is 32 random bytes, stretched into the two keys it stands for.
        var stretched = new byte[96];
        var shake = new ShakeDigest(256);
        shake.BlockUpdate(RandomNumberGenerator.GetBytes(32), 0, 32);
        shake.OutputFinal(stretched, 0, stretched.Length);
        _mlKem = MLKemPrivateKeyParameters.FromSeed(MLKemParameters.ml_kem_768, stretched[..64]);
        _curve = stretched[64..];
        X25519.ScalarMultBase(_curve, 0, _curvePublic, 0);
        Recipient = Bech32("age1pq", [.. _mlKem.GetPublicKeyEncoded(), .. _curvePublic]);
    }

    /// <summary>The half that locks, as the browser sends it to the site: "age1pq1…".</summary>
    public string Recipient { get; }

    /// <summary>Opens a locked file, and throws if it isn't whole or wasn't locked for this key.</summary>
    public byte[] Open(byte[] locked)
    {
        ArgumentNullException.ThrowIfNull(locked);
        var at = 0;
        string Line()
        {
            var end = Array.IndexOf(locked, (byte)'\n', at);
            var line = Encoding.ASCII.GetString(locked, at, end - at);
            at = end + 1;
            return line;
        }

        Assert.Equal("age-encryption.org/v1", Line());
        var stanza = Line().Split(' ');
        Assert.Equal(["->", "mlkem768x25519"], stanza[..2]);
        var share = Bytes(stanza[2]);
        var wrapped = Bytes(Line());
        var headEnd = at + 3;
        var last = Line();
        Assert.StartsWith("--- ", last, StringComparison.Ordinal);

        var first = new byte[32];
        var mlKem = new MLKemDecapsulator(MLKemParameters.ml_kem_768);
        mlKem.Init(_mlKem);
        mlKem.Decapsulate(share, 0, mlKem.EncapsulationLength, first, 0, first.Length);
        var second = new byte[32];
        Assert.True(X25519.CalculateAgreement(_curve, 0, share, mlKem.EncapsulationLength, second, 0));
        var hash = new Sha3Digest(256);
        foreach (var part in (byte[][])[first, second, share[mlKem.EncapsulationLength..], _curvePublic, @"\.//^\"u8.ToArray()])
        {
            hash.BlockUpdate(part, 0, part.Length);
        }

        var secret = new byte[32];
        hash.DoFinal(secret, 0);
        var context = (byte[])[0, .. Extract(null, "psk_id_hash", []), .. Extract(null, "info_hash", "age-encryption.org/mlkem768x25519"u8)];
        var from = Extract(secret, "secret", []);
        var fileKey = new byte[16];
        using (var wrap = new ChaCha20Poly1305(Expand(from, "key", context, 32)))
        {
            wrap.Decrypt(Expand(from, "base_nonce", context, 12), wrapped.AsSpan(0, 16), wrapped.AsSpan(16), fileKey);
        }

        var seal = HMACSHA256.HashData(HKDF.DeriveKey(HashAlgorithmName.SHA256, fileKey, 32, info: "header"u8.ToArray()), locked.AsSpan(0, headEnd));
        Assert.Equal(seal, Bytes(last[4..]));

        using var cipher = new ChaCha20Poly1305(HKDF.DeriveKey(HashAlgorithmName.SHA256, fileKey, 32, locked[at..(at + 16)], "payload"u8.ToArray()));
        at += 16;
        var open = new MemoryStream();
        var number = new byte[12];
        while (true)
        {
            var size = Math.Min(Piece + 16, locked.Length - at);
            Assert.True(size >= 16, "The file ends before its last piece.");
            number[11] = at + size == locked.Length ? (byte)1 : (byte)0;
            var piece = new byte[size - 16];
            cipher.Decrypt(number, locked.AsSpan(at, size - 16), locked.AsSpan(at + size - 16, 16), piece);
            open.Write(piece);
            at += size;
            if (number[11] == 1)
            {
                return open.ToArray();
            }

            for (var i = 10; i >= 0 && ++number[i] == 0; i--)
            {
            }
        }
    }

    private static byte[] Extract(byte[]? salt, string label, ReadOnlySpan<byte> input) =>
        HKDF.Extract(HashAlgorithmName.SHA256, [.. "HPKE-v1"u8, .. Suite, .. Encoding.ASCII.GetBytes(label), .. input], salt);

    private static byte[] Expand(byte[] from, string label, byte[] context, int length) =>
        HKDF.Expand(HashAlgorithmName.SHA256, from, length, [(byte)(length >> 8), (byte)length, .. "HPKE-v1"u8, .. Suite, .. Encoding.ASCII.GetBytes(label), .. context]);

    private static byte[] Bytes(string text) => Convert.FromBase64String(text.PadRight(text.Length + ((4 - (text.Length % 4)) % 4), '='));

    private static string Bech32(string name, byte[] bytes)
    {
        var words = new List<int>();
        var (held, bits) = (0, 0);
        foreach (var value in bytes)
        {
            (held, bits) = ((held << 8) | value, bits + 8);
            while (bits >= 5)
            {
                bits -= 5;
                words.Add((held >> bits) & 31);
            }

            held &= (1 << bits) - 1;
        }

        if (bits > 0)
        {
            words.Add((held << (5 - bits)) & 31);
        }

        var check = 1u;
        foreach (var value in name.Select(letter => letter >> 5).Append(0).Concat(name.Select(letter => letter & 31)).Concat(words).Concat(new int[6]))
        {
            var top = check >> 25;
            check = ((check & 0x1ffffff) << 5) ^ (uint)value;
            uint[] mix = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
            for (var bit = 0; bit < 5; bit++)
            {
                check ^= ((top >> bit) & 1) == 1 ? mix[bit] : 0;
            }
        }

        check ^= 1;
        return $"{name}1{string.Concat(words.Concat(Enumerable.Range(0, 6).Select(i => (int)(check >> (5 * (5 - i))) & 31)).Select(word => Letters[word]))}";
    }
}
