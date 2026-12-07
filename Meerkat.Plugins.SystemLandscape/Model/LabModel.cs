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

/// <summary>A part of a machine, such as a service that runs on it.</summary>
public sealed record LabComponent(string Id, string Label)
{
    /// <summary>The name in everyday words; empty when the service has none.</summary>
    public string Plain { get; init; } = string.Empty;

    /// <summary>The heading the simple view files the part under, such as "Sicherungen".</summary>
    public string Group { get; init; } = string.Empty;

    /// <summary>A part that may be off without anything being wrong.</summary>
    public bool Optional { get; init; }

    public string PlainName => Plain.Length > 0 ? Plain : Label;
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

public sealed record LabZone(string Id, string Label, double X, double Y, double Width, double Height, string? Color)
{
    /// <summary>The name in everyday words; empty when the service has none.</summary>
    public string Plain { get; init; } = string.Empty;

    /// <summary>The id of the zone this one stands below, for a second site; empty for a zone in the row.</summary>
    public string Under { get; init; } = string.Empty;

    public string PlainName => Plain.Length > 0 ? Plain : Label;
}

/// <summary>A web address of a component. Only http and https, and never with a user name or a password.</summary>
public sealed record LabLink(string Label, Uri Url);

public sealed record LabNode(
    string Id,
    string Label,
    string Kind,
    string Zone,
    double X,
    double Y,
    string? Color,
    bool Small,
    string? Sub,
    string? Role,
    IReadOnlyList<LabLink> Links)
{
    public IReadOnlyList<LabComponent> Components { get; init; } = [];

    /// <summary>What the node is called, what it is for and the same in a few words, as the service says it for everybody.</summary>
    public string FriendlyName { get; init; } = string.Empty;

    public string FriendlyWhat { get; init; } = string.Empty;

    public string FriendlyShort { get; init; } = string.Empty;

    /// <summary>The name of the symbol of the node.</summary>
    public string Icon { get; init; } = string.Empty;

    /// <summary>Where the node stands in the simple view of the web page; only column and order count.</summary>
    public double? SimpleX { get; init; }

    public double? SimpleY { get; init; }

    /// <summary>A card twice as wide as the others.</summary>
    public bool Wide { get; init; }

    public string PlainName => FriendlyName.Length > 0 ? FriendlyName : Label;

    public string PlainShort => FriendlyShort.Length > 0 ? FriendlyShort : FriendlyWhat.Length > 0 ? FriendlyWhat : Sub ?? string.Empty;

    public bool IsNetwork => string.Equals(Kind, "network", StringComparison.OrdinalIgnoreCase);

    /// <summary>A machine at another site, which is connected or not: nobody can wake it.</summary>
    public bool IsRemote => string.Equals(Kind, "remote", StringComparison.OrdinalIgnoreCase);

    /// <summary>A service somewhere outside, which is reachable or not, rather than a machine that sleeps.</summary>
    public bool IsOutside => IsNetwork || string.Equals(Kind, "cloud", StringComparison.OrdinalIgnoreCase);
}

/// <param name="Bus">When set, a line bends at this x coordinate of the world on its way.</param>
public sealed record LabEdge(string A, string B, string Type, double? Bus, string? Label)
{
    public bool IsNetwork => string.Equals(Type, "link", StringComparison.OrdinalIgnoreCase);

    /// <summary>The label in everyday words.</summary>
    public string Plain { get; init; } = string.Empty;

    /// <summary>A line to a zone below another, which runs down between the zones.</summary>
    public bool Drop { get; init; }
}

public sealed record LabTopology(
    string Title,
    double WorldWidth,
    double WorldHeight,
    IReadOnlyList<LabZone> Zones,
    IReadOnlyList<LabNode> Nodes,
    IReadOnlyList<LabEdge> Edges);

public sealed record LabPrinter(string State, double Percent, int? RemainingMinutes)
{
    public bool IsPrinting => string.Equals(State, "RUNNING", StringComparison.OrdinalIgnoreCase);
}

public enum DeviceState
{
    Unknown,
    Up,
    Off,

    /// <summary>Its machine is on, but the device has not been heard of for a while.</summary>
    Silent,
}

/// <summary>A virtual test device that runs on a machine.</summary>
/// <param name="Seen">When it was last heard of.</param>
public sealed record LabDevice(string Name, DeviceState State, DateTimeOffset? Seen);

/// <summary>What /api/state tells about a node beyond the summary.</summary>
/// <param name="Parts">The parts of the node by id: "up" or "down".</param>
public sealed record LabNodeDetail(
    IReadOnlyDictionary<string, string> Parts,
    LabPrinter? Printer,
    double? UptimeSeconds,
    double? LatencyMilliseconds,
    IReadOnlyDictionary<string, DateTimeOffset> LastRuns)
{
    public IReadOnlyList<LabDevice> Devices { get; init; } = [];

    /// <summary>When a machine at another site was last heard of.</summary>
    public DateTimeOffset? Seen { get; init; }
}

/// <param name="Doing">What each job is doing, in everyday words, by its id.</param>
public sealed record LabState(IReadOnlyDictionary<string, LabNodeDetail> Nodes, IReadOnlyDictionary<string, string> Doing);

public enum ActivityState
{
    Done,
    Running,
    Warn,
    Error,
    Info,
}

/// <summary>
/// A line of "what is happening". Only the texts in everyday words are kept: never a command, a path or an output.
/// </summary>
/// <param name="JobId">Empty for a change of a node.</param>
/// <param name="NodeId">Set for a change of a node.</param>
public sealed record LabActivity(
    string Id,
    DateTimeOffset Time,
    string JobId,
    string Name,
    string? NodeId,
    string Text,
    IReadOnlyList<string> Targets,
    ActivityState State);
