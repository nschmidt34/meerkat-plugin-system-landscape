using System.Runtime.InteropServices;
using Avalonia;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>
/// Puts the mouse pointer back to the middle of the picture, so that the free flight can turn without end like in a game.
/// Avalonia has no pointer lock; where the system allows it, the pointer is set by hand. Where it does not (a Wayland session
/// without X, a sandbox), <see cref="To"/> says no and the view falls back to turning by the distance the pointer moved.
/// </summary>
internal static class PointerWarp
{
    private static IntPtr _display;
    private static bool _broken;

    public static bool To(PixelPoint screen)
    {
        if (_broken)
        {
            return false;
        }

        try
        {
            if (OperatingSystem.IsWindows())
            {
                return Windows.SetCursorPos(screen.X, screen.Y);
            }

            if (OperatingSystem.IsLinux())
            {
                if (_display == IntPtr.Zero)
                {
                    _display = X11.XOpenDisplay(IntPtr.Zero);
                    if (_display == IntPtr.Zero)
                    {
                        _broken = true;
                        return false;
                    }
                }

                X11.XWarpPointer(_display, IntPtr.Zero, X11.XDefaultRootWindow(_display), 0, 0, 0, 0, screen.X, screen.Y);
                X11.XFlush(_display);
                return true;
            }
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException or BadImageFormatException)
        {
            _broken = true;
        }

        return false;
    }

    private static class Windows
    {
        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool SetCursorPos(int x, int y);
    }

    private static class X11
    {
        [DllImport("libX11.so.6")]
        public static extern IntPtr XOpenDisplay(IntPtr name);

        [DllImport("libX11.so.6")]
        public static extern IntPtr XDefaultRootWindow(IntPtr display);

        [DllImport("libX11.so.6")]
        public static extern int XWarpPointer(IntPtr display, IntPtr sourceWindow, IntPtr destinationWindow, int sourceX, int sourceY, uint sourceWidth, uint sourceHeight, int destinationX, int destinationY);

        [DllImport("libX11.so.6")]
        public static extern int XFlush(IntPtr display);
    }
}
