using System.Runtime.InteropServices;
using System.Text;

namespace Meerkat.Plugins.SystemLandscape.Web;

/// <summary>
/// The window of Edge or Chrome as a child of a window of our own, with what Windows brings and as any user may
/// do it. The browser draws a title bar into its window; its page is a child window of its own, so the window
/// is placed with that child filling the holder and the title bar outside of it.
/// <para>
/// Inside a window of another program the browser refuses the full screen to its page (seen with Edge: the request
/// fails once the window was hidden or moved into another one by someone else). The page of the Laborkarte then
/// puts a mark at the end of its title, and the window is laid over the screen from here, its title bar cut off.
/// </para>
/// </summary>
internal sealed class Win32WebWindows : IWebWindows
{
    private const string User32 = "user32.dll";

    private const int GwlStyle = -16;
    private const long WsChild = 0x40000000;
    private const long WsPopup = unchecked((int)0x80000000) & 0xFFFFFFFFL;
    private const long WsCaption = 0x00C00000;
    private const long WsThickFrame = 0x00040000;
    private const long WsSysMenu = 0x00080000;
    private const long WsMinimizeBox = 0x00020000;
    private const long WsMaximizeBox = 0x00010000;
    private const long WsMaximize = 0x01000000;
    private const uint WsClipChildren = 0x02000000;
    private const int SwHide = 0;
    private const int SwShowNoActivate = 4;
    private const int SwShow = 5;
    private const int SwMinimize = 6;
    private const int SwRestore = 9;
    private const uint SwpNoSize = 0x0001;
    private const uint SwpNoMove = 0x0002;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpFrameChanged = 0x0020;
    private const uint SwpNoSendChanging = 0x0400;
    private const uint SwpAsync = 0x4000;
    private const int SmallestSize = 32;
    private const uint GaRoot = 2;
    private const string BrowserClass = "Chrome_WidgetWin_1";
    private const string PageClass = "Chrome_RenderWidgetHostHWND";
    private const string SurfaceClass = "Intermediate D3D Window";
    private const int GwlExStyle = -20;
    private const long WsExTopmost = 0x00000008;
    private const long WsVisible = 0x10000000;
    private const uint MonitorNearest = 2;
    private const nint HwndTopmost = -1;
    private const nint HwndNotTopmost = -2;
    private const uint WmActivate = 0x0006;
    private const nint WaInactive = 0;
    private const nint WaActive = 1;
    private const uint SmtoAbortIfHung = 0x0002;
    private const uint AnswerWithin = 200;

    /// <summary>What the page puts at the end of its title to ask for the screen; see city3d.js of the Laborkarte.</summary>
    internal const string FillMark = " [Vollbild]";

    private nint _home;
    private nint _holder;
    private long _ownStyle;
    private nint _asker;
    private bool _asks;
    private bool _covers;
    private bool _coversFromTab;
    private nint _awake;
    private long _coveredStyle;
    private Rect _before;

    public string HandleKind => "HWND";

    public nint Holder()
    {
        if (_holder != 0 && IsWindow(_holder))
        {
            return _holder;
        }

        // A child from the start, of a window that is never shown: a popup would be activated by a click on the page
        // as a window of its own, also after Avalonia gave it its real parent.
        if (_home == 0 || !IsWindow(_home))
        {
            _home = CreateWindowExW(0, "Static", string.Empty, (uint)WsPopup, 0, 0, 640, 480, 0, 0, 0, 0);
        }

        _holder = _home == 0 ? 0 : CreateWindowExW(0, "Static", string.Empty, (uint)WsChild | WsClipChildren, 0, 0, 640, 480, _home, 0, 0, 0);
        return _holder != 0 ? _holder : throw new InvalidOperationException("Windows refused to create a window.");
    }

    public nint Find(IBrowserProcess process)
    {
        nint found = 0;
        EnumWindows(
            (window, _) =>
            {
                if (!IsWindowVisible(window) || ClassOf(window) != BrowserClass)
                {
                    return true;
                }

                var thread = GetWindowThreadProcessId(window, out var processId);
                if (thread == 0 || !process.Owns((int)processId) || !GetWindowRect(window, out var rect) || rect.Right - rect.Left < SmallestSize)
                {
                    return true;
                }

                found = window;
                return false;
            },
            0);
        return found;
    }

    public bool Exists(nint window) => IsWindow(window);

    public void BeginAdopt(nint window)
    {
        Uncover(window);
        _awake = 0;
        if (IsZoomed(window) || IsIconic(window))
        {
            ShowWindow(window, SwRestore);
        }

        ShowWindow(window, SwHide);
    }

    public AdoptStep Adopt(nint window, nint holder, bool late)
    {
        if (!IsWindow(window) || !IsWindow(holder))
        {
            return AdoptStep.Failed;
        }

        var style = (long)GetWindowLongPtrW(window, GwlStyle);
        if ((style & WsChild) == 0)
        {
            _ownStyle = style;
        }

        style &= ~(WsPopup | WsCaption | WsThickFrame | WsSysMenu | WsMinimizeBox | WsMaximizeBox | WsMaximize);
        SetWindowLongPtrW(window, GwlStyle, (nint)(style | WsChild));
        SetParent(window, holder);
        if (GetParent(window) != holder)
        {
            return late ? AdoptStep.Failed : AdoptStep.Wait;
        }

        Place(window, holder, SwpFrameChanged);
        ShowWindow(window, SwShowNoActivate);
        return AdoptStep.Done;
    }

    public bool Keep(nint window, nint holder)
    {
        if (!IsWindow(window) || GetParent(window) != holder)
        {
            return false;
        }

        if (IsIconic(window))
        {
            return true; // paused, see SetRunning
        }

        Place(window, holder, 0);
        MendSurface(window);
        GiveKeys(window, holder);
        return true;
    }

    // The browser draws into a child window of its own, at the corner of its window's inside, and does not move it
    // back once it is elsewhere. With changes of the full screen it drifts (Windows 11): by single pixels that add up,
    // and was seen once as far off as the tab is from the corner of the panel. The whole picture is then drawn
    // shifted until the browser is started anew. So it is put back.
    private static void MendSurface(nint window)
    {
        var corner = default(NativePoint);
        if (!ClientToScreen(window, ref corner))
        {
            return;
        }

        EnumChildWindows(
            window,
            (child, _) =>
            {
                if (GetParent(child) == window && ClassOf(child) == SurfaceClass && GetWindowRect(child, out var rect) && (rect.Left != corner.X || rect.Top != corner.Y))
                {
                    SetWindowPos(child, 0, 0, 0, 0, 0, SwpNoSize | SwpNoZOrder | SwpNoActivate | SwpAsync);
                }

                return true;
            },
            0);
    }

    // Windows leaves the keyboard with the window of Meerkat when the page is clicked: the browser only takes it
    // for a window of its own. So the page has it while the pointer is over it and Meerkat is in front, as it is
    // with X11.
    private void GiveKeys(nint window, nint holder)
    {
        // The browser that has just started may still be the window in front, although it is inside that of Meerkat
        // by now.
        var root = GetAncestor(holder, GaRoot);
        var front = GetForegroundWindow();
        if (root == 0 || (front != root && front != window) || !IsWindowVisible(window) || !GetCursorPos(out var pointer))
        {
            return;
        }

        var under = WindowFromPoint(pointer);
        if (under != window && !IsChild(window, under))
        {
            return;
        }

        if (!HasKeyboard(window))
        {
            _awake = 0;
            SetFocus(window);
            if (!HasKeyboard(window))
            {
                return;
            }
        }

        // With the keyboard alone the browser hands no key to its page, not before a click: it has to have heard
        // that it is the active window, and a window inside another one never hears that. So it is told, once
        // each time it gets the keyboard.
        if (_awake != window)
        {
            _awake = window;
            TellInside(window, root);
        }
    }

    // Chromium takes WM_ACTIVATE from a window that is not a child only (HWNDMessageHandler, IsTopLevelWindow). So
    // for the moment of telling it is none. Sent and not posted: it has to be read while that holds.
    private static void TellInside(nint window, nint root)
    {
        var style = GetWindowLongPtrW(window, GwlStyle);
        SetWindowLongPtrW(window, GwlStyle, (nint)((long)style & ~WsChild));
        _ = SendMessageTimeoutW(window, WmActivate, WaInactive, 0, SmtoAbortIfHung, AnswerWithin, out _);
        _ = SendMessageTimeoutW(window, WmActivate, WaActive, 0, SmtoAbortIfHung, AnswerWithin, out _);
        SetWindowLongPtrW(window, GwlStyle, style);

        // Told so, the browser takes the foreground from Meerkat. That goes back, and the keyboard to the page.
        if (GetForegroundWindow() == window)
        {
            SetForegroundWindow(root);
        }

        SetFocus(window);
    }

    private static bool HasKeyboard(nint window)
    {
        var focus = GetFocus();
        return focus == window || IsChild(window, focus);
    }

    public void SetRunning(nint window, bool running)
    {
        // Chromium goes on drawing into a child window that is hidden; into a minimized one it does not.
        var focus = GetFocus();
        if (!running && focus != 0 && (focus == window || IsChild(window, focus)))
        {
            // A hidden window would keep the keyboard.
            SetFocus(_holder != 0 ? GetAncestor(_holder, GaRoot) : 0);
        }

        _awake = 0;
        if (running)
        {
            ShowWindow(window, SwRestore);
            if (_holder != 0)
            {
                Place(window, _holder, SwpFrameChanged);
            }
        }
        else
        {
            ShowWindow(window, SwMinimize);
            ShowWindow(window, SwHide);
        }
    }

    public bool? TakeFullScreenRequest(nint window)
    {
        if (window != _asker)
        {
            _asker = window;
            _asks = false;
            _covers = false;
            _coversFromTab = false;
        }

        if (window == 0 || !IsWindow(window))
        {
            return null;
        }

        var title = new char[512];
        var asks = new string(title, 0, Math.Max(0, GetWindowTextW(window, title, title.Length))).EndsWith(FillMark, StringComparison.Ordinal);
        if (asks == _asks)
        {
            return null;
        }

        _asks = asks;
        if (_coversFromTab || (_holder != 0 && GetParent(window) == _holder))
        {
            return asks;
        }

        // A window of its own has no tab to return to: it takes the screen and gives it back where it is.
        if (asks && !_covers && GetWindowRect(window, out _before))
        {
            Cover(window, MonitorFromWindow(window, MonitorNearest), topmost: false);
        }
        else if (!asks && _covers)
        {
            Uncover(window);
            SetWindowPos(window, 0, _before.Left, _before.Top, _before.Right - _before.Left, _before.Bottom - _before.Top, SwpNoZOrder | SwpFrameChanged);
        }

        return null;
    }

    // Under Windows the keyboard goes along where the window is shown and kept.
    public bool ReturnKeyboard(nint window, nint holder) => true;

    public bool FocusFullScreen(nint window, nint holder) => true;

    public void ShowFullScreen(nint window, nint holder)
    {
        var monitor = MonitorFromWindow(holder, MonitorNearest);
        var panel = GetAncestor(holder, GaRoot);
        var topmost = panel != 0 && ((long)GetWindowLongPtrW(panel, GwlExStyle) & WsExTopmost) != 0;
        ShowWindow(window, SwHide);
        SetParent(window, 0);
        SetWindowLongPtrW(window, GwlStyle, (nint)(_ownStyle & ~WsVisible));
        ShowWindow(window, SwShow);
        Cover(window, monitor, topmost);
        _coversFromTab = true;
        BringToFront(window);
    }

    // The page over the whole monitor. What the browser draws around it lies outside, and is cut off so that it
    // does not show on a neighbouring one.
    private void Cover(nint window, nint monitor, bool topmost)
    {
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfoW(monitor, ref info))
        {
            return;
        }

        // Without the frame of a window, so that the taskbar gives way.
        _coveredStyle = (long)GetWindowLongPtrW(window, GwlStyle);
        SetWindowLongPtrW(window, GwlStyle, (nint)(_coveredStyle & ~(WsCaption | WsThickFrame)));
        SetWindowPos(window, 0, 0, 0, 0, 0, SwpNoMove | SwpNoSize | SwpNoZOrder | SwpNoActivate | SwpFrameChanged);
        var (left, top, right, bottom) = GetWindowRect(window, out var outer) ? Insets(window, outer) : default;
        var screen = info.Monitor;
        int width = screen.Right - screen.Left, height = screen.Bottom - screen.Top;
        // Larger than the screen, and without asking the window: it would cut itself to the size of the screen.
        SetWindowPos(window, topmost ? HwndTopmost : 0, screen.Left - left, screen.Top - top, width + left + right, height + top + bottom, SwpFrameChanged | SwpNoSendChanging);
        SetWindowRgn(window, CreateRectRgn(left, top, left + width, top + height), true);
        _covers = true;
    }

    private void Uncover(nint window)
    {
        if (!_covers)
        {
            return;
        }

        _covers = false;
        _coversFromTab = false;
        SetWindowRgn(window, 0, true);
        var shown = (long)GetWindowLongPtrW(window, GwlStyle) & WsVisible;
        SetWindowLongPtrW(window, GwlStyle, (nint)((_coveredStyle & ~WsVisible) | shown));
        SetWindowPos(window, HwndNotTopmost, 0, 0, 0, 0, SwpNoMove | SwpNoSize | SwpNoActivate | SwpFrameChanged);
    }

    public void Release(nint window)
    {
        if (IsIconic(window))
        {
            ShowWindow(window, SwRestore);
        }

        ShowWindow(window, SwHide);
        SetParent(window, 0);
        SetWindowLongPtrW(window, GwlStyle, (nint)(_ownStyle & ~WsVisible));
        SetWindowPos(window, 0, 80, 80, 1280, 800, SwpNoZOrder | SwpFrameChanged);
        ShowWindow(window, SwShow);
        BringToFront(window);
    }

    // Meerkat is in front, as the user has just asked for the page: it may hand that on.
    private static void BringToFront(nint window)
    {
        SetForegroundWindow(window);
        // A browser whose window was never the active one does not give its page the keyboard the first time it
        // becomes it: Esc would not leave the full screen. Told a second time that it is active, it does.
        SendNotifyMessageW(window, WmActivate, WaInactive, 0);
        SendNotifyMessageW(window, WmActivate, WaActive, 0);
    }

    private static void Place(nint window, nint holder, uint extra)
    {
        if (!GetClientRect(holder, out var area) || area.Right < SmallestSize || area.Bottom < SmallestSize || !GetWindowRect(window, out var outer))
        {
            return;
        }

        var (left, top, right, bottom) = Insets(window, outer);
        var origin = default(NativePoint);
        ClientToScreen(holder, ref origin);
        int x = -left, y = -top, width = area.Right + left + right, height = area.Bottom + top + bottom;
        if (extra == 0 && outer.Left - origin.X == x && outer.Top - origin.Y == y && outer.Right - outer.Left == width && outer.Bottom - outer.Top == height)
        {
            return;
        }

        SetWindowPos(window, 0, x, y, width, height, SwpNoZOrder | SwpNoActivate | SwpAsync | extra);
    }

    // How far the page is inset in the window of the browser: title bar above, borders around.
    private static (int Left, int Top, int Right, int Bottom) Insets(nint window, Rect outer)
    {
        var page = PageOf(window);
        if (page == 0 || !GetWindowRect(page, out var inner) || inner.Right - inner.Left < SmallestSize || inner.Bottom - inner.Top < SmallestSize)
        {
            return default;
        }

        return (
            Math.Clamp(inner.Left - outer.Left, 0, 64),
            Math.Clamp(inner.Top - outer.Top, 0, 160),
            Math.Clamp(outer.Right - inner.Right, 0, 64),
            Math.Clamp(outer.Bottom - inner.Bottom, 0, 64));
    }

    private static nint PageOf(nint window)
    {
        nint found = 0;
        EnumChildWindows(
            window,
            (child, _) =>
            {
                if (IsWindowVisible(child) && ClassOf(child) == PageClass)
                {
                    found = child;
                    return false;
                }

                return true;
            },
            0);
        return found;
    }

    private static string ClassOf(nint window)
    {
        var name = new char[128];
        var length = GetClassNameW(window, name, name.Length);
        return new string(name, 0, Math.Max(0, length));
    }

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

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int Size;
        public Rect Monitor;
        public Rect Work;
        public uint Flags;
    }

    private delegate bool EnumProc(nint window, nint data);

    [DllImport(User32, CharSet = CharSet.Unicode)]
    private static extern nint CreateWindowExW(uint exStyle, string className, string windowName, uint style, int x, int y, int width, int height, nint parent, nint menu, nint instance, nint param);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumWindows(EnumProc callback, nint data);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumChildWindows(nint parent, EnumProc callback, nint data);

    [DllImport(User32, CharSet = CharSet.Unicode)]
    private static extern int GetClassNameW(nint window, char[] name, int max);

    [DllImport(User32, CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextW(nint window, char[] text, int max);

    [DllImport(User32)]
    private static extern nint MonitorFromWindow(nint window, uint flags);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetMonitorInfoW(nint monitor, ref MonitorInfo info);

    [DllImport(User32)]
    private static extern int SetWindowRgn(nint window, nint region, [MarshalAs(UnmanagedType.Bool)] bool redraw);

    [DllImport("gdi32.dll")]
    private static extern nint CreateRectRgn(int left, int top, int right, int bottom);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetForegroundWindow(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SendNotifyMessageW(nint window, uint message, nint wParam, nint lParam);

    [DllImport(User32)]
    private static extern nint SendMessageTimeoutW(nint window, uint message, nint wParam, nint lParam, uint flags, uint timeout, out nint result);

    [DllImport(User32)]
    private static extern uint GetWindowThreadProcessId(nint window, out uint processId);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindow(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsZoomed(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsIconic(nint window);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShowWindow(nint window, int command);

    [DllImport(User32)]
    private static extern nint SetParent(nint child, nint parent);

    [DllImport(User32)]
    private static extern nint GetParent(nint window);

    [DllImport(User32)]
    private static extern nint GetAncestor(nint window, uint kind);

    [DllImport(User32)]
    private static extern nint GetForegroundWindow();

    [DllImport(User32)]
    private static extern nint GetFocus();

    [DllImport(User32)]
    private static extern nint SetFocus(nint window);

    [DllImport(User32)]
    private static extern nint WindowFromPoint(NativePoint point);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetCursorPos(out NativePoint point);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsChild(nint parent, nint window);

    [DllImport(User32)]
    private static extern nint GetWindowLongPtrW(nint window, int index);

    [DllImport(User32)]
    private static extern nint SetWindowLongPtrW(nint window, int index, nint value);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(nint window, nint after, int x, int y, int width, int height, uint flags);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetWindowRect(nint window, out Rect rect);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetClientRect(nint window, out Rect rect);

    [DllImport(User32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ClientToScreen(nint window, ref NativePoint point);
}
