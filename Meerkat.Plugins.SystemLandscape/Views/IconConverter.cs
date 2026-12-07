using System.Globalization;
using Avalonia.Data.Converters;
using Avalonia.Media;
using Meerkat.Plugins.SystemLandscape.Map;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>From the name of a symbol to its geometry.</summary>
public sealed class IconConverter : IValueConverter
{
    public static IconConverter Instance { get; } = new();

    public object? Convert(object? value, Type targetType, object? parameter, CultureInfo culture) => Geometry.Parse(Icons.Of(value as string));

    public object? ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => throw new NotSupportedException();
}
