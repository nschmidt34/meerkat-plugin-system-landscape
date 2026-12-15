using Meerkat.Plugins.SystemLandscape.Map;

namespace Meerkat.Plugins.SystemLandscape.City;

internal enum FaceRole
{
    Body,

    /// <summary>The lamp on a part: it has the colour of how the part is doing.</summary>
    Lamp,
}

/// <summary>A flat polygon of a solid. <see cref="Normal"/> points out of the solid.</summary>
internal sealed class Face
{
    public Face(Vec3[] points, Vec3 normal, Rgb color)
    {
        Points = points;
        Normal = normal;
        Color = color;
    }

    public Vec3[] Points { get; }

    public Vec3 Normal { get; }

    public Rgb Color { get; set; }

    /// <summary>A wall with windows; points 0 to 3 are bottom left, bottom right, top right, top left as seen from outside.</summary>
    public bool Windows { get; init; }

    /// <summary>Lit by itself: strips of light, glass, the crystal. It does not get darker in the shade.</summary>
    public bool Glow { get; init; }

    public FaceRole Role { get; init; }
}

/// <summary>Builds solids out of faces, always with the normals pointing outwards.</summary>
internal sealed class MeshBuilder
{
    public List<Face> Faces { get; } = [];

    public void Box(double cx, double y0, double cz, double w, double h, double d, Rgb color, bool windows = false, bool glow = false)
    {
        var center = new Vec3(cx, y0 + (h / 2), cz);
        Vec3 P(double sx, double sy, double sz) => new(cx + (sx * w / 2), y0 + (sy * h), cz + (sz * d / 2));
        Quad(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), center, color, windows, glow);     // front (south)
        Quad(P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), center, color, windows, glow); // back
        Quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), center, color, windows, glow);     // east
        Quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), center, color, windows, glow); // west
        Quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), center, Roof(color, glow), false, glow);
    }

    /// <summary>A prism with this many sides, or a cone or a frustum when the top is narrower.</summary>
    public void Prism(double cx, double y0, double cz, double bottom, double top, double h, int sides, Rgb color, bool glow = false, double turn = 0)
    {
        var center = new Vec3(cx, y0 + (h / 2), cz);
        for (var i = 0; i < sides; i++)
        {
            var a0 = turn + (2 * Math.PI * i / sides);
            var a1 = turn + (2 * Math.PI * (i + 1) / sides);
            var b0 = new Vec3(cx + (Math.Cos(a0) * bottom), y0, cz + (Math.Sin(a0) * bottom));
            var b1 = new Vec3(cx + (Math.Cos(a1) * bottom), y0, cz + (Math.Sin(a1) * bottom));
            var t0 = new Vec3(cx + (Math.Cos(a0) * top), y0 + h, cz + (Math.Sin(a0) * top));
            var t1 = new Vec3(cx + (Math.Cos(a1) * top), y0 + h, cz + (Math.Sin(a1) * top));
            if (top < 0.01)
            {
                Poly([b0, b1, t0], center, color, glow);
            }
            else
            {
                Quad(b0, b1, t1, t0, center, color, false, glow);
            }
        }

        if (top >= 0.01)
        {
            Poly(Enumerable.Range(0, sides).Select(i => new Vec3(cx + (Math.Cos(turn + (2 * Math.PI * i / sides)) * top), y0 + h, cz + (Math.Sin(turn + (2 * Math.PI * i / sides)) * top))).ToArray(), center, Roof(color, glow), glow);
        }
    }

    /// <summary>A roof with a ridge along z: the gable faces south.</summary>
    public void Gable(double cx, double y0, double cz, double w, double d, double h, Rgb color)
    {
        var center = new Vec3(cx, y0 + (h / 3), cz);
        var l = new Vec3(cx - (w / 2), y0, cz + (d / 2));
        var r = new Vec3(cx + (w / 2), y0, cz + (d / 2));
        var l2 = new Vec3(cx - (w / 2), y0, cz - (d / 2));
        var r2 = new Vec3(cx + (w / 2), y0, cz - (d / 2));
        var top = new Vec3(cx, y0 + h, cz + (d / 2));
        var top2 = new Vec3(cx, y0 + h, cz - (d / 2));
        Poly([l, r, top], center, color, false);
        Poly([r2, l2, top2], center, color, false);
        Quad(r, r2, top2, top, center, color, false, false);
        Quad(l2, l, top, top2, center, color, false, false);
    }

    public void Sphere(double cx, double cy, double cz, double radius, Rgb color, bool glow = false, int rings = 4, int sectors = 9)
    {
        var center = new Vec3(cx, cy, cz);
        Vec3 P(int ring, int sector)
        {
            var lat = (Math.PI * ring / rings) - (Math.PI / 2);
            var lon = 2 * Math.PI * sector / sectors;
            return new Vec3(cx + (radius * Math.Cos(lat) * Math.Cos(lon)), cy + (radius * Math.Sin(lat)), cz + (radius * Math.Cos(lat) * Math.Sin(lon)));
        }

        for (var ring = 0; ring < rings; ring++)
        {
            for (var sector = 0; sector < sectors; sector++)
            {
                if (ring == 0)
                {
                    Poly([P(0, sector), P(1, sector + 1), P(1, sector)], center, color, glow);
                }
                else if (ring == rings - 1)
                {
                    Poly([P(ring, sector), P(ring, sector + 1), P(rings, sector)], center, color, glow);
                }
                else
                {
                    Quad(P(ring, sector), P(ring, sector + 1), P(ring + 1, sector + 1), P(ring + 1, sector), center, color, false, glow);
                }
            }
        }
    }

    public void Octahedron(double cx, double cy, double cz, double radius, Rgb color, bool glow = true)
    {
        var center = new Vec3(cx, cy, cz);
        var top = new Vec3(cx, cy + radius, cz);
        var bottom = new Vec3(cx, cy - radius, cz);
        Vec3[] ring = [new(cx + radius, cy, cz), new(cx, cy, cz + radius), new(cx - radius, cy, cz), new(cx, cy, cz - radius)];
        for (var i = 0; i < 4; i++)
        {
            Poly([top, ring[(i + 1) % 4], ring[i]], center, color, glow);
            Poly([bottom, ring[i], ring[(i + 1) % 4]], center, color, glow);
        }
    }

    private static Rgb Roof(Rgb color, bool glow) => glow ? color : new Rgb((byte)(color.R * 0.55), (byte)(color.G * 0.55), (byte)(color.B * 0.55));

    public void Quad(Vec3 p0, Vec3 p1, Vec3 p2, Vec3 p3, Vec3 solid, Rgb color, bool windows, bool glow, FaceRole role = FaceRole.Body)
    {
        var normal = Vec3.Cross(p1 - p0, p3 - p0).Normalized();
        var middle = (p0 + p1 + p2 + p3) * 0.25;
        if (Vec3.Dot(normal, middle - solid) < 0)
        {
            Faces.Add(new Face([p1, p0, p3, p2], normal * -1, color) { Windows = windows, Glow = glow, Role = role });
        }
        else
        {
            Faces.Add(new Face([p0, p1, p2, p3], normal, color) { Windows = windows, Glow = glow, Role = role });
        }
    }

    public void Poly(Vec3[] points, Vec3 solid, Rgb color, bool glow, FaceRole role = FaceRole.Body)
    {
        // Newell's normal, whatever the winding.
        double nx = 0, ny = 0, nz = 0;
        for (var i = 0; i < points.Length; i++)
        {
            var a = points[i];
            var b = points[(i + 1) % points.Length];
            nx += (a.Y - b.Y) * (a.Z + b.Z);
            ny += (a.Z - b.Z) * (a.X + b.X);
            nz += (a.X - b.X) * (a.Y + b.Y);
        }

        var normal = new Vec3(nx, ny, nz).Normalized();
        var middle = points.Aggregate(new Vec3(0, 0, 0), (sum, p) => sum + p) * (1.0 / points.Length);
        if (Vec3.Dot(normal, middle - solid) < 0)
        {
            Faces.Add(new Face(points.Reverse().ToArray(), normal * -1, color) { Glow = glow, Role = role });
        }
        else
        {
            Faces.Add(new Face(points, normal, color) { Glow = glow, Role = role });
        }
    }
}
