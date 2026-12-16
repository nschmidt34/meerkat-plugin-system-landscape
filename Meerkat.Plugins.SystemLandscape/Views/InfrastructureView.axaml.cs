using Avalonia;
using Avalonia.Controls;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Meerkat.Plugins.SystemLandscape.ViewModels;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>
/// The tab. It shows the window of the page where its free space is. A window of its own does not take part in
/// what Avalonia draws: it does not slide or fade with the panel. So it is shown only while the panel is open
/// and at rest.
/// </summary>
public partial class InfrastructureView : UserControl
{
    private const double OwnHeight = 560;

    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(50) };
    private HolderHost? _host;
    private (Point Position, Size Size, double Scaling)? _shownAt;

    public InfrastructureView()
    {
        InitializeComponent();
        _timer.Tick += (_, _) => Place();
    }

    private InfrastructureViewModel? Model => DataContext as InfrastructureViewModel;

    protected override Size MeasureOverride(Size availableSize)
    {
        // The page fills the height of the tab. Without a limit, as in a tab that scrolls itself, it takes a height of its own.
        Area.Height = double.IsInfinity(availableSize.Height) ? OwnHeight : double.NaN;
        return base.MeasureOverride(availableSize);
    }

    protected override void OnAttachedToVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnAttachedToVisualTree(e);
        _timer.Start();
        Place();
    }

    protected override void OnDetachedFromVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnDetachedFromVisualTree(e);
        _timer.Stop();
        _shownAt = null;
        if (Model is { } model)
        {
            model.IsViewShown = false;
        }
    }

    /// <summary>
    /// Whether the control is where it will stay: nothing around it is moved aside or faded, as the panel is
    /// while it slides in or out.
    /// </summary>
    internal static bool IsAtRest(Visual visual)
    {
        foreach (var current in visual.GetSelfAndVisualAncestors())
        {
            if (current.Opacity < 0.99
                || (current.RenderTransform is { } transform && transform.Value is { M31: not 0 } or { M32: not 0 }))
            {
                return false;
            }
        }

        return true;
    }

    private void Place()
    {
        if (Model is not { } model)
        {
            return;
        }

        model.IsViewShown = IsEffectivelyVisible;
        var holder = model.Holder;
        if (_host is not null && _host.Holder != holder)
        {
            Slot.Children.Remove(_host);
            _host = null;
            _shownAt = null;
        }

        if (holder == 0 || TopLevel.GetTopLevel(this) is not { } top)
        {
            return;
        }

        if (!model.IsInside || !model.IsPanelOpen || !IsEffectivelyVisible || !IsAtRest(this))
        {
            _shownAt = null;
            if (_host is not null)
            {
                _host.IsVisible = false;
            }

            return;
        }

        if (_host is null)
        {
            _host = new HolderHost(holder, model.HandleKind);
            Slot.Children.Add(_host);
        }

        _host.IsVisible = true;
        if (Slot.TranslatePoint(default, top) is not { } position)
        {
            return;
        }

        // The control moves its window when its own bounds change, not when something around it moved.
        var now = (position, Slot.Bounds.Size, top.RenderScaling);
        if (_shownAt != now && _host.Bounds.Width > 0)
        {
            _shownAt = now;
            _host.TryUpdateNativeControlPosition();
        }
    }
}
