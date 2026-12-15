using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.City;

internal enum CityKind
{
    Node,
    Part,
    Crew,
}

internal enum PartState
{
    Unknown,
    Up,
    Down,
    Idle,
}

/// <summary>A part of the city that turns about its own vertical axis: a crystal, a globe.</summary>
internal sealed record Spinner(IReadOnlyList<Face> Faces, Vec3 Pivot, double Speed);

/// <summary>A machine as a building, or a part of a machine as a small house. Everything that can be clicked.</summary>
internal sealed class CityObject
{
    public CityObject(CityKind kind, string id, string nodeId, Vec3 center, double width, double depth, double height)
    {
        Kind = kind;
        Id = id;
        NodeId = nodeId;
        Center = center;
        Width = width;
        Depth = depth;
        Height = height;
    }

    public CityKind Kind { get; }

    /// <summary>The id of the node, or of the part.</summary>
    public string Id { get; }

    public string NodeId { get; }

    public Vec3 Center { get; }

    public double Width { get; }

    public double Depth { get; }

    public double Height { get; }

    public double Radius => Math.Max(Width, Depth) / 2;

    public List<Face> Faces { get; } = [];

    public List<Spinner> Spinners { get; } = [];

    public LabNode? Node { get; init; }

    public LabComponent? Part { get; init; }

    public Rgb Color { get; init; }

    // What the data says right now.
    public NodeState State { get; set; } = NodeState.Unknown;

    public PartState PartState { get; set; }

    public bool Busy { get; set; }

    public double? Load { get; set; }

    public LabPrinter? Printer { get; set; }
}

internal sealed record CityZone(string Id, string Label, Rgb Color, IReadOnlyList<Vec3> Outline, double X, double Z, double Width, double Depth);

/// <summary>A street (a network line) or a cable (a service line) between two nodes.</summary>
internal sealed record CityRoad(LabEdge Edge, IReadOnlyList<Vec3> Points, bool Cable);

/// <summary>The way of a job along the streets, as points in the city.</summary>
internal sealed class CityRoute
{
    private readonly double[] _cumulative;

    public CityRoute(LabJob job, IReadOnlyList<Vec3> points)
    {
        Job = job;
        Points = points;
        _cumulative = new double[points.Count];
        for (var i = 1; i < points.Count; i++)
        {
            _cumulative[i] = _cumulative[i - 1] + (points[i] - points[i - 1]).Length;
        }
    }

    public LabJob Job { get; }

    public IReadOnlyList<Vec3> Points { get; }

    public double Length => _cumulative[^1];

    /// <summary>The point at this distance from the start, a little above the street.</summary>
    public Vec3 At(double distance)
    {
        var d = Math.Clamp(distance, 0, Length);
        var k = 1;
        while (k < _cumulative.Length - 1 && _cumulative[k] < d)
        {
            k++;
        }

        var span = _cumulative[k] - _cumulative[k - 1];
        var f = span < 1e-9 ? 0 : (d - _cumulative[k - 1]) / span;
        return Points[k - 1] + ((Points[k] - Points[k - 1]) * f) + new Vec3(0, 1.6, 0);
    }
}

/// <summary>Where a session or agent stands: at a machine, at one of its parts, or only passing by.</summary>
internal sealed record CrewSlot(LabJob Job, string NodeId, string? PartId, bool Via, double X, double Z);

/// <summary>
/// The city of the lab: a building for every machine and service, a small house in front of it for every part, streets and
/// cables for the lines, districts for the zones. Built from the same data as the flat map and the web page; it has no
/// drawing types, so it is tested without a display.
/// </summary>
internal sealed class CityScene
{
    public const double Scale = 1.0 / 6;
    public const double Ground = 0.5;

    private readonly Dictionary<string, CityObject> _nodes = [];
    private readonly Dictionary<string, CityObject> _parts = [];

    private CityScene(LabTopology topology)
    {
        Topology = topology;
    }

    public LabTopology Topology { get; }

    public IReadOnlyList<CityZone> Zones { get; private set; } = [];

    public IReadOnlyList<CityObject> Nodes => _nodes.Values.ToList();

    public IReadOnlyList<CityObject> Parts => _parts.Values.ToList();

    public IReadOnlyList<CityObject> Fillers { get; private set; } = [];

    public IReadOnlyList<CityRoad> Roads { get; private set; } = [];

    public (double MinX, double MinZ, double MaxX, double MaxZ) Bounds { get; private set; } = (0, 0, 400, 240);

    public Vec3 Center => new((Bounds.MinX + Bounds.MaxX) / 2, 0, (Bounds.MinZ + Bounds.MaxZ) / 2);

    public IEnumerable<CityObject> Objects => _nodes.Values.Concat(_parts.Values);

    public CityObject? Node(string id) => _nodes.GetValueOrDefault(id);

    public CityObject? Part(string id) => _parts.GetValueOrDefault(id);

    public static CityScene Build(LabTopology topology)
    {
        var scene = new CityScene(topology);
        var nodes = topology.Nodes.Where(node => !Crew.IsClaude(node)).ToList();

        var zones = new List<CityZone>();
        foreach (var zone in topology.Zones.Where(zone => nodes.Any(node => node.Zone == zone.Id)))
        {
            Rgb.TryParse(zone.Color, out var color);
            var (x, z, w, d) = (zone.X * Scale, zone.Y * Scale, zone.Width * Scale, zone.Height * Scale);
            zones.Add(new CityZone(zone.Id, zone.PlainName, color, RoundedRectangle(x, z, w, d, 5), x, z, w, d));
        }

        scene.Zones = zones;
        foreach (var node in nodes)
        {
            scene._nodes[node.Id] = CityBuildings.Build(node);
        }

        foreach (var node in nodes)
        {
            scene.PlaceParts(node);
        }

        scene.Roads = scene.RoadsOf(topology.Edges);
        scene.Bounds = zones.Count == 0
            ? (scene._nodes.Values.Select(o => o.Center.X).DefaultIfEmpty(0).Min() - 40, scene._nodes.Values.Select(o => o.Center.Z).DefaultIfEmpty(0).Min() - 40, scene._nodes.Values.Select(o => o.Center.X).DefaultIfEmpty(400).Max() + 40, scene._nodes.Values.Select(o => o.Center.Z).DefaultIfEmpty(240).Max() + 40)
            : (zones.Min(z => z.X), zones.Min(z => z.Z), zones.Max(z => z.X + z.Width), zones.Max(z => z.Z + z.Depth));
        scene.Fillers = scene.MakeFillers();
        return scene;
    }

    /// <summary>The state of everything, from the newest answers of the service.</summary>
    public void Apply(LabSummary? summary, LabState? state)
    {
        var active = summary?.Active.Where(Crew.IsOnDuty).ToList() ?? [];
        var slots = new List<(LabJob Job, bool Via, string NodeId)>();
        foreach (var job in active)
        {
            foreach (var place in Crew.WorkplacesOf(job, Topology.Nodes))
            {
                slots.Add((job, place.Via, place.NodeId));
            }
        }

        foreach (var node in _nodes.Values)
        {
            var status = summary?.Nodes.FirstOrDefault(each => each.Id == node.Id);
            node.State = status?.State ?? NodeState.Unknown;
            var load = Math.Max(status?.Cpu ?? -1, status?.Gpu ?? -1);
            node.Load = load >= 0 && node.State is NodeState.On or NodeState.Warn ? load : null;
            node.Busy = Words.IsBusy(node.Id, slots.Where(each => each.NodeId == node.Id).Select(each => (each.Job, each.Via)));
            var detail = state is not null && state.Nodes.TryGetValue(node.Id, out var found) ? found : null;
            node.Printer = detail?.Printer;
            foreach (var part in _parts.Values.Where(each => each.NodeId == node.Id))
            {
                var up = detail is not null && detail.Parts.TryGetValue(part.Id, out var word) ? word : null;
                part.State = node.State;
                part.PartState = node.State == NodeState.Off || (part.Part!.Optional && up == "down") ? PartState.Idle
                    : up == "up" ? PartState.Up : up == "down" ? PartState.Down : PartState.Unknown;
            }
        }
    }

    /// <summary>Those on duty, with the place where each stands, in a fixed order, so that nobody jumps about.</summary>
    public IReadOnlyList<CrewSlot> CrewSlots(LabSummary? summary)
    {
        var result = new List<CrewSlot>();
        if (summary is null)
        {
            return result;
        }

        var here = new Dictionary<(string Node, string Part), List<(LabJob Job, bool Via)>>();
        foreach (var job in summary.Active.Where(Crew.IsOnDuty))
        {
            foreach (var place in Crew.WorkplacesOf(job, Topology.Nodes))
            {
                var part = place.Comps.FirstOrDefault(comp => _parts.ContainsKey(comp)) ?? string.Empty;
                if (!_nodes.ContainsKey(place.NodeId))
                {
                    continue;
                }

                if (!here.TryGetValue((place.NodeId, part), out var list))
                {
                    here[(place.NodeId, part)] = list = [];
                }

                list.Add((job, place.Via));
            }
        }

        foreach (var ((nodeId, partId), list) in here)
        {
            list.Sort(Crew.Compare);
            for (var i = 0; i < list.Count; i++)
            {
                var (x, z) = SlotAt(nodeId, partId.Length > 0 ? partId : null, i, list.Count);
                result.Add(new CrewSlot(list[i].Job, nodeId, partId.Length > 0 ? partId : null, list[i].Via, x, z));
            }
        }

        return result;
    }

    /// <summary>The way a running job takes from the notebook to its machines: along the streets, one line per machine.</summary>
    public IReadOnlyList<CityRoute> RoutesOf(LabSummary? summary)
    {
        var routes = new List<CityRoute>();
        if (summary is null || !_nodes.ContainsKey(MapLayout.EntryNodeId))
        {
            return routes;
        }

        foreach (var job in summary.Active.Where(job => job.State == JobState.Run))
        {
            var chain = new List<string> { MapLayout.EntryNodeId };
            foreach (var target in job.Targets.Where(_nodes.ContainsKey).Distinct())
            {
                var way = WayBetween(chain[^1], target);
                chain.AddRange(way.Skip(1));
            }

            if (chain.Count < 2 || routes.Count >= 40)
            {
                continue;
            }

            var points = new List<Vec3>();
            for (var i = 1; i < chain.Count; i++)
            {
                var road = Roads.FirstOrDefault(each => (each.Edge.A == chain[i - 1] && each.Edge.B == chain[i]) || (each.Edge.B == chain[i - 1] && each.Edge.A == chain[i]));
                if (road is null)
                {
                    continue;
                }

                var line = road.Points.ToList();
                if (road.Edge.A != chain[i - 1])
                {
                    line.Reverse();
                }

                points.AddRange(points.Count == 0 ? line : line.Skip(1));
            }

            if (points.Count >= 2)
            {
                routes.Add(new CityRoute(job, points));
            }
        }

        return routes;
    }

    // The shortest way along the lines of the map, by nodes.
    private List<string> WayBetween(string from, string to)
    {
        if (from == to)
        {
            return [from];
        }

        var before = new Dictionary<string, string?> { [from] = null };
        var queue = new Queue<string>([from]);
        while (queue.Count > 0)
        {
            var at = queue.Dequeue();
            foreach (var edge in Topology.Edges.Where(each => each.IsNetwork && (each.A == at || each.B == at)))
            {
                var next = edge.A == at ? edge.B : edge.A;
                if (before.TryAdd(next, at))
                {
                    queue.Enqueue(next);
                }
            }
        }

        if (!before.ContainsKey(to))
        {
            return [from, to];
        }

        var way = new List<string> { to };
        while (before[way[^1]] is { } previous)
        {
            way.Add(previous);
        }

        way.Reverse();
        return way;
    }

    private (double X, double Z) SlotAt(string nodeId, string? partId, int index, int total)
    {
        var node = _nodes[nodeId];
        if (partId is not null && _parts.TryGetValue(partId, out var part))
        {
            var angle = index * 2.4;
            var radius = 1.9 + (index / 6 * 1.2);
            return (part.Center.X + (Math.Cos(angle) * radius), part.Center.Z + 2.3 + (Math.Sin(angle) * radius * 0.4));
        }

        if (nodeId == MapLayout.EntryNodeId)
        {
            var angle = index * 0.95;
            var radius = 2 + (index / 8 * 1.9);
            return (node.Center.X - 15 + (Math.Cos(angle) * radius * 1.1), node.Center.Z + 10 + (Math.Sin(angle) * radius * 0.9));
        }

        const int perRow = 8;
        var row = index / perRow;
        var inRow = Math.Min(perRow, total - (row * perRow));
        return (node.Center.X + ((index % perRow) - ((inRow - 1) / 2.0)) * 2.2, node.Center.Z - (node.Depth / 2) - 3.4 - (row * 2.2));
    }

    private void PlaceParts(LabNode node)
    {
        var owner = _nodes[node.Id];
        var comps = node.Components.OrderBy(comp => comp.Group, StringComparer.Ordinal).ToList();
        if (comps.Count == 0)
        {
            return;
        }

        var cols = Math.Clamp((int)Math.Ceiling(Math.Sqrt(comps.Count * 1.9)), 1, 9);
        const double pitch = 5.4;
        var z0 = owner.Center.Z + (owner.Depth / 2) + 7;
        for (var i = 0; i < comps.Count; i++)
        {
            var row = i / cols;
            var inRow = Math.Min(cols, comps.Count - (row * cols));
            var x = owner.Center.X + (((i % cols) - ((inRow - 1) / 2.0)) * pitch);
            _parts[comps[i].Id] = CityBuildings.BuildPart(node, comps[i], x, z0 + (row * pitch));
        }
    }

    private List<CityRoad> RoadsOf(IReadOnlyList<LabEdge> edges)
    {
        var roads = new List<CityRoad>();
        foreach (var edge in edges)
        {
            if (!_nodes.TryGetValue(edge.A, out var a) || !_nodes.TryGetValue(edge.B, out var b) || edge.Type == "run")
            {
                continue;
            }

            if (!edge.IsNetwork)
            {
                var from = new Vec3(a.Center.X, Ground + (a.Height * 0.8), a.Center.Z);
                var to = new Vec3(b.Center.X, Ground + (b.Height * 0.8), b.Center.Z);
                var middle = ((from + to) * 0.5) + new Vec3(0, 14 + ((to - from).Length * 0.12), 0);
                var points = Enumerable.Range(0, 17).Select(i =>
                {
                    var t = i / 16.0;
                    return (from * ((1 - t) * (1 - t))) + (middle * (2 * t * (1 - t))) + (to * (t * t));
                }).ToList();
                roads.Add(new CityRoad(edge, points, true));
                continue;
            }

            roads.Add(new CityRoad(edge, RoadPoints(edge, a.Center, b.Center), false));
        }

        return roads;
    }

    /// <summary>A street runs along the bus line of the edge, as the line does on the map; without one it bends once.</summary>
    internal static List<Vec3> RoadPoints(LabEdge edge, Vec3 a, Vec3 b)
    {
        var y = Ground + 0.1;
        Vec3 P(double x, double z) => new(x, y, z);
        var points = new List<Vec3> { P(a.X, a.Z) };
        if (edge.Bus is { } bus)
        {
            var x = bus * Scale;
            if (Math.Abs(a.X - x) > 1)
            {
                points.Add(P(x, a.Z));
            }

            if (Math.Abs(b.X - x) > 1)
            {
                points.Add(P(x, b.Z));
            }
        }
        else if (Math.Abs(a.X - b.X) > 1 && Math.Abs(a.Z - b.Z) > 1)
        {
            points.Add(P(b.X, a.Z));
        }

        points.Add(P(b.X, b.Z));
        return points;
    }

    private List<CityObject> MakeFillers()
    {
        var fillers = new List<CityObject>();
        var keep = _nodes.Values.Select(o => (o.Center.X, o.Center.Z, R: (Math.Max(o.Width, o.Depth) / 2) + 6))
            .Concat(_parts.Values.Select(o => (o.Center.X, o.Center.Z, R: 5.0))).ToList();
        foreach (var zone in Zones)
        {
            var random = new Random(zone.Id.Aggregate(17, (h, c) => unchecked((h * 31) + c)));
            var want = (int)Math.Min(28, zone.Width * zone.Depth / 420);
            for (var tries = 0; tries < 500 && want > 0; tries++)
            {
                var x = zone.X + 6 + (random.NextDouble() * (zone.Width - 12));
                var z = zone.Z + 6 + (random.NextDouble() * (zone.Depth - 16));
                var size = 3 + (random.NextDouble() * 3.4);
                if (keep.Any(k => Math.Abs(k.X - x) < k.R + size && Math.Abs(k.Z - z) < k.R + size)
                    || Roads.Any(road => !road.Cable && NearRoad(road.Points, x, z, size + 3)))
                {
                    continue;
                }

                var height = 2 + (random.NextDouble() * 6);
                var mesh = new MeshBuilder();
                var tone = (byte)(46 + random.Next(34));
                mesh.Box(x, Ground, z, size, height, size, new Rgb(tone, (byte)(tone + 8), (byte)(tone + 26)), windows: true);
                var filler = new CityObject(CityKind.Node, "filler", string.Empty, new Vec3(x, Ground, z), size, size, height);
                filler.Faces.AddRange(mesh.Faces);
                fillers.Add(filler);
                keep.Add((x, z, size));
                want--;
            }
        }

        return fillers;
    }

    private static bool NearRoad(IReadOnlyList<Vec3> points, double x, double z, double distance)
    {
        for (var i = 1; i < points.Count; i++)
        {
            var (a, b) = (points[i - 1], points[i]);
            var dx = b.X - a.X;
            var dz = b.Z - a.Z;
            var length2 = (dx * dx) + (dz * dz);
            var t = length2 < 1e-9 ? 0 : Math.Clamp((((x - a.X) * dx) + ((z - a.Z) * dz)) / length2, 0, 1);
            if (Math.Sqrt(Math.Pow(x - (a.X + (dx * t)), 2) + Math.Pow(z - (a.Z + (dz * t)), 2)) < distance)
            {
                return true;
            }
        }

        return false;
    }

    private static List<Vec3> RoundedRectangle(double x, double z, double w, double d, double r)
    {
        var points = new List<Vec3>();
        void Corner(double cx, double cz, double from)
        {
            for (var i = 0; i <= 5; i++)
            {
                var a = from + (Math.PI / 2 * i / 5);
                points.Add(new Vec3(cx + (Math.Cos(a) * r), Ground, cz + (Math.Sin(a) * r)));
            }
        }

        Corner(x + w - r, z + d - r, 0);
        Corner(x + r, z + d - r, Math.PI / 2);
        Corner(x + r, z + r, Math.PI);
        Corner(x + w - r, z + r, Math.PI * 1.5);
        return points;
    }
}
