using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>
/// Reads answers of a real Laborkarte, saved as summary.json and topology.json in the folder that the
/// environment variable INFRASTRUCTURE_SAMPLES names. Without it these tests do nothing; the files are never part of
/// the repository.
/// </summary>
public class RealAnswerTests
{
    private static readonly string? Folder = Environment.GetEnvironmentVariable("INFRASTRUCTURE_SAMPLES");

    [Fact]
    public void RealAnswers_AreReadAndLaidOut()
    {
        if (Folder is null)
        {
            return;
        }

        var summary = LabJson.ParseSummary(File.ReadAllText(Path.Combine(Folder, "summary.json")));
        var topology = LabJson.ParseTopology(File.ReadAllText(Path.Combine(Folder, "topology.json")));

        Assert.NotEmpty(summary.Nodes);
        Assert.All(summary.Nodes, node => Assert.Contains(topology.Nodes, known => known.Id == node.Id));
        // In a page as large as a screen the map is seen as a whole; a large setup is drawn smaller, down to the smallest zoom.
        var state = LabJson.ParseState(File.ReadAllText(Path.Combine(Folder, "state.json")));
        var activity = LabJson.ParseTicker(File.ReadAllText(Path.Combine(Folder, "ticker.json")));
        var (whole, zoom) = MapLayout.Fit(topology, summary, 1470, 710, state, activity);
        Assert.True(whole.Height * zoom <= 710.5, $"{whole.Height * zoom} at zoom {zoom}");
        Assert.InRange(zoom, MapLayout.SmallestZoom, 1.0);
        Assert.False(whole.IsStacked);
        Assert.All(whole.Figures, figure => Assert.True(figure.Box.Bottom <= whole.Find(figure.NodeId)!.Box.Bottom));
        var cards = whole.Nodes.Select(node => node.Box).Append(whole.Activity!.Box).ToList();
        for (var i = 0; i < cards.Count; i++)
        {
            for (var j = i + 1; j < cards.Count; j++)
            {
                var (a, b) = (cards[i], cards[j]);
                Assert.False(a.X < b.Right && b.X < a.Right && a.Y < b.Bottom && b.Y < a.Bottom, $"{a} / {b}");
            }
        }

        foreach (var width in new[] { 432d, 592d, 900d })
        {
            var layout = MapLayout.Compute(topology, summary, width);
            Assert.Equal(topology.Nodes.Count - 1, layout.Nodes.Count);
            Assert.All(summary.Active.Where(job => job.State != JobState.Done), job =>
                Assert.All(job.Targets.Where(target => target != MapLayout.EntryNodeId && topology.Nodes.Any(node => node.Id == target && node.Kind != "claude")), target =>
                    Assert.Contains(layout.Routes, route => route.Job.Id == job.Id && route.TargetId == target)));
            var nodes = layout.Nodes;
            for (var i = 0; i < nodes.Count; i++)
            {
                for (var j = i + 1; j < nodes.Count; j++)
                {
                    var (a, b) = (nodes[i].Box, nodes[j].Box);
                    Assert.False(a.X < b.Right && b.X < a.Right && a.Y < b.Bottom && b.Y < a.Bottom, $"{nodes[i].Id} / {nodes[j].Id} at {width}");
                }
            }
        }
    }
}
