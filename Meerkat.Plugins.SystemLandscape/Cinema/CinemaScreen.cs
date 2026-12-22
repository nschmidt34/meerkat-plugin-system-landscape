namespace Meerkat.Plugins.SystemLandscape.Cinema;

/// <summary>Where the page of the map is, which decides where the picture of a stream can be.</summary>
internal enum PagePlace
{
    /// <summary>Not on the screen: another tab, the panel closed, or no page at all.</summary>
    Away,

    /// <summary>In the tab, and looked at.</summary>
    Shown,

    /// <summary>In a window of its own, because the user asked for that.</summary>
    PoppedOut,
}

/// <summary>What the page is told about the screen.</summary>
/// <param name="State">"none", "starting", "live" or "failed".</param>
internal sealed record ScreenReport(string State, string Title, string Text)
{
    public static ScreenReport None { get; } = new("none", string.Empty, string.Empty);
}

/// <summary>Where the page wants the picture, in its own pixels, and how large the page is in them.</summary>
internal readonly record struct ScreenRect(double X, double Y, double Width, double Height, double ViewWidth, double ViewHeight);

/// <summary>A stream that is about to be started: what was on the screen before is not its picture.</summary>
internal sealed class StreamTicket(string title, IReadOnlyList<uint> before)
{
    public string Title { get; } = title;

    public IReadOnlyList<uint> Before { get; } = before;

    public bool IsStopWanted { get; set; }
}

/// <summary>
/// The screen of the cinema in the 3D view: finds the picture Moonlight shows of a stream that the map started
/// and lays it over the page, where the page says its screen is. The window goes into a window of our own,
/// which lies inside the holder of the page, above the window of the browser. It is never ended by being hidden
/// or given back, only by <see cref="Stop"/>. <see cref="Tick"/> is to be called several times a second on the
/// UI thread; <see cref="Release"/> may be called from any thread.
/// </summary>
internal sealed class CinemaScreen
{
    internal static readonly TimeSpan ForgetPlaceAfter = TimeSpan.FromSeconds(6);
    internal static readonly TimeSpan OwnWindowAfter = TimeSpan.FromSeconds(3);
    internal static readonly TimeSpan EndedAfter = TimeSpan.FromSeconds(3);
    internal static readonly TimeSpan GoneWithoutPicture = TimeSpan.FromSeconds(5);
    internal static readonly TimeSpan NeverCameAfter = TimeSpan.FromSeconds(30);
    internal static readonly TimeSpan CloseGrace = TimeSpan.FromSeconds(5);
    internal static readonly TimeSpan FailureStays = TimeSpan.FromSeconds(60);

    private const string PictureTitleEnd = " - Moonlight";
    private const string Starting = "Moonlight startet …";
    private const string OwnWindow = "Das Bild ist in einem eigenen Fenster.";
    private const int SmallestSize = 32;
    private const int MostDepth = 32;

    private readonly Lazy<IWindowServer?> _windows;
    private readonly IProcessTree _processes;
    private readonly IMoonlightProcesses _moonlight;
    private readonly TimeProvider _time;
    private readonly int _processId;
    private readonly Lock _gate = new();

    private StreamTicket? _pending;
    private Session? _session;
    private (string Title, string Text, DateTimeOffset At)? _failure;
    private (ScreenRect Rect, bool Visible, bool Watch, DateTimeOffset At)? _place;
    private uint _screen;
    private uint _focusBefore;

    /// <param name="windows">The X server; null where Meerkat does not run on one. Asked once, when first needed.</param>
    /// <param name="processes">Tells which process a window belongs to.</param>
    /// <param name="moonlight">The processes of Moonlight that Meerkat started.</param>
    /// <param name="time">The clock.</param>
    /// <param name="processId">The process of Meerkat.</param>
    public CinemaScreen(Lazy<IWindowServer?> windows, IProcessTree processes, IMoonlightProcesses moonlight, TimeProvider time, int processId)
    {
        _windows = windows;
        _processes = processes;
        _moonlight = moonlight;
        _time = time;
        _processId = processId;
    }

    public ScreenReport Report
    {
        get
        {
            lock (_gate)
            {
                return ReportNow();
            }
        }
    }

    /// <summary>To be called before the action that starts a stream runs.</summary>
    public StreamTicket Expect(string title)
    {
        lock (_gate)
        {
            var ticket = new StreamTicket(title, _windows.Value?.Clients() is { } clients ? [.. clients] : []);
            _pending = ticket;
            _failure = null;
            return ticket;
        }
    }

    /// <summary>To be called when that action is over. One that failed leaves the screen as it was.</summary>
    public void Started(StreamTicket ticket, bool succeeded)
    {
        lock (_gate)
        {
            if (_pending != ticket)
            {
                return;
            }

            _pending = null;
            if (!succeeded)
            {
                return;
            }

            // Another stream can only have been started once the one before is over.
            End();
            var now = _time.GetUtcNow();
            var session = _session = new Session(ticket.Title, now);
            if (ticket.IsStopWanted)
            {
                session.ClosingSince = now;
            }

            if (_windows.Value is not { } windows || Screen(windows) is not { } screen)
            {
                return;
            }

            session.Finder = new StreamWindowFinder(windows, _processes, _processId, ticket.Before);
            session.Picture = new StreamPicture(windows, session.Finder, screen, _time, null);
        }
    }

    /// <summary>The page says where its screen is; it says so again at least every two seconds.</summary>
    /// <param name="watch">The screen is not looked at head on, and the page draws the picture itself: the window stays
    /// mapped beside the page, where nothing of it is seen, so that its contents can still be read.</param>
    public void Place(ScreenRect rect, bool visible, bool watch = false)
    {
        lock (_gate)
        {
            _place = (rect, visible, watch, _time.GetUtcNow());
        }
    }

    /// <param name="pageHolder">The window that holds the page, in the tab or the one of the browser on the desktop; 0 while there is none.</param>
    /// <param name="page">Where the page is.</param>
    public void Tick(uint pageHolder, PagePlace page)
    {
        lock (_gate)
        {
            var now = _time.GetUtcNow();
            if (_failure is { } failure && now - failure.At >= FailureStays)
            {
                _failure = null;
            }

            if (_session is not { } session)
            {
                return;
            }

            if (session.Picture is not { } picture || _windows.Value is not { } windows)
            {
                Follow(session, now);
                return;
            }

            var mayEnter = page != PagePlace.Away && pageHolder != 0 && _place is { } place && now - place.At <= ForgetPlaceAfter;
            picture.MayEnter = mayEnter;
            if (mayEnter && picture is { State: PictureState.Outside, Problem: null, HasWindow: true })
            {
                picture.PopIn();
            }

            var isAside = mayEnter && _place!.Value is { Visible: false, Watch: true } && picture.State == PictureState.Inside;
            var fits = mayEnter && Arrange(windows, pageHolder, isAside);
            var isShown = fits && _place!.Value.Visible && picture.State == PictureState.Inside;
            Show(windows, pageHolder, isShown, fits && isAside);
            picture.Tick();
            Keyboard(windows, pageHolder, picture, isShown && picture.State == PictureState.Inside);
            Watch(windows, session, picture, now);
        }
    }

    /// <summary>Ends the stream, as Disconnect of Moonlight does: its window is asked to close.</summary>
    public bool Stop(out string message)
    {
        lock (_gate)
        {
            if (_session is not { } session)
            {
                if (_pending is { } pending)
                {
                    pending.IsStopWanted = true;
                    message = "Der Stream wird gleich wieder beendet.";
                    return true;
                }

                var hadFailure = _failure is not null;
                _failure = null;
                message = hadFailure ? "Die Leinwand ist wieder frei." : "Auf der Leinwand läuft kein Stream.";
                return hadFailure;
            }

            if (session.Picture is null)
            {
                _session = null;
                var asked = _moonlight.Close();
                message = asked ? "Der Stream wird beendet." : "Schließe das Fenster von Moonlight, um den Stream zu beenden.";
                return asked;
            }

            if (!AskToClose(session))
            {
                End();
                message = "Moonlight zeigt kein Fenster, das geschlossen werden könnte.";
                return false;
            }

            session.ClosingSince ??= _time.GetUtcNow();
            message = "Der Stream wird beendet.";
            return true;
        }
    }

    /// <summary>Gives the window back and forgets the stream, which goes on: for when the widget stops or Meerkat ends.</summary>
    public void Release()
    {
        lock (_gate)
        {
            _pending = null;
            _place = null;
            _failure = null;
            _session?.Picture?.Release();
            _session = null;
            _focusBefore = 0;

            TakeScreenOut();
        }
    }

    /// <summary>The window that holds the page is about to go: the screen leaves it first, or X would destroy it with the picture.</summary>
    public void Leave()
    {
        lock (_gate)
        {
            TakeScreenOut();
        }
    }

    // Out of the window of the page, so that nothing that happens to that takes our screen with it.
    private void TakeScreenOut()
    {
        if (_screen != 0 && _windows.Value is { } windows && windows.Locate(_screen) is { } place)
        {
            windows.Unmap(_screen);
            if (place.Parent != windows.Root)
            {
                windows.Reparent(_screen, windows.Root, 0, 0);
            }
        }
    }

    private ScreenReport ReportNow()
    {
        var now = _time.GetUtcNow();
        if (_session is { } session)
        {
            if (session.Picture is not { } picture)
            {
                return new("live", session.Title, OwnWindow);
            }

            if (session.ClosingSince is not null)
            {
                return new(picture.HasAppeared ? "live" : "starting", session.Title, "Der Stream wird beendet …");
            }

            if (!picture.HasAppeared)
            {
                return new(
                    "starting",
                    session.Title,
                    picture.IsOverdue ? "Noch kein Bild. Vielleicht fragt Moonlight etwas in einem eigenen Fenster." : Starting);
            }

            var text = picture.State is PictureState.Entering or PictureState.Inside ? string.Empty
                : picture.Problem ?? (session.OwnSince is { } since && now - since >= OwnWindowAfter ? OwnWindow : string.Empty);
            return new("live", session.Title, text);
        }

        if (_pending is { } pending)
        {
            return new("starting", pending.Title, Starting);
        }

        return _failure is { } failure ? new("failed", failure.Title, failure.Text) : ScreenReport.None;
    }

    private uint? Screen(IWindowServer windows)
    {
        if (_screen != 0 && windows.Locate(_screen) is not null)
        {
            return _screen;
        }

        try
        {
            return _screen = windows.CreateHolder();
        }
        catch (InvalidOperationException)
        {
            return null;
        }
    }

    // Puts the screen into the holder of the page, where the page says it is. The page speaks in its own pixels.
    // One that is only watched goes beside the page, where its parent cuts all of it off: a window filling the screen
    // draws the page itself, so nothing inside it can be put beneath what it draws.
    private bool Arrange(IWindowServer windows, uint pageHolder, bool isAside)
    {
        var rect = _place!.Value.Rect;
        if (windows.Locate(pageHolder) is not { } page || windows.Locate(_screen) is not { } screen
            || !(rect.ViewWidth >= 1) || !(rect.ViewHeight >= 1))
        {
            return false;
        }

        // One scale for both directions, which zoom and screen scaling keep. What is left over in height is what
        // the browser itself shows above the page, such as a bar with a message.
        var scale = page.Width / rect.ViewWidth;
        var above = Math.Max(0, page.Height - (rect.ViewHeight * scale));
        var x = Pixels(rect.X * scale);
        var y = Pixels(above + (rect.Y * scale));
        var width = Pixels(rect.Width * scale);
        var height = Pixels(rect.Height * scale);
        if (width < SmallestSize || height < SmallestSize)
        {
            return false;
        }

        var parent = pageHolder;
        if (isAside)
        {
            if (windows.Aside(width, height) is var aside and not 0)
            {
                (parent, x, y) = (aside, 0, 0);
            }
            else
            {
                (x, y) = (page.Width + 16, 0);
            }
        }

        if (screen.Parent != parent && !windows.Reparent(_screen, parent, x, y))
        {
            return false;
        }

        if ((screen.X, screen.Y, screen.Width, screen.Height) != (x, y, width, height))
        {
            windows.MoveResize(_screen, x, y, width, height);
        }

        return true;
    }

    // What the window system cannot express is bounded; what reaches beyond the page is cut off by its holder.
    private static int Pixels(double value) => double.IsFinite(value) ? (int)Math.Round(Math.Clamp(value, -16000, 16000)) : 0;

    private void Show(IWindowServer windows, uint pageHolder, bool isShown, bool isWatched)
    {
        if (_screen == 0 || windows.Locate(_screen) is not { } screen)
        {
            return;
        }

        if (isWatched)
        {
            // Out of sight (see Arrange). On X a window keeps its contents there only where somebody redirects it,
            // which is what the reader of them does.
            if (!screen.IsMapped)
            {
                windows.Map(_screen);
            }

            return;
        }

        if (!isShown)
        {
            if (screen.IsMapped)
            {
                windows.Unmap(_screen);
            }

            return;
        }

        if (!screen.IsMapped)
        {
            windows.Map(_screen);
        }

        // The window of a browser that was started anew comes in above it.
        if (windows.ChildrenOf(pageHolder) is { Count: > 0 } inside && inside[^1] != _screen)
        {
            windows.Raise(_screen);
        }
    }

    // The keyboard goes to the stream while Meerkat has it and the pointer is over the picture, as on the tab of
    // Moonlight. The browser beside it takes the keyboard for itself, so it is not left to the X server.
    private void Keyboard(IWindowServer windows, uint pageHolder, StreamPicture picture, bool isShown)
    {
        var window = picture.Window;
        if (!isShown || window == 0 || !IsPointerOver(windows, window))
        {
            GiveFocusBack(windows, window, pageHolder);
            return;
        }

        var focus = windows.InputFocus();
        if (focus != window && focus > 1 && TopOf(windows, focus) is { } top && top == TopOf(windows, _screen))
        {
            _focusBefore = focus;
            windows.GiveFocus(window);
        }
    }

    private void GiveFocusBack(IWindowServer windows, uint window, uint pageHolder)
    {
        if (_focusBefore == 0)
        {
            return;
        }

        // Only where it is still with the picture, or went to what was around it when that was hidden.
        var focus = windows.InputFocus();
        if ((focus == window || focus == _screen || focus == pageHolder) && windows.Locate(_focusBefore) is not null)
        {
            windows.GiveFocus(_focusBefore);
        }

        _focusBefore = 0;
    }

    private static bool IsPointerOver(IWindowServer windows, uint window)
    {
        var current = windows.Root;
        for (var depth = 0; depth < MostDepth; depth++)
        {
            current = windows.PointerChild(current);
            if (current == window)
            {
                return true;
            }

            if (current == 0)
            {
                break;
            }
        }

        return false;
    }

    /// <summary>The window directly on the screen that a window is in.</summary>
    private static uint? TopOf(IWindowServer windows, uint window)
    {
        for (var depth = 0; depth < MostDepth && window != windows.Root; depth++)
        {
            if (windows.Locate(window) is not { } place)
            {
                break;
            }

            if (place.Parent == windows.Root)
            {
                return window;
            }

            window = place.Parent;
        }

        return null;
    }

    // Sees what became of the stream, which this side only knows by its windows.
    private void Watch(IWindowServer windows, Session session, StreamPicture picture, DateTimeOffset now)
    {
        session.OwnSince = picture.State is PictureState.Entering or PictureState.Inside ? null : session.OwnSince ?? now;
        if (picture.HasWindow)
        {
            session.Window = picture.Window;
        }

        // A window that was minimised is not found on the screen and still there.
        var isThere = picture.HasWindow
            || (session.Window != 0 && windows.Describe(session.Window) is { } known && known.Title.EndsWith(PictureTitleEnd, StringComparison.Ordinal));
        if (isThere)
        {
            session.MissingSince = null;
            session.HasShownAnything = true;
            Insist(windows, session, now);
            return;
        }

        if (picture.HasAppeared)
        {
            session.MissingSince ??= now;
            if (session.ClosingSince is not null || now - session.MissingSince >= EndedAfter)
            {
                End();
            }

            return;
        }

        if (session.Finder!.All().Count > 0)
        {
            // It says something, or asks: it is waited for.
            session.HasShownAnything = true;
            session.MissingSince = null;
            if (session.ClosingSince is not null)
            {
                Insist(windows, session, now);
            }

            return;
        }

        session.MissingSince ??= now;
        if (session.ClosingSince is not null && session.HasShownAnything)
        {
            End();
        }
        else if (session.HasShownAnything ? now - session.MissingSince >= GoneWithoutPicture : now - session.Since >= NeverCameAfter)
        {
            var title = session.Title;
            End();
            _failure = (title, "Moonlight hat kein Bild gezeigt.", now);
        }
    }

    private bool AskToClose(Session session)
    {
        if (session.Picture!.Close())
        {
            return true;
        }

        if (_windows.Value is not { } windows)
        {
            return false;
        }

        var all = session.Finder!.All();
        foreach (var (window, _) in all)
        {
            windows.AskToClose(window);
        }

        return all.Count > 0;
    }

    // A window that was asked to close and stays: its Moonlight is told to end, and then made to.
    private void Insist(IWindowServer windows, Session session, DateTimeOffset now)
    {
        if (session.ClosingSince is not { } since)
        {
            return;
        }

        if (!session.WasAsked)
        {
            session.WasAsked = AskToClose(session);
            return;
        }

        var wanted = now - since >= CloseGrace * 2 ? 2 : now - since >= CloseGrace ? 1 : 0;
        if (wanted <= session.Ended)
        {
            return;
        }

        session.Ended = wanted;
        var window = session.Window != 0 ? session.Window : session.Finder!.All().Select(found => found.Window).FirstOrDefault();
        if (window != 0 && windows.Describe(window)?.ProcessId is { } owner && session.Finder!.IsOurs(owner) && owner != _processId)
        {
            _moonlight.End(owner, force: wanted == 2);
        }
    }

    // Without a view of the windows only the processes tell whether the stream goes on.
    private void Follow(Session session, DateTimeOffset now)
    {
        if (now - session.Since < NeverCameAfter / 3 || now - session.Checked < TimeSpan.FromSeconds(1))
        {
            return;
        }

        session.Checked = now;
        if (!_moonlight.AnyRuns())
        {
            _session = null;
        }
    }

    // The stream is over, or about to be replaced: whatever is left of its window goes back.
    private void End()
    {
        if (_session is not { } session)
        {
            return;
        }

        if (_windows.Value is { } windows)
        {
            GiveFocusBack(windows, session.Window, 0);
            if (_screen != 0 && windows.Locate(_screen) is { IsMapped: true })
            {
                windows.Unmap(_screen);
            }
        }

        session.Picture?.Release();
        _session = null;
    }

    private sealed class Session(string title, DateTimeOffset since)
    {
        public string Title { get; } = title;

        public DateTimeOffset Since { get; } = since;

        /// <summary>Null where no window can be seen.</summary>
        public StreamPicture? Picture { get; set; }

        public StreamWindowFinder? Finder { get; set; }

        /// <summary>The window of the picture as last seen.</summary>
        public uint Window { get; set; }

        public bool HasShownAnything { get; set; }

        public DateTimeOffset? MissingSince { get; set; }

        /// <summary>Since when the picture is not on the screen of the cinema.</summary>
        public DateTimeOffset? OwnSince { get; set; }

        public DateTimeOffset? ClosingSince { get; set; }

        public bool WasAsked { get; set; }

        /// <summary>How firmly Moonlight was told to end: not, asked, made.</summary>
        public int Ended { get; set; }

        public DateTimeOffset Checked { get; set; }
    }
}
