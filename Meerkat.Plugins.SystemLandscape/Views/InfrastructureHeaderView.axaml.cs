using Avalonia.Controls;
using Avalonia.Input;
using Meerkat.Plugins.SystemLandscape.ViewModels;

namespace Meerkat.Plugins.SystemLandscape.Views;

public partial class InfrastructureHeaderView : UserControl
{
    private InfrastructureViewModel? _model;

    public InfrastructureHeaderView() => InitializeComponent();

    protected override void OnDataContextChanged(EventArgs e)
    {
        base.OnDataContextChanged(e);
        if (_model is not null)
        {
            _model.PanelInTheWay -= ClosePanel;
        }

        _model = DataContext as InfrastructureViewModel;
        if (_model is not null)
        {
            _model.PanelInTheWay += ClosePanel;
        }
    }

    // The contracts give a widget no way to close the panel; Meerkat closes it on Escape.
    private void ClosePanel(object? sender, EventArgs e) =>
        TopLevel.GetTopLevel(this)?.RaiseEvent(new KeyEventArgs { RoutedEvent = KeyDownEvent, Key = Key.Escape });
}
