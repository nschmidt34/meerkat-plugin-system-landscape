using System.Runtime.InteropServices;
using Meerkat.Plugins.SystemLandscape.Web;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>The window of the browser in the tab on Windows, with windows of our own that carry the names of the browser's.</summary>
public sealed class Win32WebWindowsTests
{
    [WindowsFact]
    public void Surface_SeenElsewhereThanTheCornerOfItsWindow_IsPutBack()
    {
        using var desk = new Desk();
        var windows = new Win32WebWindows();
        var holder = windows.Holder();
        var window = desk.Browser();
        var surface = desk.Surface(window);
        windows.BeginAdopt(window);
        Assert.Equal(AdoptStep.Done, windows.Adopt(window, holder, late: false));
        Assert.True(windows.Keep(window, holder));
        Assert.Equal(Desk.Inside(window), Desk.Corner(surface));

        // As far off as it was seen: the picture stood that much higher and further left than the page.
        Desk.Move(surface, -53, -128);
        Assert.NotEqual(Desk.Inside(window), Desk.Corner(surface));

        Assert.True(windows.Keep(window, holder));
        Assert.Equal(Desk.Inside(window), Desk.Corner(surface));
    }

    [WindowsFact]
    public void Keys_TheBrowserIsToldItIsActive_OnceEachTimeItGetsTheKeyboard()
    {
        using var desk = new Desk();
        var windows = new Win32WebWindows();
        var holder = windows.Holder();
        var panel = desk.Panel(holder);
        var window = desk.Browser();
        windows.BeginAdopt(window);
        Assert.Equal(AdoptStep.Done, windows.Adopt(window, holder, late: false));

        // Without a desktop to type on, as on some build machines, there is nothing to give.
        if (!desk.PointAt(panel))
        {
            return;
        }

        ToldOnce(desk, windows, window, holder);
        Assert.Equal(window, Desk.Focus);
        Assert.Equal(panel, Desk.Foreground);
        Assert.True(desk.IsChildStill(window));

        // The keyboard went to Meerkat, as after a click on its tabs.
        Desk.Focus = panel;
        ToldOnce(desk, windows, window, holder);

        // The panel was closed and opened.
        windows.SetRunning(window, false);
        windows.SetRunning(window, true);
        ToldOnce(desk, windows, window, holder);

        // The browser has just started and is still the window in front.
        windows.SetRunning(window, false);
        windows.SetRunning(window, true);
        desk.BringBrowserForward(window);
        Assert.Equal(window, Desk.Foreground);
        ToldOnce(desk, windows, window, holder);
        Assert.Equal(panel, Desk.Foreground);
    }

    // Told that it is no longer active and that it is again, and left alone after that. Windows adds what it has to
    // say about the foreground on its own.
    private static void ToldOnce(Desk desk, Win32WebWindows windows, nint window, nint holder)
    {
        desk.Told.Clear();
        windows.Keep(window, holder);
        Assert.Equal([false, true], desk.Told.Take(2));
        var told = desk.Told.Count;
        windows.Keep(window, holder);
        windows.Keep(window, holder);
        Assert.Equal(told, desk.Told.Count);
    }

    private sealed class Desk : IDisposable
    {
        private const uint WsPopup = 0x80000000;
        private const uint WsChild = 0x40000000;
        private const uint WsVisible = 0x10000000;
        private const uint WmActivate = 0x0006;

        private static readonly WindowProc Procedure = Handle;

        [ThreadStatic]
        private static List<bool>? _heard;

        private readonly List<nint> _made = [];
        private readonly Point _pointer;

        public Desk()
        {
            _heard = Told;
            _ = GetCursorPos(out _pointer);
            foreach (var name in new[] { "Chrome_WidgetWin_1", "Intermediate D3D Window", "Meerkat.Test.Panel" })
            {
                var description = new ClassDescription { Size = Marshal.SizeOf<ClassDescription>(), Procedure = Marshal.GetFunctionPointerForDelegate(Procedure), Name = name };
                _ = RegisterClassExW(ref description);
            }
        }

        /// <summary>What the window of the browser took note of: active or not.</summary>
        public List<bool> Told { get; } = [];

        public static nint Foreground => GetForegroundWindow();

        public static nint Focus
        {
            get => GetFocus();
            set => _ = SetFocus(value);
        }

        public nint Browser() => Make("Chrome_WidgetWin_1", WsPopup | WsVisible, 40, 40, 640, 480, 0);

        public nint Surface(nint window) => Make("Intermediate D3D Window", WsChild | WsVisible, 0, 0, 640, 480, window);

        public nint Panel(nint holder)
        {
            var panel = Make("Meerkat.Test.Panel", WsPopup | WsVisible, 100, 100, 640, 480, 0);
            _ = SetParent(holder, panel);
            _ = ShowWindow(holder, 5);
            return panel;
        }

        public bool IsChildStill(nint window) => (GetWindowLongPtrW(window, -16) & unchecked((nint)WsChild)) != 0;

        // Only a window that is not a child can be put in front, so it is none for that moment.
        public void BringBrowserForward(nint window)
        {
            var style = GetWindowLongPtrW(window, -16);
            _ = SetWindowLongPtrW(window, -16, style & ~unchecked((nint)WsChild));
            _ = SetForegroundWindow(window);
            _ = SetWindowLongPtrW(window, -16, style);
        }

        public bool PointAt(nint panel)
        {
            _ = SetForegroundWindow(panel);
            return SetCursorPos(400, 300) && GetForegroundWindow() == panel;
        }

        public static (int X, int Y) Inside(nint window)
        {
            var corner = default(Point);
            Assert.True(ClientToScreen(window, ref corner));
            return (corner.X, corner.Y);
        }

        public static (int X, int Y) Corner(nint window)
        {
            Assert.True(GetWindowRect(window, out var rect));
            return (rect.Left, rect.Top);
        }

        // Size and order stay as they are.
        public static void Move(nint window, int x, int y) => Assert.True(SetWindowPos(window, 0, x, y, 0, 0, 0x0001 | 0x0004 | 0x0010));

        public void Dispose()
        {
            _heard = null;
            foreach (var window in _made)
            {
                _ = DestroyWindow(window);
            }

            _ = SetCursorPos(_pointer.X, _pointer.Y);
        }

        private nint Make(string kind, uint style, int x, int y, int width, int height, nint parent)
        {
            var window = CreateWindowExW(0, kind, string.Empty, style, x, y, width, height, parent, 0, 0, 0);
            Assert.NotEqual(0, window);
            _made.Add(window);
            return window;
        }

        private static nint Handle(nint window, uint message, nint wParam, nint lParam)
        {
            // As Chromium does (HWNDMessageHandler, IsTopLevelWindow): a window inside another one takes no note of
            // being told that it is active.
            if (message == WmActivate && (GetWindowLongPtrW(window, -16) & unchecked((nint)WsChild)) == 0)
            {
                var active = (wParam & 0xFFFF) != 0;
                _heard?.Add(active);

                // Told that it is active, the browser takes the foreground.
                if (active)
                {
                    _ = SetForegroundWindow(window);
                }

                return 0;
            }

            return DefWindowProcW(window, message, wParam, lParam);
        }

        private delegate nint WindowProc(nint window, uint message, nint wParam, nint lParam);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct ClassDescription
        {
            public int Size;
            public uint Style;
            public nint Procedure;
            public int ClassExtra;
            public int WindowExtra;
            public nint Instance;
            public nint Icon;
            public nint Cursor;
            public nint Background;
            public string? MenuName;
            public string Name;
            public nint SmallIcon;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Point
        {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Rect
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern ushort RegisterClassExW(ref ClassDescription description);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern nint CreateWindowExW(uint exStyle, string className, string windowName, uint style, int x, int y, int width, int height, nint parent, nint menu, nint instance, nint param);

        [DllImport("user32.dll")]
        private static extern nint DefWindowProcW(nint window, uint message, nint wParam, nint lParam);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool DestroyWindow(nint window);

        [DllImport("user32.dll")]
        private static extern nint GetWindowLongPtrW(nint window, int index);

        [DllImport("user32.dll")]
        private static extern nint SetWindowLongPtrW(nint window, int index, nint value);

        [DllImport("user32.dll")]
        private static extern nint SetParent(nint child, nint parent);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool ShowWindow(nint window, int command);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetForegroundWindow(nint window);

        [DllImport("user32.dll")]
        private static extern nint GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern nint GetFocus();

        [DllImport("user32.dll")]
        private static extern nint SetFocus(nint window);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetCursorPos(int x, int y);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetCursorPos(out Point point);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool ClientToScreen(nint window, ref Point point);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetWindowRect(nint window, out Rect rect);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetWindowPos(nint window, nint after, int x, int y, int width, int height, uint flags);
    }
}
