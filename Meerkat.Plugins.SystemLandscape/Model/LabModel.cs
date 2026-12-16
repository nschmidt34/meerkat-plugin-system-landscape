namespace Meerkat.Plugins.SystemLandscape.Model;

/// <summary>How a part of the lab is doing, as the Laborkarte service names it.</summary>
public enum NodeState
{
    Unknown,
    On,
    Warn,
    Down,
    Off,
}

public enum JobState
{
    Run,
    Wait,
    Done,
}

public enum AlertLevel
{
    Info,
    Warn,
    Error,
}

/// <summary>The measurements of a node, as the summary of the service lists them.</summary>
public sealed record LabNodeStatus(
    string Id,
    string Label,
    string Kind,
    string Zone,
    double X,
    double Y,
    string? Color,
    NodeState State,
    string Message,
    double? Cpu,
    double? RamUsed,
    double? RamTotal,
    double? Gpu)
{
    /// <summary>Used memory in percent, when both numbers are known and sensible.</summary>
    public double? RamPercent => RamUsed is { } used && RamTotal is > 0 and var total ? Math.Clamp(used / total * 100, 0, 100) : null;

    public bool HasMeasurements => Cpu is not null || RamPercent is not null || Gpu is not null;
}

/// <summary>A session or an agent of Claude Code and the machines it works on.</summary>
public sealed record LabJob(
    string Id,
    string Name,
    string Label,
    string Kind,
    JobState State,
    IReadOnlyList<string> Targets,
    string Current,
    double? AgeSeconds)
{
    public bool IsSession => string.Equals(Kind, "session", StringComparison.OrdinalIgnoreCase);

    /// <summary>The parts of the machines the job works on, by their ids in the topology.</summary>
    public IReadOnlyList<string> Comps { get; init; } = [];

    /// <summary>The letter of the session the job belongs to; empty for a service that does not name one.</summary>
    public string Mark { get; init; } = string.Empty;

    /// <summary>The id of the job that sent this one off.</summary>
    public string Parent { get; init; } = string.Empty;

    public string ParentName { get; init; } = string.Empty;
}

public sealed record LabAlert(string Key, AlertLevel Level, string Title, string Text, DateTimeOffset Since);

public sealed record JobCounts(int Run, int Wait, int Done, int Sessions, int Agents);

public sealed record LabSummary(
    DateTimeOffset Time,
    int HostsOnline,
    int HostsTotal,
    JobCounts Jobs,
    IReadOnlyList<LabAlert> Alerts,
    IReadOnlyList<LabNodeStatus> Nodes,
    IReadOnlyList<LabJob> Active);
