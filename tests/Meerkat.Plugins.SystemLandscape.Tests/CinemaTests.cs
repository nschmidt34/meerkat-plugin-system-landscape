using Meerkat.Plugins.SystemLandscape.Cinema;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>The screen of the cinema on a made-up X server: where the picture goes, and when it goes back.</summary>
public class CinemaTests
{
    private const int Meerkat = 1000;
    private const int Moonlight = 2000;

    private sealed class Rig
    {
        public Rig(bool hasXServer = true)
        {
            Setup.HasXServer = hasXServer;
            Setup.Processes.Known[Moonlight] = (Meerkat, "moonlight");
            Page = X.CreateHolder();
            X.MoveResize(Page, 0, 0, 1000, 600);
            Browser = X.Inside(Page);
            Cinema = new CinemaScreen(Setup.XServer, Setup.Processes, Setup.Moonlight, Setup.Time, Meerkat);
        }

        public Setup Setup { get; } = new();

        public FakeXServer X => Setup.X;

        public uint Page { get; }

        public FakeWindow Browser { get; }

        public CinemaScreen Cinema { get; }

        public PagePlace Where { get; set; } = PagePlace.Shown;

        /// <summary>The window the page is in; the holder of the tab unless said otherwise.</summary>
        public uint? Holding { get; set; }

        /// <summary>What the page says, again and again, while time passes; null says nothing.</summary>
        public bool? Visible { get; set; } = true;

        public void Run(double seconds)
        {
            for (var tick = 0; tick < seconds * 10; tick++)
            {
                Setup.Time.Advance(TimeSpan.FromMilliseconds(100));
                if (Visible is { } visible)
                {
                    Cinema.Place(new ScreenRect(50, 40, 300, 170, 500, 300), visible);
                }

                Cinema.Tick(Holding ?? Page, Where);
            }
        }

        public void Start(bool succeeded = true)
        {
            var ticket = Cinema.Expect("Desktop · tower");
            Cinema.Started(ticket, succeeded);
        }

        /// <summary>Moonlight shows its picture and time passes.</summary>
        public FakeWindow Appear(double seconds = 2)
        {
            var window = X.Add("TOWER - Moonlight", Moonlight);
            Run(seconds);
            return window;
        }

        public uint ScreenOf(FakeWindow picture) => picture.Parent;
    }

    [Fact]
    public void Picture_IsLaidOverThePageWhereThePageSays()
    {
        var rig = new Rig();
        Assert.Equal(ScreenReport.None, rig.Cinema.Report);
        rig.Start();
        rig.Run(1);
        Assert.Equal(new ScreenReport("starting", "Desktop · tower", "Moonlight startet …"), rig.Cinema.Report);

        var picture = rig.Appear();

        Assert.Equal(new ScreenReport("live", "Desktop · tower", string.Empty), rig.Cinema.Report);
        var screen = rig.X.All[rig.ScreenOf(picture)];
        Assert.Equal(rig.Page, screen.Parent);

        // The page is 500 by 300 of its own pixels and twice that on the screen.
        Assert.Equal((100, 80, 600, 340), (screen.X, screen.Y, screen.Width, screen.Height));
        Assert.Equal((0, 0, 600, 340), (picture.X, picture.Y, picture.Width, picture.Height));
        Assert.True(screen.IsMapped);
        Assert.True(picture.IsMapped);
        Assert.Equal([rig.Browser.Id, screen.Id], rig.X.ChildrenOf(rig.Page));
        Assert.Contains(picture.Id, rig.X.Protected);
    }

    [Fact]
    public void Screen_IsPlacedBelowWhatTheBrowserShowsAboveThePage()
    {
        var rig = new Rig { Visible = null };
        rig.Start();
        var picture = rig.Appear();

        // A page of 500 by 270 in a window of 1000 by 600: the upper 60 pixels are the browser's.
        rig.Cinema.Place(new ScreenRect(50, 40, 300, 170, 500, 270), true);
        rig.Run(1.5);

        var screen = rig.X.All[rig.ScreenOf(picture)];
        Assert.Equal((100, 140, 600, 340), (screen.X, screen.Y, screen.Width, screen.Height));
    }

    [Fact]
    public void Screen_StaysAboveABrowserThatComesAnew()
    {
        var rig = new Rig();
        rig.Start();
        var screen = rig.ScreenOf(rig.Appear());

        rig.X.Inside(rig.Page);
        rig.Run(0.2);

        Assert.Equal(screen, rig.X.ChildrenOf(rig.Page)[^1]);
    }

    [Fact]
    public void Screen_StaysMappedBesideThePageWhileThePageWatchesIt()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        var screen = rig.X.All[rig.ScreenOf(picture)];
        rig.Visible = null;

        rig.Cinema.Place(new ScreenRect(50, 40, 300, 170, 500, 300), visible: false, watch: true);
        rig.Run(0.5);

        Assert.True(screen.IsMapped);
        Assert.True(picture.IsMapped);
        Assert.True(screen.X >= rig.X.All[rig.Page].Width);
        Assert.Equal((600, 340), (screen.Width, screen.Height));

        // Looked at head on again, it is where the page says.
        rig.Cinema.Place(new ScreenRect(50, 40, 300, 170, 500, 300), visible: true);
        rig.Run(0.5);

        Assert.True(screen.IsMapped);
        Assert.Equal((100, 80, 600, 340), (screen.X, screen.Y, screen.Width, screen.Height));

        // And gone when the page no longer watches.
        rig.Cinema.Place(new ScreenRect(50, 40, 300, 170, 500, 300), visible: false);
        rig.Run(0.5);

        Assert.False(screen.IsMapped);
    }

    [Fact]
    public void Screen_GoesIntoAWindowOutOfSightWhereACutOffOneKeepsNothing()
    {
        var rig = new Rig();
        rig.X.OutOfSight = rig.X.CreateHolder();
        rig.Start();
        var picture = rig.Appear();
        var screen = rig.X.All[rig.ScreenOf(picture)];
        rig.Visible = null;

        rig.Cinema.Place(new ScreenRect(50, 40, 300, 170, 500, 300), visible: false, watch: true);
        rig.Run(0.5);

        Assert.True(screen.IsMapped);
        Assert.Equal(rig.X.OutOfSight, screen.Parent);
        Assert.Equal((0, 0, 600, 340), (screen.X, screen.Y, screen.Width, screen.Height));
        Assert.Equal(screen.Id, picture.Parent);

        rig.Cinema.Place(new ScreenRect(50, 40, 300, 170, 500, 300), visible: true);
        rig.Run(0.5);

        Assert.Equal(rig.Page, screen.Parent);
        Assert.Equal((100, 80, 600, 340), (screen.X, screen.Y, screen.Width, screen.Height));
    }

    [Fact]
    public void WindowsOfOurOwn_AreMovedIntoThePageAsideAndAwayAgain()
    {
        // Real windows, so only where there are some to be had.
        if (Win32WindowServer.TryConnect() is not { } windows)
        {
            return;
        }

        var (page, screen) = (windows.CreateHolder(), windows.CreateHolder());
        Assert.True(windows.Reparent(screen, page, 10, 20));
        Assert.Equal(new WindowPlace(page, 10, 20, 640, 360, false), windows.Locate(screen));

        windows.Map(screen);
        Assert.True(windows.Locate(screen)!.Value.IsMapped);
        Assert.Equal([screen], windows.ChildrenOf(page));

        var aside = windows.Aside(320, 180);
        Assert.True(windows.Reparent(screen, aside, 0, 0));
        Assert.Equal(aside, windows.Locate(screen)!.Value.Parent);
        Assert.True(windows.Locate(aside)!.Value.X + windows.Locate(aside)!.Value.Width <= 0);

        // Out of everything: it stays a child of a window that is never shown.
        Assert.True(windows.Reparent(screen, windows.Root, 0, 0));
        Assert.NotEqual(windows.Root, windows.Locate(screen)!.Value.Parent);
    }

    [Fact]
    public void Screen_IsHiddenAsThePageSaysAndWhenItFallsSilentOrIsNotLookedAt()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        var screen = rig.X.All[rig.ScreenOf(picture)];

        rig.Visible = false;
        rig.Run(0.2);
        Assert.False(screen.IsMapped);

        rig.Visible = true;
        rig.Run(0.2);
        Assert.True(screen.IsMapped);

        rig.Visible = null;
        rig.Run(5.5);
        Assert.True(screen.IsMapped);
        rig.Run(1);
        Assert.False(screen.IsMapped);

        rig.Visible = true;
        rig.Where = PagePlace.Away;
        rig.Run(0.2);
        Assert.False(screen.IsMapped);

        // Hidden is not given back, and not ended.
        Assert.Equal(screen.Id, picture.Parent);
        Assert.Empty(rig.X.AskedToClose);
        Assert.Equal("live", rig.Cinema.Report.State);
    }

    [Fact]
    public void Picture_StaysInItsOwnWindowWhileNoPageOfTheTabAsksForIt()
    {
        var rig = new Rig { Visible = null };
        rig.Start();

        var picture = rig.Appear(5);

        Assert.True(picture.IsManaged);
        Assert.Equal(new ScreenReport("live", "Desktop · tower", "Das Bild ist in einem eigenen Fenster."), rig.Cinema.Report);

        rig.Visible = true;
        rig.Run(2);
        Assert.Equal(rig.Page, rig.X.All[picture.Parent].Parent);
        Assert.Equal(string.Empty, rig.Cinema.Report.Text);
    }

    [Fact]
    public void Picture_GoesAlongIntoAWindowOfThePagesOwn()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        var screen = rig.X.All[picture.Parent];
        var window = rig.X.CreateHolder();
        rig.X.MoveResize(window, 80, 80, 1500, 900);

        rig.Holding = window;
        rig.Where = PagePlace.PoppedOut;
        rig.Run(1);

        Assert.Equal(window, screen.Parent);
        Assert.True(screen.IsMapped);
        Assert.False(picture.IsManaged);
        Assert.Equal((150, 120, 900, 510), (screen.X, screen.Y, screen.Width, screen.Height));
        Assert.Equal(string.Empty, rig.Cinema.Report.Text);

        rig.Holding = null;
        rig.Where = PagePlace.Shown;
        rig.Run(1);
        Assert.Equal(rig.Page, screen.Parent);
    }

    [Fact]
    public void Leave_TakesTheScreenOutBeforeTheWindowOfThePageGoes()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        var screen = rig.X.All[picture.Parent];

        rig.Cinema.Leave();

        Assert.Equal(rig.X.Root, screen.Parent);
        Assert.False(screen.IsMapped);
        Assert.Equal(screen.Id, picture.Parent);
        Assert.Equal("live", rig.Cinema.Report.State);
    }

    [Fact]
    public void Release_GivesTheWindowBackAndTheStreamGoesOn()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        var screen = rig.X.All[picture.Parent];

        rig.Cinema.Release();

        Assert.True(picture.IsManaged);
        Assert.True(picture.IsMapped);
        Assert.DoesNotContain(picture.Id, rig.X.Protected);
        Assert.Equal(rig.X.Root, screen.Parent);
        Assert.False(screen.IsMapped);
        Assert.Empty(rig.X.AskedToClose);
        Assert.Empty(rig.Setup.Moonlight.Ended);
        Assert.Equal("none", rig.Cinema.Report.State);
    }

    [Fact]
    public void AStreamThatEndsClearsTheScreen()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        var screen = rig.X.All[picture.Parent];

        rig.X.Destroy(picture.Id);
        rig.Run(4);

        Assert.Equal("none", rig.Cinema.Report.State);
        Assert.False(screen.IsMapped);
    }

    [Fact]
    public void Stop_AsksTheWindowToCloseAndInsistsWhereItStays()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();

        Assert.True(rig.Cinema.Stop(out _));

        Assert.Equal([picture.Id], rig.X.AskedToClose);
        rig.Run(4);
        Assert.Empty(rig.Setup.Moonlight.Ended);
        Assert.Equal("Der Stream wird beendet …", rig.Cinema.Report.Text);
        rig.Run(2);
        Assert.Equal([(Moonlight, false)], rig.Setup.Moonlight.Ended);
        rig.Run(5);
        Assert.Equal([(Moonlight, false), (Moonlight, true)], rig.Setup.Moonlight.Ended);

        rig.X.Destroy(picture.Id);
        rig.Run(0.2);
        Assert.Equal("none", rig.Cinema.Report.State);
    }

    [Fact]
    public void Stop_BeforeThePictureClosesWhatMoonlightShows()
    {
        var rig = new Rig();
        rig.Start();
        var saying = rig.X.Add("Moonlight", Moonlight);
        rig.Run(1);

        Assert.True(rig.Cinema.Stop(out _));

        Assert.Equal([saying.Id], rig.X.AskedToClose);
        rig.X.Destroy(saying.Id);
        rig.Run(0.2);
        Assert.Equal("none", rig.Cinema.Report.State);
    }

    [Fact]
    public void AStreamThatNeverShowsAPictureFails()
    {
        var rig = new Rig();
        rig.Start();
        rig.Run(29);
        Assert.Equal("starting", rig.Cinema.Report.State);

        rig.Run(2);

        Assert.Equal(new ScreenReport("failed", "Desktop · tower", "Moonlight hat kein Bild gezeigt."), rig.Cinema.Report);
        rig.Run(61);
        Assert.Equal("none", rig.Cinema.Report.State);
    }

    [Fact]
    public void WhatMoonlightSaysIsWaitedForAndItsEndWithoutAPictureFails()
    {
        var rig = new Rig();
        rig.Start();
        var saying = rig.X.Add("Moonlight", Moonlight);
        rig.Run(60);
        Assert.Equal("starting", rig.Cinema.Report.State);

        rig.X.Destroy(saying.Id);
        rig.Run(6);

        Assert.Equal("failed", rig.Cinema.Report.State);
    }

    [Fact]
    public void WindowsOfOthersAreLeftAlone()
    {
        var rig = new Rig();
        var before = rig.X.Add("OLD - Moonlight", Moonlight);
        rig.Start();
        rig.Setup.Processes.Known[3000] = (1, "moonlight");
        var other = rig.X.Add("ELSE - Moonlight", 3000);
        rig.Run(3);

        Assert.True(before.IsManaged);
        Assert.True(other.IsManaged);
        Assert.Equal("starting", rig.Cinema.Report.State);
    }

    [Fact]
    public void AStartThatFailedLeavesTheScreenAsItWas()
    {
        var rig = new Rig();
        rig.Start(succeeded: false);
        Assert.Equal("none", rig.Cinema.Report.State);

        rig.Start();
        var picture = rig.Appear();
        rig.Start(succeeded: false);
        rig.Run(1);

        Assert.Equal("live", rig.Cinema.Report.State);
        Assert.Equal(rig.Page, rig.X.All[picture.Parent].Parent);
    }

    [Fact]
    public void Keyboard_GoesToThePictureUnderThePointerAndBack()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        rig.X.Focus = rig.Browser.Id;

        rig.X.Pointed = picture.Id;
        rig.Run(0.2);
        Assert.Equal(picture.Id, rig.X.Focus);

        rig.X.Pointed = rig.Browser.Id;
        rig.Run(0.2);
        Assert.Equal(rig.Browser.Id, rig.X.Focus);
    }

    [Fact]
    public void Keyboard_IsNotTakenFromAnotherProgram()
    {
        var rig = new Rig();
        rig.Start();
        var picture = rig.Appear();
        var editor = rig.X.Add("Editor", 3000, "editor");
        rig.X.Focus = editor.Id;

        rig.X.Pointed = picture.Id;
        rig.Run(0.2);

        Assert.Equal(editor.Id, rig.X.Focus);
    }

    [Fact]
    public void WithoutAnXServerThePictureIsInItsOwnWindowWhileMoonlightRuns()
    {
        var rig = new Rig(hasXServer: false);
        rig.Start();
        rig.Run(20);
        Assert.Equal(new ScreenReport("live", "Desktop · tower", "Das Bild ist in einem eigenen Fenster."), rig.Cinema.Report);

        rig.Setup.Moonlight.Runs = false;
        rig.Run(2);

        Assert.Equal("none", rig.Cinema.Report.State);
    }

    [Fact]
    public void WithoutAnXServerStopClosesMoonlight()
    {
        var rig = new Rig(hasXServer: false);
        rig.Start();

        Assert.True(rig.Cinema.Stop(out _));

        Assert.Equal(1, rig.Setup.Moonlight.CloseCalls);
        Assert.Equal("none", rig.Cinema.Report.State);
    }

    [Fact]
    public Task TheWidget_GivesTheWindowBackWhenItStops() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Processes.Known[Moonlight] = (Environment.ProcessId, "moonlight");
        var widget = setup.Create();
        await widget.StartAsync(CancellationToken.None);
        widget.Cinema.Started(widget.Cinema.Expect("Desktop"), succeeded: true);
        var picture = setup.X.Add("TOWER - Moonlight", Moonlight);
        var page = setup.X.CreateHolder();
        for (var tick = 0; tick < 30; tick++)
        {
            setup.Time.Advance(TimeSpan.FromMilliseconds(100));
            widget.Cinema.Place(new ScreenRect(0, 0, 300, 170, 640, 360), true);
            widget.Cinema.Tick(page, PagePlace.Shown);
        }

        Assert.False(picture.IsManaged);

        await widget.StopAsync(CancellationToken.None);

        Assert.True(picture.IsManaged);
        Assert.Empty(setup.X.AskedToClose);
    });
}
