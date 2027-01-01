using System.Runtime.InteropServices;
using System.Text;

namespace Meerkat.Plugins.SystemLandscape.Web;

/// <summary>
/// Talks to the X server over a connection of its own, which on a Wayland desktop is XWayland. XCB is used
/// rather than Xlib: a request about a window that has just vanished comes back as an error of that request,
/// while Xlib hands it to a handler for the whole process, which is Meerkat's.
/// </summary>
internal sealed class X11WebWindows : IWebWindows
{
    private const string Xcb = "libxcb.so.1";

    private const byte MapStateUnmapped = 0;
    private const byte MapStateViewable = 2;
    private const ushort InputOutput = 1;
    private const byte RevertToParent = 2;
    private const uint BackPixmap = 1;
    private const uint BackPixel = 1 << 1;
    private const byte ZPixmap = 2;
    private const uint OverrideRedirect = 1 << 9;
    private const ushort ConfigureXywh = 1 | 2 | 4 | 8;
    private const uint SubstructureNotifyAndRedirect = (1 << 19) | (1 << 20);
    private const byte UnmapNotify = 18;
    private const byte ClientMessage = 33;
    private const uint CwEventMask = 1 << 11;
    private const uint SubstructureNotify = 1 << 19;
    private const uint SourcePager = 2;
    private const uint AnyPropertyType = 0;
    private const uint AtomType = 4;
    private const int SmallestSize = 32;

    private readonly nint _connection;
    private readonly uint _root;
    private readonly uint _blackPixel;
    private readonly uint _netClientList;
    private readonly uint _netClientListStacking;
    private readonly uint _netWmPid;
    private readonly uint _netWmState;
    private readonly uint _netWmStateHidden;
    private readonly uint _netWmStateAbove;
    private readonly uint _netWmStateFullscreen;
    private readonly uint _netActiveWindow;
    private readonly Dictionary<uint, bool> _asked = [];
    private readonly uint _wmState;
    private uint _holder;
    private bool _hadKeyboard;

    private X11WebWindows(nint connection, uint root, uint blackPixel)
    {
        _connection = connection;
        _root = root;
        _blackPixel = blackPixel;
        _netClientList = Atom("_NET_CLIENT_LIST");
        _netClientListStacking = Atom("_NET_CLIENT_LIST_STACKING");
        _netWmPid = Atom("_NET_WM_PID");
        _netWmState = Atom("_NET_WM_STATE");
        _netWmStateHidden = Atom("_NET_WM_STATE_HIDDEN");
        _netWmStateAbove = Atom("_NET_WM_STATE_ABOVE");
        _netWmStateFullscreen = Atom("_NET_WM_STATE_FULLSCREEN");
        _netActiveWindow = Atom("_NET_ACTIVE_WINDOW");
        _wmState = Atom("WM_STATE");

        // What a program asks the window manager for is sent to the root window, where others may listen too.
        uint[] listen = [SubstructureNotify];
        Failed(xcb_change_window_attributes_checked(connection, root, CwEventMask, listen));
    }

    public string HandleKind => "XID";

    /// <summary>The X server of this session; null if there is none to talk to.</summary>
    public static X11WebWindows? TryConnect()
    {
        if (!OperatingSystem.IsLinux() || string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DISPLAY")))
        {
            return null;
        }

        try
        {
            var connection = xcb_connect(0, out var screen);
            if (xcb_connection_has_error(connection) != 0)
            {
                xcb_disconnect(connection);
                return null;
            }

            var screens = xcb_setup_roots_iterator(xcb_get_setup(connection));
            for (var index = 0; index < screen && screens.Remaining > 1; index++)
            {
                xcb_screen_next(ref screens);
            }

            // xcb_screen_t: root, default_colormap, white_pixel, black_pixel, …
            return new X11WebWindows(connection, (uint)Marshal.ReadInt32(screens.Data), (uint)Marshal.ReadInt32(screens.Data, 12));
        }
        catch (Exception exception) when (exception is DllNotFoundException or EntryPointNotFoundException)
        {
            return null;
        }
    }

    public nint Holder()
    {
        Drain();
        if (_holder != 0 && MapState(_holder) is not null)
        {
            return (nint)_holder;
        }

        var holder = xcb_generate_id(_connection);

        // The visual of the screen, not that of the parent: the panel is a window with transparency, and the
        // page must not become part of it. The values go in the order of their bits.
        uint[] values = [_blackPixel, 1];
        if (Failed(xcb_create_window_checked(_connection, 0, holder, _root, 0, 0, 640, 480, 0, InputOutput, 0, BackPixel | OverrideRedirect, values)))
        {
            throw new InvalidOperationException("The X server refused to create a window.");
        }

        _holder = holder;
        return (nint)holder;
    }

    public nint Find(IBrowserProcess process)
    {
        Drain();

        // The window manager lists the windows it looks after, which are the ones a program has put on the screen.
        if (Property(_root, _netClientList) is not { } list)
        {
            return 0;
        }

        for (var offset = 0; offset + 4 <= list.Length; offset += 4)
        {
            var window = BitConverter.ToUInt32(list, offset);
            if (Property(window, _netWmPid) is { Length: >= 4 } pid
                && process.Owns(BitConverter.ToInt32(pid))
                && MapState(window) == MapStateViewable)
            {
                return (nint)window;
            }
        }

        return 0;
    }

    public bool Exists(nint window) => MapState((uint)window) is not null;

    public void BeginAdopt(nint window)
    {
        var id = (uint)window;
        Drain();
        _asked.Remove(id);

        // Noted before it leaves the screen, where the window manager moves the keyboard elsewhere.
        _hadKeyboard = IsWithin(InputFocus(), id);
        Failed(xcb_unmap_window_checked(_connection, id));

        // ICCCM 4.1.4: whoever withdraws a window says so to the root window as well.
        var message = new byte[32];
        message[0] = UnmapNotify;
        BitConverter.TryWriteBytes(message.AsSpan(4), _root);
        BitConverter.TryWriteBytes(message.AsSpan(8), id);
        Failed(xcb_send_event_checked(_connection, 0, _root, SubstructureNotifyAndRedirect, message));
    }

    public AdoptStep Adopt(nint window, nint holder, bool late)
    {
        var id = (uint)window;
        if (MapState(id) is not { } state || ParentOf(id) is not { } parent)
        {
            return AdoptStep.Failed;
        }

        // Taken before the window manager is done, it would take the window back. It is done once the window
        // is back under the root and WM_STATE is gone or says Withdrawn (0).
        var withdrawn = parent == _root
            && state == MapStateUnmapped
            && (Property(id, _wmState) is not { Length: >= 4 } wmState || BitConverter.ToUInt32(wmState) == 0);
        if (!withdrawn && !(late && parent == _root))
        {
            return late ? AdoptStep.Failed : AdoptStep.Wait;
        }

        if (Failed(xcb_reparent_window_checked(_connection, id, (uint)holder, 0, 0)))
        {
            return AdoptStep.Failed;
        }

        uint[] black = [_blackPixel];
        Failed(xcb_change_window_attributes_checked(_connection, (uint)holder, BackPixel, black));
        Fill(id, (uint)holder);
        Failed(xcb_map_window_checked(_connection, id));
        return AdoptStep.Done;
    }

    public bool Keep(nint window, nint holder)
    {
        Drain();
        var id = (uint)window;
        if (ParentOf(id) != (uint)holder)
        {
            return false;
        }

        if (MapState(id) == MapStateUnmapped)
        {
            Failed(xcb_map_window_checked(_connection, id));
        }

        Fill(id, (uint)holder);
        return true;
    }

    public void SetRunning(nint window, bool running)
    {
        // Chrome takes this for having been minimised and stops drawing; unmapping the window does not do that.
        uint[] values = running ? [] : [_netWmStateHidden];
        Failed(xcb_change_property_checked(_connection, 0, (uint)window, _netWmState, AtomType, 32, (uint)values.Length, values));
    }

    public void Release(nint window)
    {
        var id = (uint)window;
        Failed(xcb_unmap_window_checked(_connection, id));
        Failed(xcb_reparent_window_checked(_connection, id, _root, 80, 80));
        uint[] values = [80, 80, 1280, 800];
        Failed(xcb_configure_window_checked(_connection, id, ConfigureXywh, values));
        Failed(xcb_map_window_checked(_connection, id));
    }

    public bool? TakeFullScreenRequest(nint window)
    {
        Drain();
        return _asked.Remove((uint)window, out var full) ? full : null;
    }

    public void ShowFullScreen(nint window, nint holder)
    {
        var id = (uint)window;
        Freeze(id, (uint)holder);
        Failed(xcb_unmap_window_checked(_connection, id));
        Failed(xcb_reparent_window_checked(_connection, id, _root, 0, 0));

        // Said before the window appears, the window manager shows it filling the screen from the start.
        uint[] state = [_netWmStateFullscreen];
        Failed(xcb_change_property_checked(_connection, 0, id, _netWmState, AtomType, 32, (uint)state.Length, state));
        Failed(xcb_map_window_checked(_connection, id));

        // The panel stays above other windows, but not above one that fills the screen and has the keyboard.
        Activate(id);
    }

    public bool ReturnKeyboard(nint window, nint holder)
    {
        Drain();
        if (!_hadKeyboard)
        {
            return true;
        }

        var clients = Clients();
        if (MapState((uint)holder) != MapStateViewable || ClientAround((uint)holder, clients) is not { } panel)
        {
            return false;
        }

        // Left alone while any program's window has it: the user may have turned to something else.
        var focus = InputFocus();
        if (focus != _root && ClientAround(focus, clients) is not null)
        {
            return true;
        }

        Activate(panel);
        Failed(xcb_set_input_focus_checked(_connection, RevertToParent, panel, 0));
        return true;
    }

    public bool FocusFullScreen(nint window, nint holder)
    {
        Drain();
        var id = (uint)window;
        switch (MapState(id))
        {
            case null:
                return true;
            case not MapStateViewable:
                return false;
        }

        // The panel of Meerkat is kept above other windows. KWin, Openbox and Xfwm still put a window that fills the
        // screen and has the keyboard over it; Mutter does so only for one that is kept above them too.
        var covered = LiesUnder(id, (uint)holder);
        if (!covered && IsWithin(InputFocus(), id))
        {
            return true;
        }

        if (covered)
        {
            KeepAbove(id);
        }

        // Asked before the window manager had shown the window, some ignore the request; asked again.
        Activate(id);
        Failed(xcb_set_input_focus_checked(_connection, RevertToParent, id, 0));
        return false;
    }

    // The window manager lists the windows from the bottom one to the top one.
    private bool LiesUnder(uint window, uint holder)
    {
        if (ClientAround(holder, Clients()) is not { } panel || Property(_root, _netClientListStacking) is not { } list)
        {
            return false;
        }

        var seen = false;
        for (var offset = 0; offset + 4 <= list.Length; offset += 4)
        {
            var client = BitConverter.ToUInt32(list, offset);
            seen |= client == window;
            if (client == panel)
            {
                return seen;
            }
        }

        return false;
    }

    private void KeepAbove(uint window)
    {
        // _NET_WM_STATE: 1 to add, the state, no second one, sent by a pager.
        var message = new byte[32];
        message[0] = ClientMessage;
        message[1] = 32;
        BitConverter.TryWriteBytes(message.AsSpan(4), window);
        BitConverter.TryWriteBytes(message.AsSpan(8), _netWmState);
        BitConverter.TryWriteBytes(message.AsSpan(12), 1u);
        BitConverter.TryWriteBytes(message.AsSpan(16), _netWmStateAbove);
        BitConverter.TryWriteBytes(message.AsSpan(24), SourcePager);
        Failed(xcb_send_event_checked(_connection, 0, _root, SubstructureNotifyAndRedirect, message));
    }

    // What a pager sends: the window manager is asked to make this the active window.
    private void Activate(uint window)
    {
        var message = new byte[32];
        message[0] = ClientMessage;
        message[1] = 32;
        BitConverter.TryWriteBytes(message.AsSpan(4), window);
        BitConverter.TryWriteBytes(message.AsSpan(8), _netActiveWindow);
        BitConverter.TryWriteBytes(message.AsSpan(12), SourcePager);
        Failed(xcb_send_event_checked(_connection, 0, _root, SubstructureNotifyAndRedirect, message));
    }

    private HashSet<uint> Clients()
    {
        var clients = new HashSet<uint>();
        if (Property(_root, _netClientList) is { } list)
        {
            for (var offset = 0; offset + 4 <= list.Length; offset += 4)
            {
                clients.Add(BitConverter.ToUInt32(list, offset));
            }
        }

        return clients;
    }

    // The window the window manager looks after that this one is or lies inside.
    private uint? ClientAround(uint window, HashSet<uint> clients)
    {
        for (var depth = 0; depth < 32 && window > 1 && window != _root; depth++)
        {
            if (clients.Contains(window))
            {
                return window;
            }

            if (ParentOf(window) is not { } parent)
            {
                break;
            }

            window = parent;
        }

        return null;
    }

    private bool IsWithin(uint window, uint around)
    {
        for (var depth = 0; depth < 32 && window > 1 && window != _root; depth++)
        {
            if (window == around)
            {
                return true;
            }

            if (ParentOf(window) is not { } parent)
            {
                break;
            }

            window = parent;
        }

        return false;
    }

    private uint InputFocus()
    {
        var reply = xcb_get_input_focus_reply(_connection, xcb_get_input_focus(_connection), 0);
        if (reply == 0)
        {
            return 0;
        }

        // xcb_get_input_focus_reply_t: …, focus @8.
        var focus = (uint)Marshal.ReadInt32(reply, 8);
        Marshal.FreeHGlobal(reply);
        return focus;
    }

    // The picture of the window becomes the background of the holder, which shows once the window has left it.
    // If it cannot be read the holder stays black.
    private void Freeze(uint window, uint holder)
    {
        if (Geometry(window) is not { } size)
        {
            return;
        }

        var reply = xcb_get_image_reply(_connection, xcb_get_image(_connection, ZPixmap, window, 0, 0, (ushort)size.Width, (ushort)size.Height, uint.MaxValue), 0);
        var target = xcb_get_geometry_reply(_connection, xcb_get_geometry(_connection, holder), 0);
        if (reply != 0 && target != 0)
        {
            // The holder has the depth of the screen, the window of the browser may have one with transparency;
            // both take four bytes for a dot, and the fourth is left out. xcb_get_geometry_reply_t: depth @1.
            var depth = Marshal.ReadByte(target, 1);
            var pixmap = xcb_generate_id(_connection);
            var context = xcb_generate_id(_connection);
            Failed(xcb_create_pixmap_checked(_connection, depth, pixmap, holder, (ushort)size.Width, (ushort)size.Height));
            Failed(xcb_create_gc_checked(_connection, context, pixmap, 0, []));
            var length = xcb_get_image_data_length(reply);
            if (length == size.Width * size.Height * 4
                && !Failed(xcb_put_image_checked(_connection, ZPixmap, pixmap, context, (ushort)size.Width, (ushort)size.Height, 0, 0, 0, depth, (uint)length, xcb_get_image_data(reply))))
            {
                uint[] values = [pixmap];
                Failed(xcb_change_window_attributes_checked(_connection, holder, BackPixmap, values));
            }

            Failed(xcb_free_gc_checked(_connection, context));
            Failed(xcb_free_pixmap_checked(_connection, pixmap));
        }

        Marshal.FreeHGlobal(reply);
        Marshal.FreeHGlobal(target);
    }

    // xcb_client_message_event_t: format @1, window @4, type @8, data @12. For _NET_WM_STATE the data are what
    // to do (0 take away, 1 add, 2 toggle) and up to two states.
    private void Note(nint received)
    {
        if ((Marshal.ReadByte(received) & 0x7f) != ClientMessage
            || Marshal.ReadByte(received, 1) != 32
            || (uint)Marshal.ReadInt32(received, 8) != _netWmState
            || ((uint)Marshal.ReadInt32(received, 16) != _netWmStateFullscreen && (uint)Marshal.ReadInt32(received, 20) != _netWmStateFullscreen))
        {
            return;
        }

        var action = Marshal.ReadInt32(received, 12);
        if (action is 0 or 1)
        {
            _asked[(uint)Marshal.ReadInt32(received, 4)] = action == 1;
        }
    }

    private void Fill(uint window, uint holder)
    {
        if (Geometry(holder) is not { Width: >= SmallestSize, Height: >= SmallestSize } size || Geometry(window) is not { } now)
        {
            return;
        }

        if (now == (0, 0, size.Width, size.Height))
        {
            return;
        }

        uint[] values = [0, 0, (uint)size.Width, (uint)size.Height];
        Failed(xcb_configure_window_checked(_connection, window, ConfigureXywh, values));
    }

    private (int X, int Y, int Width, int Height)? Geometry(uint window)
    {
        var reply = xcb_get_geometry_reply(_connection, xcb_get_geometry(_connection, window), 0);
        if (reply == 0)
        {
            return null;
        }

        // xcb_get_geometry_reply_t: …, root @8, x @12, y @14, width @16, height @18.
        var geometry = (Marshal.ReadInt16(reply, 12), Marshal.ReadInt16(reply, 14), (ushort)Marshal.ReadInt16(reply, 16), (ushort)Marshal.ReadInt16(reply, 18));
        Marshal.FreeHGlobal(reply);
        return geometry;
    }

    private uint? ParentOf(uint window)
    {
        var reply = xcb_query_tree_reply(_connection, xcb_query_tree(_connection, window), 0);
        if (reply == 0)
        {
            return null;
        }

        // xcb_query_tree_reply_t: parent @12.
        var parent = (uint)Marshal.ReadInt32(reply, 12);
        Marshal.FreeHGlobal(reply);
        return parent;
    }

    private void Drain()
    {
        nint received;
        while ((received = xcb_poll_for_event(_connection)) != 0)
        {
            Note(received);
            Marshal.FreeHGlobal(received);
        }
    }

    // Waits until the server has dealt with the request, so that what follows on other connections finds it done.
    private bool Failed(uint cookie)
    {
        var error = xcb_request_check(_connection, cookie);
        if (error == 0)
        {
            return false;
        }

        Marshal.FreeHGlobal(error);
        return true;
    }

    private byte? MapState(uint window)
    {
        var reply = xcb_get_window_attributes_reply(_connection, xcb_get_window_attributes(_connection, window), 0);
        if (reply == 0)
        {
            return null;
        }

        // xcb_get_window_attributes_reply_t: map_state @26.
        var state = Marshal.ReadByte(reply, 26);
        Marshal.FreeHGlobal(reply);
        return state;
    }

    private byte[]? Property(uint window, uint property)
    {
        var reply = xcb_get_property_reply(_connection, xcb_get_property(_connection, 0, window, property, AnyPropertyType, 0, 4096), 0);
        if (reply == 0)
        {
            return null;
        }

        var length = xcb_get_property_value_length(reply);
        var value = new byte[Math.Max(0, length)];
        if (value.Length > 0)
        {
            Marshal.Copy(xcb_get_property_value(reply), value, 0, value.Length);
        }

        Marshal.FreeHGlobal(reply);
        return value.Length > 0 ? value : null;
    }

    private uint Atom(string name)
    {
        var bytes = Encoding.ASCII.GetBytes(name);
        var reply = xcb_intern_atom_reply(_connection, xcb_intern_atom(_connection, 0, (ushort)bytes.Length, bytes), 0);
        if (reply == 0)
        {
            return 0;
        }

        // xcb_intern_atom_reply_t: atom @8.
        var atom = (uint)Marshal.ReadInt32(reply, 8);
        Marshal.FreeHGlobal(reply);
        return atom;
    }

    // Replies and errors are allocated with malloc and freed with Marshal.FreeHGlobal, which is free here.
    // A cookie is a struct of one 32 bit number and travels like it.
    [StructLayout(LayoutKind.Sequential)]
    private struct ScreenIterator
    {
        public nint Data;
        public int Remaining;
        public int Index;
    }

#pragma warning disable IDE1006 // The names of the C library.
    [DllImport(Xcb)]
    private static extern nint xcb_connect(nint display, out int screen);

    [DllImport(Xcb)]
    private static extern int xcb_connection_has_error(nint connection);

    [DllImport(Xcb)]
    private static extern void xcb_disconnect(nint connection);

    [DllImport(Xcb)]
    private static extern nint xcb_get_setup(nint connection);

    [DllImport(Xcb)]
    private static extern ScreenIterator xcb_setup_roots_iterator(nint setup);

    [DllImport(Xcb)]
    private static extern void xcb_screen_next(ref ScreenIterator screens);

    [DllImport(Xcb)]
    private static extern uint xcb_generate_id(nint connection);

    [DllImport(Xcb)]
    private static extern nint xcb_request_check(nint connection, uint cookie);

    [DllImport(Xcb)]
    private static extern nint xcb_poll_for_event(nint connection);

    [DllImport(Xcb)]
    private static extern uint xcb_create_window_checked(
        nint connection, byte depth, uint window, uint parent, short x, short y, ushort width, ushort height,
        ushort border, ushort windowClass, uint visual, uint mask, uint[] values);

    [DllImport(Xcb)]
    private static extern uint xcb_change_window_attributes_checked(nint connection, uint window, uint mask, uint[] values);

    [DllImport(Xcb)]
    private static extern uint xcb_get_image(nint connection, byte format, uint drawable, short x, short y, ushort width, ushort height, uint planes);

    [DllImport(Xcb)]
    private static extern nint xcb_get_image_reply(nint connection, uint cookie, nint error);

    [DllImport(Xcb)]
    private static extern nint xcb_get_image_data(nint reply);

    [DllImport(Xcb)]
    private static extern int xcb_get_image_data_length(nint reply);

    [DllImport(Xcb)]
    private static extern uint xcb_create_pixmap_checked(nint connection, byte depth, uint pixmap, uint drawable, ushort width, ushort height);

    [DllImport(Xcb)]
    private static extern uint xcb_free_pixmap_checked(nint connection, uint pixmap);

    [DllImport(Xcb)]
    private static extern uint xcb_create_gc_checked(nint connection, uint context, uint drawable, uint mask, uint[] values);

    [DllImport(Xcb)]
    private static extern uint xcb_free_gc_checked(nint connection, uint context);

    [DllImport(Xcb)]
    private static extern uint xcb_put_image_checked(
        nint connection, byte format, uint drawable, uint context, ushort width, ushort height, short x, short y,
        byte leftPad, byte depth, uint length, nint data);

    [DllImport(Xcb)]
    private static extern uint xcb_get_input_focus(nint connection);

    [DllImport(Xcb)]
    private static extern nint xcb_get_input_focus_reply(nint connection, uint cookie, nint error);

    [DllImport(Xcb)]
    private static extern uint xcb_set_input_focus_checked(nint connection, byte revertTo, uint focus, uint time);

    [DllImport(Xcb)]
    private static extern uint xcb_unmap_window_checked(nint connection, uint window);

    [DllImport(Xcb)]
    private static extern uint xcb_map_window_checked(nint connection, uint window);

    [DllImport(Xcb)]
    private static extern uint xcb_reparent_window_checked(nint connection, uint window, uint parent, short x, short y);

    [DllImport(Xcb)]
    private static extern uint xcb_configure_window_checked(nint connection, uint window, ushort mask, uint[] values);

    [DllImport(Xcb)]
    private static extern uint xcb_send_event_checked(nint connection, byte propagate, uint destination, uint mask, byte[] message);

    [DllImport(Xcb)]
    private static extern uint xcb_change_property_checked(nint connection, byte mode, uint window, uint property, uint type, byte format, uint length, uint[] data);

    [DllImport(Xcb)]
    private static extern uint xcb_get_geometry(nint connection, uint window);

    [DllImport(Xcb)]
    private static extern nint xcb_get_geometry_reply(nint connection, uint cookie, nint error);

    [DllImport(Xcb)]
    private static extern uint xcb_get_window_attributes(nint connection, uint window);

    [DllImport(Xcb)]
    private static extern nint xcb_get_window_attributes_reply(nint connection, uint cookie, nint error);

    [DllImport(Xcb)]
    private static extern uint xcb_query_tree(nint connection, uint window);

    [DllImport(Xcb)]
    private static extern nint xcb_query_tree_reply(nint connection, uint cookie, nint error);

    [DllImport(Xcb)]
    private static extern uint xcb_get_property(nint connection, byte delete, uint window, uint property, uint type, uint offset, uint length);

    [DllImport(Xcb)]
    private static extern nint xcb_get_property_reply(nint connection, uint cookie, nint error);

    [DllImport(Xcb)]
    private static extern nint xcb_get_property_value(nint reply);

    [DllImport(Xcb)]
    private static extern int xcb_get_property_value_length(nint reply);

    [DllImport(Xcb)]
    private static extern uint xcb_intern_atom(nint connection, byte onlyIfExists, ushort length, byte[] name);

    [DllImport(Xcb)]
    private static extern nint xcb_intern_atom_reply(nint connection, uint cookie, nint error);
#pragma warning restore IDE1006
}
