using Meerkat.Plugins.SystemLandscape.Model;
using Meerkat.Plugins.SystemLandscape.Map;

namespace Meerkat.Plugins.SystemLandscape.City;

/// <summary>The buildings of the city: every kind of machine or service has a shape of its own, in its colour.</summary>
internal static class CityBuildings
{
    private static readonly Rgb Steel = new(42, 53, 80);
    private static readonly Rgb Light = new(154, 168, 196);
    private static readonly Rgb Violet = new(167, 139, 250);
    private static readonly Rgb[] GroupColors = [new(56, 189, 248), new(167, 139, 250), new(245, 158, 11), new(52, 211, 153), new(244, 114, 182), new(251, 113, 133), new(45, 212, 191), new(147, 197, 253)];

    public static Rgb Mix(Rgb a, Rgb b, double t) =>
        new((byte)(a.R + ((b.R - a.R) * t)), (byte)(a.G + ((b.G - a.G) * t)), (byte)(a.B + ((b.B - a.B) * t)));

    public static Rgb Scale(Rgb a, double k) =>
        new((byte)Math.Clamp(a.R * k, 0, 255), (byte)Math.Clamp(a.G * k, 0, 255), (byte)Math.Clamp(a.B * k, 0, 255));

    public static Rgb ColorOf(LabNode node) => Rgb.TryParse(node.Color, out var color) ? color : new Rgb(107, 122, 153);

    public static CityObject Build(LabNode node)
    {
        var (x, z) = (node.X * CityScene.Scale, node.Y * CityScene.Scale);
        var color = ColorOf(node);
        var mesh = new MeshBuilder();
        var spinners = new List<Spinner>();
        var (w, d, h) = node.Id == "rollo" ? House(mesh, x, z, color) : node.Icon switch
        {
            "laptop" => Headquarters(mesh, spinners, x, z, color),
            "gpu" => Tower(mesh, x, z, color),
            "server" => Hall(mesh, x, z, color),
            "mini" => Cube(mesh, x, z, color),
            "printer" => Workshop(mesh, x, z, color),
            "board" => Board(mesh, x, z, color),
            "router" => Mast(mesh, x, z, color),
            "globe" => Globe(mesh, spinners, x, z, color),
            "cloud" => Cloud(mesh, x, z, color),
            "cloudserver" => DataCenter(mesh, x, z, color),
            "disk" => Vault(mesh, x, z, color),
            "mail" => PostOffice(mesh, x, z, color),
            "git" => Library(mesh, x, z, color),
            "spark" => Observatory(mesh, spinners, x, z, color),
            "pulse" => Lighthouse(mesh, x, z, color),
            _ => Plain(mesh, x, z, color),
        };
        var obj = new CityObject(CityKind.Node, node.Id, node.Id, new Vec3(x, CityScene.Ground, z), w, d, h) { Node = node, Color = color };
        obj.Faces.AddRange(mesh.Faces);
        obj.Spinners.AddRange(spinners);
        return obj;
    }

    private const double G = CityScene.Ground;

    private static void Trim(MeshBuilder m, double x, double y, double z, double w, double d, Rgb color) =>
        m.Box(x, y, z, w, 0.5, d, color, glow: true);

    private static (double, double, double) Headquarters(MeshBuilder m, List<Spinner> spin, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 24, 8, 14, c, true);
        m.Box(x - 3.5, G + 8, z, 14, 7, 9, c, true);
        Trim(m, x, G + 8, z, 24.6, 14.6, c);
        Trim(m, x - 3.5, G + 15, z, 14.6, 9.6, c);
        m.Prism(x - 3.5, G + 15.5, z, 0.25, 0.25, 4.6, 6, Violet, true);
        m.Prism(x - 15, G, z + 10, 4.5, 4.5, 0.25, 18, Violet, true);
        return (24, 14, 24);
    }

    private static (double, double, double) Tower(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 13, 26, 13, c, true);
        Trim(m, x, G + 26, z, 13.6, 13.6, c);
        for (var i = 0; i < 3; i++)
        {
            var y = G + 6 + (i * 7.6);
            var center = new Vec3(x, y, z + 6.8);
            var ring = Enumerable.Range(0, 12).Select(k => center + new Vec3(Math.Cos(k * Math.PI / 6) * 3.3, Math.Sin(k * Math.PI / 6) * 3.3, 0)).ToArray();
            m.Poly(ring, center - new Vec3(0, 0, 3), new Rgb(11, 16, 32), false);
            for (var k = 0; k < 5; k++)
            {
                var a = (k * 1.2566) + 0.4;
                var tip = center + new Vec3(Math.Cos(a) * 2.9, Math.Sin(a) * 2.9, 0.05);
                var l = center + new Vec3(Math.Cos(a + 0.5) * 1.1, Math.Sin(a + 0.5) * 1.1, 0.05);
                var r = center + new Vec3(Math.Cos(a - 0.5) * 1.1, Math.Sin(a - 0.5) * 1.1, 0.05);
                m.Poly([center, l, tip, r], center - new Vec3(0, 0, 3), c, true);
            }
        }

        return (13, 13, 27);
    }

    private static (double, double, double) Hall(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 28, 9, 13, c, true);
        Trim(m, x, G + 9, z, 28.6, 13.6, c);
        for (var i = 0; i < 9; i++)
        {
            for (var j = 0; j < 2; j++)
            {
                m.Box(x - 10.5 + (i * 2.6), G + 2.6 + (j * 2.5), z + 6.6, 1.9, 0.5, 0.2, (i + j) % 3 == 0 ? new Rgb(251, 191, 36) : c, glow: true);
            }
        }

        m.Prism(x - 9, G + 9.5, z - 2, 1.1, 1.3, 5, 8, Steel);
        m.Prism(x - 4, G + 9.5, z - 2, 1.1, 1.3, 5, 8, Steel);
        m.Box(x + 8, G + 9.5, z - 1, 5, 1.6, 5, Steel);
        return (28, 13, 15);
    }

    private static (double, double, double) Cube(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 10, 7, 10, c, true);
        Trim(m, x, G + 7, z, 10.5, 10.5, c);
        m.Box(x + 2, G + 7.4, z + 2, 4, 2, 4, Steel);
        m.Box(x, G, z + 5.05, 3, 4, 0.3, new Rgb(255, 217, 160), glow: true);
        return (10, 10, 10);
    }

    private static (double, double, double) Workshop(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 15, 2.2, 12, Steel);
        m.Box(x, G + 2.2, z, 15, 1, 12, c, true);
        var glass = new Rgb(70, 100, 150);
        m.Box(x, G + 3.2, z, 14.6, 8, 11.6, glass, glow: true);
        foreach (var (px, pz) in new[] { (-7.3, -5.8), (7.3, -5.8), (-7.3, 5.8), (7.3, 5.8) })
        {
            m.Box(x + px, G + 3.2, z + pz, 0.5, 8.4, 0.5, c, glow: true);
        }

        Trim(m, x, G + 11.4, z, 15.4, 12.4, c);
        m.Box(x, G + 3.3, z, 9, 0.35, 9, new Rgb(17, 24, 39));
        m.Box(x, G + 3.65, z, 3.4, 2.6, 3.4, c, glow: true);
        m.Box(x, G + 8, z, 12, 0.35, 0.35, Light);
        m.Box(x, G + 6.8, z, 1.6, 1.4, 1.6, new Rgb(255, 255, 255), glow: true);
        return (15, 12, 12);
    }

    private static (double, double, double) Board(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 16, 1, 10, new Rgb(27, 77, 58));
        m.Box(x, G, z, 16.4, 0.35, 10.4, c, glow: true);
        var random = new Random(5);
        for (var i = 0; i < 7; i++)
        {
            m.Box(x - 6 + (i * 2) + random.NextDouble(), G + 1, z - 2.5 + (random.NextDouble() * 5), 1.4 + (random.NextDouble() * 2.4), 0.7 + random.NextDouble(), 1.4 + (random.NextDouble() * 2), new Rgb(22, 29, 46));
        }

        m.Box(x + 4, G + 1, z, 5, 0.9, 3.4, Light);
        for (var i = 0; i < 12; i++)
        {
            m.Box(x - 7 + (i * 1.28), G + 1, z + 4.6, 0.25, 0.3, 0.8, new Rgb(212, 175, 55));
        }

        m.Box(x + 7, G + 1, z - 4, 0.8, 0.5, 0.8, new Rgb(52, 211, 153), glow: true);
        return (16, 10, 4);
    }

    private static (double, double, double) Mast(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 7, 4.5, 7, c, true);
        Trim(m, x, G + 4.5, z, 7.4, 7.4, c);
        m.Prism(x, G + 4.9, z, 0.5, 0.22, 20, 6, Light);
        m.Sphere(x, G + 25.2, z, 0.7, new Rgb(255, 107, 107), true, 3, 6);
        for (var i = 0; i < 3; i++)
        {
            m.Prism(x, G + 18 + (i * 2.2), z, 1.8 + i, 1.8 + i, 0.15, 12, c, true);
        }

        return (7, 7, 26);
    }

    private static (double, double, double) Globe(MeshBuilder m, List<Spinner> spin, double x, double z, Rgb c)
    {
        m.Prism(x, G, z, 3.4, 2.6, 2, 10, Steel);
        var globe = new MeshBuilder();
        globe.Sphere(x, G + 9, z, 5.2, Mix(new Rgb(20, 50, 94), c, 0.35), false, 6, 12);
        spin.Add(new Spinner(globe.Faces, new Vec3(x, G + 9, z), 0.35));
        var ring = new MeshBuilder();
        ring.Prism(x, G + 8.9, z, 7.4, 7.4, 0.2, 24, c, true);
        spin.Add(new Spinner(ring.Faces, new Vec3(x, G + 9, z), 0.5));
        return (11, 11, 16);
    }

    private static (double, double, double) Cloud(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Prism(x, G, z, 1.8, 1.3, 8, 8, Steel);
        var white = new Rgb(255, 243, 220);
        foreach (var (ox, oy, oz, r) in new[] { (0.0, 0.0, 0.0, 3.6), (-3.6, -0.8, 0.4, 2.7), (3.8, -0.7, -0.3, 2.9), (-1.4, 1.6, 1.0, 2.4), (1.7, 1.4, -1.0, 2.6) })
        {
            m.Sphere(x + ox, G + 12.5 + oy, z + oz, r, white, false, 4, 9);
        }

        for (var i = 0; i < 12; i++)
        {
            var a = Math.PI * i / 12;
            m.Box(x - (Math.Cos(a) * 4.6), G + (Math.Sin(a) * 4.6), z + 7, 0.8, 0.8, 0.8, c, glow: true);
        }

        return (12, 12, 18);
    }

    private static (double, double, double) DataCenter(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 34, 8, 16, c, true);
        m.Box(x - 2, G + 8, z, 26, 7, 12, c, true);
        Trim(m, x, G + 8, z, 34.6, 16.6, c);
        Trim(m, x - 2, G + 15, z, 26.6, 12.6, c);
        foreach (var px in new[] { -9, -2, 5 })
        {
            m.Box(x + px, G + 15.5, z, 5, 1.2, 5, Steel);
            m.Prism(x + px, G + 16.7, z, 2, 2, 0.4, 12, c, true);
        }

        for (var i = 0; i < 14; i++)
        {
            m.Box(x - 14 + (i * 2.1), G + 2 + ((i % 2) * 2.4), z + 8.1, 1.6, 0.5, 0.2, i % 4 == 0 ? new Rgb(251, 191, 36) : c, glow: true);
        }

        return (34, 16, 18);
    }

    private static (double, double, double) Vault(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z + 2, 18, 3, 9, Steel);
        m.Box(x, G + 3, z + 2, 16, 2, 7, c, true);
        foreach (var px in new[] { -5.5, 0, 5.5 })
        {
            m.Prism(x + px, G, z - 3, 2.6, 2.6, 11, 12, Scale(c, 0.6));
            m.Prism(x + px, G + 7.8, z - 3, 2.7, 2.7, 0.4, 12, c, true);
            m.Prism(x + px, G + 3, z - 3, 2.7, 2.7, 0.4, 12, c, true);
            m.Sphere(x + px, G + 11, z - 3, 2.6, Scale(c, 0.5), false, 3, 10);
        }

        return (18, 14, 14);
    }

    private static (double, double, double) PostOffice(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 14, 6, 9, c, true);
        m.Gable(x, G + 6, z, 14.6, 9.6, 3.6, Scale(c, 0.55));
        m.Box(x + 8.6, G, z + 3, 2, 3, 1.6, new Rgb(220, 38, 38));
        var envelope = new MeshBuilder();
        envelope.Box(x, G + 11, z, 2.6, 0.25, 1.8, new Rgb(255, 255, 255), glow: true);
        m.Faces.AddRange(envelope.Faces);
        return (14, 9, 13);
    }

    private static (double, double, double) Library(MeshBuilder m, double x, double z, Rgb c)
    {
        var stone = new Rgb(217, 226, 242);
        m.Box(x, G, z, 18, 1.1, 11, stone);
        m.Box(x, G + 1.1, z, 16, 1.1, 9.4, stone);
        m.Box(x, G + 2.2, z - 0.5, 13, 7, 8, c, true);
        for (var i = 0; i < 6; i++)
        {
            m.Prism(x - 6 + (i * 2.4), G + 2.2, z + 4.1, 0.6, 0.6, 7.2, 8, stone);
        }

        m.Box(x, G + 9.2, z, 15, 0.8, 9, stone);
        m.Gable(x, G + 10, z, 15, 9, 3, stone);
        return (18, 11, 14);
    }

    private static (double, double, double) Observatory(MeshBuilder m, List<Spinner> spin, double x, double z, Rgb c)
    {
        m.Prism(x, G, z, 7, 7.6, 7, 14, Steel);
        m.Prism(x, G + 6.6, z, 7.1, 7.1, 0.5, 14, c, true);
        m.Sphere(x, G + 7, z, 6.4, Scale(c, 0.6), true, 4, 14);
        var gem = new MeshBuilder();
        gem.Octahedron(x, G + 19, z, 2.2, c);
        spin.Add(new Spinner(gem.Faces, new Vec3(x, G + 19, z), 1.3));
        m.Prism(x, G + 13, z, 0.2, 0.2, 5.4, 6, c, true);
        return (15, 15, 23);
    }

    private static (double, double, double) Lighthouse(MeshBuilder m, double x, double z, Rgb c)
    {
        for (var i = 0; i < 4; i++)
        {
            m.Prism(x, G + (i * 4.6), z, 3 - (i * 0.35) - 0.35, 3 - (i * 0.35), 4.6, 10, i % 2 == 0 ? new Rgb(243, 244, 246) : Scale(c, 0.7));
        }

        m.Prism(x, G + 18.6, z, 2.2, 2.2, 0.4, 12, c, true);
        m.Prism(x, G + 18.8, z, 1.5, 1.5, 2.2, 10, c, true);
        m.Prism(x, G + 21, z, 2.2, 0, 1.8, 10, Steel);
        return (7, 7, 24);
    }

    private static (double, double, double) House(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 11, 5.5, 8, c, true);
        m.Gable(x, G + 5.5, z, 11.6, 8.6, 3.4, Scale(c, 0.5));
        m.Box(x, G, z + 4.1, 2.2, 3.4, 0.25, new Rgb(255, 217, 160), glow: true);
        m.Prism(x + 4, G + 8, z - 1.5, 0.25, 0.15, 5, 6, Light);
        return (11, 8, 13);
    }

    private static (double, double, double) Plain(MeshBuilder m, double x, double z, Rgb c)
    {
        m.Box(x, G, z, 12, 9, 10, c, true);
        Trim(m, x, G + 9, z, 12.5, 10.5, c);
        return (12, 10, 10);
    }

    /// <summary>A small house in front of its machine for a part of it. Its shape follows what kind of part it is.</summary>
    public static CityObject BuildPart(LabNode node, LabComponent part, double x, double z)
    {
        var tint = GroupColors[(int)((uint)HashOf(part.Group.Length > 0 ? part.Group : "x") % (uint)GroupColors.Length)];
        var m = new MeshBuilder();
        var wall = Mix(tint, new Rgb(236, 240, 250), 0.45);
        var roof = Scale(tint, 0.62);
        var warm = new Rgb(255, 221, 150);
        var dark = new Rgb(20, 26, 44);
        var stone = new Rgb(70, 82, 110);
        // A plinth and a path to the door make every part a place of its own.
        m.Box(x, G, z, 4.6, 0.25, 4.6, Scale(tint, 0.3));
        m.Box(x, G + 0.25, z, 0.1, 0.05, 0.1, dark);
        double top;
        if (part.Group.Contains("Container", StringComparison.OrdinalIgnoreCase))
        {
            // Two shipping containers with ribs and a lit door.
            m.Box(x, G + 0.25, z, 3.8, 1.5, 2.0, wall);
            m.Box(x + 0.2, G + 1.75, z, 3.4, 1.4, 1.8, Mix(tint, new Rgb(255, 255, 255), 0.15));
            for (var i = -3; i <= 3; i++)
            {
                m.Box(x + (i * 0.52), G + 0.25, z + 1.02, 0.12, 1.5, 0.1, Scale(wall, 0.7));
                m.Box(x + 0.2 + (i * 0.48), G + 1.75, z + 0.92, 0.1, 1.4, 0.1, Scale(wall, 0.72));
            }

            m.Box(x + 1.7, G + 0.4, z + 1.06, 0.1, 1.1, 0.1, warm, glow: true);
            top = 3.2;
        }
        else if (part.Group.Contains("Geplante", StringComparison.OrdinalIgnoreCase) || part.Group.Contains("Aufgaben", StringComparison.OrdinalIgnoreCase))
        {
            // A clock tower: schedules are about time.
            m.Box(x, G + 0.25, z, 2.0, 0.5, 2.0, stone);
            m.Box(x, G + 0.75, z, 1.5, 3.2, 1.5, wall);
            m.Box(x, G + 3.95, z, 1.9, 0.25, 1.9, Scale(wall, 0.8));
            m.Prism(x, G + 4.2, z, 1.25, 0.0, 1.9, 4, roof, turn: Math.PI / 4);
            m.Prism(x, G + 3.0, z + 0.78, 0.55, 0.55, 0.06, 14, new Rgb(250, 250, 245), true);
            m.Box(x, G + 3.0, z + 0.84, 0.07, 0.5, 0.03, dark);
            m.Box(x + 0.12, G + 3.0, z + 0.84, 0.32, 0.06, 0.03, dark);
            m.Box(x, G + 1.2, z + 0.78, 0.4, 0.7, 0.05, warm, glow: true);
            top = 6.4;
        }
        else if (HashOf(part.Id) % 3 == 0)
        {
            // A round barn: a drum with a dome.
            m.Prism(x, G + 0.25, z, 1.55, 1.55, 2.2, 14, wall);
            m.Prism(x, G + 1.9, z, 1.6, 1.6, 0.18, 14, Scale(tint, 0.75));
            m.Sphere(x, G + 2.45, z, 1.55, roof, false, 3, 14);
            m.Box(x, G + 0.25, z + 1.5, 0.8, 1.3, 0.1, warm, glow: true);
            m.Prism(x + 0.9, G + 3.3, z - 0.4, 0.08, 0.08, 1.0, 5, stone);
            top = 4.8;
        }
        else
        {
            // A cottage: walls, a roof with eaves, a chimney, a door and two windows.
            m.Box(x, G + 0.25, z, 3.2, 2.2, 2.8, wall);
            m.Gable(x, G + 2.45, z, 3.9, 3.5, 1.7, roof);
            m.Box(x + 0.95, G + 3.3, z - 0.6, 0.5, 1.4, 0.5, Scale(wall, 0.65));
            m.Box(x, G + 0.25, z + 1.42, 0.7, 1.35, 0.1, warm, glow: true);
            m.Box(x - 1.65, G + 0.25, z + 1.42, 0.04, 0.04, 0.04, dark);
            m.Box(x - 1.0, G + 1.1, z + 1.43, 0.55, 0.6, 0.08, warm, glow: true);
            m.Box(x + 1.0, G + 1.1, z + 1.43, 0.55, 0.6, 0.08, warm, glow: true);
            m.Box(x - 1.0, G + 1.0, z + 1.46, 0.7, 0.07, 0.06, Scale(wall, 0.6));
            m.Box(x + 1.0, G + 1.0, z + 1.46, 0.7, 0.07, 0.06, Scale(wall, 0.6));
            top = 4.7;
        }

        var lamp = m.Faces.Count;
        m.Sphere(x, G + top + 0.75, z, 0.45, new Rgb(148, 163, 184), true, 2, 6);
        var obj = new CityObject(CityKind.Part, part.Id, node.Id, new Vec3(x, G, z), 4.6, 4.6, top + 1.4) { Node = node, Part = part, Color = tint };
        for (var i = 0; i < m.Faces.Count; i++)
        {
            var f = m.Faces[i];
            obj.Faces.Add(i >= lamp ? new Face(f.Points, f.Normal, f.Color) { Glow = true, Role = FaceRole.Lamp } : f);
        }

        return obj;
    }

    internal static int HashOf(string text)
    {
        var h = 17;
        foreach (var c in text)
        {
            h = unchecked((h * 31) + c);
        }

        return h & 0x7fffffff;
    }
}
