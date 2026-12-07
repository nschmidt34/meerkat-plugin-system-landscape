using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Map;

public sealed record MapZone(LabZone Zone, Box Box)
{
    /// <summary>
    /// The part below the box, at its left, that goes with the zone: the frame reaches down there around the column
    /// of the notebook, beside what stands below the zone. Null for a plain frame.
    /// </summary>
    public Box? Leg { get; init; }
}

/// <summary>A node of the map as it is drawn: where, how big, and what is known about it.</summary>
public sealed record MapNode(LabNode Node, LabNodeStatus? Status, Box Box)
{
    public string Id => Node.Id;

    public NodeState State => Status?.State ?? NodeState.Unknown;

    /// <summary>The name in everyday words.</summary>
    public string Title { get; init; } = Node.PlainName;

    public string Subtitle { get; init; } = Node.PlainShort;

    /// <summary>Someone is at work here.</summary>
    public bool Busy { get; init; }
}

public sealed record MapEdge(LabEdge Edge, IReadOnlyList<Pt> Points);

/// <summary>The word on a line, where there is room for it.</summary>
public sealed record MapLabel(string Text, Box Box);

public enum MapRowKind
{
    Status,
    Gauge,
    Progress,
    Note,
    Group,
    Failed,
    ClaudeHeader,
    ClaudeStats,

    /// <summary>The words above the virtual test devices.</summary>
    Heading,
}

/// <summary>A line of what a card says about its node.</summary>
public sealed record MapRow(string NodeId, MapRowKind Kind, Box Box, string Text)
{
    /// <summary>The symbol of a status, or what is written at the right end of the row.</summary>
    public string Extra { get; init; } = string.Empty;

    public NodeState Tone { get; init; } = NodeState.Unknown;

    /// <summary>How busy, one to four.</summary>
    public int Level { get; init; }

    public double Percent { get; init; }
}

/// <summary>The figure of a session or an agent at the machine it works on.</summary>
public sealed record MapFigure(LabJob Job, string NodeId, bool Via, Box Box);

/// <summary>The figures at one part of a machine, with its name above them.</summary>
public sealed record MapStation(string NodeId, string Label, Box Box);

/// <summary>Stands for the figures there was no room for.</summary>
public sealed record MapMore(string NodeId, int Count, Box Box);

/// <summary>The small mark of a virtual test device on the card of its machine.</summary>
public sealed record MapDevice(string NodeId, LabDevice Device, Box Box);

/// <summary>A session in the list of the letters.</summary>
public sealed record MapLegend(string Mark, string Title, int Agents, Box Box);

/// <summary>The panel "what is happening", with how much of what there is.</summary>
public sealed record MapActivityPanel(Box Box, int Done, int Running, int Problems);

/// <param name="Where">The machines it happens on, in everyday words; empty when it names none.</param>
public sealed record MapActivityRow(LabActivity Activity, string Who, string Where, ActivityState State, string Mark, Box Box);

/// <summary>The way of one active job to one of its machines.</summary>
public sealed record MapRoute(LabJob Job, string TargetId, IReadOnlyList<Pt> Points, double Length)
{
    /// <summary>The point at a distance from the start of the route, which is clamped to the route.</summary>
    public Pt At(double distance)
    {
        if (Points.Count == 0)
        {
            return default;
        }

        var remaining = Math.Clamp(distance, 0, Length);
        for (var index = 1; index < Points.Count; index++)
        {
            var segment = Points[index - 1].DistanceTo(Points[index]);
            if (remaining <= segment && segment > 0)
            {
                var part = remaining / segment;
                return new Pt(
                    Points[index - 1].X + ((Points[index].X - Points[index - 1].X) * part),
                    Points[index - 1].Y + ((Points[index].Y - Points[index - 1].Y) * part));
            }

            remaining -= segment;
        }

        return Points[^1];
    }
}

/// <summary>
/// Where everything of the map goes for a given room, all in units that the control scales; one unit is one pixel
/// at a zoom of one. It follows the simple view of the web page of the Laborkarte: the zones side by side, the
/// notebook with Claude Code in a column of its own with "what is happening" below it, routers on top of their zone,
/// every card as high as what is on it and the room that is left between the cards. A second site stands in a frame of
/// its own below its zone; under a zone with the column of the notebook it only takes the width of the machines, so
/// that "what is happening" reaches to the bottom beside it. Below each other where it gets too narrow. Pure arithmetic,
/// so that it is tested without a display. The topology is optional: without it the nodes of the summary are placed alone.
/// </summary>
public sealed class MapLayout
{
    /// <summary>The machine that sessions and agents work from, as in the web page of the Laborkarte.</summary>
    public const string EntryNodeId = "nb";

    public const double MinZoom = 0.9;
    public const double SmallestZoom = 0.7;
    public const double MaxZoom = 1.15;

    public const double Padding = 6;
    public const double ZoneTop = 12;
    public const double ContentTop = 33;
    public const double ZonePad = 12;
    public const double ZoneGap = 14;
    public const double ColumnGap = 22;
    public const double CardGap = 10;

    public const double MinSideWidth = 290;
    public const double SideWidth = 332;
    public const double MaxSideWidth = 410;
    public const double MinColumnWidth = 216;
    public const double ColumnWidth = 252;
    public const double MaxColumnWidth = 316;
    public const double TopCardWidth = 236;

    public const double CardPadding = 11;
    public const double IconSize = 36;
    public const double FigureHeight = 34;
    public const double MinFigureWidth = 92;
    public const double MaxFigureWidth = 190;

    /// <summary>Room for "von Claude A" in full; more than two figures stand in a row only if each gets this much.</summary>
    public const double FullFigureWidth = 104;
    public const int MaxFigures = 12;
    public const double DeviceHeight = 30;
    public const double MinDeviceWidth = 108;
    public const double SubZoneGap = 16;
    public const double LegendRowHeight = 21;
    public const int MaxLegendRows = 6;
    public const double ActivityHeader = 46;
    public const double ActivityRowHeight = 36;
    public const double MinActivityHeight = 128;

    private const double ContentBottom = 16;
    private const double StationHeader = 19;
    private const double FigureGap = 4;
    private const double DeviceGap = 5;
    private const double LegClearance = 6;
    private const double SameColumn = 120;
    private const double MaxSpread = 40;
    private const double StackedActivityHeight = 200;
    private const int MaxRoutes = 40;
    private const double StaleRunSeconds = 900;

    private readonly Dictionary<string, MapNode> _byId;

    private MapLayout(Parts parts, double width, double height, bool stacked, IReadOnlyList<MapEdge> edges, IReadOnlyList<MapRoute> routes)
    {
        Width = width;
        Height = height;
        IsStacked = stacked;
        Zones = parts.Zones;
        Nodes = parts.Nodes;
        Rows = parts.Rows;
        Figures = parts.Figures;
        Stations = parts.Stations;
        More = parts.More;
        Devices = parts.Devices;
        Legend = parts.Legend;
        Activity = parts.Activity;
        ActivityRows = parts.ActivityRows;
        Edges = edges;
        Routes = routes;
        _byId = parts.Nodes.ToDictionary(node => node.Id);
    }

    public double Width { get; }

    public double Height { get; }

    /// <summary>True when the zones stand below each other, because side by side they would be too narrow.</summary>
    public bool IsStacked { get; }

    /// <summary>The width at which every column has its natural size.</summary>
    public double PreferredWidth { get; private init; }

    public IReadOnlyList<MapZone> Zones { get; }

    public IReadOnlyList<MapNode> Nodes { get; }

    public IReadOnlyList<MapRow> Rows { get; }

    public IReadOnlyList<MapFigure> Figures { get; }

    public IReadOnlyList<MapStation> Stations { get; }

    public IReadOnlyList<MapMore> More { get; }

    public IReadOnlyList<MapDevice> Devices { get; }

    public IReadOnlyList<MapLegend> Legend { get; }

    public MapActivityPanel? Activity { get; }

    public IReadOnlyList<MapActivityRow> ActivityRows { get; }

    public IReadOnlyList<MapLabel> Labels { get; private init; } = [];

    /// <summary>The card that lists the sessions: the notebook, or without one the card of Claude Code.</summary>
    public string? LegendNodeId { get; private init; }

    public IReadOnlyList<MapEdge> Edges { get; }

    public IReadOnlyList<MapRoute> Routes { get; }

    public static MapLayout Empty { get; } = new(new Parts(), 0, 0, false, [], []);

    public MapNode? Find(string? id) => id is not null && _byId.TryGetValue(id, out var node) ? node : null;

    /// <summary>The node whose card holds the point.</summary>
    public MapNode? HitTest(Pt point) => Nodes.LastOrDefault(node => node.Box.Contains(point));

    /// <summary>What a click at the point chooses: a figure, a line of what is happening, or a card; null for nothing.</summary>
    public string? Pick(Pt point) =>
        Figures.FirstOrDefault(figure => figure.Box.Contains(point))?.Job.Id
        ?? ActivityRows.FirstOrDefault(row => row.Box.Contains(point) && row.Activity.JobId.Length > 0)?.Activity.JobId
        ?? HitTest(point)?.Id;

    /// <summary>The topology that the nodes of a summary alone make: no zones and no lines.</summary>
    public static LabTopology TopologyOf(LabSummary summary)
    {
        var nodes = summary.Nodes
            .Select(node => new LabNode(node.Id, node.Label, node.Kind, node.Zone, node.X, node.Y, node.Color, false, null, null, []))
            .ToList();
        var width = nodes.Select(node => node.X).DefaultIfEmpty(0).Max() + 150;
        var height = nodes.Select(node => node.Y).DefaultIfEmpty(0).Max() + 100;
        return new LabTopology("Infrastruktur", width, height, [], nodes, []);
    }

    /// <summary>
    /// The layout and the zoom that use the room best: at the natural size, a little larger on a wide page and a
    /// little smaller where it gets full, so that everything is seen as a whole. Where even that is not enough, figures
    /// are counted instead of drawn; only what still does not fit is scrolled to. A height of zero is unknown.
    /// </summary>
    public static (MapLayout Layout, double Zoom) Fit(
        LabTopology? topology, LabSummary? summary, double width, double height, LabState? state = null, IReadOnlyList<LabActivity>? activity = null)
    {
        var natural = Compute(topology, summary, width, 0, MaxFigures, state, activity);
        if (height > 0 && natural.PreferredWidth > 0)
        {
            var wide = Math.Clamp(Math.Floor(width / natural.PreferredWidth * 20) / 20, 1, MaxZoom);
            foreach (var (figures, largest, smallest) in new[] { (MaxFigures, wide, MinZoom), (6, 1.0, MinZoom), (MaxFigures, MinZoom, SmallestZoom), (4, MinZoom, SmallestZoom) })
            {
                for (var step = (int)Math.Round(largest * 20); step >= (int)Math.Round(smallest * 20); step--)
                {
                    var zoom = step / 20d;
                    var layout = Compute(topology, summary, width / zoom, height / zoom, figures, state, activity);
                    if (layout.Height <= (height / zoom) + 0.5 && (!layout.IsStacked || zoom == 1))
                    {
                        return (layout, zoom);
                    }
                }
            }
        }

        return (natural, 1);
    }

    public static MapLayout Compute(
        LabTopology? topology,
        LabSummary? summary,
        double width,
        double minHeight = 0,
        int maxFigures = MaxFigures,
        LabState? state = null,
        IReadOnlyList<LabActivity>? activity = null)
    {
        if (topology is null)
        {
            if (summary is null || summary.Nodes.Count == 0)
            {
                return Empty;
            }

            topology = TopologyOf(summary);
        }

        var statuses = (summary?.Nodes ?? []).GroupBy(node => node.Id).ToDictionary(group => group.Key, group => group.First());
        var nodes = topology.Nodes.ToList();

        // A node the summary knows and the topology does not (it is newer) is placed where the summary says.
        foreach (var status in statuses.Values.Where(status => nodes.All(node => node.Id != status.Id)))
        {
            nodes.Add(new LabNode(status.Id, status.Label, status.Kind, status.Zone, status.X, status.Y, status.Color, false, null, null, []));
        }

        // Claude Code runs on the notebook: the two are one card, and the lines of the one start at the other.
        var links = topology.Edges.ToList();
        var claude = nodes.FirstOrDefault(Crew.IsClaude);
        var home = nodes.FirstOrDefault(node => node.Id == EntryNodeId);
        var host = home?.Id ?? claude?.Id;
        if (claude is not null && home is not null)
        {
            nodes.Remove(claude);
            links = links
                .Select(edge => edge with { A = edge.A == claude.Id ? home.Id : edge.A, B = edge.B == claude.Id ? home.Id : edge.B })
                .Where(edge => edge.A != edge.B)
                .DistinctBy(edge => (edge.A, edge.B, edge.Type))
                .ToList();
        }

        var crew = new Dictionary<string, List<(LabJob Job, bool Via, IReadOnlyList<string> Comps)>>();
        foreach (var job in (summary?.Active ?? []).Where(Crew.IsOnDuty))
        {
            foreach (var place in Crew.WorkplacesOf(job, nodes))
            {
                if (!crew.TryGetValue(place.NodeId, out var list))
                {
                    crew[place.NodeId] = list = [];
                }

                list.Add((job, place.Via, place.Comps));
            }
        }

        var parts = new Parts();
        var context = new Context(statuses, crew, summary, state, parts, host, maxFigures);
        var groups = GroupsOf(topology, nodes, host);
        var minimum = TotalWidth(groups, MinSideWidth, MinColumnWidth);
        var preferred = TotalWidth(groups, SideWidth, ColumnWidth);
        var stacked = groups.Count > 0 && width < minimum;
        var hubs = new Dictionary<string, (Group Group, double Bus)>();
        var below = new Dictionary<string, Box>();
        var height = stacked
            ? PlaceStacked(context, groups, width, activity, nodes)
            : PlaceSideBySide(context, groups, width, minimum, preferred, minHeight, activity, nodes, hubs, below);

        var boxes = parts.Nodes.ToDictionary(node => node.Id, node => node.Box);
        var centers = boxes.ToDictionary(pair => pair.Key, pair => pair.Value.Center);
        var edges = links
            .Where(edge => boxes.ContainsKey(edge.A) && boxes.ContainsKey(edge.B))
            .Select(edge => new MapEdge(edge, DropOf(edge, boxes, below) ?? PointsOf(edge, boxes, hubs, host)))
            .ToList();
        var routes = summary is null ? [] : RoutesOf(summary, nodes, centers, edges);
        return new MapLayout(parts, width, height, stacked, edges, routes)
        {
            LegendNodeId = parts.Legend.Count > 0 ? host : null,
            PreferredWidth = preferred,
            Labels = stacked ? [] : LabelsOf(edges, boxes),
        };
    }

    /// <summary>A line from card to card that turns in the gap next to the second one.</summary>
    internal static List<Pt> EdgePoints(Box a, Box b)
    {
        var (from, to) = (a.Center, b.Center);
        if (Math.Abs(from.Y - to.Y) < 1 || Math.Abs(from.X - to.X) < 1)
        {
            return [from, to];
        }

        var x = to.X > from.X ? b.X - (ColumnGap / 2) : b.Right + (ColumnGap / 2);
        return [from, new Pt(x, from.Y), new Pt(x, to.Y), to];
    }

    // A line to a zone below another one runs down in the gap beside the two, not across the cards above.
    private static List<Pt>? DropOf(LabEdge edge, Dictionary<string, Box> boxes, Dictionary<string, Box> below)
    {
        if (!edge.Drop)
        {
            return null;
        }

        var (low, high) = below.ContainsKey(edge.B) ? (edge.B, edge.A) : (edge.A, edge.B);
        if (!below.TryGetValue(low, out var frame))
        {
            return null;
        }

        var (from, card) = (boxes[high].Center, boxes[low]);
        if (from.X >= frame.X && from.X <= frame.Right)
        {
            return null;
        }

        var right = from.X > frame.Right;
        var x = right ? frame.Right + (ZoneGap / 2) : frame.X - (ZoneGap / 2);
        var end = new Pt(right ? card.Right : card.X, card.Center.Y);
        var line = Simplified([from, new Pt(x, from.Y), new Pt(x, end.Y), end]);
        if (high != edge.A)
        {
            line.Reverse();
        }

        return line;
    }

    // The lines of a network start at the router of their zone, run down between the columns and turn into the cards.
    private static List<Pt> PointsOf(LabEdge edge, Dictionary<string, Box> boxes, Dictionary<string, (Group Group, double Bus)> hubs, string? host)
    {
        var (a, b) = (boxes[edge.A], boxes[edge.B]);
        if (!edge.IsNetwork)
        {
            return [a.Center, b.Center];
        }

        var aIsHub = hubs.TryGetValue(edge.A, out var hubA);
        var bIsHub = hubs.TryGetValue(edge.B, out var hubB);
        if (aIsHub && bIsHub)
        {
            return [a.Center, b.Center];
        }

        if (!aIsHub && !bIsHub)
        {
            return EdgePoints(a, b);
        }

        var (hubId, otherId, info) = aIsHub ? (edge.A, edge.B, hubA) : (edge.B, edge.A, hubB);
        var (hub, other) = (boxes[hubId].Center, boxes[otherId].Center);
        List<Pt> line;
        if (info.Group.Side?.Id == otherId && otherId == host)
        {
            line = [hub, new Pt(other.X, hub.Y), other];
        }
        else if (info.Group.Columns.Any(column => column.Any(node => node.Id == otherId)))
        {
            line = Simplified([hub, new Pt(info.Bus, hub.Y), new Pt(info.Bus, other.Y), other]);
        }
        else
        {
            return EdgePoints(a, b);
        }

        if (!aIsHub)
        {
            line.Reverse();
        }

        return line;
    }

    private static List<MapLabel> LabelsOf(List<MapEdge> edges, Dictionary<string, Box> boxes)
    {
        var labels = new List<MapLabel>();
        foreach (var edge in edges.Where(edge => edge.Edge.Plain.Length > 0 && edge.Points.Count == 2))
        {
            var (a, b) = (boxes[edge.Edge.A], boxes[edge.Edge.B]);
            var (left, right) = a.X < b.X ? (a, b) : (b, a);
            var width = (edge.Edge.Plain.Length * 6.4) + 8;
            var box = new Box(((left.Right + right.X) / 2) - (width / 2), ((left.Center.Y + right.Center.Y) / 2) - 18, width, 15);
            if (right.X - left.Right >= width && boxes.Values.All(card => !Overlaps(card, box)))
            {
                labels.Add(new MapLabel(edge.Edge.Plain, box));
            }
        }

        return labels;
    }

    private static bool Overlaps(Box a, Box b) => a.X < b.Right && b.X < a.Right && a.Y < b.Bottom && b.Y < a.Bottom;

    private static List<(string Mark, string Title, int Agents)> LegendOf(LabSummary? summary) =>
        (summary?.Active ?? [])
            .Where(job => job.Mark.Length > 0)
            .GroupBy(job => job.Mark)
            .OrderBy(group => group.Key, StringComparer.Ordinal)
            .Select(group => (
                group.Key,
                group.FirstOrDefault(job => job.IsSession)?.Label ?? "Auftrag " + group.Key,
                group.Count(job => !job.IsSession && job.State != JobState.Done)))
            .ToList();

    // The zones from left to right, each with its columns of machines by their position in the simple view; routers
    // stand on top of their zone and the notebook in a column of its own in front.
    private static List<Group> GroupsOf(LabTopology topology, List<LabNode> nodes, string? host)
    {
        static double X(LabNode node) => node.SimpleX ?? node.X;
        static double Y(LabNode node) => node.SimpleY ?? node.Y;
        var zones = topology.Zones.OrderBy(zone => zone.X).ToList();
        var keys = zones.Select(zone => zone.Id).ToList();
        keys.AddRange(nodes.Select(node => node.Zone).Distinct().Where(zone => !keys.Contains(zone))
            .OrderBy(zone => nodes.Where(node => node.Zone == zone).Min(X)));

        // A zone stands below another one only if that one is drawn and is not below a third.
        var under = zones
            .Where(zone => zone.Under != zone.Id && zones.Any(parent => parent.Id == zone.Under && parent.Under.Length == 0) && nodes.Any(node => node.Zone == zone.Under))
            .ToList();
        keys.RemoveAll(key => under.Any(zone => zone.Id == key));
        var groups = new List<Group>();
        foreach (var key in keys)
        {
            var members = nodes.Where(node => node.Zone == key).ToList();
            if (members.Count == 0)
            {
                continue;
            }

            var side = members.FirstOrDefault(node => node.Id == host);
            var top = members.Where(node => node.IsNetwork && node != side).OrderBy(Y).ToList();
            var columns = new List<List<LabNode>>();
            var columnX = double.MinValue;
            foreach (var node in members.Where(node => !node.IsNetwork && node != side).OrderBy(X))
            {
                if (columns.Count == 0 || X(node) - columnX > SameColumn)
                {
                    columns.Add([]);
                    columnX = X(node);
                }

                columns[^1].Add(node);
            }

            if (columns.Count == 0 && (top.Count > 0 || side is null))
            {
                columns.Add([]);
            }

            groups.Add(new Group(
                zones.FirstOrDefault(zone => zone.Id == key),
                side,
                top,
                columns.Select(column => column.OrderBy(Y).ToList()).ToList())
            {
                Below = under
                    .Where(zone => zone.Under == key)
                    .Select(zone => new SubZone(zone, nodes.Where(node => node.Zone == zone.Id).OrderBy(X).ToList()))
                    .Where(each => each.Nodes.Count > 0)
                    .ToList(),
            });
        }

        return groups;
    }

    private static double TotalWidth(List<Group> groups, double side, double column) =>
        (2 * Padding)
        + groups.Sum(group =>
        {
            var count = group.Columns.Count + (group.Side is null ? 0 : 1);
            return (2 * ZonePad) + (group.Side is null ? 0 : side) + (group.Columns.Count * column) + (Math.Max(count - 1, 0) * ColumnGap);
        })
        + (Math.Max(groups.Count - 1, 0) * ZoneGap);

    private static double PlaceSideBySide(
        Context context,
        List<Group> groups,
        double width,
        double minimum,
        double preferred,
        double minHeight,
        IReadOnlyList<LabActivity>? activity,
        List<LabNode> nodes,
        Dictionary<string, (Group Group, double Bus)> hubs,
        Dictionary<string, Box> below)
    {
        var maximum = TotalWidth(groups, MaxSideWidth, MaxColumnWidth);
        double side, column;
        if (width <= preferred)
        {
            var part = preferred > minimum ? Math.Clamp((width - minimum) / (preferred - minimum), 0, 1) : 1;
            side = MinSideWidth + ((SideWidth - MinSideWidth) * part);
            column = MinColumnWidth + ((ColumnWidth - MinColumnWidth) * part);
        }
        else
        {
            var part = maximum > preferred ? Math.Clamp((width - preferred) / (maximum - preferred), 0, 1) : 0;
            side = SideWidth + ((MaxSideWidth - SideWidth) * part);
            column = ColumnWidth + ((MaxColumnWidth - ColumnWidth) * part);
        }

        // What is still left over widens the gaps between the columns.
        var gaps = groups.Sum(group => Math.Max(group.Columns.Count + (group.Side is null ? 0 : 1) - 1, 0));
        var used = TotalWidth(groups, side, column);
        var spread = gaps > 0 ? Math.Clamp((width - used) / gaps, 0, MaxSpread) : 0;
        var columnGap = ColumnGap + spread;
        var x = Math.Max((width - used - (spread * gaps)) / 2, 0) + Padding;

        var host = context.Host;
        double Inner(Group group)
        {
            var count = group.Columns.Count + (group.Side is null ? 0 : 1);
            return (group.Side is null ? 0 : side) + (group.Columns.Count * column) + (Math.Max(count - 1, 0) * columnGap);
        }

        double Span(Group group) => (group.Columns.Count * column) + (Math.Max(group.Columns.Count - 1, 0) * columnGap);

        // What stands below a zone leaves the column of the notebook free and stands below the machines alone, as long
        // as every card there stays at least as wide as a narrow column.
        bool Beside(Group group) => group.Side is not null && group.Columns.Count > 0 && group.Below.Count > 0
            && group.Below.All(each => (Span(group) - ((each.Nodes.Count - 1) * columnGap)) / each.Nodes.Count >= MinColumnWidth);
        double Room(Group group) => Beside(group) ? Span(group) : Inner(group);
        double Taken(Group group) => group.Below.Sum(each => SubZoneGap + SubZoneHeight(context, each, column, columnGap, Room(group)));

        var natural = ContentTop + ContentBottom + groups.Select(group =>
        {
            var machines = TopHeight(context, group, column) + group.Columns.Select(list => list.Sum(node => CardHeight(context, node, column) + CardGap) - CardGap).DefaultIfEmpty(0).Max();
            var own = group.Side is { } node ? CardHeight(context, node, side) + (node.Id == host ? CardGap + MinActivityHeight : 0) : 0;
            return Beside(group) ? Math.Max(machines + Taken(group), own) : Math.Max(machines, own) + Taken(group);
        }).DefaultIfEmpty(0).Max();
        var height = Math.Max(natural, minHeight);
        foreach (var group in groups)
        {
            // What stands below the zone is taken from its height.
            var (beside, taken) = (Beside(group), Taken(group));
            var bottom = height - ContentBottom - taken;
            var left = x + ZonePad;
            if (group.Side is { } home)
            {
                var own = PlaceCard(context, home, left, ContentTop, side);
                if (home.Id == host)
                {
                    var top = ContentTop + own + CardGap;
                    var end = beside ? height - ContentBottom : bottom;
                    PlaceActivity(context, activity, nodes, new Box(left, top, side, Math.Max(end - top, MinActivityHeight)));
                }

                left += side + (group.Columns.Count > 0 ? columnGap : 0);
            }

            var span = Span(group);
            var bus = group.Columns.Count > 1 ? left + column + (columnGap / 2) : left + (span / 2);
            var y = ContentTop;
            foreach (var node in group.Top)
            {
                var own = Math.Min(column, TopCardWidth);
                y += PlaceCard(context, node, (group.Columns.Count > 1 ? bus : left + (span / 2)) - (own / 2), y, own) + CardGap + 2;
                hubs[node.Id] = (group, bus);
            }

            for (var index = 0; index < group.Columns.Count; index++)
            {
                // The first card at the top, the last at the bottom, the room that is left between them.
                var list = group.Columns[index];
                var full = list.Sum(node => CardHeight(context, node, column));
                var gap = list.Count > 1 ? Math.Max((bottom - y - full) / (list.Count - 1), CardGap) : 0;
                var top = y;
                foreach (var node in list)
                {
                    top += PlaceCard(context, node, left + (index * (column + columnGap)), top, column) + gap;
                }
            }

            var right = left + span + ZonePad;

            // Beside the column of the notebook, the frame above reaches down around it and the frames below start after it.
            var (legRight, frameLeft) = (0d, x);
            if (beside)
            {
                legRight = left - columnGap + Math.Min(ZonePad, columnGap * 0.35);
                frameLeft = Math.Max(left - ZonePad, legRight + LegClearance);
            }

            var next = height - 4 - taken;
            if (group.Zone is { } zone)
            {
                context.Parts.Zones.Add(new MapZone(zone, new Box(x, ZoneTop, right - x, next - ZoneTop))
                {
                    Leg = beside ? new Box(x, next, legRight - x, taken) : null,
                });
            }

            foreach (var each in group.Below)
            {
                var frame = new Box(frameLeft, next + SubZoneGap, right - frameLeft, SubZoneHeight(context, each, column, columnGap, Room(group)));
                context.Parts.Zones.Add(new MapZone(each.Zone, frame));
                var widths = each.Nodes.Select(node => SubCardWidth(node, each, column, columnGap, Room(group))).ToList();
                var all = widths.Sum() + ((widths.Count - 1) * columnGap);

                // In line with the machines above where the frame stands below them alone.
                var cardX = beside ? left + ((span - all) / 2) : x + ((frame.Width - all) / 2);
                for (var index = 0; index < each.Nodes.Count; index++)
                {
                    PlaceCard(context, each.Nodes[index], cardX, frame.Y + ContentTop - ZoneTop, widths[index]);
                    below[each.Nodes[index].Id] = frame;
                    cardX += widths[index] + columnGap;
                }

                next = frame.Bottom;
            }

            x = right + ZoneGap;
        }

        return height;
    }

    // The cards of a second site stand side by side and share the width of the zone above if they do not fit.
    private static double SubCardWidth(LabNode node, SubZone zone, double column, double gap, double inner) =>
        Math.Min(node.Wide ? (2 * column) + gap : column, (inner - ((zone.Nodes.Count - 1) * gap)) / zone.Nodes.Count);

    // The label on top, the highest of the cards and the room below them.
    private static double SubZoneHeight(Context context, SubZone zone, double column, double gap, double inner) =>
        (ContentTop - ZoneTop) + zone.Nodes.Max(node => CardHeight(context, node, SubCardWidth(node, zone, column, gap, inner))) + ZonePad;

    private static double TopHeight(Context context, Group group, double column) =>
        group.Top.Sum(node => CardHeight(context, node, Math.Min(column, TopCardWidth)) + CardGap + 2);

    private static double PlaceStacked(Context context, List<Group> groups, double width, IReadOnlyList<LabActivity>? activity, List<LabNode> nodes)
    {
        var inner = Math.Max(width - (2 * Padding) - (2 * ZonePad), 80);
        var start = ZoneTop;
        foreach (var group in groups)
        {
            var count = Math.Clamp((int)((inner + ColumnGap) / (MinColumnWidth + ColumnGap)), 1, Math.Max(group.Columns.Count, 1));
            var column = Math.Min((inner - ((count - 1) * ColumnGap)) / count, MaxColumnWidth);
            var y = start + ContentTop - ZoneTop;
            if (group.Side is { } home)
            {
                var own = Math.Min(inner, MaxSideWidth);
                y += PlaceCard(context, home, (width - own) / 2, y, own) + CardGap;
                if (home.Id == context.Host)
                {
                    PlaceActivity(context, activity, nodes, new Box((width - own) / 2, y, own, StackedActivityHeight));
                    y += StackedActivityHeight + CardGap;
                }
            }

            foreach (var node in group.Top)
            {
                var own = Math.Min(column, TopCardWidth);
                y += PlaceCard(context, node, (width - own) / 2, y, own) + CardGap;
            }

            var columns = count >= group.Columns.Count
                ? group.Columns
                : Enumerable.Range(0, count).Select(index => group.Columns.Where((_, each) => each % count == index).SelectMany(list => list).ToList()).ToList();
            var span = (columns.Count * column) + (Math.Max(columns.Count - 1, 0) * ColumnGap);
            var x = (width - span) / 2;
            var bottom = y;
            for (var index = 0; index < columns.Count; index++)
            {
                var top = y;
                foreach (var node in columns[index])
                {
                    top += PlaceCard(context, node, x + (index * (column + ColumnGap)), top, column) + CardGap;
                }

                bottom = Math.Max(bottom, top);
            }

            if (group.Zone is { } zone)
            {
                context.Parts.Zones.Add(new MapZone(zone, new Box(Padding, start, Math.Max(width - (2 * Padding), 20), bottom - start + 4)));
            }

            start = bottom + 4 + ZoneGap + ZoneTop;
            foreach (var each in group.Below)
            {
                var top = start + ContentTop - ZoneTop;
                foreach (var node in each.Nodes)
                {
                    var own = Math.Min(inner, node.Wide ? MaxSideWidth : MaxColumnWidth);
                    top += PlaceCard(context, node, (width - own) / 2, top, own) + CardGap;
                }

                context.Parts.Zones.Add(new MapZone(each.Zone, new Box(Padding, start, Math.Max(width - (2 * Padding), 20), top - start + 4)));
                start = top + 4 + ZoneGap + ZoneTop;
            }
        }

        return start - ZoneGap - ZoneTop + 4;
    }

    private static void PlaceActivity(Context context, IReadOnlyList<LabActivity>? activity, List<LabNode> nodes, Box box)
    {
        var now = context.Summary?.Time ?? DateTimeOffset.UnixEpoch;
        var jobs = (context.Summary?.Active ?? []).GroupBy(job => job.Id).ToDictionary(group => group.Key, group => group.First());
        var byId = nodes.ToDictionary(node => node.Id);
        var lines = (activity ?? [])
            .Where(line => line.NodeId is null || byId.ContainsKey(line.NodeId))
            .Select(line => (Line: line, State: line.State == ActivityState.Running && (now - line.Time).TotalSeconds > StaleRunSeconds ? ActivityState.Warn : line.State))
            .ToList();
        context.Parts.Activity = new MapActivityPanel(
            box,
            lines.Count(line => line.State == ActivityState.Done),
            lines.Count(line => line.State is ActivityState.Running or ActivityState.Warn),
            lines.Count(line => line.State == ActivityState.Error));
        var room = Math.Max((int)((box.Height - ActivityHeader - 4) / ActivityRowHeight), 0);
        var y = box.Y + ActivityHeader;
        foreach (var (line, state) in lines.AsEnumerable().Reverse().Take(room))
        {
            var job = jobs.GetValueOrDefault(line.JobId);
            var said = line.NodeId is { } changed && byId[changed].IsRemote
                ? line with { Text = line.Text switch { "schläft jetzt" => "ist nicht mehr verbunden", "ist jetzt bereit" => "ist jetzt verbunden", var text => text } }
                : line;
            var who = line.NodeId is { } id ? byId[id].PlainName
                : job is not null ? Crew.NameOf(job)
                : line.Name.Length > 0 && line.Name != "Agent" ? line.Name
                : line.JobId.StartsWith("a:", StringComparison.Ordinal) ? "Helfer" : "Claude";
            var where = string.Join(" → ", line.Targets.Where(target => target != "anthropic" && byId.ContainsKey(target)).Select(target => byId[target].PlainName));
            context.Parts.ActivityRows.Add(new MapActivityRow(said, who, where, state, job?.Mark ?? string.Empty, new Box(box.X + 4, y, box.Width - 8, ActivityRowHeight)));
            y += ActivityRowHeight;
        }
    }

    private static double CardHeight(Context context, LabNode node, double width) =>
        PlaceCard(context with { Parts = new Parts() }, node, 0, 0, width);

    // Puts a card and what is on it, and answers how high it became.
    private static double PlaceCard(Context context, LabNode node, double x, double y, double width)
    {
        var status = context.Statuses.GetValueOrDefault(node.Id);
        var nodeState = status?.State ?? NodeState.Unknown;
        var detail = context.State?.Nodes.GetValueOrDefault(node.Id);
        var crew = context.Crew.GetValueOrDefault(node.Id) ?? [];
        var busy = Words.IsBusy(node.Id, crew.Select(each => (each.Job, each.Via)));
        var innerX = x + CardPadding;
        var innerWidth = Math.Max(width - (2 * CardPadding), 20);
        var bottom = y + 10 + IconSize + 6;

        MapRow Row(MapRowKind kind, double height, string text)
        {
            var row = new MapRow(node.Id, kind, new Box(innerX, bottom, innerWidth, height), text);
            bottom += height;
            return row;
        }

        if (detail?.Printer is { IsPrinting: true } printer && nodeState != NodeState.Off)
        {
            context.Parts.Rows.Add(Row(MapRowKind.Status, 22, "Druckt gerade") with { Tone = NodeState.On, Extra = "printer" });
            bottom += 4;
            context.Parts.Rows.Add(Row(MapRowKind.Progress, 16, $"{printer.Percent:0} %") with { Percent = printer.Percent });
            if (printer.RemainingMinutes is { } minutes)
            {
                bottom += 2;
                context.Parts.Rows.Add(Row(MapRowKind.Note, 16, Words.Remaining(minutes)));
            }
        }
        else
        {
            context.Parts.Rows.Add(Row(MapRowKind.Status, 22, Words.Status(node, nodeState, busy)) with { Tone = nodeState, Extra = Words.StatusIcon(nodeState) });
            if (nodeState is NodeState.On or NodeState.Warn && Words.Load(status?.Cpu, status?.Gpu) is var (level, word))
            {
                bottom += 3;
                context.Parts.Rows.Add(Row(MapRowKind.Gauge, 17, word) with { Level = level });
            }
        }

        if (node.IsRemote && nodeState == NodeState.Off && detail is not null && context.Summary is { } read)
        {
            bottom += 1;
            context.Parts.Rows.Add(Row(MapRowKind.Note, 16, Words.LastSeen(detail.Seen, read.Time)));
        }

        if (detail is { Devices.Count: > 0 })
        {
            bottom += 5;
            context.Parts.Rows.Add(Row(MapRowKind.Heading, 15, Words.DevicesHeading(detail.Devices.Count)));
            bottom += 2;
            var columns = Math.Clamp((int)((innerWidth + DeviceGap) / (MinDeviceWidth + DeviceGap)), 1, node.Wide ? 3 : 2);
            var deviceWidth = (innerWidth - ((columns - 1) * DeviceGap)) / columns;
            for (var index = 0; index < detail.Devices.Count; index++)
            {
                var box = new Box(innerX + ((index % columns) * (deviceWidth + DeviceGap)), bottom + ((index / columns) * (DeviceHeight + DeviceGap)), deviceWidth, DeviceHeight);
                context.Parts.Devices.Add(new MapDevice(node.Id, detail.Devices[index], box));
            }

            bottom += (((detail.Devices.Count + columns - 1) / columns) * (DeviceHeight + DeviceGap)) - DeviceGap;
        }

        static int PerRow(double room)
        {
            var count = Math.Max((int)((room + FigureGap) / (MinFigureWidth + FigureGap)), 1);
            while (count > 2 && (room - ((count - 1) * FigureGap)) / count < FullFigureWidth)
            {
                count--;
            }

            return count;
        }

        void Figures(List<(LabJob Job, bool Via)> jobs, string label)
        {
            jobs.Sort(Crew.Compare);
            bottom += 6;
            var top = bottom;
            var (left, room) = (innerX, innerWidth);
            if (label.Length > 0)
            {
                bottom += StationHeader;
                (left, room) = (innerX + 3, innerWidth - 6);
            }

            var columns = PerRow(room);
            var figureWidth = Math.Min((room - ((columns - 1) * FigureGap)) / columns, MaxFigureWidth);
            var shown = jobs.Count > context.MaxFigures ? context.MaxFigures - 1 : jobs.Count;
            var cells = shown + (shown < jobs.Count ? 1 : 0);
            for (var index = 0; index < cells; index++)
            {
                var box = new Box(left + ((index % columns) * (figureWidth + FigureGap)), bottom + ((index / columns) * (FigureHeight + FigureGap)), figureWidth, FigureHeight);
                if (index < shown)
                {
                    context.Parts.Figures.Add(new MapFigure(jobs[index].Job, node.Id, jobs[index].Via, box));
                }
                else
                {
                    context.Parts.More.Add(new MapMore(node.Id, jobs.Count - shown, box));
                }
            }

            var lines = (cells + columns - 1) / columns;
            bottom += (lines * (FigureHeight + FigureGap)) - FigureGap;
            if (label.Length > 0)
            {
                bottom += 4;
                context.Parts.Stations.Add(new MapStation(node.Id, label, new Box(innerX, top, innerWidth, bottom - top)));
            }
        }

        var atParts = new HashSet<string>();

        void Stations(IEnumerable<LabComponent> components)
        {
            foreach (var component in components)
            {
                var there = crew.Where(entry => entry.Comps.Contains(component.Id)).Select(entry => (entry.Job, entry.Via)).ToList();
                if (there.Count > 0 && atParts.Add(component.Id))
                {
                    Figures(there, component.PlainName);
                }
            }
        }

        string PartState(LabComponent part) => detail?.Parts.GetValueOrDefault(part.Id) ?? string.Empty;

        if (Words.IsGrouped(node))
        {
            var groups = node.Components.Where(part => part.Group.Length > 0 && part.Group is not ("Dienste" or "Bauteile")).GroupBy(part => part.Group).ToList();
            if (groups.Count > 0)
            {
                bottom += 4;
            }

            foreach (var group in groups)
            {
                var needed = group.Where(part => !part.Optional).Select(PartState).ToList();
                var failed = needed.Count(part => part == "down");
                var tone = failed > 0 ? NodeState.Down : needed.Count > 0 && needed.All(part => part == "up") ? NodeState.On : NodeState.Unknown;
                var extra = failed > 0 ? $"{failed} {(failed > 1 ? "Störungen" : "Störung")}" : string.Empty;
                if (extra.Length == 0 && group.Key == "Sicherungen" && detail is not null && context.Summary is not null)
                {
                    // The backup of the whole machine counts, as on the web page; without one the newest of the group.
                    DateTimeOffset? LastRun(LabComponent part) => detail.LastRuns.TryGetValue(part.Id, out var when) ? when : null;
                    var last = group.Where(part => part.Id.EndsWith(".borg", StringComparison.Ordinal)).Select(LastRun).FirstOrDefault()
                        ?? group.Select(LastRun).Max();
                    extra = last is { } run ? "zuletzt " + Words.Ago(context.Summary.Time - run) : string.Empty;
                }

                bottom += 2;
                context.Parts.Rows.Add(Row(MapRowKind.Group, 20, group.Key) with { Tone = tone, Extra = extra });
                Stations(group);
            }
        }
        else if (nodeState == NodeState.On)
        {
            foreach (var part in node.Components.Where(part => !part.Optional && PartState(part) == "down").Take(3))
            {
                bottom += 3;
                context.Parts.Rows.Add(Row(MapRowKind.Failed, 20, part.PlainName + " läuft nicht") with { Tone = NodeState.Down });
            }
        }

        Stations(node.Components);
        var direct = crew.Where(entry => entry.Comps.Count == 0).Select(entry => (entry.Job, entry.Via)).ToList();
        if (direct.Count > 0)
        {
            Figures(direct, atParts.Count > 0 ? "direkt am Gerät" : string.Empty);
        }

        var isHost = node.Id == context.Host && context.Summary is not null;
        if (isHost)
        {
            var summary = context.Summary!;
            var legend = LegendOf(summary);
            bottom += 10;
            context.Parts.Rows.Add(Row(MapRowKind.ClaudeHeader, 20, "Claude Code") with { Extra = "Aufträge & Helfer" });
            var sessions = summary.Active.Count(job => job.IsSession);
            var helpers = summary.Active.Count(job => !job.IsSession && job.State != JobState.Done);
            var running = summary.Active.Count(job => job.State == JobState.Run);
            var stats = sessions + helpers == 0
                ? "Gerade arbeitet niemand."
                : $"{sessions} {(sessions == 1 ? "Auftrag" : "Aufträge")}   ·   {Words.Helpers(helpers)}   ·   {running} {(running == 1 ? "arbeitet" : "arbeiten")} gerade";
            context.Parts.Rows.Add(Row(MapRowKind.ClaudeStats, 19, stats));
            if (legend.Count > 0)
            {
                bottom += 3;
            }

            var rows = legend.Count > MaxLegendRows ? MaxLegendRows - 1 : legend.Count;
            foreach (var (mark, title, agents) in legend.Take(rows))
            {
                context.Parts.Legend.Add(new MapLegend(mark, title, agents, new Box(innerX, bottom, innerWidth, LegendRowHeight)));
                bottom += LegendRowHeight;
            }

            if (rows < legend.Count)
            {
                context.Parts.Rows.Add(Row(MapRowKind.Note, 18, $"+ {legend.Count - rows} weitere Aufträge"));
            }
        }

        var height = bottom - y + 10;
        context.Parts.Nodes.Add(new MapNode(node, status, new Box(x, y, width, height))
        {
            Busy = busy,
            Subtitle = node.Id == context.Host && node.FriendlyName.Length > 0 ? "Hier arbeitest du – und Claude" : node.PlainShort,
        });
        return height;
    }

    private sealed record Group(LabZone? Zone, LabNode? Side, List<LabNode> Top, List<List<LabNode>> Columns)
    {
        public List<SubZone> Below { get; init; } = [];
    }

    private sealed record SubZone(LabZone Zone, List<LabNode> Nodes);

    private sealed record Context(
        Dictionary<string, LabNodeStatus> Statuses,
        Dictionary<string, List<(LabJob Job, bool Via, IReadOnlyList<string> Comps)>> Crew,
        LabSummary? Summary,
        LabState? State,
        Parts Parts,
        string? Host,
        int MaxFigures);

    private sealed class Parts
    {
        public List<MapZone> Zones { get; } = [];

        public List<MapNode> Nodes { get; } = [];

        public List<MapRow> Rows { get; } = [];

        public List<MapFigure> Figures { get; } = [];

        public List<MapStation> Stations { get; } = [];

        public List<MapMore> More { get; } = [];

        public List<MapDevice> Devices { get; } = [];

        public List<MapLegend> Legend { get; } = [];

        public MapActivityPanel? Activity { get; set; }

        public List<MapActivityRow> ActivityRows { get; } = [];
    }

    private static List<MapRoute> RoutesOf(LabSummary summary, List<LabNode> nodes, Dictionary<string, Pt> centers, List<MapEdge> edges)
    {
        var routes = new List<MapRoute>();
        var network = edges.Where(edge => edge.Edge.IsNetwork).ToList();
        var origin = nodes.FirstOrDefault(node => string.Equals(node.Kind, "claude", StringComparison.OrdinalIgnoreCase));
        var entry = centers.ContainsKey(EntryNodeId) ? EntryNodeId : null;
        foreach (var job in summary.Active.Where(job => job.State != JobState.Done))
        {
            foreach (var target in job.Targets)
            {
                if (!centers.ContainsKey(target) || routes.Count >= MaxRoutes)
                {
                    continue;
                }

                var points = new List<Pt>();
                if (origin is not null && centers.TryGetValue(origin.Id, out var start))
                {
                    points.Add(start);
                }

                if (entry is not null)
                {
                    points.AddRange(PathOnNetwork(entry, target, network, centers));
                }
                else if (points.Count > 0)
                {
                    points.Add(centers[target]);
                }

                var line = Simplified(points);
                if (line.Count >= 2)
                {
                    routes.Add(new MapRoute(job, target, line, Length(line)));
                }
            }
        }

        return routes;
    }

    // The shortest way over network edges, as the Laborkarte routes a job; two nodes that are not connected get a straight line.
    private static List<Pt> PathOnNetwork(string from, string to, List<MapEdge> network, Dictionary<string, Pt> centers)
    {
        if (from == to)
        {
            return [centers[from]];
        }

        var previous = new Dictionary<string, MapEdge?> { [from] = null };
        var queue = new Queue<string>();
        queue.Enqueue(from);
        while (queue.Count > 0 && !previous.ContainsKey(to))
        {
            var current = queue.Dequeue();
            foreach (var edge in network)
            {
                var next = edge.Edge.A == current ? edge.Edge.B : edge.Edge.B == current ? edge.Edge.A : null;
                if (next is not null && !previous.ContainsKey(next))
                {
                    previous[next] = edge;
                    queue.Enqueue(next);
                }
            }
        }

        if (!previous.ContainsKey(to))
        {
            return [centers[from], centers[to]];
        }

        var steps = new List<(string From, MapEdge Edge)>();
        for (var node = to; previous[node] is { } edge;)
        {
            var before = edge.Edge.A == node ? edge.Edge.B : edge.Edge.A;
            steps.Add((before, edge));
            node = before;
        }

        steps.Reverse();
        var points = new List<Pt> { centers[from] };
        foreach (var (start, edge) in steps)
        {
            var line = edge.Points.ToList();
            if (edge.Edge.A != start)
            {
                line.Reverse();
            }

            points.AddRange(line.Skip(1));
        }

        return points;
    }

    private static List<Pt> Simplified(List<Pt> points)
    {
        var result = new List<Pt>();
        foreach (var point in points)
        {
            if (result.Count == 0 || result[^1].DistanceTo(point) > 0.5)
            {
                result.Add(point);
            }
        }

        return result;
    }

    private static double Length(List<Pt> points)
    {
        var length = 0d;
        for (var i = 1; i < points.Count; i++)
        {
            length += points[i - 1].DistanceTo(points[i]);
        }

        return length;
    }
}
