using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Map;

/// <summary>Gives every session and agent a colour that stays the same, and the one the web page of the Laborkarte gives it.</summary>
public static class JobColors
{
    /// <summary>The colours of the sessions by their letter, as on the web page of the Laborkarte.</summary>
    private static readonly string[] MarkColors = ["#5aa2ff", "#ff9f45", "#f472d0", "#2dd4cf", "#e3d54a", "#b49bff"];

    private const string MarkOrder = "ABCDEFGHJKLMNPQRSTUVWXYZ";

    public static Rgb OfMark(string mark)
    {
        var index = mark.Length > 0 ? Math.Max(MarkOrder.IndexOf(mark[0], StringComparison.Ordinal), 0) : 0;
        Rgb.TryParse(MarkColors[index % MarkColors.Length], out var color);
        return color;
    }

    public static double HueOf(string text)
    {
        var hue = 7;
        foreach (var c in text)
        {
            hue = ((hue * 33) + c) % 360;
        }

        return hue;
    }

    /// <summary>
    /// A session and its agents have the colour of its letter. A service without letters: sessions are violet to
    /// blue, agents have a colour of their own, by name.
    /// </summary>
    public static Rgb Of(LabJob job)
    {
        if (job.Mark.Length > 0)
        {
            return OfMark(job.Mark);
        }

        if (job.IsSession)
        {
            var id = job.Id.StartsWith("s:", StringComparison.Ordinal) ? job.Id[2..] : job.Id;
            return Rgb.FromHue((HueOf(id) % 60) + 250);
        }

        return Rgb.FromHue(HueOf(job.Name));
    }
}
