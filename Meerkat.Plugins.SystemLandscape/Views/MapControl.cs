using System.Diagnostics;
using System.Globalization;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>
/// The map of the lab, drawn here and not in a web view, after the simple view of the web page of the Laborkarte:
/// zones, lines, a card with a symbol for every machine, on it a figure for every session and agent that works there,
/// "what is happening" below the notebook and moving dots on the lines. A click selects a figure or a machine.
/// Meerkat has no drawing surface in its contracts, so this is a control of the plugin itself.
/// </summary>
public sealed class MapControl : Control
{
    public static readonly StyledProperty<LabTopology?> TopologyProperty =
        AvaloniaProperty.Register<MapControl, LabTopology?>(nameof(Topology));

    public static readonly StyledProperty<LabSummary?> SummaryProperty =
        AvaloniaProperty.Register<MapControl, LabSummary?>(nameof(Summary));

    public static readonly StyledProperty<LabState?> StateProperty =
        AvaloniaProperty.Register<MapControl, LabState?>(nameof(State));

    public static readonly StyledProperty<IReadOnlyList<LabActivity>?> ActivityProperty =
        AvaloniaProperty.Register<MapControl, IReadOnlyList<LabActivity>?>(nameof(Activity));

    public static readonly StyledProperty<string?> SelectedIdProperty =
        AvaloniaProperty.Register<MapControl, string?>(nameof(SelectedId), defaultBindingMode: Avalonia.Data.BindingMode.TwoWay);

    public static readonly StyledProperty<double> ViewportHeightProperty =
        AvaloniaProperty.Register<MapControl, double>(nameof(ViewportHeight));

    private const double DefaultWidth = 560;
    private const double FrameMilliseconds = 40;
    private const double DotSpeed = 70;
    private const double DotSpacing = 63;
    private const double ZoneRadius = 20;

    private readonly Stopwatch _clock = Stopwatch.StartNew();
    private readonly Dictionary<Color, SolidColorBrush> _brushes = [];
    private readonly Dictionary<string, Geometry> _icons = [];
    private DispatcherTimer? _timer;
    private MapLayout _layout = MapLayout.Empty;
    private double _zoom = 1;
    private double _width = DefaultWidth;
    private string? _hovered;
    private Palette? _palette;

    public MapControl()
    {
        ClipToBounds = true;
        ActualThemeVariantChanged += (_, _) =>
        {
            _palette = null;
            InvalidateVisual();
        };
    }

    public LabTopology? Topology
    {
        get => GetValue(TopologyProperty);
        set => SetValue(TopologyProperty, value);
    }

    public LabSummary? Summary
    {
        get => GetValue(SummaryProperty);
        set => SetValue(SummaryProperty, value);
    }

    public LabState? State
    {
        get => GetValue(StateProperty);
        set => SetValue(StateProperty, value);
    }

    public IReadOnlyList<LabActivity>? Activity
    {
        get => GetValue(ActivityProperty);
        set => SetValue(ActivityProperty, value);
    }

    public string? SelectedId
    {
        get => GetValue(SelectedIdProperty);
        set => SetValue(SelectedIdProperty, value);
    }

    /// <summary>The height of the page that the map may fill; zero while it is not known.</summary>
    public double ViewportHeight
    {
        get => GetValue(ViewportHeightProperty);
        set => SetValue(ViewportHeightProperty, value);
    }

    /// <summary>Where everything is, in units that are drawn <see cref="Zoom"/> times as large.</summary>
    internal MapLayout Layout => _layout;

    internal double Zoom => _zoom;

    /// <summary>A point of the layout as a point of the control.</summary>
    internal Point ToControl(Pt point) => new(point.X * _zoom, point.Y * _zoom);

    private Pt ToLayout(Point point) => new(point.X / _zoom, point.Y / _zoom);

    private void Fit() => (_layout, _zoom) = MapLayout.Fit(Topology, Summary, _width, ViewportHeight, State, Activity);

    protected override Size MeasureOverride(Size availableSize)
    {
        _width = double.IsInfinity(availableSize.Width) ? DefaultWidth : availableSize.Width;
        Fit();
        return new Size(_width, _layout.Height * _zoom);
    }

    protected override Size ArrangeOverride(Size finalSize)
    {
        if (Math.Abs(_width - finalSize.Width) > 0.5)
        {
            _width = finalSize.Width;
            Fit();
        }

        return new Size(finalSize.Width, _layout.Height * _zoom);
    }

    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
        if (change.Property == TopologyProperty || change.Property == SummaryProperty || change.Property == StateProperty
            || change.Property == ActivityProperty || change.Property == ViewportHeightProperty)
        {
            var before = _layout.Height * _zoom;
            Fit();
            if (Math.Abs(before - (_layout.Height * _zoom)) > 0.5)
            {
                InvalidateMeasure();
            }

            InvalidateVisual();
            UpdateTimer();
        }
        else if (change.Property == SelectedIdProperty)
        {
            InvalidateVisual();
        }
        else if (change.Property == IsVisibleProperty)
        {
            UpdateTimer();
        }
    }

    protected override void OnAttachedToVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnAttachedToVisualTree(e);
        _palette = null;
        UpdateTimer();
    }

    protected override void OnDetachedFromVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnDetachedFromVisualTree(e);
        StopTimer();
    }

    protected override void OnPointerPressed(PointerPressedEventArgs e)
    {
        base.OnPointerPressed(e);
        if (!e.GetCurrentPoint(this).Properties.IsLeftButtonPressed)
        {
            return;
        }

        var hit = _layout.Pick(ToLayout(e.GetPosition(this)));
        SelectedId = hit == SelectedId ? null : hit;
        e.Handled = true;
    }

    protected override void OnPointerMoved(PointerEventArgs e)
    {
        base.OnPointerMoved(e);
        var hit = _layout.Pick(ToLayout(e.GetPosition(this)));
        if (hit != _hovered)
        {
            _hovered = hit;
            Cursor = hit is null ? null : new Cursor(StandardCursorType.Hand);
            InvalidateVisual();
        }
    }

    protected override void OnPointerExited(PointerEventArgs e)
    {
        base.OnPointerExited(e);
        if (_hovered is not null)
        {
            _hovered = null;
            Cursor = null;
            InvalidateVisual();
        }
    }

    public override void Render(DrawingContext context)
    {
        base.Render(context);
        var palette = _palette ??= Palette.Of(this);
        var seconds = _clock.Elapsed.TotalSeconds;

        // The whole control takes clicks, not only what is painted.
        context.DrawRectangle(Brushes.Transparent, null, new Rect(Bounds.Size));
        using var zoomed = context.PushTransform(Matrix.CreateScale(_zoom, _zoom));
        foreach (var zone in _layout.Zones)
        {
            DrawZone(context, zone, palette);
        }

        foreach (var edge in _layout.Edges)
        {
            DrawEdge(context, edge, palette);
        }

        foreach (var label in _layout.Labels)
        {
            var text = Text(label.Text, 11, palette.Muted, label.Box.Width + 20, palette, FontWeight.SemiBold);
            context.DrawText(text, new Point(label.Box.X + ((label.Box.Width - text.Width) / 2), label.Box.Y));
        }

        foreach (var route in _layout.Routes)
        {
            DrawRoute(context, route, seconds);
        }

        var rows = _layout.Rows.ToLookup(row => row.NodeId);
        var stations = _layout.Stations.ToLookup(station => station.NodeId);
        var figures = _layout.Figures.ToLookup(figure => figure.NodeId);
        var more = _layout.More.ToLookup(each => each.NodeId);
        var devices = _layout.Devices.ToLookup(device => device.NodeId);
        foreach (var node in _layout.Nodes)
        {
            var color = ColorOfNode(node.Node);

            // A machine that sleeps steps back, with everything on it.
            using var faded = context.PushOpacity(node.State == NodeState.Off && node.Id != SelectedId ? 0.58 : 1);
            DrawCard(context, node, color, palette);
            foreach (var row in rows[node.Id])
            {
                DrawRow(context, row, node, color, palette);
            }

            foreach (var device in devices[node.Id])
            {
                DrawDevice(context, device, palette);
            }

            foreach (var station in stations[node.Id])
            {
                DrawStation(context, station, color, palette);
            }

            foreach (var figure in figures[node.Id])
            {
                DrawFigure(context, figure, palette);
            }

            foreach (var each in more[node.Id])
            {
                context.DrawRectangle(null, new Pen(palette.Muted, 1, new DashStyle([3, 3], 0)), RectOf(each.Box), 8, 8);
                var text = Text($"+ {each.Count} weitere", 11, palette.Muted, each.Box.Width - 8, palette);
                context.DrawText(text, new Point(each.Box.X + ((each.Box.Width - text.Width) / 2), each.Box.Y + ((each.Box.Height - text.Height) / 2)));
            }
        }

        foreach (var entry in _layout.Legend)
        {
            DrawLegend(context, entry, palette);
        }

        DrawActivity(context, palette);
    }

    private static Rect RectOf(Box box) => new(box.X, box.Y, box.Width, box.Height);

    private static Point PointOf(Pt point) => new(point.X, point.Y);

    private SolidColorBrush Brush(Color color)
    {
        if (!_brushes.TryGetValue(color, out var brush))
        {
            brush = new SolidColorBrush(color);
            _brushes[color] = brush;
        }

        return brush;
    }

    private SolidColorBrush Brush(Color color, double alpha) => Brush(Color.FromArgb((byte)Math.Clamp(alpha * 255, 0, 255), color.R, color.G, color.B));

    private static Color Mix(Color a, Color b, double part) => Color.FromRgb(
        (byte)((a.R * (1 - part)) + (b.R * part)),
        (byte)((a.G * (1 - part)) + (b.G * part)),
        (byte)((a.B * (1 - part)) + (b.B * part)));

    // A colour of a device or a job as ink: as it is on a dark theme, deeper on a light one.
    private static Color Ink(Color color, Palette palette) => palette.IsLight ? Mix(color, Colors.Black, 0.4) : color;

    // The colour of a job for writing: towards the colour of text, so that it reads.
    private SolidColorBrush JobText(Color color, Palette palette) => Brush(Mix(color, palette.TextColor, 0.45));

    private static Color ColorOfNode(LabNode node) =>
        Rgb.TryParse(node.Color, out var rgb) ? Color.FromRgb(rgb.R, rgb.G, rgb.B) : Color.FromRgb(107, 122, 153);

    private static Color ColorOf(Rgb rgb) => Color.FromRgb(rgb.R, rgb.G, rgb.B);

    private void DrawIcon(DrawingContext context, string name, Point center, double size, Color color, double thickness = 1.7)
    {
        if (!_icons.TryGetValue(name, out var geometry))
        {
            _icons[name] = geometry = Geometry.Parse(Icons.Of(name));
        }

        var scale = size / 24;
        using var placed = context.PushTransform(Matrix.CreateScale(scale, scale) * Matrix.CreateTranslation(center.X - (size / 2), center.Y - (size / 2)));
        context.DrawGeometry(null, new Pen(Brush(color), thickness, lineCap: PenLineCap.Round, lineJoin: PenLineJoin.Round), geometry);
    }

    // A sign in a circle, as in front of every status.
    private void DrawSign(DrawingContext context, string icon, Point center, double radius, Color color)
    {
        context.DrawEllipse(Brush(color, 0.17), null, center, radius, radius);
        DrawIcon(context, icon, center, radius * 1.45, color, 2.7);
    }

    private void DrawZone(DrawingContext context, MapZone zone, Palette palette)
    {
        var color = Rgb.TryParse(zone.Zone.Color, out var rgb) ? ColorOf(rgb) : Colors.Gray;
        var fill = new LinearGradientBrush
        {
            StartPoint = new RelativePoint(0, 0, RelativeUnit.Relative),
            EndPoint = new RelativePoint(0.4, 1, RelativeUnit.Relative),
            GradientStops =
            {
                new GradientStop(Color.FromArgb(24, color.R, color.G, color.B), 0),
                new GradientStop(Color.FromArgb(6, color.R, color.G, color.B), 1),
            },
        };
        var border = new Pen(Brush(color, 0.4), 1.2, new DashStyle([4, 3], 0));
        if (zone.Leg is { } leg)
        {
            context.DrawGeometry(fill, border, WithLeg(zone.Box, leg));
        }
        else
        {
            context.DrawRectangle(fill, border, RectOf(zone.Box), ZoneRadius, ZoneRadius);
        }

        var label = Text(zone.Zone.PlainName, 12.5, Brush(Ink(color, palette)), Math.Max(zone.Box.Width - 48, 10), palette, FontWeight.SemiBold);
        var pill = new Rect(zone.Box.X + 18, zone.Box.Y - 11, label.Width + 24, 22);
        context.DrawRectangle(palette.Back, new Pen(Brush(color, 0.5), 1), pill, 11, 11);
        context.DrawText(label, new Point(pill.X + 12, pill.Y + ((pill.Height - label.Height) / 2)));
    }

    // The outline of a frame with a leg: rounded like the others, also in the inner corner.
    private static StreamGeometry WithLeg(Box box, Box leg)
    {
        const double r = ZoneRadius;
        var geometry = new StreamGeometry();
        using var path = geometry.Open();
        void Corner(double x, double y, SweepDirection turn = SweepDirection.Clockwise) =>
            path.ArcTo(new Point(x, y), new Size(r, r), 0, false, turn);

        path.BeginFigure(new Point(box.X + r, box.Y), true);
        path.LineTo(new Point(box.Right - r, box.Y));
        Corner(box.Right, box.Y + r);
        path.LineTo(new Point(box.Right, box.Bottom - r));
        Corner(box.Right - r, box.Bottom);
        path.LineTo(new Point(leg.Right + r, box.Bottom));
        Corner(leg.Right, box.Bottom + r, SweepDirection.CounterClockwise);
        path.LineTo(new Point(leg.Right, leg.Bottom - r));
        Corner(leg.Right - r, leg.Bottom);
        path.LineTo(new Point(leg.X + r, leg.Bottom));
        Corner(leg.X, leg.Bottom - r);
        path.LineTo(new Point(box.X, box.Y + r));
        Corner(box.X + r, box.Y);
        path.EndFigure(true);
        return geometry;
    }

    private void DrawEdge(DrawingContext context, MapEdge edge, Palette palette)
    {
        var up = IsUp(_layout.Find(edge.Edge.A)) && IsUp(_layout.Find(edge.Edge.B));
        var color = palette.IsLight ? Color.FromRgb(130, 150, 190) : Color.FromRgb(64, 100, 164);
        var pen = edge.Edge.IsNetwork
            ? new Pen(Brush(color, up ? 0.85 : 0.35), 2, lineJoin: PenLineJoin.Round)
            : new Pen(Brush(color, up ? 0.5 : 0.2), 1.2, new DashStyle([4, 4], 0));
        for (var i = 1; i < edge.Points.Count; i++)
        {
            context.DrawLine(pen, PointOf(edge.Points[i - 1]), PointOf(edge.Points[i]));
        }
    }

    private static bool IsUp(MapNode? node) => node is null || node.State is NodeState.On or NodeState.Warn;

    private void DrawRoute(DrawingContext context, MapRoute route, double seconds)
    {
        if (route.Job.State != JobState.Run || route.Length <= 0)
        {
            return;
        }

        // The dots keep their distance and run on, one after the other, from the session to the machine. Those of one
        // session run in step, so that its helpers on one line do not pile up into a smear.
        var color = ColorOf(JobColors.Of(route.Job));
        var step = route.Job.Mark.Length > 0 ? (route.Job.Mark[0] - 'A') * (DotSpacing / 3) : JobColors.HueOf(route.Job.Id) % DotSpacing;
        var shift = (seconds * DotSpeed) + step;
        for (var distance = shift % DotSpacing; distance < route.Length; distance += DotSpacing)
        {
            context.DrawEllipse(Brush(color), null, PointOf(route.At(distance)), 2.6, 2.6);
        }
    }

    private void DrawCard(DrawingContext context, MapNode node, Color color, Palette palette)
    {
        var box = RectOf(node.Box);
        var selected = node.Id == SelectedId;
        var border = selected ? palette.Accent
            : node.State == NodeState.Down ? palette.Danger
            : node.State == NodeState.Warn ? palette.Warning
            : Brush(color, node.Busy ? 0.95 : node.Id == _hovered ? 0.75 : 0.36);
        var shadow = node.Busy
            ? new BoxShadows(new BoxShadow { Blur = 16, Spread = 1, Color = Color.FromArgb(80, color.R, color.G, color.B) })
            : new BoxShadows(new BoxShadow { OffsetY = 4, Blur = 14, Color = Color.FromArgb(palette.IsLight ? (byte)30 : (byte)90, 0, 0, 0) });

        // Under the card the plain surface, so that no line shines through it.
        context.DrawRectangle(palette.Back, null, box, 14, 14);
        context.DrawRectangle(Brush(Mix(palette.SurfaceColor, color, 0.055)), new Pen(border, selected ? 2.2 : 1.4), box, 14, 14, shadow);

        var center = new Point(box.X + MapLayout.CardPadding + (MapLayout.IconSize / 2), box.Y + 10 + (MapLayout.IconSize / 2));
        context.DrawEllipse(Brush(color, 0.17), new Pen(Brush(color, 0.6), 1.4), center, MapLayout.IconSize / 2, MapLayout.IconSize / 2);
        DrawIcon(context, node.Node.Icon, center, 20, Ink(color, palette));

        var x = box.X + MapLayout.CardPadding + MapLayout.IconSize + 9;
        var room = Math.Max(box.Right - x - 8, 8);
        var title = Text(node.Title, 14.5, palette.Text, room, palette, FontWeight.SemiBold);
        if (node.Subtitle.Length == 0)
        {
            context.DrawText(title, new Point(x, center.Y - (title.Height / 2)));
            return;
        }

        context.DrawText(title, new Point(x, box.Y + 10));
        context.DrawText(Text(node.Subtitle, 11.5, palette.Muted, room, palette), new Point(x, box.Y + 29.5));
    }

    private void DrawRow(DrawingContext context, MapRow row, MapNode node, Color color, Palette palette)
    {
        var box = row.Box;
        var middle = box.Y + (box.Height / 2);
        void Write(FormattedText text, double x) => context.DrawText(text, new Point(x, middle - (text.Height / 2)));

        switch (row.Kind)
        {
            case MapRowKind.Status:
                {
                    var tone = palette.ToneColor(row.Tone);
                    DrawSign(context, row.Extra, new Point(box.X + 10, middle), 10, tone);
                    var ink = row.Tone is NodeState.Off or NodeState.Unknown ? palette.Muted : Brush(Mix(tone, palette.TextColor, 0.3));
                    Write(Text(row.Text, 13, ink, box.Width - 28, palette, FontWeight.SemiBold), box.X + 27);
                    break;
                }

            case MapRowKind.Gauge:
                {
                    var label = Text("Auslastung", 11.5, palette.Muted, 80, palette);
                    Write(label, box.X);
                    var x = box.X + label.Width + 8;
                    var fill = row.Level switch { 1 => palette.ToneColor(NodeState.On), 2 => Color.FromRgb(96, 165, 250), 3 => palette.ToneColor(NodeState.Warn), _ => palette.ToneColor(NodeState.Down) };
                    for (var segment = 0; segment < 4; segment++)
                    {
                        context.DrawRectangle(segment < row.Level ? Brush(fill) : palette.Track, null, new Rect(x, middle - 3.5, 17, 7), 3.5, 3.5);
                        x += 20;
                    }

                    Write(Text(row.Text, 11.5, palette.Text, Math.Max(box.Right - x - 5, 8), palette, FontWeight.SemiBold), x + 5);
                    break;
                }

            case MapRowKind.Progress:
                {
                    var percent = Text(row.Text, 12.5, palette.Text, 60, palette, FontWeight.SemiBold);
                    var width = Math.Max(box.Width - percent.Width - 10, 10);
                    context.DrawRectangle(palette.Track, null, new Rect(box.X, middle - 5, width, 10), 5, 5);
                    context.DrawRectangle(Brush(color), null, new Rect(box.X, middle - 5, Math.Max(width * row.Percent / 100, 10), 10), 5, 5);
                    Write(percent, box.Right - percent.Width);
                    break;
                }

            case MapRowKind.Heading:
                Write(Text(row.Text, 11, palette.Muted, box.Width, palette, FontWeight.SemiBold), box.X + 1);
                break;

            case MapRowKind.Note:
                Write(Text(row.Text, 11.5, palette.Muted, box.Width, palette), box.X);
                break;

            case MapRowKind.Group:
            case MapRowKind.Failed:
                {
                    var failed = row.Tone == NodeState.Down;
                    context.DrawRectangle(failed ? Brush(palette.ToneColor(NodeState.Down), 0.13) : Brush(palette.TextColor, 0.04), null, RectOf(box), 8, 8);
                    var sign = row.Tone == NodeState.On ? "check" : failed ? "bang" : "dash";
                    DrawSign(context, sign, new Point(box.X + 12, middle), 7.5, palette.ToneColor(row.Tone == NodeState.Unknown ? NodeState.Off : row.Tone));
                    var extra = row.Extra.Length > 0 ? Text(row.Extra, 10.5, failed ? palette.Danger : palette.Muted, box.Width / 2, palette) : null;
                    Write(Text(row.Text, 12, palette.Text, Math.Max(box.Width - 30 - (extra?.Width + 10 ?? 6), 8), palette), box.X + 25);
                    if (extra is not null)
                    {
                        Write(extra, box.Right - extra.Width - 7);
                    }

                    break;
                }

            case MapRowKind.ClaudeHeader:
                {
                    context.DrawLine(new Pen(palette.Border, 1), new Point(node.Box.X + 1, box.Y - 5), new Point(node.Box.X + node.Box.Width - 1, box.Y - 5));
                    var violet = Color.FromRgb(167, 139, 250);
                    DrawIcon(context, "brain", new Point(box.X + 8, middle), 16, Ink(violet, palette));
                    var name = Text(row.Text, 12.5, palette.Text, box.Width - 22, palette, FontWeight.SemiBold);
                    Write(name, box.X + 22);
                    Write(Text(row.Extra, 11, palette.Muted, Math.Max(box.Width - name.Width - 30, 8), palette), box.X + 28 + name.Width);
                    break;
                }

            default:
                Write(Text(row.Text, 11.5, palette.Muted, box.Width, palette), box.X);
                break;
        }
    }

    // Dashed, because it is only imitated: green while it runs, yellow when its machine is on and it says nothing.
    private void DrawDevice(DrawingContext context, MapDevice device, Palette palette)
    {
        var box = device.Box;
        var state = device.Device.State;
        var heard = state is DeviceState.Up or DeviceState.Silent;
        var tone = palette.ToneColor(state == DeviceState.Up ? NodeState.On : state == DeviceState.Silent ? NodeState.Warn : NodeState.Off);
        var fill = heard ? Brush(tone, 0.13) : Brush(palette.IsLight ? Colors.White : Colors.Black, 0.22);
        context.DrawRectangle(fill, new Pen(Brush(tone, heard ? 0.75 : 0.45), 1.2, new DashStyle([3.5, 2.5], 0)), RectOf(box), 8, 8);

        var ink = heard ? Brush(Mix(tone, palette.TextColor, 0.3)) : palette.Muted;
        DrawIcon(context, "board", new Point(box.X + 11, box.Y + (box.Height / 2)), 12, heard ? tone : palette.ToneColor(NodeState.Off), 1.7);
        var room = Math.Max(box.Width - 24, 8);
        context.DrawText(Text(device.Device.Name, 11, palette.Text, room, palette, FontWeight.SemiBold), new Point(box.X + 21, box.Y + 1.5));
        context.DrawText(Text(Words.Device(state), 10, ink, room, palette), new Point(box.X + 21, box.Y + 15));
    }

    private void DrawStation(DrawingContext context, MapStation station, Color color, Palette palette)
    {
        context.DrawRectangle(Brush(palette.IsLight ? Colors.White : Colors.Black, 0.22), new Pen(palette.Border, 1), RectOf(station.Box), 10, 10);
        context.DrawRectangle(Brush(Mix(color, palette.TextColor, 0.25)), null, new Rect(station.Box.X + 7, station.Box.Y + 7, 6.5, 6.5), 1.5, 1.5);
        context.DrawText(
            Text(station.Label, 11, palette.Text, Math.Max(station.Box.Width - 24, 8), palette, FontWeight.SemiBold),
            new Point(station.Box.X + 18, station.Box.Y + 3));
    }

    private void DrawLegend(DrawingContext context, MapLegend entry, Palette palette)
    {
        var color = ColorOf(JobColors.OfMark(entry.Mark));
        var middle = entry.Box.Y + (entry.Box.Height / 2);
        DrawMark(context, new Point(entry.Box.X + 1, middle - 7), entry.Mark, color, palette, 14);
        var helpers = entry.Agents > 0 ? Text(Words.Helpers(entry.Agents), 10.5, palette.Muted, 90, palette) : null;
        var title = Text(entry.Title, 12, JobText(color, palette), Math.Max(entry.Box.Width - 22 - (helpers?.Width + 8 ?? 0), 8), palette, FontWeight.SemiBold);
        context.DrawText(title, new Point(entry.Box.X + 22, middle - (title.Height / 2)));
        if (helpers is not null)
        {
            context.DrawText(helpers, new Point(entry.Box.Right - helpers.Width, middle - (helpers.Height / 2)));
        }
    }

    private void DrawMark(DrawingContext context, Point at, string mark, Color color, Palette palette, double size)
    {
        context.DrawRectangle(Brush(color), null, new Rect(at.X, at.Y, size, size), 3.5, 3.5);
        var letter = Text(mark.Length > 0 ? mark : "?", size * 0.7, Brush(Color.FromRgb(8, 14, 28)), size + 2, palette, FontWeight.Bold);
        context.DrawText(letter, new Point(at.X + ((size - letter.Width) / 2), at.Y + ((size - letter.Height) / 2)));
    }

    private void DrawFigure(DrawingContext context, MapFigure figure, Palette palette)
    {
        var job = figure.Job;
        var box = figure.Box;
        var color = ColorOf(JobColors.Of(job));
        var waiting = job.State == JobState.Wait;
        var selected = job.Id == SelectedId;
        var border = new Pen(
            selected ? palette.Accent : Brush(color, waiting ? 0.35 : job.IsSession || job.Id == _hovered ? 1 : 0.6),
            selected ? 2 : 1.4,
            figure.Via ? new DashStyle([3, 2], 0) : null);
        var radius = job.IsSession ? 6 : 10;
        context.DrawRectangle(Brush(color, figure.Via || waiting ? 0.04 : 0.14), border, RectOf(box), radius, radius);

        var middle = new Point(box.X + 13, box.Y + (box.Height / 2));
        context.DrawEllipse(Brush(color, 0.24), null, middle, 11, 11);
        var body = Brush(color, waiting ? 0.55 : 1);
        if (job.IsSession)
        {
            context.DrawGeometry(body, null, Star(new Point(middle.X - 1.5, middle.Y - 2), 9));
        }
        else
        {
            context.DrawEllipse(body, null, new Point(middle.X - 1.5, middle.Y - 5), 4, 4);
            context.DrawGeometry(body, null, Shoulders(new Point(middle.X - 1.5, middle.Y)));
        }

        DrawMark(context, new Point(middle.X, middle.Y + 1), job.Mark, color, palette, 12);
        if (waiting)
        {
            var at = new Point(box.X + 6, box.Y + 7);
            context.DrawEllipse(palette.Warning, null, at, 5.5, 5.5);
            var bar = Brush(Color.FromRgb(8, 14, 28));
            context.DrawRectangle(bar, null, new Rect(at.X - 2.3, at.Y - 2.8, 1.7, 5.6));
            context.DrawRectangle(bar, null, new Rect(at.X + 0.7, at.Y - 2.8, 1.7, 5.6));
        }

        var room = Math.Max(box.Width - 31, 8);
        context.DrawText(Text(Crew.NameOf(job), 12, palette.Text, room, palette, FontWeight.Bold), new Point(box.X + 29, box.Y + 2.5));
        context.DrawText(Text(Crew.SenderText(job), 10, Brush(Mix(color, palette.TextColor, 0.55)), room, palette), new Point(box.X + 29, box.Y + 18));
    }

    private static StreamGeometry Star(Point center, double radius)
    {
        var geometry = new StreamGeometry();
        using var path = geometry.Open();
        var inner = radius * 0.34;
        path.BeginFigure(new Point(center.X, center.Y - radius), true);
        path.LineTo(new Point(center.X + inner, center.Y - inner));
        path.LineTo(new Point(center.X + radius, center.Y));
        path.LineTo(new Point(center.X + inner, center.Y + inner));
        path.LineTo(new Point(center.X, center.Y + radius));
        path.LineTo(new Point(center.X - inner, center.Y + inner));
        path.LineTo(new Point(center.X - radius, center.Y));
        path.LineTo(new Point(center.X - inner, center.Y - inner));
        path.EndFigure(true);
        return geometry;
    }

    private static StreamGeometry Shoulders(Point middle)
    {
        var geometry = new StreamGeometry();
        using var path = geometry.Open();
        path.BeginFigure(new Point(middle.X - 7.5, middle.Y + 8), true);
        path.CubicBezierTo(new Point(middle.X - 7.5, middle.Y - 2), new Point(middle.X + 7.5, middle.Y - 2), new Point(middle.X + 7.5, middle.Y + 8));
        path.EndFigure(true);
        return geometry;
    }

    private void DrawActivity(DrawingContext context, Palette palette)
    {
        if (_layout.Activity is not { } panel)
        {
            return;
        }

        var box = RectOf(panel.Box);
        context.DrawRectangle(palette.Back, null, box, 14, 14);
        context.DrawRectangle(palette.Surface, new Pen(palette.Border, 1.2), box, 14, 14);
        context.DrawText(Text("Was gerade passiert", 13.5, palette.Text, box.Width - 24, palette, FontWeight.SemiBold), new Point(box.X + 12, box.Y + 7));

        var x = box.X + 12;
        foreach (var (icon, tone, words) in new[]
        {
            ("check", NodeState.On, $"{panel.Done} erledigt"),
            ("working", NodeState.Warn, $"{panel.Running} läuft"),
            ("cross", NodeState.Down, $"{panel.Problems} {(panel.Problems == 1 ? "Problem" : "Probleme")}"),
        })
        {
            var color = palette.ToneColor(tone);
            DrawIcon(context, icon, new Point(x + 5, box.Y + 33), 11, color, 2.8);
            var text = Text(words, 11, Brush(color), 130, palette, FontWeight.SemiBold);
            context.DrawText(text, new Point(x + 14, box.Y + 33 - (text.Height / 2)));
            x += 14 + text.Width + 14;
        }

        context.DrawLine(new Pen(palette.Border, 1), new Point(box.X + 1, box.Y + MapLayout.ActivityHeader - 2), new Point(box.Right - 1, box.Y + MapLayout.ActivityHeader - 2));
        if (_layout.ActivityRows.Count == 0)
        {
            context.DrawText(Text("Hier erscheint, was gerade passiert.", 11.5, palette.Muted, box.Width - 24, palette), new Point(box.X + 12, box.Y + MapLayout.ActivityHeader + 6));
        }

        foreach (var row in _layout.ActivityRows)
        {
            DrawActivityRow(context, row, palette);
        }
    }

    private void DrawActivityRow(DrawingContext context, MapActivityRow row, Palette palette)
    {
        var box = RectOf(row.Box);
        if (row.Activity.JobId.Length > 0 && row.Activity.JobId == SelectedId)
        {
            context.DrawRectangle(Brush(palette.TextColor, 0.08), null, box, 8, 8);
        }

        var (icon, color) = row.State switch
        {
            ActivityState.Done => ("check", palette.ToneColor(NodeState.On)),
            ActivityState.Running => ("working", palette.ToneColor(NodeState.Warn)),
            ActivityState.Warn => ("bang", palette.ToneColor(NodeState.Warn)),
            ActivityState.Error => ("cross", palette.ToneColor(NodeState.Down)),
            _ => ("dot", Color.FromRgb(138, 180, 255)),
        };
        DrawSign(context, icon, new Point(box.X + 17, box.Y + 14), 8.5, color);

        var whoColor = row.Activity.NodeId is not null ? palette.ToneColor(NodeState.Warn)
            : row.Mark.Length > 0 ? ColorOf(JobColors.OfMark(row.Mark))
            : Color.FromRgb(196, 181, 253);
        var line = row.Who + " " + row.Activity.Text;
        var where = row.Where.Length > 0 ? " auf " + row.Where : string.Empty;
        var failed = row.State == ActivityState.Error && row.Activity.NodeId is null ? " – hat nicht geklappt" : string.Empty;
        var time = Text(row.Activity.Time.ToLocalTime().ToString("HH:mm", CultureInfo.InvariantCulture), 10.5, palette.Muted, 40, palette);
        var text = Text(line + where + failed, 11.5, failed.Length > 0 ? palette.Danger : palette.Text, Math.Max(box.Width - 34 - time.Width - 12, 10), palette);
        text.MaxLineCount = 2;
        text.LineHeight = 15;
        text.SetForegroundBrush(JobText(whoColor, palette), 0, row.Who.Length);
        text.SetFontWeight(FontWeight.Bold, 0, row.Who.Length);
        if (where.Length > 0)
        {
            text.SetForegroundBrush(palette.Muted, line.Length, 5);
            text.SetFontWeight(FontWeight.SemiBold, line.Length + 5, row.Where.Length);
        }

        context.DrawText(text, new Point(box.X + 32, box.Y + 5));
        context.DrawText(time, new Point(box.Right - time.Width - 7, box.Y + 6));
    }

    private static FormattedText Text(string text, double size, IBrush brush, double maxWidth, Palette palette, FontWeight weight = FontWeight.Normal) =>
        new(text, CultureInfo.CurrentUICulture, FlowDirection.LeftToRight, new Typeface(palette.Font, FontStyle.Normal, weight), size, brush)
        {
            MaxTextWidth = Math.Max(maxWidth, 1),
            MaxLineCount = 1,
            Trimming = TextTrimming.CharacterEllipsis,
        };

    private void UpdateTimer()
    {
        if (!ShouldAnimate())
        {
            StopTimer();
        }
        else if (_timer is null)
        {
            _timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(FrameMilliseconds) };
            _timer.Tick += OnFrame;
            _timer.Start();
        }
    }

    // Nothing is drawn that nobody sees: a timer that finds the page hidden stops itself, and the next answer wakes it again.
    private bool ShouldAnimate() => IsEffectivelyVisible && TopLevel.GetTopLevel(this) is not null && _layout.Routes.Any(route => route.Job.State == JobState.Run);

    private void OnFrame(object? sender, EventArgs e)
    {
        if (ShouldAnimate())
        {
            InvalidateVisual();
        }
        else
        {
            StopTimer();
        }
    }

    private void StopTimer()
    {
        _timer?.Stop();
        _timer = null;
    }

    /// <summary>The colours of the theme of Meerkat, with plain ones for a theme that lacks them.</summary>
    private sealed class Palette
    {
        private Palette(Control owner)
        {
            IsLight = owner.ActualThemeVariant == Avalonia.Styling.ThemeVariant.Light;

            Color Find(string key, Color fallback) =>
                owner.TryFindResource(key, owner.ActualThemeVariant, out var value) && value is ISolidColorBrush brush ? brush.Color : fallback;

            // Surfaces of a theme may be see-through; what is drawn on them here is not.
            Color Solid(Color color, Color under) => Mix(under, Color.FromRgb(color.R, color.G, color.B), color.A / 255d);

            var back = Solid(Find("Overlay.SurfaceSolid", IsLight ? Color.FromRgb(246, 246, 248) : Color.FromRgb(22, 23, 28)), IsLight ? Colors.White : Colors.Black);
            TextColor = Find("Overlay.Text", Color.FromRgb(230, 230, 235));
            SurfaceColor = Solid(Find("Overlay.SurfaceRaised", Color.FromRgb(34, 36, 43)), back);
            Back = new SolidColorBrush(back);
            Surface = new SolidColorBrush(SurfaceColor);
            Text = new SolidColorBrush(TextColor);
            Muted = new SolidColorBrush(Find("Overlay.TextMuted", Color.FromRgb(150, 150, 160)));
            Accent = new SolidColorBrush(Find("Overlay.Accent", Color.FromRgb(90, 150, 255)));
            _success = Find("Overlay.Success", Color.FromRgb(70, 190, 110));
            _warning = Find("Overlay.Warning", Color.FromRgb(230, 190, 60));
            _danger = Find("Overlay.Danger", Color.FromRgb(230, 80, 80));
            _muted = Find("Overlay.TextMuted", Color.FromRgb(150, 150, 160));
            Warning = new SolidColorBrush(_warning);
            Danger = new SolidColorBrush(_danger);
            Border = new SolidColorBrush(Find("Overlay.Border", Color.FromRgb(70, 70, 78)));
            Track = new SolidColorBrush(Mix(SurfaceColor, TextColor, 0.1));
            Font = owner.TryFindResource("Overlay.UiFont", owner.ActualThemeVariant, out var font) && font is FontFamily family ? family : FontFamily.Default;
        }

        private readonly Color _success;
        private readonly Color _warning;
        private readonly Color _danger;
        private readonly Color _muted;

        public bool IsLight { get; }

        public Color TextColor { get; }

        public Color SurfaceColor { get; }

        public IBrush Back { get; }

        public IBrush Surface { get; }

        public IBrush Text { get; }

        public IBrush Muted { get; }

        public IBrush Accent { get; }

        public IBrush Warning { get; }

        public IBrush Danger { get; }

        public IBrush Border { get; }

        public IBrush Track { get; }

        public FontFamily Font { get; }

        public static Palette Of(Control owner) => new(owner);

        public Color ToneColor(NodeState state) => state switch
        {
            NodeState.On => _success,
            NodeState.Warn => _warning,
            NodeState.Down => _danger,
            _ => _muted,
        };
    }
}
