using Avalonia;
using Avalonia.Controls;

namespace Meerkat.Plugins.SystemLandscape.Views;

public partial class InfrastructureView : UserControl
{
    private const double NarrowPage = 760;

    public InfrastructureView() => InitializeComponent();

    protected override Size MeasureOverride(Size availableSize)
    {
        // The map fills the height of the page. Without a limit, as in a page that scrolls itself, it takes its own.
        Map.ViewportHeight = double.IsInfinity(availableSize.Height) ? 0 : Math.Max(availableSize.Height - 2, 0);

        // Beside a map there is room for the details; a narrow page has none, there they lie over its right edge.
        Grid.SetColumn(Detail, availableSize.Width < NarrowPage ? 0 : 1);
        return base.MeasureOverride(availableSize);
    }
}
