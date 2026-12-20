namespace Arkos.Api.Visits;

/// <summary>Visits are counted on Armenia's clock, so "today" and "14:00" mean what they mean to the site's owner.</summary>
public static class ArmenianTime
{
    private static readonly TimeZoneInfo Zone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Yerevan");

    public static DateTime Now(TimeProvider clock)
    {
        ArgumentNullException.ThrowIfNull(clock);
        return TimeZoneInfo.ConvertTime(clock.GetUtcNow(), Zone).DateTime;
    }
}
