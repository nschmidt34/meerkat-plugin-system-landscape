using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Map;

/// <summary>Where a job is shown: at a machine, at some of its parts, or only passing through.</summary>
public sealed record Workplace(string NodeId, IReadOnlyList<string> Comps, bool Via);

/// <summary>Who works where and who sent them, by the same rules as the web page of the Laborkarte.</summary>
public static class Crew
{
    public static bool IsOnDuty(LabJob job) => job.IsSession ? job.State == JobState.Run : job.State != JobState.Done;

    /// <summary>The last machine of the chain is where the work is done, those before it are only passed through.</summary>
    public static IReadOnlyList<Workplace> WorkplacesOf(LabJob job, IReadOnlyList<LabNode> nodes)
    {
        var known = nodes.Where(node => !IsClaude(node)).ToDictionary(node => node.Id);
        var targets = job.Targets.Where(known.ContainsKey).Distinct().ToList();
        if (targets.Count == 0)
        {
            // Without another machine a job works on the notebook.
            var home = nodes.FirstOrDefault(node => node.Id == MapLayout.EntryNodeId) ?? nodes.FirstOrDefault(IsClaude);
            return home is null ? [] : [new Workplace(home.Id, [], false)];
        }

        return targets.Select((target, index) =>
        {
            var comps = job.Comps.Where(comp => known[target].Components.Any(part => part.Id == comp)).ToList();
            return new Workplace(target, comps, index < targets.Count - 1 && comps.Count == 0);
        }).ToList();
    }

    public static bool IsClaude(LabNode node) => string.Equals(node.Kind, "claude", StringComparison.OrdinalIgnoreCase);

    /// <summary>An agent that another agent sent off.</summary>
    public static bool IsNested(LabJob job) => !job.IsSession && job.Parent.StartsWith("a:", StringComparison.Ordinal);

    public static string NameOf(LabJob job) => job.IsSession && job.Mark.Length > 0 ? $"Claude {job.Mark}" : job.Name;

    public static string SenderOf(LabJob job) =>
        IsNested(job) ? (job.ParentName.Length > 0 ? job.ParentName : "Helfer") : $"Claude {job.Mark}".TrimEnd();

    /// <summary>The second line under a figure: "von Claude A", "↳ von Nora" or, for a session, "dein Auftrag".</summary>
    public static string SenderText(LabJob job) =>
        job.IsSession ? "dein Auftrag" : $"{(IsNested(job) ? "↳ " : string.Empty)}von {SenderOf(job)}";

    /// <summary>From the user down to this job. A sender that has finished is named as such.</summary>
    public static string ChainOf(LabJob job, IReadOnlyList<LabJob> jobs)
    {
        var chain = new List<string> { NameOf(job) };
        var seen = new HashSet<string> { job.Id };
        for (var current = job; !current.IsSession;)
        {
            var parent = jobs.FirstOrDefault(each => each.Id == current.Parent);
            var session = jobs.FirstOrDefault(each => each.IsSession && each.Mark == current.Mark && current.Mark.Length > 0);
            if (parent is null && IsNested(current))
            {
                chain.Insert(0, $"{SenderOf(current)} (fertig)");
                parent = session;
            }

            parent ??= session;
            if (parent is null || !seen.Add(parent.Id))
            {
                if (current.Mark.Length > 0 && !chain[0].StartsWith("Claude ", StringComparison.Ordinal))
                {
                    chain.Insert(0, $"Claude {current.Mark}");
                }

                break;
            }

            chain.Insert(0, NameOf(parent));
            current = parent;
        }

        return "Du → " + string.Join(" → ", chain);
    }

    /// <summary>Those of one session together, the session first, then by name.</summary>
    internal static int Compare((LabJob Job, bool Via) a, (LabJob Job, bool Via) b)
    {
        var byMark = string.CompareOrdinal(a.Job.Mark, b.Job.Mark);
        if (byMark != 0)
        {
            return byMark;
        }

        var byKind = (a.Job.IsSession ? 0 : 1) - (b.Job.IsSession ? 0 : 1);
        return byKind != 0 ? byKind : string.Compare(a.Job.Name, b.Job.Name, StringComparison.OrdinalIgnoreCase);
    }
}
