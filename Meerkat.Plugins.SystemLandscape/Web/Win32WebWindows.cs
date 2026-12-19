using System.Runtime.InteropServices;
using System.Text;

namespace Meerkat.Plugins.SystemLandscape.Web;

/// <summary>
/// The window of Edge or Chrome as a child of a window of our own, with what Windows brings and as any user may
/// do it. The browser draws a title bar into its window; its page is a child window of its own, so the window
/// is placed with that child filling the holder and the title bar outside of it.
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
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpFrameChanged = 0x0020;
    private const uint SwpAsync = 0x4000;
    private const int SmallestSize = 32;
    private const uint GaRoot = 2;
    private const string BrowserClass = "Chrome_WidgetWin_1";
    private const string PageClass = "Chrome_RenderWidgetHostHWND";

    private nint _home;
    private nint _holder;
    private long _ownStyle;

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
        GiveKeys(window, holder);
        return true;
    }

    // Windows leaves the keyboard with the window of Meerkat when the page is clicked: the browser only takes it
    // for a window of its own. So the page has it while the pointer is over it and Meerkat is in front, as it is
    // with X11.
    private static void GiveKeys(nint window, nint holder)
    {
        var root = GetAncestor(holder, GaRoot);
        if (root == 0 || GetForegroundWindow() != root || !IsWindowVisible(window) || !GetCursorPos(out var pointer))
        {
            return;
        }

        var under = WindowFromPoint(pointer);
        if (under != window && !IsChild(window, under))
        {
            return;
        }

        var focus = GetFocus();
        if (focus != window && !IsChild(window, focus))
        {
            SetFocus(window);
        }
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

    // Windows does not tell another process what a page asks for; there "Eigenes Fenster" comes first.
    public bool? TakeFullScreenRequest(nint window) => null;

    public void ShowFullScreen(nint window, nint holder) => Release(window);

    public void Release(nint window)
    {
        if (IsIconic(window))
        {
            ShowWindow(window, SwRestore);
        }

        ShowWindow(window, SwHide);
        SetParent(window, 0);
        SetWindowLongPtrW(window, GwlStyle, (nint)(_ownStyle & ~0x10000000L));
        SetWindowPos(window, 0, 80, 80, 1280, 800, SwpNoZOrder | SwpFrameChanged);
        ShowWindow(window, SwShow);
    }

    private static void Place(nint window, nint holder, uint extra)
    {
        if (!GetClientRect(holder, out var area) || area.Right < SmallestSize || area.Bottom < SmallestSize || !GetWindowRect(window, out var outer))
        {
            return;
        }

        // How far the page is inset in the window of the browser: title bar above, borders around.
        int left = 0, top = 0, right = 0, bottom = 0;
        var page = PageOf(window);
        if (page != 0 && GetWindowRect(page, out var inner) && inner.Right - inner.Left >= SmallestSize && inner.Bottom - inner.Top >= SmallestSize)
        {
            left = Math.Clamp(inner.Left - outer.Left, 0, 64);
            top = Math.Clamp(inner.Top - outer.Top, 0, 160);
            right = Math.Clamp(outer.Right - inner.Right, 0, 64);
            bottom = Math.Clamp(outer.Bottom - inner.Bottom, 0, 64);
        }

        var origin = default(NativePoint);
        ClientToScreen(holder, ref origin);
        int x = -left, y = -top, width = area.Right + left + right, height = area.Bottom + top + bottom;
        if (extra == 0 && outer.Left - origin.X == x && outer.Top - origin.Y == y && outer.Right - outer.Left == width && outer.Bottom - outer.Top == height)
        {
            return;
        }

        SetWindowPos(window, 0, x, y, width, height, SwpNoZOrder | SwpNoActivate | SwpAsync | extra);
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
