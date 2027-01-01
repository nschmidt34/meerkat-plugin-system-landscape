namespace Meerkat.Plugins.SystemLandscape.Web;

/// <summary>How far it is with putting the window of the browser into the tab.</summary>
public enum AdoptStep
{
    Wait,
    Done,
    Failed,
}

/// <summary>
/// The windows of this desktop, as far as showing the window of a browser inside a window of Meerkat needs
/// them: X11 on Linux (on a Wayland desktop that is XWayland) and Win32 on Windows. A window of another program
/// may vanish at any moment: whatever is asked about one that is gone answers so, or does nothing.
/// All members are called on the UI thread.
/// </summary>
public interface IWebWindows
{
    /// <summary>What Avalonia calls a handle of these windows: "XID" or "HWND".</summary>
    string HandleKind { get; }

    /// <summary>
    /// The window of our own that holds the one of the browser. It is made once and moved into the panel and out
    /// again with the page inside; asked again, the same one comes back unless the system has taken it away.
    /// </summary>
    nint Holder();

    /// <summary>A window on the screen that belongs to the browser that was started; 0 while there is none.</summary>
    nint Find(IBrowserProcess process);

    bool Exists(nint window);

    /// <summary>Takes the window off the screen, so that it can be put into the holder.</summary>
    void BeginAdopt(nint window);

    /// <summary>Puts the window into the holder, if it can be done by now. To be asked again while the answer is to wait.</summary>
    /// <param name="window">The window of the browser.</param>
    /// <param name="holder">The window to put it into.</param>
    /// <param name="late">Whether this has been waited for a while already.</param>
    AdoptStep Adopt(nint window, nint holder, bool late);

    /// <summary>Keeps the page filling the holder. False if the window is no longer in it.</summary>
    bool Keep(nint window, nint holder);

    /// <summary>Tells the browser whether its page is being looked at. A page that is not stops drawing.</summary>
    void SetRunning(nint window, bool running);

    /// <summary>Makes the window a window of its own on the screen again.</summary>
    void Release(nint window);

    /// <summary>
    /// What the page in this window has asked for since the last call: true to fill the screen, false to stop
    /// filling it, null if it has asked for nothing. On X11 the browser asks the window manager, which is overheard; on
    /// Windows the page says so in the title of its window.
    /// </summary>
    bool? TakeFullScreenRequest(nint window);

    /// <summary>
    /// Takes the window out of the holder and lets it fill the screen. The holder keeps showing the last picture of
    /// it, for the moment the browser needs to draw the large one.
    /// </summary>
    void ShowFullScreen(nint window, nint holder);

    /// <summary>
    /// Gives the keyboard back to the window of Meerkat that holds the page, if taking the window of the browser
    /// into the holder left it with no window of any program; from there keys reach the page under the pointer.
    /// False while the holder is not on the screen yet and it is worth asking again.
    /// </summary>
    bool ReturnKeyboard(nint window, nint holder);

    /// <summary>
    /// Gives the window that fills the screen the keyboard and keeps the window of Meerkat, which holds the holder,
    /// from lying over it: some window managers leave it there otherwise. True once that is so or the window is
    /// gone, false while it is worth asking again.
    /// </summary>
    bool FocusFullScreen(nint window, nint holder);
}
