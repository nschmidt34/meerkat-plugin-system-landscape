using System.ComponentModel;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using Meerkat.Plugins.SystemLandscape.ViewModels;

namespace Meerkat.Plugins.SystemLandscape.Views;

public partial class InfrastructureView : UserControl
{
    private const double NarrowPage = 760;
    private const double CityHeight = 560;

    private InfrastructureViewModel? _model;
    private Window? _window;

    public InfrastructureView()
    {
        InitializeComponent();
        City.FullscreenRequested += (_, _) => ToggleFullscreen();
        DataContextChanged += (_, _) => Follow(DataContext as InfrastructureViewModel);
    }

    /// <summary>This copy of the page is the one in the full screen window: it shows the city and nothing else.</summary>
    public bool HostedInWindow { get; init; }

    protected override Size MeasureOverride(Size availableSize)
    {
        // The map fills the height of the page. Without a limit, as in a page that scrolls itself, it takes its own.
        Map.ViewportHeight = double.IsInfinity(availableSize.Height) ? 0 : Math.Max(availableSize.Height - 2, 0);
        City3D.Height = double.IsInfinity(availableSize.Height) ? CityHeight : double.NaN;

        // Beside a map there is room for the details; a narrow page has none, there they lie over its right edge.
        Grid.SetColumn(Detail, availableSize.Width < NarrowPage ? 0 : 1);
        return base.MeasureOverride(availableSize);
    }

    private void Follow(InfrastructureViewModel? model)
    {
        if (_model is not null)
        {
            _model.PropertyChanged -= OnModelChanged;
        }

        _model = model;
        if (_model is not null)
        {
            _model.PropertyChanged += OnModelChanged;
        }

        City.IsFullscreen = HostedInWindow;
        UpdateMode();
    }

    private void OnModelChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName is nameof(InfrastructureViewModel.Is3D) or nameof(InfrastructureViewModel.IsCityFullscreen))
        {
            UpdateMode();
        }
    }

    // The flat map or the city. While the city has a window of its own, the page shows the flat map and does not draw the city twice.
    private void UpdateMode()
    {
        var city = HostedInWindow || (_model is { Is3D: true, IsCityFullscreen: false });
        City3D.IsVisible = city;
        Scroller.IsVisible = !city;
    }

    private void ToggleFullscreen()
    {
        if (HostedInWindow)
        {
            (TopLevel.GetTopLevel(this) as Window)?.Close();
            return;
        }

        if (_window is not null)
        {
            _window.Close();
            return;
        }

        if (_model is not { } model)
        {
            return;
        }

        var window = new Window
        {
            Title = "Infrastruktur – Stadt",
            Content = new InfrastructureView { HostedInWindow = true, DataContext = model },
            WindowState = WindowState.FullScreen,
            Background = this.TryFindResource("Overlay.SurfaceSolid", ActualThemeVariant, out var back) && back is IBrush brush ? brush : Brushes.Black,
            RequestedThemeVariant = ActualThemeVariant,
        };
        window.Closed += (_, _) =>
        {
            _window = null;
            model.IsCityFullscreen = false;
        };
        _window = window;
        model.IsCityFullscreen = true;
        window.Show();
    }
}
