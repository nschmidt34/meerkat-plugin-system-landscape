using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

public class LayoutTests
{
    private static readonly LabTopology Topology = LabJson.ParseTopology(Samples.Topology);
    private static readonly LabSummary Summary = LabJson.ParseSummary(Samples.Summary);

    private static MapLayout Layout(double width = 1200) => MapLayout.Compute(Topology, Summary, width);

    [Theory]
    [InlineData(432)]
    [InlineData(560)]
    [InlineData(900)]
    public void EverythingIsInsideTheWidth_AndTheHeightFollowsTheShape(double width)
    {
        var layout = Layout(width);

        Assert.Equal(width, layout.Width);
        Assert.True(layout.Height > 100);
        foreach (var node in layout.Nodes)
        {
            Assert.InRange(node.Box.X, 0, width - node.Box.Width);
            Assert.InRange(node.Box.Y, 0, layout.Height - node.Box.Height);
        }

        foreach (var zone in layout.Zones)
        {
            Assert.InRange(zone.Box.X, 0, width);
            Assert.InRange(zone.Box.Right, 0, width + 0.001);
            Assert.InRange(zone.Box.Bottom, 0, layout.Height + 0.001);
        }
    }

    [Theory]
    [InlineData(432)]
    [InlineData(560)]
    [InlineData(1200)]
    public void NoCardCoversAnother(double width)
    {
        var nodes = Layout(width).Nodes;

        for (var i = 0; i < nodes.Count; i++)
        {
            for (var j = i + 1; j < nodes.Count; j++)
            {
                var (a, b) = (nodes[i].Box, nodes[j].Box);
                var overlaps = a.X < b.Right && b.X < a.Right && a.Y < b.Bottom && b.Y < a.Bottom;
                Assert.False(overlaps, $"{nodes[i].Id} and {nodes[j].Id} overlap at width {width}");
            }
        }
    }

    [Fact]
    public void ThePositionsKeepTheirOrder()
    {
        var layout = Layout();

        Assert.True(layout.Find("nb")!.Box.Center.X < layout.Find("srv1")!.Box.Center.X);
        Assert.True(layout.Find("nb")!.Box.Center.Y < layout.Find("srv2")!.Box.Center.Y);
        Assert.Null(layout.Find("claude"));
        Assert.True(layout.Find("nb")!.Box.Center.X < layout.Find("vm")!.Box.Center.X);
    }

    [Fact]
    public void ACardKnowsTheStateOfItsMachine()
    {
        var layout = Layout();

        Assert.Equal(NodeState.Warn, layout.Find("srv1")!.State);
        Assert.Equal(NodeState.Down, layout.Find("nas")!.State);
        Assert.Equal(NodeState.Off, layout.Find("srv2")!.State);
        Assert.Equal(NodeState.On, layout.Find("vm")!.State);
        Assert.Null(Layout().Find("nothing"));
    }

    [Fact]
    public void ALineBetweenColumns_TurnsInTheGap()
    {
        var layout = Layout();
        var edge = layout.Edges.Single(each => each.Edge.A == "nb" && each.Edge.B == "router");

        Assert.Equal(layout.Find("nb")!.Box.Center, edge.Points[0]);
        Assert.Equal(layout.Find("router")!.Box.Center, edge.Points[^1]);
    }

    [Fact]
    public void ALineAtOneHeight_IsStraight() =>
        Assert.Equal(2, MapLayout.EdgePoints(new Box(0, 0, 10, 10), new Box(40, 0, 10, 10)).Count);

    [Fact]
    public void RoutesStartAtTheNotebook_AndGoOnOverTheNetwork()
    {
        var layout = Layout();

        var route = layout.Routes.Single(each => each.Job.Id == "s:11111111-aaaa" && each.TargetId == "srv1");

        Assert.Equal(layout.Find("nb")!.Box.Center, route.Points[0]);
        Assert.Equal(layout.Find("srv1")!.Box.Center, route.Points[^1]);
        Assert.Contains(layout.Find("router")!.Box.Center, route.Points);
        Assert.True(route.Length > 0);
    }

    [Fact]
    public void AJobWithTwoMachines_GetsTwoRoutes_AndAFinishedJobNone()
    {
        var layout = Layout();

        Assert.Equal(["srv1", "vm"], layout.Routes.Where(each => each.Job.Id == "a:agent1").Select(each => each.TargetId));
        Assert.Contains(layout.Routes, each => each.Job.State == JobState.Wait);
        Assert.DoesNotContain(layout.Routes, each => each.Job.State == JobState.Done);
    }

    [Fact]
    public void AJobOnTheEntryMachine_NeedsNoLine() =>
        Assert.DoesNotContain(Layout().Routes, each => each.Job.Id == "a:agent4");

    [Fact]
    public void AJobWithAnUnknownMachine_DrawsNothingForIt()
    {
        var json = Samples.Summary.Replace("\"targets\": [\"nas\"]", "\"targets\": [\"ghost\"]", StringComparison.Ordinal);

        var layout = MapLayout.Compute(Topology, LabJson.ParseSummary(json), 560);

        Assert.DoesNotContain(layout.Routes, each => each.Job.Id == "a:agent2");
    }

    [Fact]
    public void ARoute_CanBeWalkedAlong()
    {
        var route = new MapRoute(Summary.Active[0], "x", [new Pt(0, 0), new Pt(10, 0), new Pt(10, 20)], 30);

        Assert.Equal(new Pt(0, 0), route.At(0));
        Assert.Equal(new Pt(5, 0), route.At(5));
        Assert.Equal(new Pt(10, 5), route.At(15));
        Assert.Equal(new Pt(10, 20), route.At(30));
        Assert.Equal(new Pt(10, 20), route.At(500));
        Assert.Equal(new Pt(0, 0), route.At(-4));
    }

    [Fact]
    public void AClick_FindsTheCardUnderIt()
    {
        var layout = Layout();
        var nas = layout.Find("nas")!;

        Assert.Equal("nas", layout.HitTest(nas.Box.Center)!.Id);
        Assert.Equal("nas", layout.HitTest(new Pt(nas.Box.X + 1, nas.Box.Y + 1))!.Id);
        Assert.Null(layout.HitTest(new Pt(-5, -5)));
        Assert.Null(layout.HitTest(new Pt(layout.Width - 1, layout.Height - 1)));
    }

    [Fact]
    public void WithoutTheLayout_TheSummaryAloneMakesAMap()
    {
        var layout = MapLayout.Compute(null, Summary, 560);

        // Claude Code and the notebook are one card.
        Assert.Equal(Summary.Nodes.Count - 1, layout.Nodes.Count);
        Assert.Empty(layout.Zones);
        Assert.Empty(layout.Edges);
        Assert.True(layout.Height > 0);
        Assert.NotNull(layout.Routes);
    }

    [Fact]
    public void WithNothing_TheMapIsEmpty()
    {
        Assert.Same(MapLayout.Empty, MapLayout.Compute(null, null, 560));
        Assert.Empty(MapLayout.Compute(Topology, null, 560).Routes);
        Assert.Equal(NodeState.Unknown, MapLayout.Compute(Topology, null, 560).Find("nb")!.State);
    }

    [Fact]
    public void AMachineOnlyTheSummaryKnows_IsPlacedAnyway()
    {
        var json = Samples.Summary.Replace("\"nodes\": [", "\"nodes\": [{\"id\": \"new\", \"label\": \"New\", \"pos\": [700, 450], \"state\": \"on\"},", StringComparison.Ordinal);

        var layout = MapLayout.Compute(Topology, LabJson.ParseSummary(json), 560);

        Assert.NotNull(layout.Find("new"));
    }

    [Fact]
    public void ASmallNodeGetsASmallCard()
    {
        var layout = Layout();

        Assert.True(layout.Find("internet")!.Box.Height < layout.Find("vm")!.Box.Height);
    }

    [Fact]
    public void AnyWidth_EvenAbsurdOnes_GivesUsableNumbers()
    {
        foreach (var width in new[] { 0d, 1d, 50d, 100000d })
        {
            var layout = Layout(width);

            Assert.True(double.IsFinite(layout.Height));
            Assert.All(layout.Nodes, node => Assert.True(double.IsFinite(node.Box.X) && node.Box.Width > 0));
        }
    }

    [Fact]
    public void JobColors_AreStableAndDifferByName()
    {
        var anna = Summary.Active.Single(job => job.Name == "Anna");
        var ben = Summary.Active.Single(job => job.Name == "Ben");
        var session = Summary.Active.Single(job => job.IsSession);

        Assert.Equal(JobColors.Of(anna), JobColors.Of(anna));
        Assert.NotEqual(JobColors.Of(anna), JobColors.Of(ben));

        // Sessions are in the violet to blue range, as on the web page: hue 250 to 310.
        var hue = (JobColors.HueOf("11111111-aaaa") % 60) + 250;
        Assert.Equal(Rgb.FromHue(hue), JobColors.Of(session));
    }

    [Theory]
    [InlineData(0, 246, 85, 85)]
    [InlineData(120, 85, 246, 85)]
    [InlineData(240, 85, 85, 246)]
    public void Hue_GivesTheColourOfHsl90_65(double hue, int red, int green, int blue)
    {
        var color = Rgb.FromHue(hue);

        Assert.InRange(color.R, red - 3, red + 3);
        Assert.InRange(color.G, green - 3, green + 3);
        Assert.InRange(color.B, blue - 3, blue + 3);
    }

    [Theory]
    [InlineData("#34d399", true, 0x34, 0xd3, 0x99)]
    [InlineData("#fff", true, 255, 255, 255)]
    [InlineData("34d399", false, 0, 0, 0)]
    [InlineData("#34d39", false, 0, 0, 0)]
    [InlineData("#zzzzzz", false, 0, 0, 0)]
    [InlineData("red", false, 0, 0, 0)]
    [InlineData(null, false, 0, 0, 0)]
    public void ColourText(string? text, bool valid, int red, int green, int blue)
    {
        Assert.Equal(valid, Rgb.TryParse(text, out var color));
        Assert.Equal(new Rgb((byte)red, (byte)green, (byte)blue), color);
    }
}
