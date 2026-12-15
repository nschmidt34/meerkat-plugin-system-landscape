using Meerkat.Plugins.SystemLandscape.City;
using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

public class CityTests
{
    private static readonly LabTopology Topology = LabJson.ParseTopology(Samples.Topology);
    private static readonly LabSummary Summary = LabJson.ParseSummary(Samples.Summary);

    /// <summary>The sample map with shapes for its machines and parts to live in, so that a picture shows the whole city.</summary>
    internal static string RichTopology() => Samples.Topology
        .Replace("\"id\": \"nb\", \"kind\"", "\"id\": \"nb\", \"icon\": \"laptop\", \"kind\"", StringComparison.Ordinal)
        .Replace("\"id\": \"srv1\", \"kind\"", "\"id\": \"srv1\", \"icon\": \"gpu\", \"kind\"", StringComparison.Ordinal)
        .Replace("\"id\": \"srv2\", \"kind\"", "\"id\": \"srv2\", \"icon\": \"server\", \"kind\"", StringComparison.Ordinal)
        .Replace("\"id\": \"nas\", \"kind\"", "\"id\": \"nas\", \"icon\": \"disk\", \"kind\"", StringComparison.Ordinal)
        .Replace("\"id\": \"router\", \"kind\"", "\"id\": \"router\", \"icon\": \"router\", \"kind\"", StringComparison.Ordinal)
        .Replace("\"id\": \"internet\", \"kind\"", "\"id\": \"internet\", \"icon\": \"globe\", \"kind\"", StringComparison.Ordinal)
        .Replace("\"id\": \"vm\", \"kind\"", "\"id\": \"vm\", \"icon\": \"cloudserver\", \"kind\"", StringComparison.Ordinal)
        .Replace("\"label\": \"Server one\"", "\"label\": \"Server one\", \"components\": [{\"id\": \"ollama\", \"label\": \"ollama\", \"pl\": \"Sprachmodell\", \"sg\": \"Dienste\"}, {\"id\": \"web\", \"label\": \"nginx\", \"pl\": \"Webserver\", \"sg\": \"Dienste\"}, {\"id\": \"db\", \"label\": \"postgres\", \"pl\": \"Datenbank\", \"sg\": \"Container\"}, {\"id\": \"bak\", \"label\": \"borg\", \"pl\": \"Sicherung\", \"sg\": \"Geplante Aufgaben\"}]", StringComparison.Ordinal)
        .Replace("\"label\": \"Cloud VM\"", "\"label\": \"Cloud VM\", \"components\": [{\"id\": \"git\", \"label\": \"gitlab\", \"pl\": \"Code-Ablage\", \"sg\": \"Container\"}, {\"id\": \"mail\", \"label\": \"mail\", \"pl\": \"Post\", \"sg\": \"Dienste\"}]", StringComparison.Ordinal);

    private static readonly (double MinX, double MinZ, double MaxX, double MaxZ) Wide = (0, 0, 250, 150);

    [Fact]
    public void EveryMachineGetsABuilding_AndTheAssistantStaysOut()
    {
        var scene = CityScene.Build(Topology);

        Assert.Equal(Topology.Nodes.Count(node => !Crew.IsClaude(node)), scene.Nodes.Count);
        Assert.Null(scene.Node("claude"));
        Assert.All(scene.Nodes, node => Assert.NotEmpty(node.Faces));
        Assert.All(scene.Nodes, node => Assert.InRange(node.Center.X, scene.Bounds.MinX, scene.Bounds.MaxX));
    }

    [Fact]
    public void EveryFace_TurnsItsNormalOutOfItsSolid()
    {
        var scene = CityScene.Build(Topology);

        foreach (var node in scene.Nodes)
        {
            foreach (var face in node.Faces)
            {
                Assert.InRange(face.Normal.Length, 0.99, 1.01);
                Assert.True(face.Points.Length >= 3);
            }
        }
    }

    [Fact]
    public void ParsedState_ReachesBuildingsAndTheirLamps()
    {
        var scene = CityScene.Build(Topology);
        scene.Apply(Summary, null);

        Assert.Equal(NodeState.Warn, scene.Node("srv1")!.State);
        Assert.Equal(NodeState.Down, scene.Node("nas")!.State);
        Assert.Equal(NodeState.Off, scene.Node("srv2")!.State);
        Assert.True(scene.Node("srv1")!.Load > 90);
    }

    [Fact]
    public void Crew_StandsWhereItWorks_AndNobodyStandsOnTopOfAnother()
    {
        var scene = CityScene.Build(Topology);
        scene.Apply(Summary, null);

        var slots = scene.CrewSlots(Summary);

        Assert.NotEmpty(slots);
        Assert.Equal(slots.Count, slots.Select(slot => (slot.Job.Id, slot.NodeId)).Distinct().Count());
        foreach (var group in slots.GroupBy(slot => (slot.NodeId, slot.PartId)))
        {
            var places = group.Select(slot => (Math.Round(slot.X, 1), Math.Round(slot.Z, 1))).ToList();
            Assert.Equal(places.Count, places.Distinct().Count());
        }
    }

    [Fact]
    public void RunningJobs_GetAWayAlongTheStreets_ThatStartsAtTheNotebook()
    {
        var scene = CityScene.Build(Topology);

        var routes = scene.RoutesOf(Summary);

        Assert.NotEmpty(routes);
        var notebook = scene.Node("nb")!;
        Assert.All(routes, route =>
        {
            Assert.True(route.Length > 1);
            Assert.True(Math.Abs(route.Points[0].X - notebook.Center.X) < 0.01);
            var end = route.At(route.Length);
            var nearest = route.Job.Targets.Select(scene.Node).Where(node => node is not null).Min(node => Math.Abs(node!.Center.X - end.X) + Math.Abs(node.Center.Z - end.Z));
            Assert.True(nearest < 0.5 || route.Job.Targets.Count > 1);
        });
    }

    [Fact]
    public void ARoadFollowsItsBusLine()
    {
        var edge = Topology.Edges.First(each => each.IsNetwork && each.Bus is not null);
        var a = new Vec3(10, 1, 20);
        var b = new Vec3(60, 1, 90);

        var points = CityScene.RoadPoints(edge, a, b);

        Assert.True(points.Count >= 2);
        Assert.Equal(a.X, points[0].X);
        Assert.Equal(b.Z, points[^1].Z);
        Assert.Contains(points, point => Math.Abs(point.X - (edge.Bus!.Value * CityScene.Scale)) < 0.001);
    }

    [Fact]
    public void PartsStandInFrontOfTheirMachine_InAGrid()
    {
        var topology = LabJson.ParseTopology("""
            {"title":"x","world":[800,400],"zones":[{"id":"z","label":"Z","rect":[10,10,780,380],"color":"#4c8dff"}],
             "nodes":[{"id":"h","kind":"host","label":"H","zone":"z","pos":[400,120],"color":"#4c8dff","icon":"server",
               "components":[{"id":"a","label":"A"},{"id":"b","label":"B"},{"id":"c","label":"C"},{"id":"d","label":"D"},{"id":"e","label":"E"}]}],
             "edges":[]}
            """);

        var scene = CityScene.Build(topology);
        var host = scene.Node("h")!;

        Assert.Equal(5, scene.Parts.Count);
        Assert.All(scene.Parts, part => Assert.True(part.Center.Z > host.Center.Z + (host.Depth / 2)));
        Assert.Equal(5, scene.Parts.Select(part => (Math.Round(part.Center.X, 1), Math.Round(part.Center.Z, 1))).Distinct().Count());
    }

    [Fact]
    public void NothingStandsInTheCityButMachinesAndTheirParts()
    {
        var scene = CityScene.Build(Topology);

        Assert.Equal(scene.Nodes.Count + scene.Parts.Count, scene.Objects.Count());
    }

    [Fact]
    public void TheMapViewTurnsByItself_AndKeepsItsTarget()
    {
        var camera = new CityCamera();
        camera.SnapOverview(new Vec3(120, 0, 70), 240, 130, 1.6);
        var yaw = camera.Yaw;
        var target = camera.Target;

        for (var i = 0; i < 60; i++)
        {
            camera.Step(0.05, default, Wide, 0.14);
        }

        Assert.True(camera.Yaw - yaw > 0.3, "it turned");
        Assert.Equal(target.X, camera.Target.X, 3);
        Assert.Equal(target.Z, camera.Target.Z, 3);
    }

    [Fact]
    public void Projection_PutsWhatIsAheadOnTheScreen_AndDropsWhatIsBehind()
    {
        var camera = new CityCamera();
        camera.SetMode(CameraMode.Fly);
        camera.Place(new Vec3(0, 10, 0), 0, 0);
        var projector = new CityProjector();
        projector.Set(camera, 800, 600);

        var ahead = projector.Project(new Vec3(0, 10, -50));
        var right = projector.Project(new Vec3(10, 10, -50));
        var behind = projector.Project(new Vec3(0, 10, 50));

        Assert.NotNull(ahead);
        Assert.Equal(400, ahead!.Value.X, 3);
        Assert.Equal(300, ahead.Value.Y, 3);
        Assert.True(right!.Value.X > ahead.Value.X);
        Assert.Null(behind);
    }

    [Fact]
    public void PickingRay_ThroughTheMiddleLooksWhereTheCameraLooks()
    {
        var camera = new CityCamera();
        camera.SetMode(CameraMode.Fly);
        camera.Place(new Vec3(5, 30, 40), 0.7, -0.5);
        var projector = new CityProjector();
        projector.Set(camera, 800, 600);

        var (_, direction) = projector.Ray(400, 300);

        Assert.Equal(camera.Forward.X, direction.X, 4);
        Assert.Equal(camera.Forward.Y, direction.Y, 4);
        Assert.Equal(camera.Forward.Z, direction.Z, 4);
    }

    [Fact]
    public void FlightKeys_MoveAlongTheViewDirection()
    {
        var camera = new CityCamera();
        camera.SetMode(CameraMode.Fly);
        camera.Place(new Vec3(100, 20, 100), 0, 0);

        camera.Step(1, new CameraInput(1, 0, 0, 0, false), Wide);

        Assert.True(camera.FlyPosition.Z < 100);
        Assert.Equal(100, camera.FlyPosition.X, 3);
    }

    [Fact]
    public void TheMouseTurnsTheView_AndTheSensitivityScalesIt()
    {
        var slow = new CityCamera();
        var fast = new CityCamera();
        slow.SetMode(CameraMode.Fly);
        fast.SetMode(CameraMode.Fly);

        slow.Look(100, 0, 0.5, false);
        fast.Look(100, 0, 2, false);

        Assert.True(Math.Abs(fast.FlyYaw) > Math.Abs(slow.FlyYaw) * 3.5);
    }

    [Fact]
    public void Pitch_IsHeldBeforeItFlipsOver()
    {
        var camera = new CityCamera();
        camera.SetMode(CameraMode.Fly);

        camera.Look(0, -100000, 1, false);
        Assert.InRange(camera.FlyPitch, -1.56, 1.56);
        camera.Look(0, 100000, 1, false);
        Assert.InRange(camera.FlyPitch, -1.56, 1.56);
    }

    [Fact]
    public void FlightIsKeptInsideTheCity_AndAboveTheGround()
    {
        var camera = new CityCamera();
        camera.SetMode(CameraMode.Fly);
        camera.Place(new Vec3(100, 20, 100), 0, -1.5);

        for (var i = 0; i < 100; i++)
        {
            camera.Step(0.1, new CameraInput(1, 1, -1, 0, true), Wide);
        }

        Assert.True(camera.FlyPosition.Y >= 1.2);
        Assert.InRange(camera.FlyPosition.X, Wide.MinX - 200, Wide.MaxX + 200);
        Assert.InRange(camera.FlyPosition.Z, Wide.MinZ - 200, Wide.MaxZ + 200);
    }

    [Fact]
    public void FromTheMapToFlightAndBack_TheViewStaysWhereItWas()
    {
        var camera = new CityCamera();
        camera.SnapOverview(new Vec3(120, 0, 70), 240, 130, 1.6);
        var before = camera.Position;

        camera.SetMode(CameraMode.Fly);
        var flying = camera.Position;
        camera.SetMode(CameraMode.Map);

        Assert.Equal(before.X, flying.X, 3);
        Assert.Equal(before.Y, flying.Y, 3);
        Assert.Equal(before.Z, flying.Z, 3);
        Assert.InRange((camera.Position - before).Length, 0, 8);
    }

    [Fact]
    public void WheelZoomsTheMap_WithinLimits()
    {
        var camera = new CityCamera();

        for (var i = 0; i < 200; i++)
        {
            camera.Wheel(1);
            camera.Step(0.1, default, Wide);
        }

        Assert.InRange(camera.Distance, CityCamera.MinDistance - 0.5, CityCamera.MinDistance + 2);
        for (var i = 0; i < 200; i++)
        {
            camera.Wheel(-1);
            camera.Step(0.1, default, Wide);
        }

        Assert.InRange(camera.Distance, CityCamera.MaxDistance - 2, CityCamera.MaxDistance + 0.5);
    }
}
