using System.Diagnostics;
using System.Globalization;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using Avalonia.Threading;
using Meerkat.Plugins.SystemLandscape.City;
using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>
/// The lab as a small city in three dimensions, drawn here without a web view or a graphics library: every machine is a
/// building, its parts are small houses in front of it, sessions and agents walk about, running jobs send light along the
/// streets. Seen from above like a strategy game (left button pushes the ground, right button turns, wheel zooms, WASD
/// moves) or in free flight like the spectator of a shooter (mouse looks, WASD flies, wheel sets the speed).
/// A click on a machine, a part or a figure chooses it, as on the flat map.
/// </summary>
public sealed class CityControl : Control
{
    public static readonly StyledProperty<LabTopology?> TopologyProperty =
        AvaloniaProperty.Register<CityControl, LabTopology?>(nameof(Topology));

    public static readonly StyledProperty<LabSummary?> SummaryProperty =
        AvaloniaProperty.Register<CityControl, LabSummary?>(nameof(Summary));

    public static readonly StyledProperty<LabState?> StateProperty =
        AvaloniaProperty.Register<CityControl, LabState?>(nameof(State));

    public static readonly StyledProperty<string?> SelectedIdProperty =
        AvaloniaProperty.Register<CityControl, string?>(nameof(SelectedId), defaultBindingMode: Avalonia.Data.BindingMode.TwoWay);

    public static readonly StyledProperty<CameraMode> ModeProperty =
        AvaloniaProperty.Register<CityControl, CameraMode>(nameof(Mode), defaultBindingMode: Avalonia.Data.BindingMode.TwoWay);

    public static readonly StyledProperty<double> SensitivityProperty =
        AvaloniaProperty.Register<CityControl, double>(nameof(Sensitivity), 1);

    public static readonly StyledProperty<double> MoveSpeedProperty =
        AvaloniaProperty.Register<CityControl, double>(nameof(MoveSpeed), 1);

    public static readonly StyledProperty<double> FieldOfViewProperty =
        AvaloniaProperty.Register<CityControl, double>(nameof(FieldOfView), 62);

    public static readonly StyledProperty<bool> InvertYProperty =
        AvaloniaProperty.Register<CityControl, bool>(nameof(InvertY));

    public static readonly StyledProperty<bool> IsFullscreenProperty =
        AvaloniaProperty.Register<CityControl, bool>(nameof(IsFullscreen));

    public static readonly StyledProperty<bool> ShowLabelsProperty =
        AvaloniaProperty.Register<CityControl, bool>(nameof(ShowLabels), true);

    private const double FrameMilliseconds = 33;
    private const double DragThreshold = 4;

    private readonly Stopwatch _clock = Stopwatch.StartNew();
    private readonly CityCamera _camera = new();
    private readonly CityProjector _projector = new();
    private readonly HashSet<Key> _keys = [];
    private readonly Dictionary<string, SolidColorBrush> _brushes = [];
    private readonly Dictionary<(string, double, bool), FormattedText> _texts = [];
    private readonly Dictionary<string, CityObject> _crewObjects = [];
    private readonly Dictionary<(Rgb, bool), List<Face>> _figures = [];
    private readonly List<Drawn> _frame = [];
    private readonly List<Drawn> _flat = [];
    private DispatcherTimer? _timer;
    private CityScene? _scene;
    private IReadOnlyList<CrewSlot> _slots = [];
    private IReadOnlyList<CityRoute> _routes = [];
    private double _lastSeconds;
    private bool _fitted;
    private string? _selectedPart;
    private CityObject? _hovered;
    private Point _hoverAt;
    private Point _pressAt;
    private Point _last;
    private PointerPointProperties? _pressed;
    private int _clicks;
    private bool _dragged;
    private bool _minimapDrag;
    private Rect _minimap;
    private double _hintUntil = 9;
    private Palette? _palette;

    public CityControl()
    {
        Focusable = true;
        ClipToBounds = true;
        Cursor = new Cursor(StandardCursorType.Arrow);
        LostFocus += (_, _) => _keys.Clear();
        ActualThemeVariantChanged += (_, _) =>
        {
            _palette = null;
            InvalidateVisual();
        };
    }

    /// <summary>Asked for by the user (the key F11 or the button); the page that holds the control decides what it means.</summary>
    public event EventHandler? FullscreenRequested;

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

    public string? SelectedId
    {
        get => GetValue(SelectedIdProperty);
        set => SetValue(SelectedIdProperty, value);
    }

    public CameraMode Mode
    {
        get => GetValue(ModeProperty);
        set => SetValue(ModeProperty, value);
    }

    /// <summary>How far the mouse turns the view, from a tenth to three times the usual.</summary>
    public double Sensitivity
    {
        get => GetValue(SensitivityProperty);
        set => SetValue(SensitivityProperty, value);
    }

    public double MoveSpeed
    {
        get => GetValue(MoveSpeedProperty);
        set => SetValue(MoveSpeedProperty, value);
    }

    public double FieldOfView
    {
        get => GetValue(FieldOfViewProperty);
        set => SetValue(FieldOfViewProperty, value);
    }

    public bool InvertY
    {
        get => GetValue(InvertYProperty);
        set => SetValue(InvertYProperty, value);
    }

    /// <summary>Set by the page while the city fills a window of its own; then Esc leaves it.</summary>
    public bool IsFullscreen
    {
        get => GetValue(IsFullscreenProperty);
        set => SetValue(IsFullscreenProperty, value);
    }

    public bool ShowLabels
    {
        get => GetValue(ShowLabelsProperty);
        set => SetValue(ShowLabelsProperty, value);
    }

    internal CityScene? Scene => _scene;

    internal CityCamera Camera => _camera;

    /// <summary>Back to the view of the whole city.</summary>
    public void ShowOverview()
    {
        if (_scene is null)
        {
            return;
        }

        _camera.Overview(_scene.Center, _scene.Bounds.MaxX - _scene.Bounds.MinX, _scene.Bounds.MaxZ - _scene.Bounds.MinZ, AspectRatio);
        InvalidateVisual();
    }

    /// <summary>The camera goes to the chosen machine or part.</summary>
    public void FocusSelection()
    {
        var target = SelectedObject();
        if (target is not null)
        {
            _camera.FocusOn(target.Center, Math.Max(target.Width, target.Depth), target.Height);
        }
    }

    /// <summary>Where a machine, a part or a helper was drawn in the last picture, for tests and for the tooltips of the page.</summary>
    internal Point? ScreenOf(string id)
    {
        var obj = _scene?.Node(id) ?? _scene?.Part(id) ?? (_crewObjects.TryGetValue(id, out var crew) ? crew : null);
        if (obj is null)
        {
            return null;
        }

        var middle = new Vec3(obj.Center.X, CityScene.Ground + (obj.Height * 0.45), obj.Center.Z);
        if (_projector.Project(middle) is not { } screen)
        {
            return null;
        }

        // The middle of a building may be a gap between its parts; the nearest place around it that is really the building counts.
        var centre = new Point(screen.X, screen.Y);
        for (var radius = 0; radius <= 80; radius += 5)
        {
            for (var step = 0; step < Math.Max(1, radius / 2); step++)
            {
                var angle = step * 2 * Math.PI / Math.Max(1, radius / 2);
                var at = new Point(centre.X + (Math.Cos(angle) * radius), centre.Y + (Math.Sin(angle) * radius));
                if (PickAt(at) is { } hit && hit.Id == id)
                {
                    return at;
                }
            }
        }

        return null;
    }

    private double AspectRatio => Bounds.Height > 1 ? Bounds.Width / Bounds.Height : 1.6;

    protected override void OnAttachedToVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnAttachedToVisualTree(e);
        StartTimer();
    }

    protected override void OnDetachedFromVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnDetachedFromVisualTree(e);
        _timer?.Stop();
        _timer = null;
    }

    protected override Size MeasureOverride(Size availableSize) =>
        new(double.IsInfinity(availableSize.Width) ? 640 : availableSize.Width, double.IsInfinity(availableSize.Height) ? 420 : availableSize.Height);

    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
        if (change.Property == TopologyProperty || change.Property == SummaryProperty)
        {
            Rebuild();
        }
        else if (change.Property == StateProperty)
        {
            Apply();
        }
        else if (change.Property == ModeProperty)
        {
            _camera.SetMode(Mode);
            _hintUntil = _lastSeconds + 7;
        }
        else if (change.Property == FieldOfViewProperty)
        {
            _camera.Fov = Math.Clamp(FieldOfView, 35, 110);
        }
        else if (change.Property == MoveSpeedProperty)
        {
            _camera.Speed = Math.Clamp(MoveSpeed, 0.1, 5);
        }
        else if (change.Property == SelectedIdProperty)
        {
            if (_selectedPart is not null && _scene?.Part(_selectedPart)?.NodeId != SelectedId)
            {
                _selectedPart = null;
            }

            if (SelectedId is not null && _scene?.Node(SelectedId) is { } node && !_dragged)
            {
                // A choice made elsewhere (the list, a click on the flat map) shows the machine, too.
                if (_pressed is null)
                {
                    _camera.FocusOn(node.Center, Math.Max(node.Width, node.Depth), node.Height);
                }
            }
        }

        InvalidateVisual();
    }

    private void Rebuild()
    {
        var topology = Topology ?? (Summary is null ? null : MapLayout.TopologyOf(Summary));
        if (topology is null)
        {
            _scene = null;
            return;
        }

        // The buildings only change when the topology does; the answers of every few seconds only change the lamps.
        if (_scene is null || (!ReferenceEquals(_scene.Topology, topology) && !SameShape(_scene.Topology, topology)))
        {
            _scene = CityScene.Build(topology);
            _crewObjects.Clear();
            _fitted = false;
        }

        Apply();
    }

    // The shape of the city: where everything stands and what it is. The values of the answers do not belong to it.
    private static bool SameShape(LabTopology a, LabTopology b) =>
        a.Nodes.Count == b.Nodes.Count && a.Zones.Count == b.Zones.Count && a.Edges.Count == b.Edges.Count
        && a.Nodes.Zip(b.Nodes).All(pair => pair.First.Id == pair.Second.Id && pair.First.X == pair.Second.X && pair.First.Y == pair.Second.Y
            && pair.First.Icon == pair.Second.Icon && pair.First.Color == pair.Second.Color && pair.First.Zone == pair.Second.Zone
            && pair.First.Components.Select(part => part.Id).SequenceEqual(pair.Second.Components.Select(part => part.Id)))
        && a.Zones.Zip(b.Zones).All(pair => pair.First.Id == pair.Second.Id && pair.First.X == pair.Second.X && pair.First.Y == pair.Second.Y
            && pair.First.Width == pair.Second.Width && pair.First.Height == pair.Second.Height)
        && a.Edges.Zip(b.Edges).All(pair => pair.First.A == pair.Second.A && pair.First.B == pair.Second.B && pair.First.Type == pair.Second.Type && pair.First.Bus == pair.Second.Bus);

    private void Apply()
    {
        if (_scene is null)
        {
            return;
        }

        _scene.Apply(Summary, State);
        _slots = _scene.CrewSlots(Summary);
        _routes = _scene.RoutesOf(Summary);
    }

    private CityObject? SelectedObject()
    {
        if (_scene is null || SelectedId is null)
        {
            return null;
        }

        return _selectedPart is not null && _scene.Part(_selectedPart) is { } part ? part : _scene.Node(SelectedId);
    }

    private void StartTimer()
    {
        if (_timer is not null)
        {
            return;
        }

        _timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(FrameMilliseconds) };
        _timer.Tick += (_, _) =>
        {
            if (!IsEffectivelyVisible)
            {
                _lastSeconds = _clock.Elapsed.TotalSeconds;
                return;
            }

            Advance();
            InvalidateVisual();
        };
        _timer.Start();
    }

    /// <summary>One step of the camera by the time that has passed (the timer calls it; tests may, too).</summary>
    internal void Advance()
    {
        var now = _clock.Elapsed.TotalSeconds;
        var dt = Math.Min(now - _lastSeconds, 0.1);
        _lastSeconds = now;
        if (_scene is null)
        {
            return;
        }

        bool Down(params Key[] keys) => keys.Any(_keys.Contains);
        var fly = _camera.Mode == CameraMode.Fly;
        var input = new CameraInput(
            (Down(Key.W, Key.Up) ? 1 : 0) - (Down(Key.S, Key.Down) ? 1 : 0),
            (Down(Key.D, Key.Right) ? 1 : 0) - (Down(Key.A, Key.Left) ? 1 : 0),
            fly ? (Down(Key.Space, Key.E) ? 1 : 0) - (Down(Key.LeftCtrl, Key.C, Key.Q) ? 1 : 0) : 0,
            fly ? 0 : (Down(Key.E) ? 1 : 0) - (Down(Key.Q) ? 1 : 0),
            Down(Key.LeftShift, Key.RightShift));
        _camera.Step(dt, input, _scene.Bounds);
    }

    // ---- Input ------------------------------------------------------------------------------------------------------

    protected override void OnPointerPressed(PointerPressedEventArgs e)
    {
        base.OnPointerPressed(e);
        Focus();
        var point = e.GetCurrentPoint(this);
        _pressAt = _last = point.Position;
        _pressed = point.Properties;
        _clicks = e.ClickCount;
        _dragged = false;
        _minimapDrag = point.Properties.IsLeftButtonPressed && _minimap.Contains(point.Position);
        e.Pointer.Capture(this);
        if (_minimapDrag)
        {
            MinimapTo(point.Position);
        }

        e.Handled = true;
    }

    protected override void OnPointerMoved(PointerEventArgs e)
    {
        base.OnPointerMoved(e);
        var point = e.GetCurrentPoint(this);
        var position = point.Position;
        if (_pressed is null)
        {
            _hoverAt = position;
            _hovered = PickAt(position);
            Cursor = new Cursor(_hovered is not null ? StandardCursorType.Hand : StandardCursorType.Arrow);
            return;
        }

        var dx = position.X - _last.X;
        var dy = position.Y - _last.Y;
        _last = position;
        if (!_dragged && (position - _pressAt).X is var px && (position - _pressAt).Y is var py && Math.Sqrt((px * px) + (py * py)) < DragThreshold)
        {
            return;
        }

        _dragged = true;
        if (_minimapDrag)
        {
            MinimapTo(position);
            return;
        }

        var flying = _camera.Mode == CameraMode.Fly;
        if (_pressed.Value.IsLeftButtonPressed && !flying)
        {
            _camera.Pan(dx, dy, Bounds.Height);
        }
        else
        {
            _camera.Look(dx, dy, Sensitivity, InvertY);
        }
    }

    protected override void OnPointerReleased(PointerReleasedEventArgs e)
    {
        base.OnPointerReleased(e);
        if (_pressed is null)
        {
            return;
        }

        var wasLeft = _pressed.Value.IsLeftButtonPressed;
        _pressed = null;
        e.Pointer.Capture(null);
        if (!_dragged && wasLeft)
        {
            Choose(PickAt(e.GetPosition(this)), _clicks >= 2);
        }

        _minimapDrag = false;
    }

    protected override void OnPointerExited(PointerEventArgs e)
    {
        base.OnPointerExited(e);
        if (_pressed is null)
        {
            _hovered = null;
        }
    }

    protected override void OnPointerWheelChanged(PointerWheelEventArgs e)
    {
        base.OnPointerWheelChanged(e);
        _camera.Wheel(e.Delta.Y);
        e.Handled = true;
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        _keys.Add(e.Key);
        switch (e.Key)
        {
            case Key.V:
                Mode = _camera.Mode == CameraMode.Map ? CameraMode.Fly : CameraMode.Map;
                break;
            case Key.F or Key.Home:
                ShowOverview();
                break;
            case Key.Space when _camera.Mode == CameraMode.Map:
                FocusSelection();
                break;
            case Key.Escape:
                if (SelectedId is null && IsFullscreen)
                {
                    FullscreenRequested?.Invoke(this, EventArgs.Empty);
                }

                _selectedPart = null;
                SelectedId = null;
                break;
            case Key.F11:
                FullscreenRequested?.Invoke(this, EventArgs.Empty);
                break;
            case Key.H:
                _hintUntil = _hintUntil > _lastSeconds ? 0 : _lastSeconds + 60;
                break;
            default:
                return;
        }

        e.Handled = true;
    }

    protected override void OnKeyUp(KeyEventArgs e)
    {
        base.OnKeyUp(e);
        _keys.Remove(e.Key);
    }

    private void MinimapTo(Point at)
    {
        if (_scene is null || _minimap.Width < 1)
        {
            return;
        }

        var b = _scene.Bounds;
        var x = b.MinX + ((at.X - _minimap.X) / _minimap.Width * (b.MaxX - b.MinX));
        var z = b.MinZ + ((at.Y - _minimap.Y) / _minimap.Height * (b.MaxZ - b.MinZ));
        _camera.MoveTargetTo(new Vec3(x, 0, z));
    }

    private void Choose(CityObject? hit, bool double_)
    {
        if (hit is null)
        {
            _selectedPart = null;
            SelectedId = null;
            return;
        }

        _selectedPart = hit.Kind == CityKind.Part ? hit.Id : null;
        SelectedId = hit.Kind == CityKind.Crew ? hit.Id : hit.NodeId;
        if (double_ && hit.Kind != CityKind.Crew)
        {
            _camera.FocusOn(hit.Center, Math.Max(hit.Width, hit.Depth), hit.Height);
        }
    }

    /// <summary>What lies under a point of the picture: the nearest polygon of the last frame that belongs to something.</summary>
    internal CityObject? PickAt(Point at)
    {
        for (var i = _frame.Count - 1; i >= 0; i--)
        {
            var item = _frame[i];
            if (item.Owner is not null && CityProjector.Contains(item.Points, at.X, at.Y))
            {
                return item.Owner;
            }
        }

        return null;
    }

    // ---- Drawing ----------------------------------------------------------------------------------------------------

    public override void Render(DrawingContext context)
    {
        var width = Bounds.Width;
        var height = Bounds.Height;
        if (width < 8 || height < 8)
        {
            return;
        }

        _palette ??= Palette.Of(this);
        var palette = _palette;
        var seconds = _clock.Elapsed.TotalSeconds;
        var sky = new LinearGradientBrush
        {
            StartPoint = new RelativePoint(0, 0, RelativeUnit.Relative),
            EndPoint = new RelativePoint(0, 1, RelativeUnit.Relative),
            GradientStops = { new GradientStop(Color.FromRgb(8, 12, 26), 0), new GradientStop(Color.FromRgb(20, 28, 52), 0.55), new GradientStop(Color.FromRgb(14, 20, 38), 1) },
        };
        context.DrawRectangle(sky, null, new Rect(0, 0, width, height));
        if (_scene is null)
        {
            DrawCentered(context, "Noch keine Karte", palette, width, height);
            return;
        }

        if (!_fitted && Bounds.Width > 50)
        {
            _camera.Fov = Math.Clamp(FieldOfView, 35, 110);
            _camera.SnapOverview(_scene.Center, _scene.Bounds.MaxX - _scene.Bounds.MinX, _scene.Bounds.MaxZ - _scene.Bounds.MinZ, AspectRatio);
            _camera.Speed = Math.Clamp(MoveSpeed, 0.1, 5);
            if (Mode == CameraMode.Fly)
            {
                _camera.SetMode(CameraMode.Fly);
            }

            _fitted = true;
        }

        _projector.Set(_camera, width, height);
        _frame.Clear();
        _flat.Clear();
        DrawGround(context, palette, seconds);

        var items = new List<(double Depth, Drawn? Poly, Action? Custom)>(4096);
        var selected = SelectedObject();
        foreach (var filler in _scene.Fillers)
        {
            AddObject(items, filler, selected, seconds);
        }

        foreach (var node in _scene.Nodes)
        {
            AddObject(items, node, selected, seconds);
        }

        foreach (var part in _scene.Parts)
        {
            AddObject(items, part, selected, seconds);
        }

        AddCrew(context, items, seconds);
        AddRoutes(context, items, seconds);
        items.Sort((a, b) => b.Depth.CompareTo(a.Depth));
        var windows = 0;
        foreach (var (_, poly, custom) in items)
        {
            if (poly is not null)
            {
                DrawFace(context, poly, seconds, ref windows);
                _frame.Add(poly);
            }
            else
            {
                custom?.Invoke();
            }
        }

        // The nearest is last, so picking walks the list from the end.
        _frame.Sort((a, b) => b.Depth.CompareTo(a.Depth));
        DrawMarkers(context, palette, seconds);
        DrawLabels(context, palette, selected);
        DrawHud(context, palette, seconds);
        _ = context;
        void DrawCentered(DrawingContext c, string text, Palette p, double w, double h)
        {
            var t = Text(text, 14, p.Muted);
            c.DrawText(t, new Point((w - t.Width) / 2, (h - t.Height) / 2));
        }
    }

    private void DrawGround(DrawingContext context, Palette palette, double seconds)
    {
        var scene = _scene!;
        // The ground: one big dark plate with a faint grid.
        var b = scene.Bounds;
        var gx0 = b.MinX - 60;
        var gx1 = b.MaxX + 60;
        var gz0 = b.MinZ - 60;
        var gz1 = b.MaxZ + 60;
        var ground = ScreenPolygon([new Vec3(gx0, 0, gz0), new Vec3(gx1, 0, gz0), new Vec3(gx1, 0, gz1), new Vec3(gx0, 0, gz1)]);
        if (ground is not null)
        {
            context.DrawGeometry(Brush(Color.FromRgb(11, 16, 32)), null, ground);
        }

        var grid = new Pen(Brush(Color.FromArgb(22, 120, 150, 220)), 1);
        for (var x = Math.Ceiling(gx0 / 20) * 20; x <= gx1; x += 20)
        {
            DrawWorldLine(context, grid, new Vec3(x, 0.05, gz0), new Vec3(x, 0.05, gz1));
        }

        for (var z = Math.Ceiling(gz0 / 20) * 20; z <= gz1; z += 20)
        {
            DrawWorldLine(context, grid, new Vec3(gx0, 0.05, z), new Vec3(gx1, 0.05, z));
        }

        foreach (var zone in scene.Zones)
        {
            var polygon = ScreenPolygon(zone.Outline.Select(p => p with { Y = CityScene.Ground - 0.4 }));
            var color = Color.FromRgb(zone.Color.R, zone.Color.G, zone.Color.B);
            if (polygon is not null)
            {
                context.DrawGeometry(Brush(Mix(Color.FromRgb(14, 20, 40), color, 0.12)), new Pen(Brush(color, 0.75), 1.6), polygon);
            }
        }

        foreach (var road in scene.Roads)
        {
            var up = IsUp(scene.Node(road.Edge.A)) && IsUp(scene.Node(road.Edge.B));
            if (road.Cable)
            {
                var pen = new Pen(Brush(Color.FromRgb(96, 140, 220), up ? 0.8 : 0.3), 1.6, new DashStyle([3, 3], 0));
                for (var i = 1; i < road.Points.Count; i++)
                {
                    DrawWorldLine(context, pen, road.Points[i - 1], road.Points[i]);
                }

                continue;
            }

            for (var i = 1; i < road.Points.Count; i++)
            {
                var (a, c) = (road.Points[i - 1], road.Points[i]);
                var side = Vec3.Cross(c - a, new Vec3(0, 1, 0)).Normalized() * 1.5;
                var poly = ScreenPolygon([a - side, a + side, c + side, c - side]);
                if (poly is not null)
                {
                    context.DrawGeometry(Brush(Color.FromRgb(24, 33, 58)), null, poly);
                }

                DrawWorldLine(context, new Pen(Brush(up ? Color.FromRgb(70, 110, 190) : Color.FromRgb(70, 80, 100), 0.9), 1.4), a, c);
            }
        }

        _ = seconds;
        _ = palette;
    }

    private static bool IsUp(CityObject? node) => node is null || node.State is NodeState.On or NodeState.Warn;

    private StreamGeometry? ScreenPolygon(IEnumerable<Vec3> points)
    {
        var projected = new List<Point>();
        foreach (var point in points)
        {
            var screen = _projector.Project(point);
            if (screen is null)
            {
                // Part of the ground behind the camera: cut it off at the near plane by moving the point along to the camera.
                return ClippedPolygon(points);
            }

            projected.Add(new Point(screen.Value.X, screen.Value.Y));
        }

        if (projected.Count < 3)
        {
            return null;
        }

        var geometry = new StreamGeometry();
        using (var path = geometry.Open())
        {
            path.BeginFigure(projected[0], true);
            for (var i = 1; i < projected.Count; i++)
            {
                path.LineTo(projected[i]);
            }

            path.EndFigure(true);
        }

        return geometry;
    }

    private StreamGeometry? ClippedPolygon(IEnumerable<Vec3> points)
    {
        var face = new Face(points.ToArray(), new Vec3(0, 1, 0), new Rgb(0, 0, 0));
        var drawn = _projector.Face(face, null, new Vec3(0, 0, 0), 0, new Vec3(0, 0, 0), flat: true);
        if (drawn is null)
        {
            return null;
        }

        var geometry = new StreamGeometry();
        using (var path = geometry.Open())
        {
            path.BeginFigure(new Point(drawn.Points[0].X, drawn.Points[0].Y), true);
            for (var i = 1; i < drawn.Points.Length; i++)
            {
                path.LineTo(new Point(drawn.Points[i].X, drawn.Points[i].Y));
            }

            path.EndFigure(true);
        }

        return geometry;
    }

    private void DrawWorldLine(DrawingContext context, Pen pen, Vec3 a, Vec3 b)
    {
        var (pa, pb) = (a, b);
        // Cut a line at the near plane by hand, so that a line that reaches behind the camera still shows its front.
        var da = _projector.Project(pa);
        var db = _projector.Project(pb);
        if (da is null && db is null)
        {
            return;
        }

        if (da is null || db is null)
        {
            var (inside, outside) = da is null ? (pb, pa) : (pa, pb);
            var low = 0.0;
            var high = 1.0;
            for (var i = 0; i < 14; i++)
            {
                var mid = (low + high) / 2;
                if (_projector.Project(inside + ((outside - inside) * mid)) is null)
                {
                    high = mid;
                }
                else
                {
                    low = mid;
                }
            }

            var clipped = inside + ((outside - inside) * low);
            (pa, pb) = da is null ? (clipped, pb) : (pa, clipped);
            da = _projector.Project(pa);
            db = _projector.Project(pb);
            if (da is null || db is null)
            {
                return;
            }
        }

        context.DrawLine(pen, new Point(da.Value.X, da.Value.Y), new Point(db.Value.X, db.Value.Y));
    }

    private void AddObject(List<(double Depth, Drawn? Poly, Action? Custom)> items, CityObject obj, CityObject? selected, double seconds)
    {
        var zero = new Vec3(0, 0, 0);
        var near = obj.Center - _projector.Position;
        if (Vec3.Dot(near, _camera.Forward) < -obj.Width - 6)
        {
            return;
        }

        // The filler houses only stand about: nothing happens when they are clicked.
        var owner = obj.Node is null ? null : obj;
        var lift = obj == selected ? 0.25 : 0;
        var hover = obj == _hovered && obj != selected ? 0.12 : 0;
        foreach (var face in obj.Faces)
        {
            var drawn = _projector.Face(face, owner, zero, 0, zero);
            if (drawn is not null)
            {
                items.Add((drawn.Depth, WithLight(drawn, face, obj, lift + hover, seconds), null));
            }
        }

        foreach (var spinner in obj.Spinners)
        {
            var angle = seconds * spinner.Speed;
            foreach (var face in spinner.Faces)
            {
                var drawn = _projector.Face(face, owner, zero, angle, spinner.Pivot);
                if (drawn is not null)
                {
                    items.Add((drawn.Depth, WithLight(drawn, face, obj, lift + hover, seconds, angle), null));
                }
            }
        }
    }

    private Drawn WithLight(Drawn drawn, Face face, CityObject obj, double extra, double seconds, double angle = 0)
    {
        var normal = angle == 0 ? face.Normal : CityProjector.Turn(face.Normal, new Vec3(0, 0, 0), angle);
        var fill = face.Color;
        var down = obj.Kind == CityKind.Node && obj.State is NodeState.Down or NodeState.Off;
        double k;
        if (face.Glow)
        {
            k = 1 + extra;
            if (face.Role == FaceRole.Lamp)
            {
                fill = obj.PartState switch
                {
                    PartState.Up => new Rgb(70, 220, 120),
                    PartState.Down => new Rgb(240, 80, 80),
                    PartState.Idle => new Rgb(120, 130, 150),
                    _ => new Rgb(150, 160, 180),
                };
            }
            else if (down)
            {
                fill = CityBuildings.Mix(fill, new Rgb(90, 96, 110), 0.7);
            }
        }
        else
        {
            k = CityProjector.Light(normal, true) + extra;
            if (down)
            {
                fill = CityBuildings.Mix(fill, new Rgb(96, 100, 112), 0.55);
            }
        }

        _ = seconds;
        var shaded = CityBuildings.Scale(fill, k);
        return new Drawn
        {
            Points = drawn.Points,
            Depth = drawn.Depth,
            Fill = shaded,
            Owner = drawn.Owner,
            Windows = drawn.Windows,
            Glow = drawn.Glow,
            Role = drawn.Role,
            Source = face,
        };
    }

    private void DrawFace(DrawingContext context, Drawn poly, double seconds, ref int windows)
    {
        var geometry = new StreamGeometry();
        using (var path = geometry.Open())
        {
            path.BeginFigure(new Point(poly.Points[0].X, poly.Points[0].Y), true);
            for (var i = 1; i < poly.Points.Length; i++)
            {
                path.LineTo(new Point(poly.Points[i].X, poly.Points[i].Y));
            }

            path.EndFigure(true);
        }

        var color = Color.FromRgb(poly.Fill.R, poly.Fill.G, poly.Fill.B);
        var edge = Mix(color, Colors.Black, 0.35);
        context.DrawGeometry(Brush(color), new Pen(Brush(edge), 0.7, lineJoin: PenLineJoin.Round), geometry);
        if (poly.Windows && poly.Source is { } face && poly.Depth < 120 && windows < 1800 && face.Points.Length == 4)
        {
            windows += DrawWindows(context, face, poly.Owner, seconds);
        }
    }

    private int DrawWindows(DrawingContext context, Face face, CityObject? owner, double seconds)
    {
        var p = face.Points;
        var across = p[1] - p[0];
        var up = p[3] - p[0];
        if (Math.Abs(up.Y) < 1.5 || across.Length < 3)
        {
            return 0;
        }

        var cols = Math.Clamp((int)(across.Length / 2.6), 1, 14);
        var rows = Math.Clamp((int)(Math.Abs(up.Y) / 2.6), 1, 8);
        var on = owner is null || owner.State is NodeState.On or NodeState.Warn or NodeState.Unknown;
        var count = 0;
        var seed = owner is null ? 3 : CityBuildings.HashOf(owner.Id);
        for (var r = 0; r < rows; r++)
        {
            for (var c = 0; c < cols; c++)
            {
                var lit = on && ((seed + (r * 7) + (c * 13) + (int)(seconds / 9)) % 5 != 0);
                var u0 = (c + 0.22) / cols;
                var u1 = (c + 0.78) / cols;
                var v0 = (r + 0.25) / rows * 0.86;
                var v1 = (r + 0.7) / rows * 0.86;
                var corners = new[] { p[0] + (across * u0) + (up * v0), p[0] + (across * u1) + (up * v0), p[0] + (across * u1) + (up * v1), p[0] + (across * u0) + (up * v1) };
                var projected = corners.Select(point => _projector.Project(point)).ToArray();
                if (projected.Any(each => each is null))
                {
                    continue;
                }

                var geometry = new StreamGeometry();
                using (var path = geometry.Open())
                {
                    path.BeginFigure(new Point(projected[0]!.Value.X, projected[0]!.Value.Y), true);
                    for (var i = 1; i < 4; i++)
                    {
                        path.LineTo(new Point(projected[i]!.Value.X, projected[i]!.Value.Y));
                    }

                    path.EndFigure(true);
                }

                context.DrawGeometry(Brush(lit ? Color.FromRgb(255, 224, 150) : Color.FromRgb(18, 24, 42), lit ? 0.9 : 0.85), null, geometry);
                count++;
            }
        }

        return count;
    }

    private IReadOnlyList<Face> FigureFaces(Rgb color, bool boss)
    {
        if (_figures.TryGetValue((color, boss), out var cached))
        {
            return cached;
        }

        var m = new MeshBuilder();
        if (boss)
        {
            m.Octahedron(0, 2.1, 0, 1.15, color);
            m.Prism(0, 0, 0, 0.7, 0.45, 1.1, 6, CityBuildings.Scale(color, 0.7));
        }
        else
        {
            m.Prism(0, 0, 0, 0.62, 0.5, 1.5, 7, CityBuildings.Scale(color, 0.78));
            m.Sphere(0, 1.95, 0, 0.5, color, true, 3, 7);
        }

        return _figures[(color, boss)] = m.Faces;
    }

    private void AddCrew(DrawingContext context, List<(double Depth, Drawn? Poly, Action? Custom)> items, double seconds)
    {
        _ = context;
        foreach (var slot in _slots)
        {
            var job = slot.Job;
            if (!_crewObjects.TryGetValue(job.Id, out var obj))
            {
                _crewObjects[job.Id] = obj = new CityObject(CityKind.Crew, job.Id, slot.NodeId, new Vec3(slot.X, CityScene.Ground, slot.Z), 1.6, 1.6, 3);
            }

            var color = JobColors.Of(job);
            var bob = job.State == JobState.Run ? Math.Abs(Math.Sin((seconds * 4) + (CityBuildings.HashOf(job.Id) % 7))) * 0.45 : 0;
            var offset = new Vec3(slot.X, CityScene.Ground + bob, slot.Z);
            var chosen = SelectedId == job.Id;
            foreach (var face in FigureFaces(color, job.IsSession))
            {
                var drawn = _projector.Face(face, obj, offset, 0, new Vec3(0, 0, 0));
                if (drawn is null)
                {
                    continue;
                }

                var light = face.Glow ? 1 : CityProjector.Light(face.Normal, true);
                var shaded = new Drawn { Points = drawn.Points, Depth = drawn.Depth - 0.2, Fill = CityBuildings.Scale(face.Color, light + (chosen ? 0.3 : 0)), Owner = obj, Source = face };
                items.Add((shaded.Depth, shaded, null));
            }
        }
    }

    private void AddRoutes(DrawingContext context, List<(double Depth, Drawn? Poly, Action? Custom)> items, double seconds)
    {
        _ = context;
        foreach (var route in _routes)
        {
            var color = JobColors.Of(route.Job);
            var brush = Brush(Color.FromRgb(color.R, color.G, color.B));
            var halo = Brush(Color.FromRgb(color.R, color.G, color.B), 0.28);
            var step = route.Job.Mark.Length > 0 ? (route.Job.Mark[0] - 'A') * 4 : CityBuildings.HashOf(route.Job.Id) % 12;
            var shift = (seconds * 22) + step;
            for (var d = shift % 12; d < route.Length; d += 12)
            {
                var point = route.At(d);
                if (_projector.Project(point) is not { } screen)
                {
                    continue;
                }

                var radius = Math.Clamp(80 / screen.Depth * 2.4, 1.5, 7);
                var at = new Point(screen.X, screen.Y);
                items.Add((screen.Depth, null, () =>
                {
                    context.DrawEllipse(halo, null, at, radius * 2.2, radius * 2.2);
                    context.DrawEllipse(brush, null, at, radius, radius);
                }));
            }
        }
    }

    private void DrawMarkers(DrawingContext context, Palette palette, double seconds)
    {
        var scene = _scene!;
        // The ring on the ground around what is chosen.
        if (SelectedObject() is { } chosen && chosen.Kind != CityKind.Crew)
        {
            var radius = chosen.Radius + 2.6 + (Math.Sin(seconds * 3) * 0.3);
            var ring = Enumerable.Range(0, 40).Select(i => new Vec3(chosen.Center.X + (Math.Cos(i * Math.PI / 20) * radius), CityScene.Ground + 0.15, chosen.Center.Z + (Math.Sin(i * Math.PI / 20) * radius))).ToList();
            var pen = new Pen(palette.Accent, 2.2);
            for (var i = 0; i < ring.Count; i++)
            {
                DrawWorldLine(context, pen, ring[i], ring[(i + 1) % ring.Count]);
            }
        }

        foreach (var node in scene.Nodes)
        {
            if (_projector.Project(new Vec3(node.Center.X, CityScene.Ground + node.Height + 3.2, node.Center.Z)) is not { } screen || Occluded(node))
            {
                continue;
            }

            var tone = palette.ToneColor(node.State);
            var r = Math.Clamp(120 / screen.Depth * 3.2, 3, 8);
            var at = new Point(screen.X, screen.Y);
            context.DrawEllipse(Brush(tone, 0.25), null, at, r * 2, r * 2);
            context.DrawEllipse(Brush(tone), new Pen(Brush(Colors.Black, 0.5), 1), at, r, r);
        }
    }

    // A building behind a nearer one does not show its lamp or its name.
    private bool Occluded(CityObject node)
    {
        var top = new Vec3(node.Center.X, CityScene.Ground + node.Height + 3.2, node.Center.Z);
        var (origin, _) = (_projector.Position, 0);
        var direction = (top - origin).Normalized();
        var distance = (top - origin).Length;
        foreach (var other in _scene!.Nodes)
        {
            if (other == node)
            {
                continue;
            }

            // The box of the other building against the line of sight.
            if (SegmentHitsBox(origin, direction, distance - 0.5, other))
            {
                return true;
            }
        }

        return false;
    }

    private static bool SegmentHitsBox(Vec3 origin, Vec3 direction, double length, CityObject box)
    {
        double tmin = 0;
        var tmax = length;
        var min = new Vec3(box.Center.X - (box.Width / 2), CityScene.Ground, box.Center.Z - (box.Depth / 2));
        var max = new Vec3(box.Center.X + (box.Width / 2), CityScene.Ground + box.Height, box.Center.Z + (box.Depth / 2));
        bool Slab(double o, double d, double lo, double hi)
        {
            if (Math.Abs(d) < 1e-9)
            {
                return o >= lo && o <= hi;
            }

            var t1 = (lo - o) / d;
            var t2 = (hi - o) / d;
            if (t1 > t2)
            {
                (t1, t2) = (t2, t1);
            }

            tmin = Math.Max(tmin, t1);
            tmax = Math.Min(tmax, t2);
            return tmin <= tmax;
        }

        return Slab(origin.X, direction.X, min.X, max.X) && Slab(origin.Y, direction.Y, min.Y, max.Y) && Slab(origin.Z, direction.Z, min.Z, max.Z);
    }

    private void DrawLabels(DrawingContext context, Palette palette, CityObject? selected)
    {
        var scene = _scene!;
        var placed = new List<Rect>();
        void Label(CityObject obj, string text, Vec3 at, double size, double limit, bool strong)
        {
            if (_projector.Project(at) is not { } screen || screen.Depth > limit)
            {
                return;
            }

            var formatted = Text(text, size, strong ? palette.Text : palette.Muted, strong ? FontWeight.SemiBold : FontWeight.Normal);
            var box = new Rect(screen.X - (formatted.Width / 2) - 7, screen.Y - formatted.Height - 8, formatted.Width + 14, formatted.Height + 4);
            if (box.Right < 0 || box.X > Bounds.Width || box.Bottom < 0 || box.Y > Bounds.Height || placed.Any(other => other.Intersects(box)))
            {
                return;
            }

            placed.Add(box);
            context.DrawRectangle(Brush(Color.FromRgb(10, 14, 28), 0.82), new Pen(Brush(Color.FromRgb(obj.Color.R, obj.Color.G, obj.Color.B), 0.6), 1), box, 6, 6);
            context.DrawText(formatted, new Point(box.X + 7, box.Y + 2));
        }

        if (!ShowLabels)
        {
            return;
        }

        foreach (var node in scene.Nodes.OrderBy(each => (each.Center - _projector.Position).Length))
        {
            if (!Occluded(node))
            {
                Label(node, node.Node!.FriendlyName.Length > 0 ? node.Node.FriendlyName : node.Node.Label, new Vec3(node.Center.X, CityScene.Ground + node.Height + 6.5, node.Center.Z), 12, 600, true);
            }
        }

        foreach (var part in scene.Parts.OrderBy(each => (each.Center - _projector.Position).Length).Take(14))
        {
            var near = part == selected || part == _hovered;
            if (near || (part.Center - _projector.Position).Length < 55)
            {
                Label(part, part.Part!.PlainName, new Vec3(part.Center.X, CityScene.Ground + part.Height + 2.2, part.Center.Z), 10.5, 90, near);
            }
        }

        foreach (var slot in _slots)
        {
            if (SelectedId == slot.Job.Id || (_hovered is { Kind: CityKind.Crew } crew && crew.Id == slot.Job.Id))
            {
                Label(_crewObjects[slot.Job.Id], Crew.NameOf(slot.Job) + (slot.Job.Current.Length > 0 ? " · " + slot.Job.Current : string.Empty), new Vec3(slot.X, CityScene.Ground + 3.8, slot.Z), 11, 200, true);
            }
        }

        // What the pointer rests on, in a few words.
        if (_hovered is { } hovered && _pressed is null)
        {
            var lines = Describe(hovered);
            var formatted = lines.Select((line, i) => Text(line, i == 0 ? 12.5 : 11, i == 0 ? palette.Text : palette.Muted, i == 0 ? FontWeight.SemiBold : FontWeight.Normal)).ToList();
            var w = formatted.Max(f => f.Width) + 18;
            var h = formatted.Sum(f => f.Height) + 12;
            var x = Math.Min(_hoverAt.X + 16, Bounds.Width - w - 6);
            var y = Math.Min(_hoverAt.Y + 16, Bounds.Height - h - 6);
            context.DrawRectangle(Brush(Color.FromRgb(16, 21, 40), 0.94), new Pen(palette.Border, 1), new Rect(x, y, w, h), 8, 8);
            var top = y + 6;
            foreach (var line in formatted)
            {
                context.DrawText(line, new Point(x + 9, top));
                top += line.Height;
            }
        }
    }

    private IReadOnlyList<string> Describe(CityObject obj)
    {
        if (obj.Kind == CityKind.Crew)
        {
            var slot = _slots.FirstOrDefault(each => each.Job.Id == obj.Id);
            return slot is null ? [obj.Id] : [Crew.NameOf(slot.Job), slot.Job.Current.Length > 0 ? slot.Job.Current : "arbeitet"];
        }

        if (obj.Kind == CityKind.Part)
        {
            var word = obj.PartState switch
            {
                PartState.Up => "läuft",
                PartState.Down => "läuft nicht",
                PartState.Idle => "aus",
                _ => "unbekannt",
            };
            return [obj.Part!.PlainName, word + " · auf " + (obj.Node!.FriendlyName.Length > 0 ? obj.Node.FriendlyName : obj.Node.Label)];
        }

        var node = obj.Node!;
        var lines = new List<string> { node.FriendlyName.Length > 0 ? node.FriendlyName : node.Label, Words.Status(node, obj.State, obj.Busy) };
        if (obj.Printer is { } printer && printer.State.Length > 0)
        {
            lines.Add("Drucker: " + printer.State + (printer.RemainingMinutes is > 0 ? ", " + Words.Remaining(printer.RemainingMinutes.Value) : string.Empty));
        }

        if (Words.Load(obj.Load, null) is { } load)
        {
            lines.Add("Auslastung: " + load.Word);
        }

        return lines;
    }

    private void DrawHud(DrawingContext context, Palette palette, double seconds)
    {
        var fly = _camera.Mode == CameraMode.Fly;
        if (fly)
        {
            var (cx, cy) = (Bounds.Width / 2, Bounds.Height / 2);
            var pen = new Pen(Brush(Colors.White, 0.7), 1.4);
            context.DrawLine(pen, new Point(cx - 8, cy), new Point(cx - 3, cy));
            context.DrawLine(pen, new Point(cx + 3, cy), new Point(cx + 8, cy));
            context.DrawLine(pen, new Point(cx, cy - 8), new Point(cx, cy - 3));
            context.DrawLine(pen, new Point(cx, cy + 3), new Point(cx, cy + 8));
        }

        var side = Bounds.Width < 520 ? 104d : 150d;
        if (_hintUntil > seconds)
        {
            var hint = fly
                ? "Freiflug: Maus gedrückt halten = umsehen · W A S D fliegen · Leertaste hoch · Strg runter · Umschalt schnell · Rad = Tempo · V Karte · H Hilfe aus"
                : "Karte: links ziehen = verschieben · rechts ziehen = drehen · Rad = zoomen · W A S D · Q E drehen · Doppelklick = hinfliegen · V Freiflug · F Übersicht · H Hilfe aus";
            var text = Text(hint, 11, palette.Text);
            text.MaxTextWidth = Math.Max(Bounds.Width - side - 52, 120);
            text.MaxLineCount = 3;
            var box = new Rect(10, Bounds.Height - text.Height - 18, text.Width + 18, text.Height + 8);
            context.DrawRectangle(Brush(Color.FromRgb(10, 14, 28), 0.8), new Pen(palette.Border, 1), box, 8, 8);
            context.DrawText(text, new Point(box.X + 9, box.Y + 4));
        }

        // The map in the corner: where everything lies and where the camera looks.
        var scene = _scene!;
        var b = scene.Bounds;
        var aspect = Math.Max((b.MaxX - b.MinX) / Math.Max(b.MaxZ - b.MinZ, 1), 0.2);
        var w = aspect >= 1 ? side : side * aspect;
        var h = aspect >= 1 ? side / aspect : side;
        _minimap = new Rect(Bounds.Width - w - 12, Bounds.Height - h - 12, w, h);
        context.DrawRectangle(Brush(Color.FromRgb(10, 14, 28), 0.82), new Pen(palette.Border, 1), _minimap, 8, 8);
        Point Mini(double x, double z) => new(_minimap.X + ((x - b.MinX) / (b.MaxX - b.MinX) * _minimap.Width), _minimap.Y + ((z - b.MinZ) / (b.MaxZ - b.MinZ) * _minimap.Height));
        foreach (var zone in scene.Zones)
        {
            var tl = Mini(zone.X, zone.Z);
            var br = Mini(zone.X + zone.Width, zone.Z + zone.Depth);
            context.DrawRectangle(Brush(Color.FromRgb(zone.Color.R, zone.Color.G, zone.Color.B), 0.12), new Pen(Brush(Color.FromRgb(zone.Color.R, zone.Color.G, zone.Color.B), 0.5), 1), new Rect(tl, br), 3, 3);
        }

        foreach (var node in scene.Nodes)
        {
            context.DrawEllipse(Brush(palette.ToneColor(node.State)), null, Mini(node.Center.X, node.Center.Z), SelectedId == node.Id ? 4 : 2.4, SelectedId == node.Id ? 4 : 2.4);
        }

        var eye = Mini(_camera.Position.X, _camera.Position.Z);
        var look = _camera.Forward;
        var flat = new Vec3(look.X, 0, look.Z).Normalized();
        var left = new Vec3(flat.Z, 0, -flat.X);
        Point Cone(double spread) => Mini(_camera.Position.X + ((flat.X + (left.X * spread)) * 22), _camera.Position.Z + ((flat.Z + (left.Z * spread)) * 22));
        var view = new StreamGeometry();
        using (var path = view.Open())
        {
            path.BeginFigure(eye, true);
            path.LineTo(Cone(-0.55));
            path.LineTo(Cone(0.55));
            path.EndFigure(true);
        }

        context.DrawGeometry(Brush(Colors.White, 0.18), new Pen(Brush(Colors.White, 0.7), 1), view);
        if (SelectedObject() is { Kind: CityKind.Part } part)
        {
            _ = part;
        }
    }

    // ---- Small helpers ----------------------------------------------------------------------------------------------

    private SolidColorBrush Brush(Color color, double opacity = 1)
    {
        var tinted = opacity >= 1 ? color : Color.FromArgb((byte)(color.A * opacity), color.R, color.G, color.B);
        if (!_brushes.TryGetValue(tinted.ToString(), out var brush))
        {
            if (_brushes.Count > 4000)
            {
                _brushes.Clear();
            }

            _brushes[tinted.ToString()] = brush = new SolidColorBrush(tinted);
        }

        return brush;
    }

    private SolidColorBrush Brush(IBrush source, double opacity = 1) => source is ISolidColorBrush solid ? Brush(solid.Color, opacity) : Brush(Colors.White, opacity);

    private static Color Mix(Color a, Color b, double t) =>
        Color.FromRgb((byte)(a.R + ((b.R - a.R) * t)), (byte)(a.G + ((b.G - a.G) * t)), (byte)(a.B + ((b.B - a.B) * t)));

    private FormattedText Text(string text, double size, IBrush brush, FontWeight weight = FontWeight.Normal)
    {
        var key = (text, size, weight == FontWeight.Normal);
        var color = brush is ISolidColorBrush solid ? solid.Color : Colors.White;
        if (_texts.TryGetValue(key, out var cached) && cached.GetHashCode() != 0 && _texts.Count < 600)
        {
            cached.SetForegroundBrush(Brush(color));
            return cached;
        }

        if (_texts.Count > 600)
        {
            _texts.Clear();
        }

        var made = new FormattedText(text, CultureInfo.CurrentUICulture, FlowDirection.LeftToRight, new Typeface(_palette?.Font ?? FontFamily.Default, FontStyle.Normal, weight), size, Brush(color));
        return _texts[key] = made;
    }
}
