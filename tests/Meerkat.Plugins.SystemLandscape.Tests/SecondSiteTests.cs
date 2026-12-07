using Avalonia.Controls;
using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>Virtual test devices on the cards, and a machine at a second site in a frame below its zone.</summary>
public class SecondSiteTests
{
    private static readonly string TopologyJson = Samples.Topology
        .Replace("{\"id\": \"cloud\",", """
            {"id": "away", "label": "Second site · elsewhere", "plain": "Over there", "under": "lan", "rect": [450, 880, 450, 200], "color": "#fbbf24"},
            {"id": "cloud",
            """, StringComparison.Ordinal)
        .Replace("{\"id\": \"internet\", \"kind\": \"network\",", """
            {"id": "far", "kind": "remote", "label": "Far box", "zone": "away", "pos": [675, 980], "color": "#fbbf24", "icon": "laptop", "wide": true},
            {"id": "internet", "kind": "network",
            """, StringComparison.Ordinal)
        .Replace("{\"a\": \"internet\", \"b\": \"vm\",", """
            {"a": "internet", "b": "far", "type": "link", "drop": true},
            {"a": "internet", "b": "vm",
            """, StringComparison.Ordinal);

    // 1796575085 is the time of the sample summary: two minutes and seven days before it.
    private const string StateJson = """
        {"nodes": {
          "srv1": {"detail": {"vdev": [{"name": "Device 1", "state": "up", "seen": 1796574965}, {"name": "Larger one", "state": "silent", "seen": 1795970285}]}},
          "srv2": {"detail": {"vdev": [{"name": "Check device", "state": "unknown", "seen": null}]}},
          "far": {"detail": {"seen": 1795970285, "vdev": [{"name": "Device 1", "state": "off", "seen": 1795970285}, {"name": "Device 2", "state": "off"},
                                                       {"name": "Device 3", "state": "new word"}, {"state": "up"}, 7]}}
        }}
        """;

    private static readonly string SummaryJson = Samples.Summary.Replace("\"nodes\": [", """
        "nodes": [
            {"id": "far", "label": "Far box", "kind": "remote", "zone": "away", "pos": [675, 980], "state": "off", "msg": "not heard of"},
        """, StringComparison.Ordinal);

    private static readonly LabTopology Topology = LabJson.ParseTopology(TopologyJson);
    private static readonly LabSummary Summary = LabJson.ParseSummary(SummaryJson);
    private static readonly LabState State = LabJson.ParseState(StateJson);

    private static MapLayout Layout(double width = 1500, double height = 0, LabSummary? summary = null) =>
        MapLayout.Compute(Topology, summary ?? Summary, width, height, MapLayout.MaxFigures, State);

    [Fact]
    public void DevicesZoneBelowWideCardAndDropLine_AreRead()
    {
        Assert.Equal("lan", Topology.Zones.Single(zone => zone.Id == "away").Under);
        Assert.True(Topology.Nodes.Single(node => node.Id == "far") is { Wide: true, IsRemote: true });
        Assert.True(Topology.Edges.Single(edge => edge.B == "far").Drop);
        Assert.Equal(
            [("Device 1", DeviceState.Off), ("Device 2", DeviceState.Off), ("Device 3", DeviceState.Unknown)],
            State.Nodes["far"].Devices.Select(device => (device.Name, device.State)));
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1795970285), State.Nodes["far"].Seen);
        Assert.Null(State.Nodes["far"].Devices[1].Seen);
    }

    [Theory]
    [InlineData(DeviceState.Up, "läuft")]
    [InlineData(DeviceState.Off, "aus")]
    [InlineData(DeviceState.Silent, "meldet sich nicht")]
    [InlineData(DeviceState.Unknown, "wird geprüft")]
    public void ADeviceSaysHowItIsDoing(DeviceState state, string word) => Assert.Equal(word, Words.Device(state));

    [Theory]
    [InlineData(20, "zuletzt gemeldet vor 1 Min.")]
    [InlineData(7200, "zuletzt gemeldet vor 2 Std.")]
    [InlineData(90000, "zuletzt gemeldet vor 1 Tag")]
    [InlineData(604800, "zuletzt gemeldet vor 7 Tagen")]
    public void WhenItWasLastHeardOf_IsSaidInWords(int seconds, string words)
    {
        var now = DateTimeOffset.FromUnixTimeSeconds(1796575085);

        Assert.Equal(words, Words.LastSeen(now.AddSeconds(-seconds), now));
        Assert.Equal("noch nie gemeldet", Words.LastSeen(null, now));
    }

    [Fact]
    public void TheRemoteMachine_IsNotConnected_NotAsleep()
    {
        var rows = Layout().Rows.Where(row => row.NodeId == "far").Select(row => (row.Kind, row.Text));

        Assert.Equal(
            [(MapRowKind.Status, "Nicht verbunden"), (MapRowKind.Note, "zuletzt gemeldet vor 7 Tagen"), (MapRowKind.Heading, "Virtuelle Testgeräte")],
            rows);
        Assert.Equal("Schläft", Layout().Rows.Single(row => row.NodeId == "srv2" && row.Kind == MapRowKind.Status).Text);
        Assert.Equal("Virtuelles Testgerät", Layout().Rows.Single(row => row.NodeId == "srv2" && row.Kind == MapRowKind.Heading).Text);

        var on = LabJson.ParseSummary(SummaryJson.Replace("\"state\": \"off\", \"msg\": \"not heard of\"", "\"state\": \"on\", \"msg\": \"\"", StringComparison.Ordinal));
        Assert.Equal("Verbunden", Layout(summary: on).Rows.Single(row => row.NodeId == "far" && row.Kind == MapRowKind.Status).Text);
        Assert.DoesNotContain(Layout(summary: on).Rows, row => row.NodeId == "far" && row.Kind == MapRowKind.Note);
    }

    [Theory]
    [InlineData(432)]
    [InlineData(900)]
    [InlineData(1200)]
    [InlineData(1500)]
    [InlineData(2400)]
    public void TheMarksOfTheDevices_StayOnTheirCards_AndNothingCoversAnother(double width)
    {
        var layout = Layout(width, 800);

        Assert.Equal(6, layout.Devices.Count);
        Assert.All(layout.Devices, device =>
        {
            var card = layout.Find(device.NodeId)!.Box;
            Assert.True(device.Box.X >= card.X && device.Box.Right <= card.Right + 0.001 && device.Box.Y >= card.Y && device.Box.Bottom <= card.Bottom, $"{device}");
            Assert.True(device.Box.Width >= MapLayout.MinDeviceWidth - 0.001, $"{device.Box.Width} at {width}");
        });
        NothingCovers(layout.Devices.Select(device => device.Box).ToList());
        NothingCovers(layout.Nodes.Select(node => node.Box).Concat(layout.Activity is { } panel ? [panel.Box] : []).ToList());
        NothingCovers(layout.Zones.Select(zone => zone.Box).ToList());
        Assert.All(layout.Zones, zone => Assert.True(zone.Box.Right <= width + 0.001 && zone.Box.Bottom <= layout.Height + 0.001));
        // The wide card has its three devices in one row.
        Assert.Single(layout.Devices.Where(device => device.NodeId == "far").Select(device => device.Box.Y).Distinct());
    }

    [Theory]
    [InlineData(1200)]
    [InlineData(1500)]
    [InlineData(2400)]
    public void TheSecondSite_StandsBelowTheMachines_BesideTheColumnOfTheNotebook(double width)
    {
        var layout = Layout(width, 800);
        var above = layout.Zones.Single(zone => zone.Zone.Id == "lan");
        var below = layout.Zones.Single(zone => zone.Zone.Id == "away").Box;
        var (card, first, second) = (layout.Find("far")!.Box, layout.Find("srv2")!.Box, layout.Find("srv1")!.Box);
        var panel = layout.Activity!.Box;
        var leg = above.Leg!.Value;

        Assert.Equal(above.Box.Right, below.Right, 0.001);
        Assert.Equal(above.Box.Bottom + MapLayout.SubZoneGap, below.Y, 0.001);
        Assert.Equal(796, below.Bottom, 0.001);
        Assert.Equal(796, layout.Zones.Single(zone => zone.Zone.Id == "cloud").Box.Bottom, 0.001);

        // The frame of the zone above reaches to the bottom around the column of the notebook.
        Assert.Equal((above.Box.X, above.Box.Bottom), (leg.X, leg.Y));
        Assert.Equal(796, leg.Bottom, 0.001);
        Assert.True(leg.Right < below.X, $"{leg} / {below}");
        Assert.True(panel.X > leg.X && panel.Right < leg.Right);
        Assert.Equal(784, panel.Bottom, 0.001);

        // The card is as wide as the two columns of machines above it, and inside its frame.
        Assert.Equal((first.X, second.Right), (card.X, card.Right));
        Assert.True(card.X > below.X && card.Right < below.Right && card.Y > below.Y && card.Bottom < below.Bottom);
        Assert.All(layout.Nodes.Where(node => node.Id is not ("far" or "nb") && node.Node.Zone == "lan"), node => Assert.True(node.Box.Bottom < above.Box.Bottom, node.Id));
    }

    [Fact]
    public void BesideTheNotebook_TheMapNeedsNoMoreHeight_AndWhatIsHappeningGetsTheRoom()
    {
        var with = Layout(1500);
        var panel = with.Activity!.Box;
        var below = with.Zones.Single(zone => zone.Zone.Id == "away").Box;

        Assert.True(panel.Height >= MapLayout.MinActivityHeight);
        Assert.Equal(with.Height - 16, panel.Bottom, 0.001);
        Assert.True(panel.Bottom > below.Y);
    }

    [Fact]
    public void ASecondSiteWithMoreMachinesThanFitBelowTheOthers_TakesTheWholeWidth()
    {
        var topology = LabJson.ParseTopology(TopologyJson.Replace("{\"id\": \"internet\", \"kind\": \"network\",", """
            {"id": "far2", "kind": "remote", "label": "Far two", "zone": "away", "pos": [700, 980], "color": "#fbbf24"},
            {"id": "far3", "kind": "remote", "label": "Far three", "zone": "away", "pos": [800, 980], "color": "#fbbf24"},
            {"id": "internet", "kind": "network",
            """, StringComparison.Ordinal));

        var layout = MapLayout.Compute(topology, Summary, 1500, 800, MapLayout.MaxFigures, State);

        var above = layout.Zones.Single(zone => zone.Zone.Id == "lan");
        var below = layout.Zones.Single(zone => zone.Zone.Id == "away").Box;
        Assert.Null(above.Leg);
        Assert.Equal((above.Box.X, above.Box.Width), (below.X, below.Width));
        Assert.True(layout.Activity!.Box.Bottom < above.Box.Bottom);
        NothingCovers(layout.Nodes.Select(node => node.Box).Append(layout.Activity.Box).ToList());
    }

    [Fact]
    public void TheLineToTheSecondSite_RunsBetweenTheZones()
    {
        var layout = Layout(1500, 800);
        var line = layout.Edges.Single(edge => edge.Edge.B == "far").Points;
        var above = layout.Zones.Single(zone => zone.Zone.Id == "lan").Box;
        var (internet, card) = (layout.Find("internet")!.Box, layout.Find("far")!.Box);

        Assert.Equal(4, line.Count);
        Assert.Equal(internet.Center, line[0]);
        Assert.Equal(new Pt(card.Right, card.Center.Y), line[^1]);
        Assert.Equal(above.Right + (MapLayout.ZoneGap / 2), line[1].X, 0.001);
        Assert.Equal(line[1].X, line[2].X);
        Assert.All(layout.Nodes, node => Assert.False(node.Box.X < line[1].X && node.Box.Right > line[1].X, node.Id));
    }

    [Fact]
    public void AZoneBelowOneThatIsNotThere_StandsInTheRow()
    {
        var topology = LabJson.ParseTopology(TopologyJson.Replace("\"under\": \"lan\"", "\"under\": \"nowhere\"", StringComparison.Ordinal));

        var layout = MapLayout.Compute(topology, Summary, 1800, 800, MapLayout.MaxFigures, State);

        Assert.NotNull(layout.Find("far"));
        Assert.Equal(796, layout.Zones.Single(zone => zone.Zone.Id == "away").Box.Bottom, 0.001);
    }

    [Fact]
    public void WithoutTheState_TheCardsHaveNoDevices()
    {
        var layout = MapLayout.Compute(Topology, Summary, 1500);

        Assert.Empty(layout.Devices);
        Assert.Equal([MapRowKind.Status], layout.Rows.Where(row => row.NodeId == "far").Select(row => row.Kind));
    }

    [Fact]
    public void WhatIsHappening_DoesNotSayThatTheRemoteMachineSleeps()
    {
        var activity = LabJson.ParseTicker("""[{"type": "node", "node": "far", "to": "off", "t": 1796575004}, {"type": "node", "node": "srv2", "to": "off", "t": 1796575005}]""");

        var layout = MapLayout.Compute(Topology, Summary, 1500, 900, MapLayout.MaxFigures, State, activity);

        Assert.Equal(["schläft jetzt", "ist nicht mehr verbunden"], layout.ActivityRows.Select(row => row.Activity.Text));
    }

    [Fact]
    public Task TheDetails_ListTheDevicesAndWhenTheMachineWasLastHeardOf() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Overlay.Show(true, true);
        setup.Api.Answer(SummaryJson);
        setup.Api.Topology = Api.ApiResult<LabTopology>.Ok(Topology);
        setup.Api.State = Api.ApiResult<LabState>.Ok(State);
        var widget = await setup.StartAsync();
        await Headless.Until(() => widget.Controller.Snapshot.State is not null, "the state");
        var window = Headless.Show(new DockPanel { Children = { widget.View } }, 1500);

        widget.ViewModel.SelectedId = "far";
        Headless.Settle();

        Assert.Equal("Nicht verbunden", window.Classed<TextBlock>("detailState").Text);
        Assert.Equal("Der Rechner am zweiten Standort ist aus oder offline. Zuletzt gemeldet vor 7 Tagen.", window.Classed<TextBlock>("detailSentence").Text);
        Assert.Equal(["Device 1", "Device 2", "Device 3"], window.All<TextBlock>().Where(text => text.Classes.Contains("detailDevice")).Select(text => text.Text));
        Assert.Equal(
            ["aus · zuletzt gemeldet vor 7 Tagen", "aus · noch nie gemeldet", "wird geprüft · noch nie gemeldet"],
            widget.ViewModel.DetailDevices.Select(device => device.Info));

        widget.ViewModel.SelectedId = "vm";
        Assert.False(widget.ViewModel.HasDetailDevices);
        await widget.StopAsync(CancellationToken.None);
    });

    [Theory]
    [InlineData(900)]
    [InlineData(1500)]
    [InlineData(2100)]
    public void MoreThanTwoFiguresInARow_OnlyWhereTheirSenderCanBeRead(double width)
    {
        var layout = MapLayout.Compute(Topology, LabJson.ParseSummary(AgentTests.Summary), width, 0, MapLayout.MaxFigures, State);

        var rows = layout.Figures.GroupBy(figure => (figure.NodeId, figure.Box.Y)).Where(row => row.Count() > 2);

        Assert.All(rows.SelectMany(row => row), figure => Assert.True(figure.Box.Width >= MapLayout.FullFigureWidth, $"{figure.Box.Width}"));
    }

    private static void NothingCovers(List<Box> boxes)
    {
        for (var i = 0; i < boxes.Count; i++)
        {
            for (var j = i + 1; j < boxes.Count; j++)
            {
                var (a, b) = (boxes[i], boxes[j]);
                Assert.False(a.X < b.Right - 0.001 && b.X < a.Right - 0.001 && a.Y < b.Bottom - 0.001 && b.Y < a.Bottom - 0.001, $"{a} / {b}");
            }
        }
    }
}
