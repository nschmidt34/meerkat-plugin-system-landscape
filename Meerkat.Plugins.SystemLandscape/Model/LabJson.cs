using System.Text.Json;

namespace Meerkat.Plugins.SystemLandscape.Model;

/// <summary>The service answered with something this plugin cannot read.</summary>
public sealed class LabFormatException(string message) : Exception(message);

/// <summary>
/// Reads the answer of /api/summary. What is missing or of the wrong kind is left out or
/// replaced by a default; an answer that is not an object of the expected shape at all is refused.
/// </summary>
public static class LabJson
{
    private const int MaxNodes = 500;
    private const int MaxItems = 1000;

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

    private static NodeState StateOf(string? state) => state?.ToLowerInvariant() switch
    {
        "on" => NodeState.On,
        "warn" => NodeState.Warn,
        "down" => NodeState.Down,
        "off" => NodeState.Off,
        _ => NodeState.Unknown,
    };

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
