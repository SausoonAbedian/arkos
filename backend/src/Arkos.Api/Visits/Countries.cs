using System.Net;
using System.Net.Sockets;
using MaxMind.Db;

namespace Arkos.Api.Visits;

/// <summary>Finds the country of an address in a file in memory. The address goes nowhere and is not kept.</summary>
public sealed class Countries(IConfiguration config)
{
    /// <summary>The code for an address that isn't in the file, or while there is no file.</summary>
    public const string Unknown = "ZZ";

    /// <summary>During development every visitor has a private address. This makes them come from somewhere.</summary>
    private readonly string? _pretend = config["Countries:PretendCountry"] is { Length: 2 } code ? code.ToUpperInvariant() : null;

    private volatile Reader? _file;

    public DateTimeOffset? FileDate => _file is { } file ? new DateTimeOffset(DateTime.SpecifyKind(file.Metadata.BuildDate, DateTimeKind.Utc)) : null;

    public string Find(IPAddress? address)
    {
        if (address is null)
        {
            return Unknown;
        }

        var plain = address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;
        if (IsPrivate(plain))
        {
            return _pretend ?? Unknown;
        }

        var found = _file?.Find<Dictionary<string, object>>(plain);
        return found?.GetValueOrDefault("country") is Dictionary<string, object> country && country.GetValueOrDefault("iso_code") is string { Length: 2 } code ? code : Unknown;
    }

    /// <summary>Reads the file and uses it from now on. Throws if it isn't a usable one, and then keeps the old one.</summary>
    public void Use(byte[] file)
    {
        using var stream = new MemoryStream(file);
        var reader = new Reader(stream);
        if (!reader.Metadata.DatabaseType.EndsWith("Country", StringComparison.Ordinal))
        {
            throw new InvalidDataException($"Expected a country file, not {reader.Metadata.DatabaseType}.");
        }

        _file = reader;
    }

    private static bool IsPrivate(IPAddress address)
    {
        if (IPAddress.IsLoopback(address) || address.IsIPv6LinkLocal || address.IsIPv6UniqueLocal)
        {
            return true;
        }

        return address.AddressFamily == AddressFamily.InterNetwork && address.GetAddressBytes() is var b
            && (b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and < 32) || (b[0] == 192 && b[1] == 168));
    }
}
