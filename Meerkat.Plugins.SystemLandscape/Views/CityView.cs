using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Data;
using Avalonia.Layout;
using Avalonia.Media;
using Meerkat.Plugins.SystemLandscape.City;
using Meerkat.Plugins.SystemLandscape.ViewModels;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>
/// The city with its controls laid over it: the way to look (map or flight), back to the overview, the settings of the
/// mouse (sensitivity as a slider), full screen and the way back to the flat map. It uses the view model of the page.
/// </summary>
public sealed class CityView : UserControl
{
    private readonly CityControl _city = new();
    private readonly Button _full;

    public CityView()
    {
        Foreground = (IBrush?)Application.Current?.FindResource("Overlay.Text");
        _city.Bind(CityControl.TopologyProperty, new Binding(nameof(InfrastructureViewModel.Topology)));
        _city.Bind(CityControl.SummaryProperty, new Binding(nameof(InfrastructureViewModel.Summary)));
        _city.Bind(CityControl.StateProperty, new Binding(nameof(InfrastructureViewModel.State)));
        _city.Bind(CityControl.SelectedIdProperty, new Binding(nameof(InfrastructureViewModel.SelectedId)) { Mode = BindingMode.TwoWay });
        _city.Bind(CityControl.ModeProperty, new Binding(nameof(InfrastructureViewModel.CameraMode)) { Mode = BindingMode.TwoWay });
        _city.Bind(CityControl.SensitivityProperty, new Binding(nameof(InfrastructureViewModel.Sensitivity)));
        _city.Bind(CityControl.MoveSpeedProperty, new Binding(nameof(InfrastructureViewModel.MoveSpeed)));
        _city.Bind(CityControl.FieldOfViewProperty, new Binding(nameof(InfrastructureViewModel.FieldOfView)));
        _city.Bind(CityControl.InvertYProperty, new Binding(nameof(InfrastructureViewModel.InvertY)));
        _city.Bind(CityControl.AutoRotateProperty, new Binding(nameof(InfrastructureViewModel.AutoRotate)));
        _city.Bind(CityControl.ShowLabelsProperty, new Binding(nameof(InfrastructureViewModel.ShowLabels)));
        _city.FullscreenRequested += (_, _) => FullscreenRequested?.Invoke(this, EventArgs.Empty);

        var map = Choice("Karte", "Von oben wie ein Strategiespiel: ziehen, drehen, zoomen", nameof(InfrastructureViewModel.IsMapMode));
        var fly = Choice("Flug", "Freiflug wie im Zuschauermodus eines Shooters: Maus gedrückt halten zum Umsehen, W A S D zum Fliegen", nameof(InfrastructureViewModel.IsFlyMode));
        var overview = Action("Übersicht", "Die ganze Stadt zeigen (F)", () => _city.ShowOverview());
        var settings = Action("Einstellungen", "Maus-Empfindlichkeit und mehr", null);
        settings.Bind(Button.CommandProperty, new Binding(nameof(InfrastructureViewModel.ToggleCitySettingsCommand)));
        _full = Action("Vollbild", "Die Stadt im Vollbild (F11)", () => FullscreenRequested?.Invoke(this, EventArgs.Empty));
        var flat = Action("2D", "Zurück zur flachen Karte", null);
        flat.Bind(Button.CommandProperty, new Binding(nameof(InfrastructureViewModel.ToggleViewCommand)));

        var bar = new Border
        {
            HorizontalAlignment = HorizontalAlignment.Left,
            VerticalAlignment = VerticalAlignment.Top,
            Margin = new Thickness(10),
            Padding = new Thickness(5),
            CornerRadius = new CornerRadius(12),
            Background = new SolidColorBrush(Color.FromArgb(215, 14, 19, 36)),
            BorderBrush = new SolidColorBrush(Color.FromArgb(120, 120, 140, 190)),
            BorderThickness = new Thickness(1),
            Child = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4, Children = { map, fly, Separator(), overview, settings, _full, Separator(), flat } },
        };

        var panel = SettingsPanel();
        var overlay = new StackPanel { HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, Children = { bar, panel } };
        Content = new Grid { Children = { _city, overlay } };
    }

    /// <summary>The user asked for full screen, or to leave it.</summary>
    public event EventHandler? FullscreenRequested;

    internal CityControl City => _city;

    /// <summary>Whether the city fills a window of its own; then the button and Esc lead out of it.</summary>
    public bool IsFullscreen
    {
        get => _city.IsFullscreen;
        set
        {
            _city.IsFullscreen = value;
            _full.Content = value ? "Fenster" : "Vollbild";
        }
    }

    private static Border Separator() => new() { Width = 1, Margin = new Thickness(3, 4), Background = new SolidColorBrush(Color.FromArgb(70, 150, 160, 190)) };

    private static Button Action(string text, string tip, System.Action? click)
    {
        var button = new Button { Content = text, Focusable = false, Padding = new Thickness(10, 4), FontSize = 12, MinHeight = 0 };
        ToolTip.SetTip(button, tip);
        if (click is not null)
        {
            button.Click += (_, _) => click();
        }

        return button;
    }

    private static ToggleButton Choice(string text, string tip, string path)
    {
        var button = new ToggleButton { Content = text, Focusable = false, Padding = new Thickness(10, 4), FontSize = 12, MinHeight = 0 };
        ToolTip.SetTip(button, tip);
        button.Bind(ToggleButton.IsCheckedProperty, new Binding(path) { Mode = BindingMode.TwoWay });
        return button;
    }

    private Border SettingsPanel()
    {
        Slider Slide(double min, double max, double step, string path)
        {
            var slider = new Slider { Minimum = min, Maximum = max, TickFrequency = step, Focusable = false, Width = 200 };
            slider.Bind(RangeBase.ValueProperty, new Binding(path) { Mode = BindingMode.TwoWay });
            return slider;
        }

        TextBlock Caption(string text, string valuePath, string format)
        {
            var block = new TextBlock { FontSize = 11.5, Margin = new Thickness(0, 6, 0, 0) };
            block.Bind(TextBlock.TextProperty, new Binding(valuePath) { StringFormat = text + ": " + format });
            return block;
        }

        CheckBox Check(string text, string path)
        {
            var box = new CheckBox { Content = text, Focusable = false, FontSize = 12 };
            box.Bind(ToggleButton.IsCheckedProperty, new Binding(path) { Mode = BindingMode.TwoWay });
            return box;
        }

        var panel = new Border
        {
            HorizontalAlignment = HorizontalAlignment.Left,
            Margin = new Thickness(10, 0, 0, 0),
            Padding = new Thickness(12, 8, 12, 10),
            CornerRadius = new CornerRadius(12),
            Background = new SolidColorBrush(Color.FromArgb(225, 14, 19, 36)),
            BorderBrush = new SolidColorBrush(Color.FromArgb(120, 120, 140, 190)),
            BorderThickness = new Thickness(1),
            Child = new StackPanel
            {
                Children =
                {
                    new TextBlock { Text = "Steuerung", FontWeight = FontWeight.SemiBold },
                    Caption("Maus-Empfindlichkeit", nameof(InfrastructureViewModel.Sensitivity), "0.00×"),
                    Slide(0.1, 3, 0.05, nameof(InfrastructureViewModel.Sensitivity)),
                    Caption("Fluggeschwindigkeit", nameof(InfrastructureViewModel.MoveSpeed), "0.00×"),
                    Slide(0.2, 4, 0.05, nameof(InfrastructureViewModel.MoveSpeed)),
                    Caption("Sichtfeld", nameof(InfrastructureViewModel.FieldOfView), "0°"),
                    Slide(40, 100, 1, nameof(InfrastructureViewModel.FieldOfView)),
                    Check("Maus nach oben = nach unten sehen", nameof(InfrastructureViewModel.InvertY)),
                    Check("Namen anzeigen", nameof(InfrastructureViewModel.ShowLabels)),
                    Check("Stadt dreht sich von selbst", nameof(InfrastructureViewModel.AutoRotate)),
                },
            },
        };
        panel.Bind(IsVisibleProperty, new Binding(nameof(InfrastructureViewModel.ShowCitySettings)));
        return panel;
    }
}
