namespace Meerkat.Plugins.SystemLandscape.Map;

public readonly record struct Pt(double X, double Y)
{
    public double DistanceTo(Pt other) => Math.Sqrt(((X - other.X) * (X - other.X)) + ((Y - other.Y) * (Y - other.Y)));
}

public readonly record struct Box(double X, double Y, double Width, double Height)
{
    public double Right => X + Width;

    public double Bottom => Y + Height;

    public Pt Center => new(X + (Width / 2), Y + (Height / 2));

    public bool Contains(Pt point) => point.X >= X && point.X <= Right && point.Y >= Y && point.Y <= Bottom;
}

public readonly record struct Rgb(byte R, byte G, byte B)
{
    /// <summary>The same colour as hsl(hue 90% 65%) in the web page of the Laborkarte.</summary>
    public static Rgb FromHue(double hue)
    {
        const double s = 0.90;
        const double l = 0.65;
        var c = (1 - Math.Abs((2 * l) - 1)) * s;
        var h = ((hue % 360) + 360) % 360 / 60;
        var x = c * (1 - Math.Abs((h % 2) - 1));
        var (r, g, b) = (int)h switch
        {
            0 => (c, x, 0d),
            1 => (x, c, 0d),
            2 => (0d, c, x),
            3 => (0d, x, c),
            4 => (x, 0d, c),
            _ => (c, 0d, x),
        };
        var m = l - (c / 2);
        return new Rgb(To(r + m), To(g + m), To(b + m));
    }

    /// <summary>Parses #rgb or #rrggbb; anything else is not a colour.</summary>
    public static bool TryParse(string? text, out Rgb color)
    {
        color = default;
        if (text is not { Length: 4 or 7 } || text[0] != '#' || !text.Skip(1).All(Uri.IsHexDigit))
        {
            return false;
        }

        if (text.Length == 4)
        {
            color = new Rgb(Digit(text[1], text[1]), Digit(text[2], text[2]), Digit(text[3], text[3]));
        }
        else
        {
            color = new Rgb(Digit(text[1], text[2]), Digit(text[3], text[4]), Digit(text[5], text[6]));
        }

        return true;
    }

    private static byte Digit(char high, char low) => (byte)((Convert.ToInt32(high.ToString(), 16) * 16) + Convert.ToInt32(low.ToString(), 16));

    private static byte To(double value) => (byte)Math.Clamp(Math.Round(value * 255), 0, 255);
}
