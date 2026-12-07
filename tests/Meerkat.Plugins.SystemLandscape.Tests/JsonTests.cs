using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

public class JsonTests
{
    [Fact]
    public void Summary_IsReadWithAllItsParts()
    {
        var summary = LabJson.ParseSummary(Samples.Summary);

        Assert.Equal(4, summary.HostsOnline);
        Assert.Equal(5, summary.HostsTotal);
        Assert.Equal(new JobCounts(3, 1, 1, 2, 3), summary.Jobs);
        Assert.Equal(8, summary.Nodes.Count);
        Assert.Equal(5, summary.Active.Count);
        Assert.Equal(1796575085, summary.Time.ToUnixTimeSeconds());

        var server = summary.Nodes.Single(node => node.Id == "srv1");
        Assert.Equal(NodeState.Warn, server.State);
        Assert.Equal("disk almost full", server.Message);
        Assert.Equal(95.5, server.Cpu);
        Assert.Equal(42, server.Gpu);
        Assert.Equal(7616 / 30663.0 * 100, server.RamPercent!.Value, 6);
        Assert.Equal((790, 330), (server.X, server.Y));
        Assert.Null(summary.Nodes.Single(node => node.Id == "router").Cpu);
        Assert.False(summary.Nodes.Single(node => node.Id == "router").HasMeasurements);

        var agent = summary.Active.Single(job => job.Id == "a:agent1");
        Assert.Equal(["srv1", "vm"], agent.Targets);
        Assert.Equal(JobState.Run, agent.State);
        Assert.False(agent.IsSession);
        Assert.True(summary.Active.Single(job => job.Kind == "session").IsSession);
        Assert.Equal(JobState.Wait, summary.Active.Single(job => job.Id == "a:agent2").State);
        Assert.Equal(JobState.Done, summary.Active.Single(job => job.Id == "a:agent3").State);
    }

    [Fact]
    public void Alerts_KeepTheirLevelTextAndTime()
    {
        var summary = LabJson.ParseSummary(Samples.SummaryWithAlerts("""
            [{"key": "down:nas", "severity": "error", "title": "NAS unreachable", "text": "no answer to ping", "since": 1796570000.5},
             {"key": "disk:srv1", "severity": "warn", "title": "Server one: disk almost full", "text": "91 %", "since": 1796571000},
             {"key": "x", "severity": "info", "title": "Just so you know", "text": "", "since": 1796571000},
             {"key": "broken", "severity": "error", "text": "no title"}]
            """));

        Assert.Equal(3, summary.Alerts.Count);
        Assert.Equal([AlertLevel.Error, AlertLevel.Warn, AlertLevel.Info], summary.Alerts.Select(alert => alert.Level));
        Assert.Equal("NAS unreachable", summary.Alerts[0].Title);
        Assert.Equal(DateTimeOffset.FromUnixTimeMilliseconds(1796570000500), summary.Alerts[0].Since);
    }

    [Fact]
    public void Summary_WithMissingPartsGetsDefaults()
    {
        var summary = LabJson.ParseSummary("""
            {"nodes": [{"id": "a", "pos": [1, 2], "kind": "host", "state": "on"}, {"id": "b", "pos": [3, 4], "kind": "device", "state": "off"},
                       {"label": "no id", "pos": [1, 1]}, {"id": "no-pos"}, 7, null]}
            """);

        Assert.Equal(2, summary.Nodes.Count);
        Assert.Equal("a", summary.Nodes[0].Label);
        Assert.Equal(1, summary.HostsOnline);
        Assert.Equal(2, summary.HostsTotal);
        Assert.Equal(new JobCounts(0, 0, 0, 0, 0), summary.Jobs);
        Assert.Empty(summary.Alerts);
        Assert.Empty(summary.Active);
    }

    [Fact]
    public void Summary_WithValuesOfTheWrongKind_IsReadAsFarAsPossible()
    {
        var summary = LabJson.ParseSummary("""
            {"hosts_online": "four", "hosts_total": -3, "jobs": 5, "alerts": {"a": 1},
             "nodes": [{"id": "a", "pos": [1, 2], "label": 5, "cpu": "high", "ram_used": -1, "ram_total": 0, "gpu": 400, "state": 7, "color": 3}],
             "active": [{"id": "j", "name": 1, "targets": "all", "state": "run", "age": "old"}]}
            """);

        Assert.Equal(0, summary.HostsOnline);
        Assert.Equal(0, summary.HostsTotal);
        var node = Assert.Single(summary.Nodes);
        Assert.Equal("a", node.Label);
        Assert.Null(node.Cpu);
        Assert.Null(node.RamUsed);
        Assert.Null(node.RamPercent);
        Assert.Equal(100, node.Gpu);
        Assert.Equal(NodeState.Unknown, node.State);
        var job = Assert.Single(summary.Active);
        Assert.Equal("j", job.Name);
        Assert.Empty(job.Targets);
        Assert.Null(job.AgeSeconds);
    }

    [Theory]
    [InlineData("")]
    [InlineData("not json")]
    [InlineData("[1, 2]")]
    [InlineData("\"text\"")]
    [InlineData("null")]
    [InlineData("{\"nodes\": [")]
    public void Summary_ThatIsNoObject_IsRefused(string json)
    {
        Assert.Throws<LabFormatException>(() => LabJson.ParseSummary(json));
        Assert.Throws<LabFormatException>(() => LabJson.ParseTopology(json));
    }

    [Fact]
    public void Summary_TooDeeplyNested_IsRefused()
    {
        var json = string.Concat(Enumerable.Repeat("{\"a\":", 100)) + "1" + new string('}', 100);

        Assert.Throws<LabFormatException>(() => LabJson.ParseSummary(json));
    }

    [Fact]
    public void Topology_IsReadWithZonesNodesAndEdges()
    {
        var topology = LabJson.ParseTopology(Samples.Topology);

        Assert.Equal("Lab", topology.Title);
        Assert.Equal((1500, 900), (topology.WorldWidth, topology.WorldHeight));
        Assert.Equal(3, topology.Zones.Count);
        Assert.Equal(new LabZone("lan", "Local network", 450, 40, 450, 820, "#34d399"), topology.Zones[1]);
        Assert.Equal(8, topology.Nodes.Count);
        Assert.True(topology.Nodes.Single(node => node.Id == "internet").Small);
        Assert.Equal("main machine", topology.Nodes.Single(node => node.Id == "nb").Role);
        Assert.Equal(7, topology.Edges.Count);
        Assert.Equal(620, topology.Edges[0].Bus);
        Assert.True(topology.Edges[0].IsNetwork);
        Assert.Null(topology.Edges[4].Bus);
        Assert.False(topology.Edges[6].IsNetwork);
    }

    [Fact]
    public void Topology_KeepsOnlyLinksThatMayBeOpened()
    {
        var topology = LabJson.ParseTopology(Samples.Topology);

        Assert.Equal([new LabLink("Router page", new Uri("http://router.example/"))], topology.Nodes.Single(node => node.Id == "router").Links);
        var links = topology.Nodes.Single(node => node.Id == "vm").Links;
        Assert.Equal(["Control panel"], links.Select(link => link.Label));
        Assert.Equal("https", links[0].Url.Scheme);
    }

    [Fact]
    public void Topology_WithoutWorldOrNodes_IsHandled()
    {
        var topology = LabJson.ParseTopology("""{"nodes": [{"id": "a", "pos": [100, 200]}, {"id": "b", "pos": "far"}], "zones": [{"id": "z", "rect": [0, 0, -1, 5]}]}""");

        Assert.Single(topology.Nodes);
        Assert.Empty(topology.Zones);
        Assert.True(topology.WorldWidth > 100);
        Assert.True(topology.WorldHeight > 200);
        Assert.Throws<LabFormatException>(() => LabJson.ParseTopology("""{"nodes": []}"""));
    }

    [Theory]
    [InlineData("http://127.0.0.1:8790/", true)]
    [InlineData("https://example.org/path?x=1", true)]
    [InlineData("  https://example.org  ", true)]
    [InlineData("ftp://example.org/", false)]
    [InlineData("javascript:alert(1)", false)]
    [InlineData("file:///etc/passwd", false)]
    [InlineData("data:text/html,x", false)]
    [InlineData("//example.org/", false)]
    [InlineData("/relative", false)]
    [InlineData("https://user:secret@example.org/", false)]
    [InlineData("https://user@example.org/", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void WebAddresses_AreHttpOrHttpsWithoutCredentials(string? text, bool allowed)
    {
        Assert.Equal(allowed, LabJson.TryParseWebAddress(text, out var address));
        Assert.Equal(allowed, address is not null);
    }
}
