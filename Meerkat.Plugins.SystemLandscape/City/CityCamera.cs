namespace Meerkat.Plugins.SystemLandscape.City;

public enum CameraMode
{
    /// <summary>Seen from above like a strategy game: the camera circles a point on the ground.</summary>
    Map,

    /// <summary>Free flight like the spectator of a shooter: the camera is where it is and looks where it looks.</summary>
    Fly,
}

/// <summary>What the user asks of the camera right now.</summary>
internal readonly record struct CameraInput(double Forward, double Right, double Up, double Turn, bool Fast);

/// <summary>
/// The camera of the city, without any drawing types. In map mode it circles a target (<see cref="Target"/>, yaw, pitch above
/// the ground, distance) and follows its goal smoothly; in fly mode it has a place and a direction of its own.
/// </summary>
internal sealed class CityCamera
{
    public const double MinDistance = 14;
    public const double MaxDistance = 520;

    private Vec3 _goalTarget = new(200, 0, 100);
    private double _goalYaw;
    private double _goalPitch = 1.0;
    private double _goalDistance = 230;
    private Flight? _flight;

    public CameraMode Mode { get; private set; } = CameraMode.Map;

    public Vec3 Target { get; private set; } = new(200, 0, 100);

    public double Yaw { get; private set; }

    /// <summary>In map mode the height of the camera above the ground as an angle (positive: from above).</summary>
    public double Pitch { get; private set; } = 1.0;

    public double Distance { get; private set; } = 230;

    // The pose of the camera in flight (and, derived, in map mode).
    public Vec3 FlyPosition { get; private set; } = new(200, 60, 200);

    public double FlyYaw { get; private set; }

    public double FlyPitch { get; private set; } = -0.4;

    /// <summary>Wheel in fly mode changes this factor, as in a spectator mode.</summary>
    public double SpeedFactor { get; private set; } = 1;

    public double Fov { get; set; } = 62;

    public double Speed { get; set; } = 1;

    public Vec3 Position => Mode == CameraMode.Map
        ? Target + new Vec3(Math.Sin(Yaw) * Math.Cos(Pitch) * Distance, Math.Sin(Pitch) * Distance, Math.Cos(Yaw) * Math.Cos(Pitch) * Distance)
        : FlyPosition;

    public double LookYaw => Mode == CameraMode.Map ? Yaw : FlyYaw;

    public double LookPitch => Mode == CameraMode.Map ? -Pitch : FlyPitch;

    public Vec3 Forward => new(-Math.Sin(LookYaw) * Math.Cos(LookPitch), Math.Sin(LookPitch), -Math.Cos(LookYaw) * Math.Cos(LookPitch));

    public Vec3 Right => new(Math.Cos(LookYaw), 0, -Math.Sin(LookYaw));

    public Vec3 Up => Vec3.Cross(Right, Forward);

    /// <summary>A world point in the eyes of the camera: x right, y up, z ahead.</summary>
    public Vec3 ToView(Vec3 world, Vec3 position, Vec3 right, Vec3 up, Vec3 forward)
    {
        var d = world - position;
        return new Vec3(Vec3.Dot(d, right), Vec3.Dot(d, up), Vec3.Dot(d, forward));
    }

    public void SetMode(CameraMode mode)
    {
        if (mode == Mode)
        {
            return;
        }

        _flight = null;
        if (mode == CameraMode.Fly)
        {
            FlyPosition = Position;
            FlyYaw = Yaw;
            FlyPitch = -Pitch;
        }
        else
        {
            // Look where the camera looks, down to the ground.
            var forward = Forward;
            var target = forward.Y < -0.05 ? FlyPosition + (forward * ((0.5 - FlyPosition.Y) / forward.Y)) : FlyPosition + (forward * 80);
            target = new Vec3(target.X, 0, target.Z);
            var distance = Math.Clamp((FlyPosition - target).Length, 40, 360);
            Target = _goalTarget = target;
            Yaw = _goalYaw = FlyYaw;
            Pitch = _goalPitch = Math.Clamp(Math.Asin(Math.Clamp(FlyPosition.Y / distance, 0, 1)), 0.35, 1.4);
            Distance = _goalDistance = distance;
        }

        Mode = mode;
    }

    /// <summary>Shows the whole city from above, whatever the camera did.</summary>
    public void Overview(Vec3 center, double width, double depth, double aspect)
    {
        var th = 2 * Math.Tan(Fov * Math.PI / 360);
        if (Mode == CameraMode.Fly)
        {
            _flight = new Flight(FlyPosition, FlyYaw, FlyPitch, center + new Vec3(0, 150, 110), 0, -0.9, 0);
            return;
        }

        _goalTarget = new Vec3(center.X, 0, center.Z);
        _goalYaw = 0;
        _goalPitch = 1.05;
        _goalDistance = Math.Clamp(Math.Max(width * 1.06 / (th * Math.Max(aspect, 0.3)), (depth * 1.12 * Math.Sin(1.05) / th * 1.1) + 14) * 1.12, 60, MaxDistance);
    }

    /// <summary>The first picture: the camera starts high and to the side and glides to the overview.</summary>
    public void Swoop()
    {
        if (Mode != CameraMode.Map)
        {
            return;
        }

        Distance = Math.Min(MaxDistance, _goalDistance * 1.8);
        Yaw = _goalYaw - 0.9;
        Pitch = 0.45;
    }

    /// <summary>Jumps to the overview without any flight (the first picture).</summary>
    public void SnapOverview(Vec3 center, double width, double depth, double aspect)
    {
        var mode = Mode;
        Mode = CameraMode.Map;
        Overview(center, width, depth, aspect);
        Target = _goalTarget;
        Yaw = _goalYaw;
        Pitch = _goalPitch;
        Distance = _goalDistance;
        Mode = mode;
    }

    /// <summary>Flies (or, from above, glides) to something of this size at this place.</summary>
    public void FocusOn(Vec3 point, double size, double height)
    {
        if (Mode == CameraMode.Map)
        {
            _goalTarget = new Vec3(point.X, height * 0.3, point.Z);
            _goalDistance = Math.Clamp((size * 2.6) + 26, 30, 200);
        }
        else
        {
            _flight = new Flight(FlyPosition, FlyYaw, FlyPitch, new Vec3(point.X, Math.Max(14, height + 12), point.Z + (size * 1.5) + 26), 0, -0.36, 0);
        }
    }

    public void Place(Vec3 position, double yaw, double pitch)
    {
        _flight = null;
        FlyPosition = position;
        FlyYaw = yaw;
        FlyPitch = Math.Clamp(pitch, -1.55, 1.55);
    }

    /// <summary>The mouse looks around (fly) or turns and tilts the map (map). Positive dx turns to the right.</summary>
    public void Look(double dx, double dy, double sensitivity, bool invertY)
    {
        var s = 0.0022 * sensitivity * (Mode == CameraMode.Map ? 2.2 : 1);
        var y = invertY ? -dy : dy;
        if (Mode == CameraMode.Fly)
        {
            _flight = null;
            FlyYaw -= dx * s;
            FlyPitch = Math.Clamp(FlyPitch - (y * s), -1.55, 1.55);
        }
        else
        {
            _goalYaw = Yaw -= dx * s;
            _goalPitch = Pitch = Math.Clamp(Pitch + (y * s), 0.22, 1.5);
        }
    }

    /// <summary>Drags the ground along with the mouse (map mode); the offsets are in pixels of a picture of this height.</summary>
    public void Pan(double dx, double dy, double pictureHeight)
    {
        if (Mode != CameraMode.Map)
        {
            return;
        }

        _flight = null;
        var perPixel = 2 * Distance * Math.Tan(Fov * Math.PI / 360) / Math.Max(pictureHeight, 1);
        var px = -dx * perPixel;
        var pz = -dy * perPixel / Math.Max(0.3, Math.Sin(Pitch));
        var c = Math.Cos(Yaw);
        var s = Math.Sin(Yaw);
        _goalTarget = Target = new Vec3(Target.X + (px * c) + (pz * s), Target.Y, Target.Z + (-px * s) + (pz * c));
    }

    /// <summary>The wheel, in notches (positive: away from the user): zoom in on the map, faster in flight.</summary>
    public void Wheel(double notches)
    {
        if (Mode == CameraMode.Fly)
        {
            SpeedFactor = Math.Clamp(SpeedFactor * Math.Exp(notches * 0.22), 0.08, 12);
        }
        else
        {
            _goalDistance = Math.Clamp(_goalDistance * Math.Exp(-notches * 0.16), MinDistance, MaxDistance);
        }
    }

    public void MoveTargetTo(Vec3 point)
    {
        _flight = null;
        if (Mode == CameraMode.Map)
        {
            _goalTarget = new Vec3(point.X, _goalTarget.Y, point.Z);
        }
        else
        {
            FlyPosition = new Vec3(point.X, FlyPosition.Y, point.Z + 40);
        }
    }

    /// <param name="spin">How fast the map view turns by itself, in radians per second (zero: not at all).</param>
    public void Step(double dt, CameraInput input, (double MinX, double MinZ, double MaxX, double MaxZ) bounds, double spin = 0)
    {
        if (_flight is { } flight)
        {
            var t = flight.T + (dt / 0.9);
            var k = t >= 1 ? 1 : 1 - Math.Pow(1 - t, 3);
            FlyPosition = flight.From + ((flight.To - flight.From) * k);
            FlyYaw = flight.FromYaw + ((flight.ToYaw - flight.FromYaw) * k);
            FlyPitch = flight.FromPitch + ((flight.ToPitch - flight.FromPitch) * k);
            _flight = t >= 1 ? null : flight with { T = t };
        }

        if (Mode == CameraMode.Map)
        {
            var speed = Math.Max(20, _goalDistance * 0.95) * (input.Fast ? 2.4 : 1) * Speed;
            if (input.Forward != 0 || input.Right != 0)
            {
                var len = Math.Sqrt((input.Forward * input.Forward) + (input.Right * input.Right));
                var c = Math.Cos(_goalYaw);
                var s = Math.Sin(_goalYaw);
                var fx = input.Right / len;
                var fz = -input.Forward / len;
                _goalTarget += new Vec3(((fx * c) + (fz * s)) * speed * dt, 0, ((-fx * s) + (fz * c)) * speed * dt);
                _flight = null;
            }

            _goalYaw += (input.Turn * dt * 1.4) + (spin * dt);
            _goalTarget = new Vec3(Math.Clamp(_goalTarget.X, bounds.MinX - 40, bounds.MaxX + 40), _goalTarget.Y, Math.Clamp(_goalTarget.Z, bounds.MinZ - 40, bounds.MaxZ + 40));
            var follow = 1 - Math.Exp(-dt * 11);
            Target += (_goalTarget - Target) * follow;
            Yaw += (_goalYaw - Yaw) * follow;
            Pitch += (_goalPitch - Pitch) * follow;
            Distance += (_goalDistance - Distance) * follow;
        }
        else if (_flight is null)
        {
            var speed = 26 * Speed * SpeedFactor * (input.Fast ? 3 : 1);
            var move = (Forward * input.Forward) + (Right * input.Right) + new Vec3(0, input.Up, 0);
            if (move.Length > 1e-6)
            {
                FlyPosition += move.Normalized() * (speed * dt);
            }

            FlyPosition = new Vec3(
                Math.Clamp(FlyPosition.X, bounds.MinX - 200, bounds.MaxX + 200),
                Math.Clamp(FlyPosition.Y, 1.2, 420),
                Math.Clamp(FlyPosition.Z, bounds.MinZ - 200, bounds.MaxZ + 200));
        }
    }

    private readonly record struct Flight(Vec3 From, double FromYaw, double FromPitch, Vec3 To, double ToYaw, double ToPitch, double T);
}
