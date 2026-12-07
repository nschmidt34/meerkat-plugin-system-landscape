using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape;

/// <summary>What the widget knows about the Laborkarte right now.</summary>
/// <param name="Summary">The last summary that was read, kept while a few requests fail.</param>
/// <param name="Topology">The layout of the map; null until it was read once.</param>
/// <param name="Failure">Why the last request failed, or None.</param>
/// <param name="FailureCount">How many requests in a row failed.</param>
/// <param name="FailingSince">When the first of these failed.</param>
/// <param name="ConfigProblem">What is wrong with the address in the settings, if anything.</param>
public sealed record InfrastructureSnapshot(
    LabSummary? Summary,
    LabTopology? Topology,
    ApiFailure Failure,
    string Message,
    int FailureCount,
    DateTimeOffset? FailingSince,
    DateTimeOffset? LastOk,
    string? ConfigProblem)
{
    /// <summary>A few requests in a row may fail without anybody being told: a restart of the service is no news.</summary>
    public const int FailuresBeforeReporting = 3;

    /// <summary>The parts of the machines and the printer; read only while the panel is open.</summary>
    public LabState? State { get; init; }

    /// <summary>What happened lately, oldest first; read only while the panel is open.</summary>
    public IReadOnlyList<LabActivity> Activity { get; init; } = [];

    public static InfrastructureSnapshot Empty { get; } = new(null, null, ApiFailure.None, string.Empty, 0, null, null, null);

    public bool IsConfigured => ConfigProblem is null;

    /// <summary>True once enough requests failed that the status bar says so.</summary>
    public bool IsUnreachable => IsConfigured && Failure != ApiFailure.None && FailureCount >= FailuresBeforeReporting;

    /// <summary>The summary to show, unless the service has been gone for long.</summary>
    public LabSummary? Current => IsUnreachable || !IsConfigured ? null : Summary;
}
