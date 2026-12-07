using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>The figures: who works where, and who sent them off.</summary>
public class AgentTests
{
    /// <summary>The machines of the samples, with letters, senders and parts as the service names them.</summary>
    internal static readonly string Summary = Samples.Summary[..Samples.Summary.IndexOf("\"active\": [", StringComparison.Ordinal)] + """
        "active": [
            {"id": "s:1", "name": "Claude", "label": "Write the report", "kind": "session", "state": "run", "targets": [], "mark": "A", "parent": null, "parent_name": ""},
            {"id": "a:nora", "name": "Nora", "label": "Publish", "kind": "agent", "state": "run", "targets": ["nas", "vm"], "comps": ["vm.git"], "mark": "A", "parent": "s:1", "parent_name": "Claude"},
            {"id": "a:ida", "name": "Ida", "label": "Changes", "kind": "agent", "state": "run", "targets": ["vm"], "mark": "A", "parent": "a:nora", "parent_name": "Nora"},
            {"id": "a:fiete", "name": "Fiete", "label": "Watch", "kind": "agent", "state": "wait", "targets": ["srv1"], "mark": "B", "parent": "a:gone", "parent_name": "Paul"},
            {"id": "a:done", "name": "Done", "label": "Done", "kind": "agent", "state": "done", "targets": ["srv1"], "mark": "B", "parent": "s:2", "parent_name": "Claude"}
          ]
        }
        """;

    private static readonly LabTopology Topology = LabJson.ParseTopology(Samples.Topology.Replace(
        "{\"id\": \"vm\", \"kind\": \"host\",",
        "{\"id\": \"vm\", \"components\": [{\"id\": \"vm.git\", \"label\": \"GitLab\"}], \"kind\": \"host\",",
        StringComparison.Ordinal));

    private static readonly LabSummary Parsed = LabJson.ParseSummary(Summary);

    [Fact]
    public void LettersSendersAndParts_AreRead()
    {
        var nora = Parsed.Active.Single(job => job.Name == "Nora");

        Assert.Equal(("A", "s:1", "Claude"), (nora.Mark, nora.Parent, nora.ParentName));
        Assert.Equal(["vm.git"], nora.Comps);
        Assert.Equal("GitLab", Assert.Single(Topology.Nodes.Single(node => node.Id == "vm").Components).Label);
    }

    [Fact]
    public void EveryFigureStandsWhereItWorks_AndSaysWhoSentIt()
    {
        var layout = MapLayout.Compute(Topology, Parsed, 1500);
        string[] At(string node) => [.. layout.Figures.Where(figure => figure.NodeId == node)
            .Select(figure => $"{Crew.NameOf(figure.Job)}|{Crew.SenderText(figure.Job)}|{figure.Via}")];

        Assert.Equal(["Claude A|dein Auftrag|False"], At("nb"));
        Assert.Equal(["Nora|von Claude A|True"], At("nas"));
        Assert.Equal(["Nora|von Claude A|False", "Ida|↳ von Nora|False"], At("vm"));
        Assert.Equal(["Fiete|↳ von Paul|False"], At("srv1"));
        Assert.Equal(["GitLab", "direkt am Gerät"], layout.Stations.Where(station => station.NodeId == "vm").Select(station => station.Label));
        Assert.Equal([("A", "Write the report", 2), ("B", "Auftrag B", 1)], layout.Legend.Select(entry => (entry.Mark, entry.Title, entry.Agents)));
        Assert.Equal("Du → Claude A → Paul (fertig) → Fiete".Replace("Claude A", "Claude B", StringComparison.Ordinal), Crew.ChainOf(Parsed.Active.Single(job => job.Name == "Fiete"), Parsed.Active));
    }

    [Theory]
    [InlineData(432)]
    [InlineData(900)]
    [InlineData(1500)]
    public void FiguresStayOnTheirCards_AndNothingCoversAnother(double width)
    {
        var layout = MapLayout.Compute(Topology, Parsed, width);

        foreach (var figure in layout.Figures)
        {
            var card = layout.Find(figure.NodeId)!.Box;
            Assert.True(figure.Box.X >= card.X && figure.Box.Right <= card.Right + 0.01 && figure.Box.Y >= card.Y && figure.Box.Bottom <= card.Bottom + 0.01);
        }

        var boxes = layout.Nodes.Select(node => node.Box).ToList();
        for (var i = 0; i < boxes.Count; i++)
        {
            for (var j = i + 1; j < boxes.Count; j++)
            {
                var (a, b) = (boxes[i], boxes[j]);
                Assert.False(a.X < b.Right && b.X < a.Right && a.Y < b.Bottom && b.Y < a.Bottom);
            }
        }
    }

    [Fact]
    public void ClaudeCodeIsPartOfTheNotebook_WithTheSessionsOnIt()
    {
        var layout = MapLayout.Compute(Topology, Parsed, 1500);

        Assert.Null(layout.Find("claude"));
        Assert.Equal("Workstation", layout.Find("nb")!.Title);
        Assert.Equal("Claude Code", layout.Rows.Single(row => row.NodeId == "nb" && row.Kind == MapRowKind.ClaudeHeader).Text);
        Assert.Equal("1 Auftrag   ·   3 Helfer   ·   3 arbeiten gerade", layout.Rows.Single(row => row.Kind == MapRowKind.ClaudeStats).Text);
        Assert.Equal("nb", layout.LegendNodeId);
        var card = layout.Find("nb")!.Box;
        Assert.All(layout.Legend, entry => Assert.True(entry.Box.Y >= card.Y && entry.Box.Bottom <= card.Bottom));
        Assert.DoesNotContain(layout.Zones, zone => zone.Zone.Id == "claude");
    }

    [Fact]
    public void AFullMap_IsStillSeenAsAWhole()
    {
        var many = Parsed with
        {
            Active = [.. Enumerable.Range(0, 30).Select(index => Parsed.Active[2] with { Id = "a:" + index, Name = "N" + index })],
        };

        var (layout, zoom) = MapLayout.Fit(Topology, many, 1470, 600);

        Assert.True(layout.Height * zoom <= 600.5);
        Assert.True(zoom >= MapLayout.SmallestZoom);
    }

    [Fact]
    public void MoreFiguresThanFit_AreCounted()
    {
        var many = Parsed with
        {
            Active = [.. Enumerable.Range(0, 20).Select(index => Parsed.Active[2] with { Id = "a:" + index, Name = "N" + index })],
        };

        var layout = MapLayout.Compute(Topology, many, 1500);

        Assert.Equal(MapLayout.MaxFigures - 1, layout.Figures.Count);
        Assert.Equal(20 - MapLayout.MaxFigures + 1, Assert.Single(layout.More).Count);
    }
}
