using System.Runtime.InteropServices;

namespace Meerkat.Plugins.SystemLandscape.Cinema;

/// <summary>
/// The windows of Windows, as far as laying the window of Moonlight over the page needs them. A window is named by
/// its handle, which has no more than 32 bits that count. Positions and sizes are those of the client area, which
/// is what there is of a window once it is inside another one. The window of another program is taken in as a child
/// without title bar and borders, and gets them back when it leaves.
/// </summary>
/// <remarks>
/// Windows has no save set: should Meerkat be ended by force with a picture held, the window of Moonlight goes
/// down with the window it is in.
/// </remarks>
internal sealed class Win32WindowServer : IWindowServer
{
    private const string User32 = "user32.dll";

    private const int GwlStyle = -16;
    private const long WsChild = 0x40000000;
    private const long WsPopup = 0x80000000;
    private const long WsVisible = 0x10000000;
    private const long WsCaption = 0x00C00000;
    private const long WsThickFrame = 0x00040000;
    private const long WsSysMenu = 0x00080000;
    private const long WsMinimizeBox = 0x00020000;
    private const long WsMaximizeBox = 0x00010000;
    private const long WsClipSiblings = 0x04000000;
    private const long WsClipChildren = 0x02000000;
    private const uint SsBlackRect = 0x00000004;
    private const long Frame = WsPopup | WsCaption | WsThickFrame | WsSysMenu | WsMinimizeBox | WsMaximizeBox;
    private const int SwHide = 0;
    private const int SwShowNoActivate = 4;
    private const int SwRestore = 9;
    private const uint WsExToolWindow = 0x00000080;
    private const uint WsExNoActivate = 0x08000000;
    private const int SmXVirtualScreen = 76;
    private const int SmYVirtualScreen = 77;
    private const uint SwpNoSize = 0x0001;
    private const uint SwpNoMove = 0x0002;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpFrameChanged = 0x0020;
    private const uint SwpAsync = 0x4000;
    private const uint GaParent = 1;
    private const uint GwHwndNext = 2;
    private const uint GwChild = 5;
    private const uint WmClose = 0x0010;

    // The style each window of another program had before it was taken in.
    private readonly Dictionary<uint, long> _styles = [];
    private readonly HashSet<uint> _holders = [];
    private nint _home;
    private nint _aside;

    private Win32WindowServer() => Root = Id(GetDesktopWindow());

    public uint Root { get; }

    /// <summary>The windows of this desktop; null where Meerkat does not run on Windows.</summary>
    public static Win32WindowServer? TryConnect() => OperatingSystem.IsWindows() ? new Win32WindowServer() : null;

    public IReadOnlyList<uint> Clients()
    {
        var found = new List<uint>();
        EnumWindows(
            (window, _) =>
            {
                if (IsWindowVisible(window))
                {
                    found.Add(Id(window));
                }

                return true;
            },
            0);
        return found;
    }

    public WindowInfo? Describe(uint window)
    {
        var handle = Handle(window);
        if (!IsWindow(handle) || GetWindowThreadProcessId(handle, out var process) == 0)
        {
            return null;
        }

        // For a window of another program this reads the caption the system keeps; nothing is asked of the program.
        var title = new char[512];
        var length = GetWindowTextW(handle, title, title.Length);
        var name = new char[256];
        var named = GetClassNameW(handle, name, name.Length);
        return new WindowInfo(
            new string(title, 0, Math.Max(0, length)),
            new string(name, 0, Math.Max(0, named)),
            (int)process,
            IsWindowVisible(handle) && !IsIconic(handle));
    }

    public WindowPlace? Locate(uint window)
    {
        var handle = Handle(window);
        if (!IsWindow(handle))
        {
            return null;
        }

        var parent = GetAncestor(handle, GaParent);
        var origin = default(NativePoint);
        if (parent == 0 || !GetClientRect(handle, out var area) || !ClientToScreen(handle, ref origin))
        {
            return null;
        }

        if (Id(parent) != Root)
        {
            _ = ScreenToClient(parent, ref origin);
        }

        return new WindowPlace(Id(parent), origin.X, origin.Y, area.Right, area.Bottom, ((long)GetWindowLongPtrW(handle, GwlStyle) & WsVisible) != 0);
    }

    public (int X, int Y) PositionOnScreen(uint window)
    {
        var origin = default(NativePoint);
        return ClientToScreen(Handle(window), ref origin) ? (origin.X, origin.Y) : (0, 0);
    }

    public uint CreateHolder()
    {
        // A child from the start, of a window that is never shown: it never is a window on the desktop.
        if (_home == 0 || !IsWindow(_home))
        {
            _home = CreateWindowExW(0, "Static", string.Empty, (uint)WsPopup, 0, 0, 640, 480, 0, 0, 0, 0);
        }

        var holder = _home == 0
            ? 0
            : CreateWindowExW(0, "Static", string.Empty, (uint)(WsChild | WsClipChildren | WsClipSiblings) | SsBlackRect, 0, 0, 640, 360, _home, 0, 0, 0);
        if (holder == 0)
        {
            throw new InvalidOperationException("Windows refused to create a window.");
        }

        _holders.Add(Id(holder));
        return Id(holder);
    }

    // Windows keeps nothing of a child that its parent cuts off or that another window covers. It does keep what is
    // in a window that is left of all screens: our own screen goes into such a one while it is watched from the side.
    public uint Aside(int width, int height)
    {
        if (_aside == 0 || !IsWindow(_aside))
        {
            _aside = CreateWindowExW(WsExToolWindow | WsExNoActivate, "Static", string.Empty, (uint)(WsPopup | WsClipChildren), 0, 0, 640, 360, 0, 0, 0, 0);
            if (_aside == 0)
            {
                return 0;
            }
        }

        // Asked anew each time: screens come and go.
        _ = SetWindowPos(_aside, 0, GetSystemMetrics(SmXVirtualScreen) - width - 100, GetSystemMetrics(SmYVirtualScreen), width, height, SwpNoZOrder | SwpNoActivate);
        _ = ShowWindow(_aside, SwShowNoActivate);
        return Id(_aside);
    }

    public void Withdraw(uint window)
    {
        var handle = Handle(window);
        if (IsZoomed(handle) || IsIconic(handle))
        {
            ShowWindow(handle, SwRestore);
        }

        ShowWindow(handle, SwHide);
    }

    public bool IsWithdrawn(uint window) => IsWindow(Handle(window)) && !IsWindowVisible(Handle(window));

    public bool Reparent(uint window, uint parent, int x, int y)
    {
        var handle = Handle(window);
        if (!IsWindow(handle))
        {
            return false;
        }

        var target = parent == Root ? (nint)0 : Handle(parent);
        if (target != 0 && !IsWindow(target))
        {
            return false;
        }

        if (_holders.Contains(window))
        {
            // Our own window stays a child: "out of the page" is back to the window that is never shown.
            _ = SetParent(handle, target != 0 ? target : _home);
        }
        else if (target != 0)
        {
            var style = (long)GetWindowLongPtrW(handle, GwlStyle);
            if ((style & WsChild) == 0)
            {
                _styles[window] = style;
            }

            _ = SetWindowLongPtrW(handle, GwlStyle, (nint)((style & ~Frame) | WsChild));
            _ = SetParent(handle, target);
        }
        else
        {
            _ = SetParent(handle, 0);
            if (_styles.Remove(window, out var own))
            {
                // Hidden or shown as it is now; only the frame comes back.
                var visible = (long)GetWindowLongPtrW(handle, GwlStyle) & WsVisible;
                _ = SetWindowLongPtrW(handle, GwlStyle, (nint)((own & ~WsVisible) | visible));
            }
        }

        var isThere = target != 0 ? GetAncestor(handle, GaParent) == target : _holders.Contains(window) || Id(GetAncestor(handle, GaParent)) == Root;
        if (isThere)
        {
            var place = Locate(window);
            MoveResize(window, x, y, place?.Width ?? 1, place?.Height ?? 1);
        }

        return isThere;
    }

    public void MoveResize(uint window, int x, int y, int width, int height)
    {
        var handle = Handle(window);
        if (!IsWindow(handle))
        {
            return;
        }

        // What is asked for is the client area; a window with a frame has to be that much larger.
        var origin = default(NativePoint);
        if (GetWindowRect(handle, out var outer) && GetClientRect(handle, out var area) && ClientToScreen(handle, ref origin) && !IsIconic(handle))
        {
            x -= origin.X - outer.Left;
            y -= origin.Y - outer.Top;
            width = Math.Max(1, width) + (outer.Right - outer.Left - area.Right);
            height = Math.Max(1, height) + (outer.Bottom - outer.Top - area.Bottom);
        }

        // The window of another program is not waited for: one that hangs would take Meerkat with it.
        var flags = SwpNoZOrder | SwpNoActivate | SwpFrameChanged | (_holders.Contains(window) ? 0 : SwpAsync);
        _ = SetWindowPos(handle, 0, x, y, Math.Max(1, width), Math.Max(1, height), flags);
    }

    public void Map(uint window) => ShowWindow(Handle(window), SwShowNoActivate);

    public void Unmap(uint window) => ShowWindow(Handle(window), SwHide);

    public void Protect(uint window, bool protect)
    {
        // There is nothing like the save set of X.
    }

    public void AskToClose(uint window) => _ = PostMessageW(Handle(window), WmClose, 0, 0);

    public void Drain()
    {
        // Nothing comes unasked: the messages of our own windows are for the loop of Meerkat.
    }

    public IReadOnlyList<uint> ChildrenOf(uint window)
    {
        var children = new List<uint>();
        for (var child = GetWindow(Handle(window), GwChild); child != 0 && children.Count < 1024; child = GetWindow(child, GwHwndNext))
        {
            children.Add(Id(child));
        }

        // Windows lists the topmost first.
        children.Reverse();
        return children;
    }

    public void Raise(uint window) => _ = SetWindowPos(Handle(window), 0, 0, 0, 0, 0, SwpNoMove | SwpNoSize | SwpNoActivate);

    public uint PointerChild(uint window)
    {
        if (!GetCursorPos(out var pointer))
        {
            return 0;
        }

        var under = WindowFromPoint(pointer);
        for (var depth = 0; depth < 32 && under != 0; depth++)
        {
            var parent = GetAncestor(under, GaParent);
            if (parent != 0 && Id(parent) == window)
            {
                return Id(under);
            }

            under = parent;
        }

        return 0;
    }

    // Once a window of another program is inside one of ours, both share the keyboard, and this sees where it is.
    public uint InputFocus() => Id(GetFocus());

    public void GiveFocus(uint window) => _ = SetFocus(Handle(window));

    private static uint Id(nint handle) => unchecked((uint)handle);

    // Handles are sign-extended 32 bit numbers.
    private static nint Handle(uint window) => unchecked((int)window);

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativePoint
    {
        public int X;
        public int Y;
    }

    private delegate bool EnumProc(nint window, nint data);

    [DllImport(User32)]
    private static extern nint GetDesktopWindow();

    [DllImport(User32)]
    private static extern int GetSystemMetrics(int index);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumWindows(EnumProc callback, nint data);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindow(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsIconic(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsZoomed(nint window);

    [DllImport(User32)]
    private static extern uint GetWindowThreadProcessId(nint window, out uint processId);

    [DllImport(User32, CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextW(nint window, char[] text, int max);

    [DllImport(User32, CharSet = CharSet.Unicode)]
    private static extern int GetClassNameW(nint window, char[] name, int max);

    [DllImport(User32)]
    private static extern nint GetAncestor(nint window, uint kind);

    [DllImport(User32)]
    private static extern nint GetWindow(nint window, uint relation);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetClientRect(nint window, out Rect rect);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetWindowRect(nint window, out Rect rect);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ClientToScreen(nint window, ref NativePoint point);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ScreenToClient(nint window, ref NativePoint point);

    [DllImport(User32, CharSet = CharSet.Unicode)]
    private static extern nint CreateWindowExW(uint exStyle, string className, string windowName, uint style, int x, int y, int width, int height, nint parent, nint menu, nint instance, nint param);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShowWindow(nint window, int command);

    [DllImport(User32)]
    private static extern nint SetParent(nint child, nint parent);

    [DllImport(User32)]
    private static extern nint GetWindowLongPtrW(nint window, int index);

    [DllImport(User32)]
    private static extern nint SetWindowLongPtrW(nint window, int index, nint value);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(nint window, nint after, int x, int y, int width, int height, uint flags);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostMessageW(nint window, uint message, nint wParam, nint lParam);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetCursorPos(out NativePoint point);

    [DllImport(User32)]
    private static extern nint WindowFromPoint(NativePoint point);

    [DllImport(User32)]
    private static extern nint GetFocus();

    [DllImport(User32)]
    private static extern nint SetFocus(nint window);
}
