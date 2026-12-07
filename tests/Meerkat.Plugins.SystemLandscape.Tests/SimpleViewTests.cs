using Avalonia.Media;
using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>The everyday words, the parts of a machine, the printer and "what is happening".</summary>
public class SimpleViewTests
{
    private const string StateJson = """
        {
          "nodes": {
            "vm": {"comp": {"vm.git": "up", "vm.backup": "up", "vm.mail": "down"}, "compinfo": {"vm.backup": {"last": 1796564285}},
                   "metrics": {"uptime": 259200}, "detail": {"procs": ["secret --token=1"]}},
            "nas": {"detail": {"printer": {"gcode_state": "RUNNING", "percent": 48, "remaining_min": 134, "file": "part.3mf"}}}
          },
          "jobs": [{"id": "a:ida", "doing": "kopiert Dateien", "current": "scp secret"}]
        }
        """;

    private const string TickerJson = """
        [
          {"type": "evt", "kind": "tool", "id": "1", "t": 1796575000, "job": "a:ida", "name": "Ida", "plain": "kopiert Dateien", "targets": ["vm", "anthropic"], "text": "scp secret", "detail": "secret"},
          {"type": "evt", "kind": "api", "id": "2", "t": 1796575001, "job": "a:ida", "plain": "denkt nach"},
          {"type": "evt", "kind": "tool", "id": "3", "t": 1796570000, "job": "a:old", "name": "Otto", "plain": "testet etwas", "targets": []},
          {"type": "evt", "kind": "spawn", "id": "4", "t": 1796575002, "job": "s:1", "name": "Claude", "to": "Nora", "text": "secret"},
          {"type": "result", "id": "1", "t": 1796575003, "err": false, "result": "secret"},
          {"type": "node", "node": "nas", "from": "off", "to": "on", "t": 1796575004, "msg": "secret"},
          {"type": "node", "node": "gone", "to": "on", "t": 1796575005}
        ]
        """;

    private static readonly LabTopology Topology = LabJson.ParseTopology(Samples.Topology
        .Replace("{\"id\": \"vm\", \"kind\": \"host\",", """
            {"id": "vm", "kind": "host", "icon": "cloudserver", "friendly": {"name": "Server in the cloud", "what": "Runs all day", "short": "All day"},
             "components": [{"id": "vm.git", "label": "git", "pl": "Code", "sg": "Code"}, {"id": "vm.backup", "label": "borg", "pl": "Backup", "sg": "Sicherungen"},
                            {"id": "vm.mail", "label": "mail", "pl": "Mail relay", "sg": "Mail"}],
            """, StringComparison.Ordinal));

    private static readonly LabSummary Summary = LabJson.ParseSummary(AgentTests.Summary);
    private static readonly LabState State = LabJson.ParseState(StateJson);
    private static readonly IReadOnlyList<LabActivity> Activity = LabJson.ParseTicker(TickerJson);

    private static MapLayout Layout() => MapLayout.Compute(Topology, Summary, 1500, 0, MapLayout.MaxFigures, State, Activity);

    [Fact]
    public void TheFriendlyWords_AreRead_AndShownInsteadOfTheTechnicalOnes()
    {
        var card = Layout().Find("vm")!;

        Assert.Equal(("Server in the cloud", "All day", "cloudserver"), (card.Title, card.Subtitle, card.Node.Icon));
        Assert.Equal("Server one", Layout().Find("srv1")!.Title);
    }

    [Fact]
    public void TheServer_ListsItsGroupsWithWhatIsWrongAndWhenTheLastBackupWas()
    {
        var groups = Layout().Rows.Where(row => row.NodeId == "vm" && row.Kind == MapRowKind.Group).Select(row => (row.Text, row.Tone, row.Extra));

        Assert.Equal([("Code", NodeState.On, ""), ("Sicherungen", NodeState.On, "zuletzt vor 3 Std."), ("Mail", NodeState.Down, "1 Störung")], groups);
    }

    [Fact]
    public void APrinterThatPrints_ShowsHowFarItIsAndHowLongItTakes()
    {
        var rows = Layout().Rows.Where(row => row.NodeId == "nas").ToList();

        // The sample says the device is down; a device that is merely off would not show a progress.
        Assert.Equal([MapRowKind.Status, MapRowKind.Progress, MapRowKind.Note], rows.Select(row => row.Kind));
        Assert.Equal(["Druckt gerade", "48 %", "noch 2 Std. 14 Min."], rows.Select(row => row.Text));
    }

    [Fact]
    public void TheStatus_IsSaidInAWord()
    {
        var words = Layout().Rows.Where(row => row.Kind == MapRowKind.Status).ToDictionary(row => row.NodeId, row => row.Text);

        Assert.Equal("Schläft", words["srv2"]);
        Assert.Equal("Achtung", words["srv1"]);
        Assert.Equal("Erreichbar", words["router"]);
        Assert.Equal("Bereit", words["nb"]);
        Assert.Equal("Arbeitet gerade", words["vm"]);
    }

    [Theory]
    [InlineData(3, null, 1, "ruhig")]
    [InlineData(20, null, 2, "aktiv")]
    [InlineData(10, 60d, 3, "stark gefordert")]
    [InlineData(99, 1d, 4, "am Limit")]
    public void TheLoad_IsSaidInAWord(double cpu, double? gpu, int level, string word) => Assert.Equal((level, word), Words.Load(cpu, gpu));

    [Fact]
    public void WhatIsHappening_IsNewestFirst_InEverydayWords_WithoutAnyTechnicalText()
    {
        var layout = MapLayout.Compute(Topology, Summary, 1500, 800, MapLayout.MaxFigures, State, Activity);

        Assert.Equal(
            ["NAS|ist jetzt bereit||Done", "Claude A|beauftragt einen Helfer: Nora||Info", "Otto|testet etwas||Warn", "Ida|kopiert Dateien|Server in the cloud|Done"],
            layout.ActivityRows.Select(row => $"{row.Who}|{row.Activity.Text}|{row.Where}|{row.State}"));
        Assert.Equal((2, 1, 0), (layout.Activity!.Done, layout.Activity.Running, layout.Activity.Problems));
        Assert.DoesNotContain("secret", string.Join("|", Activity) + string.Join("|", State.Doing.Values), StringComparison.Ordinal);
        Assert.Equal("a:ida", layout.Pick(layout.ActivityRows[^1].Box.Center));
    }

    [Fact]
    public void AHelperKnownOnlyByItsId_IsNotNamedByIt()
    {
        var lines = LabJson.ParseTicker("""
            [{"type": "evt", "kind": "msg", "id": "1", "job": "s:1", "to": "a1b2c3d4e5f60718"}, {"type": "evt", "kind": "spawn", "id": "2", "job": "s:1", "to": "a1b2c3d4e5f60718"}]
            """);

        Assert.Equal(["spricht sich mit einem Helfer ab", "beauftragt einen Helfer"], lines.Select(line => line.Text));
    }

    [Fact]
    public void ThePanel_ReachesToTheBottom_AndIsBelowTheNotebook()
    {
        var layout = MapLayout.Compute(Topology, Summary, 1500, 800, MapLayout.MaxFigures, State, Activity);
        var (panel, card) = (layout.Activity!.Box, layout.Find("nb")!.Box);

        Assert.Equal((card.X, card.Width), (panel.X, panel.Width));
        Assert.True(panel.Y > card.Bottom);
        Assert.InRange(panel.Bottom, 800 - 20, 800 - 10);
    }

    [Fact]
    public void CardsAreOnlyAsHighAsWhatIsOnThem()
    {
        var low = MapLayout.Compute(Topology, Summary, 1500, 700, MapLayout.MaxFigures, State);
        var high = MapLayout.Compute(Topology, Summary, 1500, 1200, MapLayout.MaxFigures, State);

        Assert.All(low.Nodes, node => Assert.Equal(node.Box.Height, high.Find(node.Id)!.Box.Height));
    }

    [Fact]
    public void AWidePage_IsDrawnOnlyALittleLarger()
    {
        var (_, zoom) = MapLayout.Fit(Topology, Summary, 2600, 1400, State, Activity);

        Assert.Equal(MapLayout.MaxZoom, zoom);
    }

    [Fact]
    public Task EverySymbol_IsAGeometry() => Headless.Run(() =>
    {
        Assert.All(Icons.Names, name => Assert.True(Geometry.Parse(Icons.Of(name)).Bounds.Width > 0, name));
        Assert.Equal(Icons.Of("server"), Icons.Of("no such symbol"));
    });

    [Fact]
    public async Task OnlyAnOpenPanel_AsksForTheStateAndWhatIsHappening()
    {
        var setup = new Setup();
        setup.Controller.Start();
        await setup.Controller.TickAsync();
        Assert.Equal((1, 0, 0), (setup.Api.SummaryCalls.Count, setup.Api.StateCalls, setup.Api.ActivityCalls));

        // The panel opens right after a look for the status bar: it does not wait for what only it shows.
        setup.Overlay.Show(true, true);
        for (var attempt = 0; attempt < 200 && setup.Api.ActivityCalls == 0; attempt++)
        {
            await Task.Delay(10);
        }

        Assert.Equal((2, 1, 1), (setup.Api.SummaryCalls.Count, setup.Api.StateCalls, setup.Api.ActivityCalls));

        // A service without them is no failure.
        Assert.Equal(0, setup.Controller.Snapshot.FailureCount);
        Assert.Null(setup.Controller.Snapshot.State);
        Assert.Empty(setup.Controller.Snapshot.Activity);
        setup.Controller.Stop();
    }
}
