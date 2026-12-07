namespace Meerkat.Plugins.SystemLandscape.Map;

/// <summary>
/// The line symbols of the web page of the Laborkarte, 24 by 24, as path data. Rectangles and circles of the page
/// are written out as paths, because that is all a geometry understands.
/// </summary>
public static class Icons
{
    private static readonly Dictionary<string, string> Paths = new()
    {
        ["brain"] = "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 5 1V5a2 2 0 0 0-2-1z M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-5 1V5a2 2 0 0 1 2-1z",
        ["laptop"] = "M5.5 5 h13 a1.5 1.5 0 0 1 1.5 1.5 v8 a1.5 1.5 0 0 1 -1.5 1.5 h-13 a1.5 1.5 0 0 1 -1.5 -1.5 v-8 a1.5 1.5 0 0 1 1.5 -1.5 z M2 19h20",
        ["gpu"] = "M4.5 7 h15 a1.5 1.5 0 0 1 1.5 1.5 v7 a1.5 1.5 0 0 1 -1.5 1.5 h-15 a1.5 1.5 0 0 1 -1.5 -1.5 v-7 a1.5 1.5 0 0 1 1.5 -1.5 z M6.4 12 a2.6 2.6 0 1 0 5.2 0 a2.6 2.6 0 1 0 -5.2 0 z M14.8 12 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 z M6 17v2 M10 17v2",
        ["server"] = "M4.5 4 h15 a1.5 1.5 0 0 1 1.5 1.5 v3 a1.5 1.5 0 0 1 -1.5 1.5 h-15 a1.5 1.5 0 0 1 -1.5 -1.5 v-3 a1.5 1.5 0 0 1 1.5 -1.5 z M4.5 14 h15 a1.5 1.5 0 0 1 1.5 1.5 v3 a1.5 1.5 0 0 1 -1.5 1.5 h-15 a1.5 1.5 0 0 1 -1.5 -1.5 v-3 a1.5 1.5 0 0 1 1.5 -1.5 z M7 7h.01 M7 17h.01 M12 7h5 M12 17h5",
        ["mini"] = "M6 9 h12 a2 2 0 0 1 2 2 v4 a2 2 0 0 1 -2 2 h-12 a2 2 0 0 1 -2 -2 v-4 a2 2 0 0 1 2 -2 z M8 13h.01 M16 13h-4",
        ["printer"] = "M7 9V4h10v5 M5.5 9 h13 a1.5 1.5 0 0 1 1.5 1.5 v5 a1.5 1.5 0 0 1 -1.5 1.5 h-13 a1.5 1.5 0 0 1 -1.5 -1.5 v-5 a1.5 1.5 0 0 1 1.5 -1.5 z M7 14h10v6H7z",
        ["board"] = "M5.5 5 h13 a1.5 1.5 0 0 1 1.5 1.5 v11 a1.5 1.5 0 0 1 -1.5 1.5 h-13 a1.5 1.5 0 0 1 -1.5 -1.5 v-11 a1.5 1.5 0 0 1 1.5 -1.5 z M9 9 h6 v6 h-6 z M7 2v3 M12 2v3 M17 2v3 M7 19v3 M12 19v3 M17 19v3",
        ["router"] = "M4.5 14 h15 a1.5 1.5 0 0 1 1.5 1.5 v3 a1.5 1.5 0 0 1 -1.5 1.5 h-15 a1.5 1.5 0 0 1 -1.5 -1.5 v-3 a1.5 1.5 0 0 1 1.5 -1.5 z M7 17h.01 M11 17h.01 M8 11a6 6 0 0 1 8 0 M5.5 8a10 10 0 0 1 13 0",
        ["globe"] = "M3 12 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0 z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18",
        ["cloud"] = "M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9.5 4.3 4.3 0 0 1 17.5 18z",
        ["cloudserver"] = "M7 11a4 4 0 0 1 .6-7.9A5.5 5.5 0 0 1 18 5.5 3.6 3.6 0 0 1 17.5 11z M6.2 14 h11.6 a1.2 1.2 0 0 1 1.2 1.2 v3.6 a1.2 1.2 0 0 1 -1.2 1.2 h-11.6 a1.2 1.2 0 0 1 -1.2 -1.2 v-3.6 a1.2 1.2 0 0 1 1.2 -1.2 z M8 17h.01 M12 17h4",
        ["disk"] = "M4 6 a8 3 0 1 0 16 0 a8 3 0 1 0 -16 0 z M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
        ["mail"] = "M5 5 h14 a2 2 0 0 1 2 2 v10 a2 2 0 0 1 -2 2 h-14 a2 2 0 0 1 -2 -2 v-10 a2 2 0 0 1 2 -2 z M3 7 l9 6 9-6",
        ["git"] = "M4 6 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0 z M4 18 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0 z M16 9 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0 z M6 8v8 M18 11c0 4-6 3-10 6",
        ["spark"] = "M12 3v5 M12 16v5 M3 12h5 M16 12h5 M6 6l3 3 M15 15l3 3 M18 6l-3 3 M9 15l-3 3",
        ["pulse"] = "M3 12h4l2.5-6 4 12 2.5-6h5",
        ["open"] = "M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",

        // The signs in the circles of the status lines and of the list of what is happening.
        ["check"] = "M5.5 12.5 l4.2 4.2 L18.5 7.5",
        ["bang"] = "M12 5.5v8 M12 18h.01",
        ["cross"] = "M7 7l10 10 M17 7L7 17",
        ["moon"] = "M19.5 14.5 A8 8 0 0 1 9.5 4.5 a8 8 0 1 0 10 10 z",
        ["dots"] = "M6 12h.01 M12 12h.01 M18 12h.01",
        ["working"] = "M4 12 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 z M12 7.5V12h4.5",
        ["dot"] = "M12 12h.01",
        ["dash"] = "M7 12h10",
    };

    public static IReadOnlyCollection<string> Names => Paths.Keys;

    /// <summary>The path of a symbol; a name nobody knows gets the one of a server, as on the web page.</summary>
    public static string Of(string? name) => name is not null && Paths.TryGetValue(name, out var path) ? path : Paths["server"];
}
