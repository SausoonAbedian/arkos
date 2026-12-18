namespace Arkos.Api.Visits;

public enum Device
{
    Desktop,
    Phone,
    Tablet,
}

/// <summary>
/// How often something was opened on one day, from one country, on one kind of device. There is no row for a single
/// visit, and nothing here could lead back to a person.
/// </summary>
public sealed class VisitCount
{
    /// <summary>In UTC.</summary>
    public required DateOnly Day { get; init; }

    /// <summary>A page, such as "/resume", or a download, such as "download:pdf".</summary>
    public required string What { get; init; }

    /// <summary>Two letters, or <see cref="Countries.Unknown"/>.</summary>
    public required string Country { get; init; }

    public required Device Device { get; init; }

    public required int Count { get; init; }
}
