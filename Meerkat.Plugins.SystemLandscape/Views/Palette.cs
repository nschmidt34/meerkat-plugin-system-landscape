using Avalonia.Controls;
using Avalonia.Media;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>The colours of the theme of Meerkat, with plain ones for a theme that lacks them.</summary>
internal sealed class Palette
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

    private static Color Mix(Color a, Color b, double t) =>
        Color.FromRgb((byte)(a.R + ((b.R - a.R) * t)), (byte)(a.G + ((b.G - a.G) * t)), (byte)(a.B + ((b.B - a.B) * t)));

    public Color ToneColor(NodeState state) => state switch
    {
        NodeState.On => _success,
        NodeState.Warn => _warning,
        NodeState.Down => _danger,
        _ => _muted,
    };
}
