namespace Meerkat.Plugins.SystemLandscape.Cinema;

/// <summary>What a program says about one of its windows.</summary>
/// <param name="Class">Both names of the window class, joined.</param>
/// <param name="ProcessId">The process that says the window is its own; null if it does not say.</param>
/// <param name="IsViewable">Whether the window is on the screen.</param>
internal sealed record WindowInfo(string Title, string Class, int? ProcessId, bool IsViewable);

/// <summary>Where a window is, in pixels within its parent.</summary>
/// <param name="IsMapped">Whether it was asked to be shown, even if something around it is not.</param>
internal readonly record struct WindowPlace(uint Parent, int X, int Y, int Width, int Height, bool IsMapped);

/// <remarks>From the Moonlight plugin of the same author (MIT), with what the cinema screen needs on top.</remarks>
/// <summary>
/// The X server, as far as putting the window of another program into one of our own needs it. A window of
/// another program may vanish at any moment: whatever is asked about one that is gone answers so, or does nothing.
/// </summary>
internal interface IWindowServer
{
    uint Root { get; }

    /// <summary>The windows of programs that are on the screen.</summary>
    IReadOnlyList<uint> Clients();

    WindowInfo? Describe(uint window);

    WindowPlace? Locate(uint window);

    /// <summary>Where the top left corner of a window is on the screen.</summary>
    (int X, int Y) PositionOnScreen(uint window);

    /// <summary>
    /// A window of our own that holds the foreign one. It is moved into the panel and out again, with the
    /// foreign window inside, and is never destroyed while Meerkat runs.
    /// </summary>
    uint CreateHolder();

    /// <summary>
    /// A window of our own, shown where nothing of it is seen, in which the picture keeps being drawn so that it can
    /// still be read; it is at least as large as asked. 0 where a window that is cut off beside the page does that (X).
    /// </summary>
    uint Aside(int width, int height);

    /// <summary>Takes a window off the screen and tells the window manager that it is no longer its to look after.</summary>
    void Withdraw(uint window);

    /// <summary>Whether the window manager has let go of a withdrawn window.</summary>
    bool IsWithdrawn(uint window);

    /// <summary>Puts a window into another one. False if it could not be done.</summary>
    bool Reparent(uint window, uint parent, int x, int y);

    void MoveResize(uint window, int x, int y, int width, int height);

    void Map(uint window);

    void Unmap(uint window);

    /// <summary>Asks the server to put the window back on the screen should Meerkat end with the window still held.</summary>
    void Protect(uint window, bool protect);

    /// <summary>Asks the program to close the window, as its close button would.</summary>
    void AskToClose(uint window);

    /// <summary>Throws away what the server sent unasked; to be called now and then.</summary>
    void Drain();

    /// <summary>The windows directly inside another one, the topmost last.</summary>
    IReadOnlyList<uint> ChildrenOf(uint window);

    /// <summary>Puts a window above the others inside the same window.</summary>
    void Raise(uint window);

    /// <summary>The window directly inside this one that the pointer is over; 0 if it is over none.</summary>
    uint PointerChild(uint window);

    /// <summary>The window the keyboard is with: 0 for none, 1 where it follows the pointer.</summary>
    uint InputFocus();

    /// <summary>Gives a window the keyboard; it goes to the window around it should this one leave the screen.</summary>
    void GiveFocus(uint window);
}
