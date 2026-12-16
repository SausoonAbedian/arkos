namespace Arkos.Api.Trackers;

/// <summary>A refresh that can't be finished, with the reason Admin shows.</summary>
public sealed class TrackerException : Exception
{
    public TrackerException(TrackerProblem problem, string message, Exception? inner = null)
        : base(message, inner) => Problem = problem;

    public TrackerProblem Problem { get; }
}
