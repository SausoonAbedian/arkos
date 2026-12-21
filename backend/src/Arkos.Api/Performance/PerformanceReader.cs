namespace Arkos.Api.Performance;

/// <summary>What one of the two apps did in a minute. In a chart's stretch each number is the highest that any of its minutes had.</summary>
/// <param name="NotFound">Answers 400 to 499. Only a single minute has it; a chart doesn't draw it.</param>
/// <param name="Failed">Answers 500 to 599.</param>
/// <param name="AnswerTime">The average in milliseconds, or nothing when there was no request.</param>
/// <param name="Processor">In % of what the app may use, like <paramref name="Memory"/>.</param>
public sealed record AppNumbers(double Requests, double? NotFound, double Failed, double? AnswerTime, double Processor, double? Memory);

/// <param name="Credits">The processor time the small server has saved up. It gets slow when they run out. In a stretch it is the lowest.</param>
public sealed record DatabaseNumbers(double Processor, double? Memory, double? Credits);

/// <summary>One point of the charts, or one minute. A part that Azure didn't measure then is missing, never zero.</summary>
/// <param name="Busiest">The minute of the stretch in which the website had the most requests.</param>
public sealed record Stretch(DateTimeOffset At, DateTimeOffset? Busiest, AppNumbers? Website, AppNumbers? Api, DatabaseNumbers? Database);

/// <param name="Available">False on every copy but the live site: Azure measures only that one.</param>
/// <param name="Problem">What Azure answered instead of numbers, in a few words.</param>
/// <param name="Oldest">Azure keeps nothing from before this moment.</param>
/// <param name="Minutes">How long one point of <paramref name="Points"/> is.</param>
/// <param name="Busiest">The minute of the whole range in which the website had the most requests.</param>
public sealed record PerformanceChart(
    bool Available, string? Problem, DateTimeOffset Now, DateTimeOffset Oldest, DateTimeOffset From, DateTimeOffset To, int Minutes, IReadOnlyList<Stretch> Points, DateTimeOffset? Busiest);

public sealed record PerformanceMinutes(string? Problem, IReadOnlyList<Stretch> Minutes);

/// <summary>
/// Turns Azure's numbers into what the Performance page draws. Requests, failed requests and answer times are always read minute by
/// minute, because Azure's own highest value of an hour is not the highest minute. Processor and memory are read in the chart's own
/// stretches, where Azure's highest value is right.
/// </summary>
public sealed class PerformanceReader(AzureNumbers azure, PerformanceSettings settings, TimeProvider clock) : IDisposable
{
    /// <summary>How long Azure keeps its numbers. An hour less, so a question never reaches behind it while it is being asked.</summary>
    private static readonly TimeSpan Kept = TimeSpan.FromDays(93) - TimeSpan.FromHours(1);
    private static readonly TimeSpan Shortest = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan Standard = TimeSpan.FromHours(6);

    /// <summary>
    /// One answer may hold 8 MB, and a month of single minutes of two numbers is about half of that. Thirty days are also a whole
    /// number of every stretch, so each part begins where a stretch begins.
    /// </summary>
    private static readonly TimeSpan MostAtOnce = TimeSpan.FromDays(30);

    /// <summary>Every status code by itself is five times as much, so a week at once.</summary>
    public static readonly TimeSpan MostInFull = TimeSpan.FromDays(7);

    private const int MostPoints = 750;
    private const string Failed = "statusCodeCategory eq '5xx'";
    private const string EveryStatus = "statusCodeCategory eq '*'";

    /// <summary>Azure allows many questions an hour, but a long range asks about twenty at once.</summary>
    private readonly SemaphoreSlim _few = new(4, 4);

    public bool Available => settings.Available;

    public void Dispose() => _few.Dispose();

    /// <summary>The range that will be answered: whole minutes, not before what Azure keeps and not after now.</summary>
    public (DateTimeOffset From, DateTimeOffset To, DateTimeOffset Now, DateTimeOffset Oldest) Range(DateTimeOffset? from, DateTimeOffset? to)
    {
        var now = Minute(clock.GetUtcNow());
        var oldest = now - Kept;
        var last = to is { } end && Minute(end) < now ? Minute(end) : now;
        last = last < oldest + Shortest ? oldest + Shortest : last;
        var first = from is { } start ? Minute(start) : last - Standard;
        first = first < oldest ? oldest : first > last - Shortest ? last - Shortest : first;
        return (first, last, now, oldest);
    }

    public async Task<PerformanceChart> ChartAsync(DateTimeOffset? from, DateTimeOffset? to, CancellationToken ct)
    {
        var (first, last, now, oldest) = Range(from, to);
        if (!Available)
        {
            return new PerformanceChart(false, null, now, oldest, first, last, 1, [], null);
        }

        var length = AzureNumbers.Stretches.FirstOrDefault(minutes => (last - first).TotalMinutes / minutes <= MostPoints, AzureNumbers.Stretches[^1]);
        // Stretches begin on the clock's own steps, so the same moment is always in the same one.
        first = new DateTimeOffset(first.Ticks - (first.Ticks % TimeSpan.FromMinutes(length).Ticks), TimeSpan.Zero);
        var count = (int)Math.Ceiling((last - first).TotalMinutes / length);
        try
        {
            var website = AppAsync(settings.Website!, first, last, length, count, ct);
            var api = AppAsync(settings.Api!, first, last, length, count, ct);
            var database = DatabaseAsync(first, last, length, count, ct);
            await Task.WhenAll(website, api, database);

            var points = new Stretch[count];
            DateTimeOffset? busiest = null;
            var most = -1d;
            for (var i = 0; i < count; i++)
            {
                points[i] = new Stretch(first.AddMinutes((double)i * length), website.Result.Busiest[i], website.Result.Numbers[i], api.Result.Numbers[i], database.Result[i]);
                if (points[i].Website is { } numbers && numbers.Requests > most)
                {
                    (most, busiest) = (numbers.Requests, points[i].Busiest);
                }
            }

            return new PerformanceChart(true, null, now, oldest, first, last, length, points, busiest);
        }
        catch (AzureSilentException silent)
        {
            return new PerformanceChart(true, silent.Said, now, oldest, first, last, length, [], null);
        }
    }

    /// <summary>Every minute of a range in full, with the answers 400 to 499 as well. At most <see cref="MostInFull"/> at once.</summary>
    public async Task<IReadOnlyList<Stretch>> MinutesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        var count = (int)(to - from).TotalMinutes;
        var website = AppInFullAsync(settings.Website!, from, to, count, ct);
        var api = AppInFullAsync(settings.Api!, from, to, count, ct);
        var database = DatabaseAsync(from, to, 1, count, ct);
        await Task.WhenAll(website, api, database);
        return [.. Enumerable.Range(0, count).Select(i => new Stretch(from.AddMinutes(i), null, website.Result[i], api.Result[i], database.Result[i]))];
    }

    private async Task<(AppNumbers?[] Numbers, DateTimeOffset?[] Busiest)> AppAsync(string app, DateTimeOffset from, DateTimeOffset to, int length, int count, CancellationToken ct)
    {
        var size = AskAsync(app, "UsageNanoCores,WorkingSetBytes", "maximum", from, to, length, null, ct);
        var minutes = AskAsync(app, "Requests,ResponseTime", "total,average", from, to, 1, null, ct);
        var failures = AskAsync(app, "Requests", "total", from, to, 1, Failed, ct);
        await Task.WhenAll(size, minutes, failures);

        var (requests, failed, time, busiest) = (new double[count], new double[count], new double?[count], new DateTimeOffset?[count]);
        Array.Fill(requests, -1);
        int At(AzurePoint point) => (int)((point.TimeStamp - from).TotalMinutes / length);
        foreach (var series in minutes.Result)
        {
            foreach (var point in series.Points)
            {
                var i = At(point);
                if (i < 0 || i >= count)
                {
                    continue;
                }

                if (series.Name == "Requests" && point.Total is { } total && total > requests[i])
                {
                    (requests[i], busiest[i]) = (total, point.TimeStamp);
                }
                else if (series.Name == "ResponseTime" && point.Average is { } average && !(average <= time[i]))
                {
                    time[i] = average;
                }
            }
        }

        foreach (var point in failures.Result.SelectMany(series => series.Points))
        {
            if (At(point) is var i and >= 0 && i < count && point.Total > failed[i])
            {
                failed[i] = point.Total.Value;
            }
        }

        var (processor, memory) = (Highest(size.Result, "UsageNanoCores", from, length, count), Highest(size.Result, "WorkingSetBytes", from, length, count));
        var numbers = new AppNumbers?[count];
        for (var i = 0; i < count; i++)
        {
            // Azure writes 0 requests for any minute, also one before the app existed. Only the processor tells that it was measured.
            numbers[i] = processor[i] is { } cores
                ? new AppNumbers(Math.Max(0, requests[i]), null, failed[i], Rounded(time[i], 0), OfProcessor(cores), OfMemory(memory[i]))
                : null;
            busiest[i] = numbers[i] is null ? null : busiest[i];
        }

        return (numbers, busiest);
    }

    private async Task<AppNumbers?[]> AppInFullAsync(string app, DateTimeOffset from, DateTimeOffset to, int count, CancellationToken ct)
    {
        var byStatus = AskAsync(app, "Requests", "total", from, to, 1, EveryStatus, ct);
        var rest = AskAsync(app, "ResponseTime,UsageNanoCores,WorkingSetBytes", "average,maximum", from, to, 1, null, ct);
        await Task.WhenAll(byStatus, rest);

        var (requests, notFound, failed) = (new double[count], new double[count], new double[count]);
        foreach (var series in byStatus.Result)
        {
            foreach (var point in series.Points)
            {
                var i = (int)(point.TimeStamp - from).TotalMinutes;
                if (i < 0 || i >= count || point.Total is not { } total)
                {
                    continue;
                }

                requests[i] += total;
                notFound[i] += series.Part == "4xx" ? total : 0;
                failed[i] += series.Part == "5xx" ? total : 0;
            }
        }

        var time = new double?[count];
        foreach (var point in rest.Result.Where(series => series.Name == "ResponseTime").SelectMany(series => series.Points))
        {
            if ((int)(point.TimeStamp - from).TotalMinutes is var i and >= 0 && i < count)
            {
                time[i] = point.Average;
            }
        }

        var (processor, memory) = (Highest(rest.Result, "UsageNanoCores", from, 1, count), Highest(rest.Result, "WorkingSetBytes", from, 1, count));
        return [.. Enumerable.Range(0, count).Select(i => processor[i] is { } cores
            ? new AppNumbers(requests[i], notFound[i], failed[i], Rounded(time[i], 0), OfProcessor(cores), OfMemory(memory[i]))
            : null)];
    }

    private async Task<DatabaseNumbers?[]> DatabaseAsync(DateTimeOffset from, DateTimeOffset to, int length, int count, CancellationToken ct)
    {
        var read = await AskAsync(settings.Database!, "cpu_percent,memory_percent,cpu_credits_remaining", "maximum,minimum", from, to, length, null, ct);
        var (processor, memory) = (Highest(read, "cpu_percent", from, length, count), Highest(read, "memory_percent", from, length, count));
        var credits = new double?[count];
        foreach (var point in read.Where(series => series.Name == "cpu_credits_remaining").SelectMany(series => series.Points))
        {
            if ((int)((point.TimeStamp - from).TotalMinutes / length) is var i and >= 0 && i < count)
            {
                credits[i] = point.Minimum;
            }
        }

        return [.. Enumerable.Range(0, count).Select(i => processor[i] is { } percent ? new DatabaseNumbers(Rounded(percent, 1)!.Value, Rounded(memory[i], 1), Rounded(credits[i], 1)) : null)];
    }

    private static double?[] Highest(IReadOnlyList<AzureSeries> read, string name, DateTimeOffset from, int length, int count)
    {
        var highest = new double?[count];
        foreach (var point in read.Where(series => series.Name == name).SelectMany(series => series.Points))
        {
            if ((int)((point.TimeStamp - from).TotalMinutes / length) is var i and >= 0 && i < count)
            {
                highest[i] = point.Maximum;
            }
        }

        return highest;
    }

    /// <summary>A range cut into pieces that Azure answers in one go.</summary>
    public static List<(DateTimeOffset From, DateTimeOffset To)> Parts(DateTimeOffset from, DateTimeOffset to, TimeSpan most)
    {
        var parts = new List<(DateTimeOffset, DateTimeOffset)>();
        for (var start = from; start < to; start += most)
        {
            parts.Add((start, start + most < to ? start + most : to));
        }

        return parts;
    }

    /// <summary>Azure answers about 31 days at most, whatever the length of a stretch, and silently leaves out what is older.</summary>
    private async Task<IReadOnlyList<AzureSeries>> AskAsync(string resource, string names, string kinds, DateTimeOffset from, DateTimeOffset to, int minutes, string? filter, CancellationToken ct)
    {
        var months = await Task.WhenAll(Parts(from, to, MostAtOnce).Select(part => OnceAsync(resource, names, kinds, part.From, part.To, minutes, filter, ct)));
        return [.. months.SelectMany(month => month)];
    }

    private async Task<IReadOnlyList<AzureSeries>> OnceAsync(string resource, string names, string kinds, DateTimeOffset from, DateTimeOffset to, int minutes, string? filter, CancellationToken ct)
    {
        await _few.WaitAsync(ct);
        try
        {
            return await azure.ReadAsync(resource, names, kinds, from, to, minutes, filter, ct);
        }
        finally
        {
            _few.Release();
        }
    }

    /// <summary>Azure counts the processor in billionths of one core.</summary>
    private double OfProcessor(double billionths) => Math.Round(billionths / (settings.Cores * 1e9) * 100, 1);

    private double? OfMemory(double? bytes) => Rounded(bytes / (settings.MemoryGigabytes * 1024 * 1024 * 1024) * 100, 1);

    private static double? Rounded(double? value, int places) => value is { } number ? Math.Round(number, places) : null;

    private static DateTimeOffset Minute(DateTimeOffset time) => new(time.UtcTicks - (time.UtcTicks % TimeSpan.TicksPerMinute), TimeSpan.Zero);
}
