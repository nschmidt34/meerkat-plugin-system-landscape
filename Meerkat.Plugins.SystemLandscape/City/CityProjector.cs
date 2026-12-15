using Meerkat.Plugins.SystemLandscape.Map;

namespace Meerkat.Plugins.SystemLandscape.City;

/// <summary>A polygon on the screen, ready to be drawn; <see cref="Owner"/> is what a click on it hits.</summary>
internal sealed class Drawn
{
    public required (double X, double Y)[] Points { get; init; }

    public required double Depth { get; init; }

    public required Rgb Fill { get; init; }

    public CityObject? Owner { get; init; }

    public bool Windows { get; init; }

    public bool Glow { get; init; }

    public FaceRole Role { get; init; }

    public Face? Source { get; init; }

    /// <summary>Not pickable: ground, roads, shadows.</summary>
    public bool Flat { get; init; }
}

/// <summary>Projects the faces of the city to the screen: perspective, near clipping, back faces away, far to near.</summary>
internal sealed class CityProjector
{
    private const double Near = 0.8;

    private Vec3 _pos;
    private Vec3 _right;
    private Vec3 _up;
    private Vec3 _forward;
    private double _focal;
    private double _cx;
    private double _cy;

    /// <summary>Pixels of the picture for something of the size one at the distance one.</summary>
    public double Focal => _focal;

    public double Width { get; private set; }

    public double Height { get; private set; }

    public Vec3 Position => _pos;

    public void Set(CityCamera camera, double width, double height)
    {
        Width = width;
        Height = height;
        _pos = camera.Position;
        _forward = camera.Forward;
        _right = camera.Right;
        _up = Vec3.Cross(_right, _forward);
        _focal = height / 2 / Math.Tan(camera.Fov * Math.PI / 360);
        _cx = width / 2;
        _cy = height / 2;
    }

    /// <summary>The place of a world point on the screen, or null when it is behind the camera.</summary>
    public (double X, double Y, double Depth)? Project(Vec3 world)
    {
        var d = world - _pos;
        var z = Vec3.Dot(d, _forward);
        if (z < Near)
        {
            return null;
        }

        return (_cx + (Vec3.Dot(d, _right) * _focal / z), _cy - (Vec3.Dot(d, _up) * _focal / z), z);
    }

    /// <summary>The ray through a point of the screen.</summary>
    public (Vec3 Origin, Vec3 Direction) Ray(double x, double y) =>
        (_pos, ((_forward * _focal) + (_right * (x - _cx)) + (_up * (_cy - y))).Normalized());

    /// <summary>The point of the ground (the plane y = height) under a point of the screen.</summary>
    public Vec3? GroundAt(double x, double y, double height)
    {
        var (origin, direction) = Ray(x, y);
        if (direction.Y > -1e-6)
        {
            return null;
        }

        var t = (height - origin.Y) / direction.Y;
        return t > 0 && t < 5000 ? origin + (direction * t) : null;
    }

    /// <summary>A face on the screen; null if it turns its back to the camera or lies behind it.</summary>
    public Drawn? Face(Face face, CityObject? owner, Vec3 offset, double yaw, Vec3 pivot, bool flat = false)
    {
        var points = face.Points;
        var normal = face.Normal;
        Span<Vec3> world = stackalloc Vec3[points.Length];
        for (var i = 0; i < points.Length; i++)
        {
            world[i] = yaw == 0 ? points[i] + offset : Turn(points[i], pivot, yaw) + offset;
        }

        if (yaw != 0)
        {
            normal = Turn(normal, new Vec3(0, 0, 0), yaw);
        }

        var middle = new Vec3(0, 0, 0);
        for (var i = 0; i < world.Length; i++)
        {
            middle += world[i];
        }

        middle *= 1.0 / world.Length;
        if (!flat && Vec3.Dot(normal, _pos - middle) <= 0)
        {
            return null;
        }

        var view = new List<Vec3>(world.Length + 2);
        for (var i = 0; i < world.Length; i++)
        {
            var d = world[i] - _pos;
            view.Add(new Vec3(Vec3.Dot(d, _right), Vec3.Dot(d, _up), Vec3.Dot(d, _forward)));
        }

        var clipped = ClipNear(view);
        if (clipped.Count < 3)
        {
            return null;
        }

        var screen = new (double X, double Y)[clipped.Count];
        for (var i = 0; i < clipped.Count; i++)
        {
            screen[i] = (_cx + (clipped[i].X * _focal / clipped[i].Z), _cy - (clipped[i].Y * _focal / clipped[i].Z));
        }

        // Far outside the picture: not worth the drawing.
        if (screen.All(p => p.X < -60) || screen.All(p => p.X > Width + 60) || screen.All(p => p.Y < -60) || screen.All(p => p.Y > Height + 60))
        {
            return null;
        }

        var depth = Math.Sqrt(Vec3.Dot(middle - _pos, middle - _pos));
        return new Drawn { Points = screen, Depth = depth, Fill = face.Color, Owner = owner, Windows = face.Windows, Glow = face.Glow, Role = face.Role, Source = face, Flat = flat };
    }

    /// <summary>How lit a face is: the sun from the upper left front, plus a little from everywhere.</summary>
    public static double Light(Vec3 normal, bool night)
    {
        var sun = new Vec3(-0.45, 0.8, 0.4).Normalized();
        var amount = Math.Max(0, Vec3.Dot(normal, sun));
        return (night ? 0.5 : 0.55) + (amount * (night ? 0.55 : 0.6));
    }

    public static Vec3 Turn(Vec3 p, Vec3 pivot, double angle)
    {
        var c = Math.Cos(angle);
        var s = Math.Sin(angle);
        var d = p - pivot;
        return pivot + new Vec3((d.X * c) + (d.Z * s), d.Y, (-d.X * s) + (d.Z * c));
    }

    private static List<Vec3> ClipNear(List<Vec3> poly)
    {
        var result = new List<Vec3>(poly.Count + 2);
        for (var i = 0; i < poly.Count; i++)
        {
            var a = poly[i];
            var b = poly[(i + 1) % poly.Count];
            var ain = a.Z >= Near;
            var bin = b.Z >= Near;
            if (ain)
            {
                result.Add(a);
            }

            if (ain != bin)
            {
                var t = (Near - a.Z) / (b.Z - a.Z);
                result.Add(new Vec3(a.X + ((b.X - a.X) * t), a.Y + ((b.Y - a.Y) * t), Near));
            }
        }

        return result;
    }

    /// <summary>Whether a point lies inside a polygon of the screen.</summary>
    public static bool Contains((double X, double Y)[] polygon, double x, double y)
    {
        var inside = false;
        for (int i = 0, j = polygon.Length - 1; i < polygon.Length; j = i++)
        {
            if (((polygon[i].Y > y) != (polygon[j].Y > y))
                && (x < ((polygon[j].X - polygon[i].X) * (y - polygon[i].Y) / (polygon[j].Y - polygon[i].Y)) + polygon[i].X))
            {
                inside = !inside;
            }
        }

        return inside;
    }
}
