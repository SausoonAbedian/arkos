namespace Arkos.Api.Visits;

public enum Device
{
    Desktop,
    Phone,
    Tablet,
}

/// <summary>
/// How often something was opened in one hour, from one country, on one kind of device. There is no row for a single
/// visit, and nothing here could lead back to a person.
/// </summary>
public sealed class VisitCount
{
    /// <summary>What <see cref="Hour"/> holds in a row from before hours were counted.</summary>
    public const short NoHour = -1;

    /// <summary>In Armenia. In a row without an hour it is the day in UTC, as it was counted then.</summary>
    public required DateOnly Day { get; init; }

    /// <summary>0 to 23 in Armenia: 14 is everything from 14:00 to 14:59. <see cref="NoHour"/> in older rows, which only know their day.</summary>
    public required short Hour { get; init; }

    /// <summary>A page, such as "/resume", or a download, such as "download:pdf".</summary>
    public required string What { get; init; }

    /// <summary>Two letters, or <see cref="Countries.Unknown"/>.</summary>
    public required string Country { get; init; }

    public required Device Device { get; init; }

    public required int Count { get; init; }
}
