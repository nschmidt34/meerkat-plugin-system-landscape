using System.Text.Json;

namespace Meerkat.Plugins.SystemLandscape.Model;

/// <summary>The service answered with something this plugin cannot read.</summary>
public sealed class LabFormatException(string message) : Exception(message);

/// <summary>
/// Reads the answers of /api/summary, /api/topology, /api/state and /api/ticker. What is missing or of the wrong kind is left out or
/// replaced by a default; an answer that is not an object of the expected shape at all is refused.
/// </summary>
public static class LabJson
{
    private const int MaxNodes = 500;
    private const int MaxItems = 1000;
    private const int MaxDevices = 12;

    public static LabSummary ParseSummary(string json)
    {
        using var document = Open(json);
        var root = document.RootElement;
        var nodes = new List<LabNodeStatus>();
        foreach (var item in Items(root, "nodes", MaxNodes))
        {
            if (ParseNodeStatus(item) is { } node)
            {
                nodes.Add(node);
            }
        }

        var alerts = new List<LabAlert>();
        foreach (var item in Items(root, "alerts", MaxItems))
        {
            if (ParseAlert(item) is { } alert)
            {
                alerts.Add(alert);
            }
        }

        var jobs = new List<LabJob>();
        foreach (var item in Items(root, "active", MaxItems))
        {
            if (ParseJob(item) is { } job)
            {
                jobs.Add(job);
            }
        }

        var counts = root.TryGetProperty("jobs", out var jobCounts) && jobCounts.ValueKind == JsonValueKind.Object
            ? new JobCounts(Int(jobCounts, "run"), Int(jobCounts, "wait"), Int(jobCounts, "done"), Int(jobCounts, "sessions"), Int(jobCounts, "agents"))
            : new JobCounts(
                jobs.Count(job => job.State == JobState.Run),
                jobs.Count(job => job.State == JobState.Wait),
                jobs.Count(job => job.State == JobState.Done),
                jobs.Count(job => job.IsSession),
                jobs.Count(job => !job.IsSession));

        // Machines and devices are counted the way the service counts them, if it did not say.
        var isMachine = (LabNodeStatus node) => node.Kind is "host" or "device";
        var total = Number(root, "hosts_total") is { } t ? (int)Math.Clamp(t, 0, int.MaxValue) : nodes.Count(isMachine);
        var online = Number(root, "hosts_online") is { } o
            ? (int)Math.Clamp(o, 0, int.MaxValue)
            : nodes.Count(node => isMachine(node) && node.State is NodeState.On or NodeState.Warn);
        return new LabSummary(Time(root, "t") ?? DateTimeOffset.UnixEpoch, online, total, counts, alerts, nodes, jobs);
    }

    public static LabTopology ParseTopology(string json)
    {
        using var document = Open(json);
        var root = document.RootElement;
        var zones = new List<LabZone>();
        foreach (var item in Items(root, "zones", MaxItems))
        {
            var rect = Numbers(item, "rect", 4);
            if (Text(item, "id") is { Length: > 0 } id && rect is not null && rect[2] > 0 && rect[3] > 0)
            {
                zones.Add(new LabZone(id, Text(item, "label") ?? id, rect[0], rect[1], rect[2], rect[3], Text(item, "color"))
                {
                    Plain = Text(item, "plain") ?? string.Empty,
                    Under = Text(item, "under") ?? string.Empty,
                });
            }
        }

        var nodes = new List<LabNode>();
        foreach (var item in Items(root, "nodes", MaxNodes))
        {
            var pos = Numbers(item, "pos", 2);
            if (Text(item, "id") is { Length: > 0 } id && pos is not null)
            {
                var friendly = item.TryGetProperty("friendly", out var words) && words.ValueKind == JsonValueKind.Object ? words : default;
                var simple = Numbers(item, "spos", 2);
                nodes.Add(new LabNode(
                    id,
                    Text(item, "label") ?? id,
                    Text(item, "kind") ?? string.Empty,
                    Text(item, "zone") ?? string.Empty,
                    pos[0],
                    pos[1],
                    Text(item, "color"),
                    Bool(item, "small"),
                    Text(item, "sub"),
                    Text(item, "role"),
                    Links(item))
                {
                    Components = Components(item),
                    FriendlyName = Text(friendly, "name") ?? string.Empty,
                    FriendlyWhat = Text(friendly, "what") ?? string.Empty,
                    FriendlyShort = Text(friendly, "short") ?? string.Empty,
                    Icon = Text(item, "icon") ?? string.Empty,
                    SimpleX = simple?[0],
                    SimpleY = simple?[1],
                    Wide = Bool(item, "wide"),
                });
            }
        }

        var edges = new List<LabEdge>();
        foreach (var item in Items(root, "edges", MaxItems))
        {
            if (Text(item, "a") is { Length: > 0 } a && Text(item, "b") is { Length: > 0 } b)
            {
                edges.Add(new LabEdge(a, b, Text(item, "type") ?? "link", Number(item, "bus"), Text(item, "label")) { Plain = Text(item, "plain") ?? string.Empty, Drop = Bool(item, "drop") });
            }
        }

        var world = Numbers(root, "world", 2);
        var width = world is { } w && w[0] > 0 ? w[0] : BoundOf(zones, nodes, true);
        var height = world is { } h && h[1] > 0 ? h[1] : BoundOf(zones, nodes, false);
        if (nodes.Count == 0)
        {
            throw new LabFormatException("Die Laborkarte nennt keine Knoten.");
        }

        return new LabTopology(Text(root, "title") ?? "Infrastruktur", width, height, zones, nodes, edges);
    }

    /// <summary>Reads of /api/state only what the page shows beyond the summary; commands and processes are left alone.</summary>
    public static LabState ParseState(string json)
    {
        using var document = Open(json);
        var root = document.RootElement;
        var nodes = new Dictionary<string, LabNodeDetail>();
        foreach (var (id, item) in Members(root, "nodes", MaxNodes))
        {
            var parts = new Dictionary<string, string>();
            if (item.TryGetProperty("comp", out var comp) && comp.ValueKind == JsonValueKind.Object)
            {
                foreach (var part in comp.EnumerateObject().Take(MaxItems))
                {
                    if (part.Value.ValueKind == JsonValueKind.String)
                    {
                        parts[part.Name] = part.Value.GetString()!;
                    }
                }
            }

            var runs = new Dictionary<string, DateTimeOffset>();
            foreach (var (part, info) in Members(item, "compinfo", MaxItems))
            {
                if (Time(info, "last") is { } last)
                {
                    runs[part] = last;
                }
            }

            LabPrinter? printer = null;
            var hasDetail = item.TryGetProperty("detail", out var detail) && detail.ValueKind == JsonValueKind.Object;
            if (hasDetail && detail.TryGetProperty("printer", out var print) && print.ValueKind == JsonValueKind.Object
                && Text(print, "gcode_state") is { } state)
            {
                var left = Positive(print, "remaining_min");
                printer = new LabPrinter(state, Percent(print, "percent") ?? 0, left is { } minutes ? (int)Math.Min(minutes, 100000) : null);
            }

            var metrics = item.TryGetProperty("metrics", out var measured) && measured.ValueKind == JsonValueKind.Object ? measured : default;
            nodes[id] = new LabNodeDetail(
                parts,
                printer,
                metrics.ValueKind == JsonValueKind.Object ? Positive(metrics, "uptime") : null,
                metrics.ValueKind == JsonValueKind.Object ? Positive(metrics, "ms") : null,
                runs)
            {
                Devices = hasDetail ? Devices(detail) : [],
                Seen = hasDetail ? Time(detail, "seen") : null,
            };
        }

        var doing = new Dictionary<string, string>();
        foreach (var job in Items(root, "jobs", MaxItems))
        {
            if (Text(job, "id") is { Length: > 0 } id && Text(job, "doing") is { Length: > 0 } text)
            {
                doing[id] = text;
            }
        }

        return new LabState(nodes, doing);
    }

    /// <summary>
    /// The events of /api/ticker as lines of "what is happening", oldest first, by the same rules as the simple view of
    /// the web page. The technical texts of the events are not read at all.
    /// </summary>
    public static IReadOnlyList<LabActivity> ParseTicker(string json)
    {
        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 16 });
        }
        catch (JsonException)
        {
            throw new LabFormatException("Die Antwort der Laborkarte ist kein gültiges JSON.");
        }

        using (document)
        {
            if (document.RootElement.ValueKind != JsonValueKind.Array)
            {
                throw new LabFormatException("Die Antwort der Laborkarte ist keine Liste.");
            }

            var lines = new List<LabActivity>();
            var byId = new Dictionary<string, int>();
            foreach (var item in document.RootElement.EnumerateArray().Take(MaxItems * 2))
            {
                if (item.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                var type = Text(item, "type");
                var id = Text(item, "id") ?? string.Empty;
                if (type == "result")
                {
                    if (byId.TryGetValue(id, out var index))
                    {
                        lines[index] = lines[index] with { State = Bool(item, "err") ? ActivityState.Error : ActivityState.Done };
                    }

                    continue;
                }

                var time = Time(item, "t") ?? DateTimeOffset.UnixEpoch;
                var plain = Text(item, "plain") ?? string.Empty;
                // A helper without a name is addressed by its id, which tells nobody anything.
                var to = Text(item, "to") is { } receiver && !(receiver.Length >= 12 && receiver.All(char.IsAsciiHexDigit)) ? receiver : "einem Helfer";
                string? nodeId = null;
                string text;
                var state = ActivityState.Info;
                var targets = new List<string>();
                if (type == "node")
                {
                    nodeId = Text(item, "node");
                    if (string.IsNullOrEmpty(nodeId))
                    {
                        continue;
                    }

                    (state, text) = Text(item, "to") switch
                    {
                        "on" => (ActivityState.Done, "ist jetzt bereit"),
                        "warn" => (ActivityState.Warn, "braucht Aufmerksamkeit"),
                        "down" => (ActivityState.Error, "ist gestört"),
                        "off" => (ActivityState.Warn, "schläft jetzt"),
                        _ => (ActivityState.Info, "hat den Zustand gewechselt"),
                    };
                }
                else
                {
                    switch (Text(item, "kind"))
                    {
                        case "tool":
                            state = ActivityState.Running;
                            text = plain.Length > 0 ? plain : "arbeitet";
                            if (item.TryGetProperty("targets", out var list) && list.ValueKind == JsonValueKind.Array)
                            {
                                targets.AddRange(list.EnumerateArray().Take(20).Where(each => each.ValueKind == JsonValueKind.String).Select(each => each.GetString()!));
                            }

                            break;
                        case "spawn":
                            text = to == "einem Helfer" ? "beauftragt einen Helfer" : $"beauftragt einen Helfer: {to}";
                            break;
                        case "msg":
                            text = $"spricht sich mit {to} ab";
                            break;
                        case "done":
                            state = ActivityState.Done;
                            text = "ist fertig";
                            break;
                        case "prompt":
                            text = plain.Length > 0 ? plain : "bekommt einen neuen Auftrag";
                            break;
                        case "notify":
                            state = ActivityState.Warn;
                            text = plain.Length > 0 ? plain : "meldet etwas";
                            break;
                        default:
                            continue;
                    }
                }

                if (id.Length > 0)
                {
                    byId[id] = lines.Count;
                }

                lines.Add(new LabActivity(id, time, Text(item, "job") ?? string.Empty, Text(item, "name") ?? string.Empty, nodeId, text, targets, state));
            }

            return lines;
        }
    }

    /// <summary>Whether the text is a web address that may be opened: http or https, absolute, without credentials.</summary>
    public static bool TryParseWebAddress(string? text, out Uri address)
    {
        address = null!;
        if (string.IsNullOrWhiteSpace(text)
            || !Uri.TryCreate(text.Trim(), UriKind.Absolute, out var parsed)
            || (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps)
            || parsed.UserInfo.Length > 0
            || parsed.Host.Length == 0)
        {
            return false;
        }

        address = parsed;
        return true;
    }

    private static JsonDocument Open(string json)
    {
        try
        {
            var document = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 16 });
            if (document.RootElement.ValueKind != JsonValueKind.Object)
            {
                document.Dispose();
                throw new LabFormatException("Die Antwort der Laborkarte ist kein JSON-Objekt.");
            }

            return document;
        }
        catch (JsonException)
        {
            throw new LabFormatException("Die Antwort der Laborkarte ist kein gültiges JSON.");
        }
    }

    private static LabNodeStatus? ParseNodeStatus(JsonElement item)
    {
        var pos = Numbers(item, "pos", 2);
        if (Text(item, "id") is not { Length: > 0 } id || pos is null)
        {
            return null;
        }

        return new LabNodeStatus(
            id,
            Text(item, "label") ?? id,
            Text(item, "kind") ?? string.Empty,
            Text(item, "zone") ?? string.Empty,
            pos[0],
            pos[1],
            Text(item, "color"),
            StateOf(Text(item, "state")),
            Text(item, "msg") ?? string.Empty,
            Percent(item, "cpu"),
            Positive(item, "ram_used"),
            Positive(item, "ram_total"),
            Percent(item, "gpu"));
    }

    private static LabAlert? ParseAlert(JsonElement item)
    {
        var title = Text(item, "title");
        if (string.IsNullOrWhiteSpace(title))
        {
            return null;
        }

        var level = Text(item, "severity")?.ToLowerInvariant() switch
        {
            "error" => AlertLevel.Error,
            "warn" or "warning" => AlertLevel.Warn,
            _ => AlertLevel.Info,
        };
        return new LabAlert(Text(item, "key") ?? title, level, title, Text(item, "text") ?? string.Empty, Time(item, "since") ?? DateTimeOffset.UnixEpoch);
    }

    private static LabJob? ParseJob(JsonElement item)
    {
        if (Text(item, "id") is not { Length: > 0 } id)
        {
            return null;
        }

        var state = Text(item, "state")?.ToLowerInvariant() switch
        {
            "run" => JobState.Run,
            "wait" => JobState.Wait,
            _ => JobState.Done,
        };
        var targets = new List<string>();
        if (item.TryGetProperty("targets", out var list) && list.ValueKind == JsonValueKind.Array)
        {
            foreach (var target in list.EnumerateArray().Take(MaxNodes))
            {
                if (target.ValueKind == JsonValueKind.String && target.GetString() is { Length: > 0 } name && !targets.Contains(name))
                {
                    targets.Add(name);
                }
            }
        }

        var comps = new List<string>();
        if (item.TryGetProperty("comps", out var parts) && parts.ValueKind == JsonValueKind.Array)
        {
            foreach (var part in parts.EnumerateArray().Take(MaxNodes))
            {
                if (part.ValueKind == JsonValueKind.String && part.GetString() is { Length: > 0 } comp && !comps.Contains(comp))
                {
                    comps.Add(comp);
                }
            }
        }

        var jobName = Text(item, "name") ?? id;
        var mark = Text(item, "mark") is { Length: > 0 } letter && char.IsAsciiLetter(letter[0]) ? char.ToUpperInvariant(letter[0]).ToString() : string.Empty;
        return new LabJob(id, jobName, Text(item, "label") ?? jobName, Text(item, "kind") ?? string.Empty, state, targets, Text(item, "current") ?? string.Empty, Number(item, "age"))
        {
            Comps = comps,
            Mark = mark,
            Parent = Text(item, "parent") ?? string.Empty,
            ParentName = Text(item, "parent_name") ?? string.Empty,
        };
    }

    private static IReadOnlyList<LabDevice> Devices(JsonElement detail)
    {
        var devices = new List<LabDevice>();
        foreach (var device in Items(detail, "vdev", MaxDevices))
        {
            if (Text(device, "name") is { Length: > 0 } name)
            {
                var state = Text(device, "state") switch
                {
                    "up" => DeviceState.Up,
                    "off" => DeviceState.Off,
                    "silent" => DeviceState.Silent,
                    _ => DeviceState.Unknown,
                };
                devices.Add(new LabDevice(name, state, Time(device, "seen")));
            }
        }

        return devices;
    }

    private static IReadOnlyList<LabComponent> Components(JsonElement item)
    {
        var components = new List<LabComponent>();
        foreach (var component in Items(item, "components", 60))
        {
            if (Text(component, "id") is { Length: > 0 } id)
            {
                components.Add(new LabComponent(id, Text(component, "label") is { Length: > 0 } label ? label : id)
                {
                    Plain = Text(component, "pl") ?? string.Empty,
                    Group = Text(component, "sg") ?? string.Empty,
                    Optional = Bool(component, "optional"),
                });
            }
        }

        return components;
    }

    private static IReadOnlyList<LabLink> Links(JsonElement item)
    {
        var links = new List<LabLink>();
        foreach (var link in Items(item, "links", 50))
        {
            if (TryParseWebAddress(Text(link, "url"), out var address))
            {
                links.Add(new LabLink(Text(link, "label") is { Length: > 0 } label ? label : address.Host, address));
            }
        }

        return links;
    }

    private static NodeState StateOf(string? state) => state?.ToLowerInvariant() switch
    {
        "on" => NodeState.On,
        "warn" => NodeState.Warn,
        "down" => NodeState.Down,
        "off" => NodeState.Off,
        _ => NodeState.Unknown,
    };

    private static double BoundOf(List<LabZone> zones, List<LabNode> nodes, bool horizontal)
    {
        var bound = horizontal
            ? Math.Max(zones.Select(zone => zone.X + zone.Width).DefaultIfEmpty(0).Max(), nodes.Select(node => node.X).DefaultIfEmpty(0).Max())
            : Math.Max(zones.Select(zone => zone.Y + zone.Height).DefaultIfEmpty(0).Max(), nodes.Select(node => node.Y).DefaultIfEmpty(0).Max());
        return bound + 100;
    }

    private static IEnumerable<(string Name, JsonElement Value)> Members(JsonElement parent, string name, int limit)
    {
        if (parent.ValueKind != JsonValueKind.Object || !parent.TryGetProperty(name, out var map) || map.ValueKind != JsonValueKind.Object)
        {
            yield break;
        }

        foreach (var member in map.EnumerateObject().Take(limit))
        {
            if (member.Value.ValueKind == JsonValueKind.Object)
            {
                yield return (member.Name, member.Value);
            }
        }
    }

    private static IEnumerable<JsonElement> Items(JsonElement parent, string name, int limit)
    {
        if (parent.ValueKind != JsonValueKind.Object || !parent.TryGetProperty(name, out var list) || list.ValueKind != JsonValueKind.Array)
        {
            yield break;
        }

        foreach (var item in list.EnumerateArray().Take(limit))
        {
            if (item.ValueKind == JsonValueKind.Object)
            {
                yield return item;
            }
        }
    }

    private static string? Text(JsonElement parent, string name) =>
        parent.ValueKind == JsonValueKind.Object && parent.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static bool Bool(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.True;

    private static double? Number(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number) && double.IsFinite(number)
            ? number
            : null;

    private static int Int(JsonElement parent, string name) => Number(parent, name) is { } number ? (int)Math.Clamp(number, 0, int.MaxValue) : 0;

    private static double? Percent(JsonElement parent, string name) => Number(parent, name) is { } number ? Math.Clamp(number, 0, 100) : null;

    private static double? Positive(JsonElement parent, string name) => Number(parent, name) is >= 0 and var number ? number : null;

    private static DateTimeOffset? Time(JsonElement parent, string name) =>
        Number(parent, name) is { } seconds && seconds is > 0 and < 4e9
            ? DateTimeOffset.FromUnixTimeMilliseconds((long)(seconds * 1000))
            : null;

    private static double[]? Numbers(JsonElement parent, string name, int count)
    {
        if (!parent.TryGetProperty(name, out var list) || list.ValueKind != JsonValueKind.Array || list.GetArrayLength() < count)
        {
            return null;
        }

        var result = new double[count];
        var index = 0;
        foreach (var value in list.EnumerateArray().Take(count))
        {
            if (value.ValueKind != JsonValueKind.Number || !value.TryGetDouble(out result[index]) || !double.IsFinite(result[index]))
            {
                return null;
            }

            index++;
        }

        return result;
    }
}
