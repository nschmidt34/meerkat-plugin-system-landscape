using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Map;

/// <summary>The everyday words of the simple view of the web page of the Laborkarte.</summary>
public static class Words
{
    /// <summary>The node that the web page calls "running around the clock".</summary>
    public const string ServerNodeId = "vm";

    /// <summary>Someone is at work here, not only passing through. A session on the notebook alone does not make it busy.</summary>
    public static bool IsBusy(string nodeId, IEnumerable<(LabJob Job, bool Via)> here) =>
        here.Any(each => !each.Via && each.Job.State == JobState.Run && (nodeId != MapLayout.EntryNodeId || !each.Job.IsSession));

    public static string Status(LabNode node, NodeState state, bool busy) => state switch
    {
        NodeState.Down => node.IsOutside ? "Nicht erreichbar" : "Gestört",
        NodeState.Warn => "Achtung",
        NodeState.Off => node.IsRemote ? "Nicht verbunden" : "Schläft",
        NodeState.Unknown => "Wird geprüft …",
        _ => busy ? "Arbeitet gerade" : node.Id == ServerNodeId ? "Läuft rund um die Uhr" : node.IsRemote ? "Verbunden" : node.IsOutside ? "Erreichbar" : "Bereit",
    };

    /// <summary>What the status means, in a sentence.</summary>
    public static string Sentence(LabNode node, NodeState state, bool busy) => state switch
    {
        NodeState.On when node.IsRemote && !busy => "Der Rechner am zweiten Standort meldet sich.",
        NodeState.Off when node.IsRemote => "Der Rechner am zweiten Standort ist aus oder offline.",
        NodeState.On => busy ? "Hier wird gerade gearbeitet." : node.IsOutside ? "Der Dienst ist erreichbar und antwortet." : "Der Rechner ist an und bereit.",
        NodeState.Warn => "Hier gibt es einen Hinweis. Die technischen Angaben unten zeigen, was genau.",
        NodeState.Down => node.IsOutside ? "Der Dienst antwortet nicht." : "Der Rechner antwortet nicht.",
        NodeState.Off => node.Kind == "device" ? "Das Gerät ist aus." : "Der Rechner ist aus oder schläft.",
        _ => "Der Zustand wird gerade geprüft.",
    };

    /// <summary>The symbol in the circle in front of the status.</summary>
    public static string StatusIcon(NodeState state) => state switch
    {
        NodeState.On => "check",
        NodeState.Warn => "bang",
        NodeState.Down => "cross",
        NodeState.Off => "moon",
        _ => "dots",
    };

    /// <summary>How busy a machine is, from one to four; null when nothing is measured.</summary>
    public static (int Level, string Word)? Load(double? cpu, double? gpu)
    {
        if (cpu is null && gpu is null)
        {
            return null;
        }

        var most = Math.Max(cpu ?? 0, gpu ?? 0);
        return most < 15 ? (1, "ruhig") : most < 50 ? (2, "aktiv") : most < 85 ? (3, "stark gefordert") : (4, "am Limit");
    }

    public static string Remaining(int minutes) =>
        minutes >= 60 ? $"noch {minutes / 60} Std. {minutes % 60} Min." : $"noch {minutes} Min.";

    public static string Ago(TimeSpan span) =>
        span.TotalSeconds < 3600 ? $"vor {Math.Max(1, (int)Math.Round(span.TotalMinutes))} Min."
        : span.TotalSeconds < 86400 ? $"vor {(int)Math.Round(span.TotalHours)} Std."
        : $"vor {(int)Math.Round(span.TotalDays)} Tg.";

    /// <summary>"zuletzt gemeldet vor 7 Tagen", for a machine or a device at another site.</summary>
    public static string LastSeen(DateTimeOffset? seen, DateTimeOffset now)
    {
        if (seen is not { } when)
        {
            return "noch nie gemeldet";
        }

        var span = now - when;
        var days = (int)Math.Round(span.TotalDays);
        return "zuletzt gemeldet " + (span.TotalSeconds < 86400 ? Ago(span) : days == 1 ? "vor 1 Tag" : $"vor {days} Tagen");
    }

    public static string Device(DeviceState state) => state switch
    {
        DeviceState.Up => "läuft",
        DeviceState.Off => "aus",
        DeviceState.Silent => "meldet sich nicht",
        _ => "wird geprüft",
    };

    public static string DevicesHeading(int count) => count == 1 ? "Virtuelles Testgerät" : "Virtuelle Testgeräte";

    public static string Helpers(int count) => count == 1 ? "1 Helfer" : $"{count} Helfer";

    /// <summary>Whether the parts of a node are listed by their groups, as the server in the cloud is.</summary>
    public static bool IsGrouped(LabNode node) =>
        node.Components.Any(part => part.Group.Length > 0 && part.Group is not ("Dienste" or "Bauteile"));
}
