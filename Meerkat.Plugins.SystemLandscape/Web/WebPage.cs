namespace Meerkat.Plugins.SystemLandscape.Web;

public enum PageState
{
    /// <summary>No browser runs.</summary>
    Idle,

    /// <summary>The browser was started and has not shown its window yet.</summary>
    Starting,

    /// <summary>Its window is on the way into the tab.</summary>
    Entering,

    /// <summary>Its window is in the tab.</summary>
    Inside,

    /// <summary>Its window is on its own, because the user asked for that.</summary>
    Outside,

    /// <summary>The browser was told to end and has not yet.</summary>
    Stopping,

    /// <summary>It did not work; <see cref="WebPage.Problem"/> says why. Stays until it is tried again.</summary>
    Failed,
}

/// <summary>
/// The page of the Laborkarte in the tab: starts a browser when the tab is looked at, puts its window into the
/// holder, stops it from drawing while nobody looks and ends it after a while. Everything happens in
/// <see cref="Tick"/>, which is to be called several times a second on the UI thread; nothing waits.
/// </summary>
public sealed class WebPage
{
    internal static readonly TimeSpan SettleTime = TimeSpan.FromMilliseconds(300);
    internal static readonly TimeSpan LetGoTime = TimeSpan.FromSeconds(3);
    internal static readonly TimeSpan OverdueTime = TimeSpan.FromSeconds(30);
    internal static readonly TimeSpan PauseAfter = TimeSpan.FromMilliseconds(600);
    internal static readonly TimeSpan EndAfter = TimeSpan.FromMinutes(10);
    internal static readonly TimeSpan CoverTime = TimeSpan.FromSeconds(3);
    internal static readonly TimeSpan KeyboardTime = TimeSpan.FromSeconds(3);
    private const int MostEscapes = 5;

    private readonly IBrowser _browser;
    private readonly IWebWindows? _windows;
    private readonly TimeProvider _time;
    private readonly Lock _gate = new();

    private IBrowserProcess? _process;
    private Uri? _address;
    private string? _key;
    private nint _window;
    private DateTimeOffset _since;
    private DateTimeOffset _seen;
    private DateTimeOffset? _unwatchedSince;
    private DateTimeOffset? _keyboardUntil;
    private bool _drawing;
    private bool _fullScreen;
    private bool _covered;
    private int _escapes;
    private bool _isShutDown;
    private bool _triedAgain;

    /// <param name="browser">What shows the page.</param>
    /// <param name="windows">The windows of this desktop; null where a page cannot be put into the tab.</param>
    /// <param name="time">The clock.</param>
    public WebPage(IBrowser browser, IWebWindows? windows, TimeProvider time)
    {
        _browser = browser;
        _windows = windows;
        _time = time;
    }

    /// <summary>Raised when the state changed, on the thread that called.</summary>
    public event EventHandler? Changed;

    public PageState State { get; private set; }

    public string Problem { get; private set; } = string.Empty;

    /// <summary>The window to put into the panel; 0 until a browser was started for the first time.</summary>
    public nint Holder { get; private set; }

    /// <summary>The window of the browser while the page has a window of its own on the desktop, also one that fills the screen; otherwise 0.</summary>
    public nint OwnWindow => State == PageState.Outside ? _window : 0;

    /// <summary>
    /// Whether the holder is to stay on view although the page is not in it: on the way into the full screen and back
    /// it shows the last picture of the page, so that nothing else appears in between.
    /// </summary>
    public bool IsCovered => _covered && State is PageState.Outside or PageState.Entering;

    /// <summary>Raised before the browser is ended, so that what was put into its window can be taken out first.</summary>
    public event EventHandler? Ending;

    public string HandleKind => _windows?.HandleKind ?? string.Empty;

    /// <summary>Whether this desktop can show a page in the tab at all.</summary>
    public bool IsSupported => _windows is not null;

    public bool HasBrowser => _browser.IsInstalled;

    /// <summary>Whether the Laborkarte answers. Without that no browser is started, as it could only show an error.</summary>
    public bool Available { get; set; }

    /// <summary>Whether the tab is being looked at: it is the chosen one and the panel is open.</summary>
    public bool Watched { get; set; }

    /// <summary>Says which page to show. Another address or key ends the browser; the next look starts one on it.</summary>
    public void Point(Uri? address, string? accessKey)
    {
        if (address == _address && accessKey == _key)
        {
            return;
        }

        _address = address;
        _key = accessKey;
        Restart();
    }

    public void Tick()
    {
        var before = (State, Problem, Holder, IsCovered);
        lock (_gate)
        {
            if (!_isShutDown)
            {
                Step();
            }
        }

        if (before != (State, Problem, Holder, IsCovered))
        {
            Changed?.Invoke(this, EventArgs.Empty);
        }
    }

    /// <summary>Loads the page anew, with a new browser.</summary>
    public void Restart()
    {
        var before = State;
        lock (_gate)
        {
            Problem = string.Empty;
            _triedAgain = false;
            if (_process is null)
            {
                State = PageState.Idle;
            }
            else
            {
                Stop();
            }
        }

        if (before != State)
        {
            Changed?.Invoke(this, EventArgs.Empty);
        }
    }

    public void PopOut()
    {
        lock (_gate)
        {
            if (State != PageState.Inside || _windows is null)
            {
                return;
            }

            _windows.SetRunning(_window, true);
            _drawing = true;
            _windows.Release(_window);
            _fullScreen = false;
            _covered = false;
            _keyboardUntil = null;
            State = PageState.Outside;
            _since = _time.GetUtcNow();
        }

        Changed?.Invoke(this, EventArgs.Empty);
    }

    public void PopIn()
    {
        lock (_gate)
        {
            if (State != PageState.Outside || _windows is null || !_windows.Exists(_window))
            {
                return;
            }

            _escapes = 0;
            BeginEntering();
        }

        Changed?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>Ends the browser for good, for when the widget stops or Meerkat ends. May be called from any thread.</summary>
    public void Shutdown()
    {
        lock (_gate)
        {
            _isShutDown = true;
            EndBrowser();
        }
    }

    /// <summary>Lets a page that was shut down be used again, when the widget is started again.</summary>
    public void Revive()
    {
        lock (_gate)
        {
            _isShutDown = false;
            if (_process is not null)
            {
                State = PageState.Stopping;
            }
        }
    }

    private void Step()
    {
        var now = _time.GetUtcNow();

        // Read on every step, whether it matters or not: what the desktop tells must not pile up.
        var asked = _windows?.TakeFullScreenRequest(_window);
        switch (State)
        {
            case PageState.Idle:
                if (Watched && Available && _address is not null && _windows is not null && _browser.IsInstalled)
                {
                    Begin(now);
                }

                break;
            case PageState.Starting:
                Search(now);
                break;
            case PageState.Entering:
                Enter(now);
                break;
            case PageState.Inside:
                Hold(now, asked);
                break;
            case PageState.Outside:
                if (_process!.HasExited || !_windows!.Exists(_window))
                {
                    // The user closed the window: the page comes back into the tab when it is looked at.
                    Stop();
                }
                else if (_fullScreen && asked == false)
                {
                    // The page has left the screen it filled from the tab, so that is where it returns to.
                    _escapes = 0;
                    BeginEntering();
                    _covered = true;
                }
                else
                {
                    // The window that was just made to fill the screen still needs the keyboard.
                    if (_keyboardUntil is { } until && (_windows.FocusFullScreen(_window, Holder) || now >= until))
                    {
                        _keyboardUntil = null;
                    }

                    // Should the window not fill the screen after all, the tab has to say where the page is.
                    if (_covered && now - _since >= CoverTime)
                    {
                        _covered = false;
                    }
                }

                break;
            case PageState.Stopping:
                if (_process is null || _process.HasExited)
                {
                    _process = null;
                    _window = 0;
                    State = Problem.Length > 0 ? PageState.Failed : PageState.Idle;
                }

                break;
            default:
                break;
        }
    }

    private void Begin(DateTimeOffset now)
    {
        try
        {
            Holder = _windows!.Holder();
            _process = _browser.Start(_address!, _key);
        }
        catch (Exception exception) when (exception is BrowserException or InvalidOperationException)
        {
            Problem = exception.Message;
            State = PageState.Failed;
            return;
        }

        _window = 0;
        _escapes = 0;
        _unwatchedSince = null;
        _since = now;
        State = PageState.Starting;
    }

    private void Search(DateTimeOffset now)
    {
        if (_process!.HasExited)
        {
            if (!_triedAgain)
            {
                // A browser that has just been updated, or whose last run is still ending, leaves at once the first time.
                _triedAgain = true;
                Stop();
                return;
            }

            Fail("Der Browser für die Karte hat sich gleich wieder beendet. Vielleicht verbietet eine Richtlinie dieses Computers, ihn so zu starten.");
            return;
        }

        if (_window == 0)
        {
            _window = _windows!.Find(_process);
            _seen = now;
            if (_window == 0 && now - _since >= OverdueTime)
            {
                Fail("Der Browser für die Karte hat kein Fenster gezeigt.");
            }

            return;
        }

        if (!_windows!.Exists(_window))
        {
            _window = 0;
        }
        else if (now - _seen >= SettleTime)
        {
            // Taken a moment after it appeared: the browser is still setting up a window it has just shown.
            BeginEntering();
        }
    }

    private void BeginEntering()
    {
        _keyboardUntil = null;
        _fullScreen = false;
        _covered = false;
        State = PageState.Entering;
        _since = _time.GetUtcNow();
        _windows!.BeginAdopt(_window);
    }

    private void Enter(DateTimeOffset now)
    {
        if (_process!.HasExited)
        {
            Fail("Der Browser für die Karte wurde beendet.");
            return;
        }

        Holder = _windows!.Holder();
        switch (_windows.Adopt(_window, Holder, now - _since >= LetGoTime))
        {
            case AdoptStep.Done:
                State = PageState.Inside;
                _covered = false;
                _drawing = true;
                _triedAgain = false;
                _keyboardUntil = now + KeyboardTime;
                break;
            case AdoptStep.Failed:
                Fail("Das Fenster des Browsers ließ sich nicht in den Reiter setzen.");
                break;
            default:
                break;
        }
    }

    private void Hold(DateTimeOffset now, bool? asked)
    {
        if (_process!.HasExited)
        {
            Fail("Der Browser für die Karte wurde beendet.");
            return;
        }

        if (!_windows!.Exists(_window))
        {
            // The window went with something around it, or the browser made another one: start over.
            Stop();
            return;
        }

        if (!_windows.Keep(_window, Holder))
        {
            if (++_escapes > MostEscapes)
            {
                Fail("Das Fenster des Browsers bleibt nicht im Reiter.");
            }
            else
            {
                BeginEntering();
            }

            return;
        }

        if (asked == true)
        {
            // The browser cannot fill the screen with a window that is inside another one.
            _windows.SetRunning(_window, true);
            _drawing = true;
            _windows.ShowFullScreen(_window, Holder);
            _fullScreen = true;
            _covered = true;
            State = PageState.Outside;
            _since = now;
            _keyboardUntil = now + KeyboardTime;
            return;
        }

        // Only once the tab has shown the holder is there a window of Meerkat to give the keyboard back to.
        if (_keyboardUntil is { } due && (!Watched || _windows.ReturnKeyboard(_window, Holder) || now >= due))
        {
            _keyboardUntil = null;
        }

        if (Watched && Available)
        {
            _unwatchedSince = null;
            if (!_drawing)
            {
                _windows.SetRunning(_window, true);
                _drawing = true;
            }

            return;
        }

        _unwatchedSince ??= now;
        if (now - _unwatchedSince >= EndAfter)
        {
            Stop();
        }
        else if (_drawing && now - _unwatchedSince >= PauseAfter)
        {
            _windows.SetRunning(_window, false);
            _drawing = false;
        }
    }

    private void Fail(string problem)
    {
        Problem = problem;
        EndBrowser();
        State = PageState.Stopping;
    }

    private void Stop()
    {
        EndBrowser();
        State = PageState.Stopping;
    }

    private void EndBrowser()
    {
        if (_process is null)
        {
            return;
        }

        Ending?.Invoke(this, EventArgs.Empty);
        _process.Stop();
    }
}
