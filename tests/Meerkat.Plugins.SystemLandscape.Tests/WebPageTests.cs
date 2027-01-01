using Meerkat.Plugins.SystemLandscape.Web;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>When a browser is started, held, paused and ended. Browser, desktop and clock are stand-ins.</summary>
public class WebPageTests
{
    private static readonly Uri Address = new("http://127.0.0.1:8790/");

    private readonly FakeBrowser _browser = new();
    private readonly FakeWindows _windows = new();
    private readonly FakeTime _time = new(Setup.Start);
    private readonly WebPage _page;

    public WebPageTests()
    {
        _page = new WebPage(_browser, _windows, _time) { Available = true, Watched = true };
        _page.Point(Address, null);
    }

    [Fact]
    public void TheCookiesOfTheProfile_GoWithARemovedKey_AndStayOtherwise()
    {
        var profile = Directory.CreateTempSubdirectory("system-landscape-test-").FullName;
        try
        {
            var network = Directory.CreateDirectory(Path.Combine(profile, "Default", "Network")).FullName;
            var cookies = Path.Combine(network, "Cookies");
            File.WriteAllText(cookies, "x");

            SystemBrowser.ForgetKeyCookie(profile, hasKey: false);
            Assert.True(File.Exists(cookies));

            SystemBrowser.ForgetKeyCookie(profile, hasKey: true);
            Assert.True(File.Exists(cookies));

            SystemBrowser.ForgetKeyCookie(profile, hasKey: false);
            Assert.False(File.Exists(cookies));

            File.WriteAllText(cookies, "x");
            SystemBrowser.ForgetKeyCookie(profile, hasKey: false);
            Assert.True(File.Exists(cookies));
        }
        finally
        {
            Directory.Delete(profile, recursive: true);
        }
    }

    private void Tick(double seconds = 0.5)
    {
        _time.Advance(TimeSpan.FromSeconds(seconds));
        _page.Tick();
    }

    private void GetInside()
    {
        for (var i = 0; i < 5 && _page.State != PageState.Inside; i++)
        {
            Tick();
        }

        Assert.Equal(PageState.Inside, _page.State);
    }

    [Theory]
    [InlineData(false, true)]
    [InlineData(true, false)]
    public void NothingIsStarted_WhileNobodyLooksOrTheServiceIsGone(bool watched, bool available)
    {
        _page.Watched = watched;
        _page.Available = available;

        Tick();
        Tick();

        Assert.Empty(_browser.Started);
    }

    [Fact]
    public void NothingIsStarted_WithoutAnAddressABrowserOrADesktop()
    {
        _page.Point(null, null);
        Tick();
        _browser.IsInstalled = false;
        _page.Point(Address, null);
        Tick();
        var without = new WebPage(new FakeBrowser(), null, _time) { Available = true, Watched = true };
        without.Point(Address, null);
        without.Tick();

        Assert.Empty(_browser.Started);
        Assert.False(without.IsSupported);
        Assert.Equal(PageState.Idle, without.State);
    }

    [Fact]
    public void TheWindow_IsFoundWithdrawnAndTakenIntoTheHolder()
    {
        Tick();
        Assert.Equal(PageState.Starting, _page.State);
        Assert.Equal(7, _page.Holder);
        Tick();
        Tick();
        Assert.Equal(PageState.Entering, _page.State);
        Tick();

        Assert.Equal(PageState.Inside, _page.State);
        Assert.Equal(["withdraw", "adopt"], _windows.Done);
    }

    [Fact]
    public void ABrowserWithoutAWindow_IsEndedAfterAWhile()
    {
        _windows.Window = 0;
        Tick();

        Tick(31);

        Assert.True(_browser.Last.WasStopped);
        _browser.Last.HasExited = true;
        Tick();
        Assert.Equal(PageState.Failed, _page.State);
        Assert.Contains("kein Fenster", _page.Problem, StringComparison.Ordinal);
    }

    [Fact]
    public void ABrowserThatEndsAtOnce_IsTriedOnceMore()
    {
        Tick();
        _browser.Last.HasExited = true;

        Tick();
        Tick();
        Tick();

        Assert.Equal(2, _browser.Started.Count);
        GetInside();
    }

    [Fact]
    public void ABrowserThatEndsAtOnceTwice_IsAFailureThatStays()
    {
        Tick();
        for (var i = 0; i < 12; i++)
        {
            _browser.Last.HasExited = true;
            Tick();
        }

        Assert.Equal(PageState.Failed, _page.State);
        Assert.Contains("gleich wieder beendet", _page.Problem, StringComparison.Ordinal);
        Assert.Equal(2, _browser.Started.Count);
    }

    [Fact]
    public void AfterAFailure_ARestartTriesAgain()
    {
        _browser.Refuses = "no";
        Tick();
        Assert.Equal(PageState.Failed, _page.State);
        _browser.Refuses = null;

        _page.Restart();
        Tick();

        Assert.Equal(PageState.Starting, _page.State);
        Assert.Empty(_page.Problem);
    }

    [Fact]
    public void AWindowThatCannotBeTaken_EndsTheBrowser()
    {
        _windows.NextAdopt = AdoptStep.Failed;
        for (var i = 0; i < 4; i++)
        {
            Tick();
        }

        Assert.True(_browser.Last.WasStopped);
        Assert.Contains("in den Reiter", _page.Problem, StringComparison.Ordinal);
    }

    [Fact]
    public void LookingAway_PausesThePageAfterAMoment_AndLookingBackWakesIt()
    {
        GetInside();
        _page.Watched = false;

        Tick(0.1);
        Assert.True(_windows.Running);
        Tick(1);
        Assert.False(_windows.Running);

        _page.Watched = true;
        Tick(0.1);
        Assert.True(_windows.Running);
        Assert.Single(_browser.Started);
    }

    [Fact]
    public void AServiceThatIsGone_PausesThePageToo()
    {
        GetInside();
        _page.Available = false;

        Tick();
        Tick(1);

        Assert.False(_windows.Running);
    }

    [Fact]
    public void LookingAwayForLong_EndsTheBrowser_AndTheNextLookStartsOne()
    {
        GetInside();
        _page.Watched = false;
        Tick();

        Tick(601);

        Assert.True(_browser.Last.WasStopped);
        Assert.Equal(PageState.Stopping, _page.State);
        _browser.Last.HasExited = true;
        Tick();
        Assert.Equal(PageState.Idle, _page.State);
        _page.Watched = true;
        Tick();
        Assert.Equal(2, _browser.Started.Count);
    }

    [Fact]
    public void ABrowserThatDies_IsReported()
    {
        GetInside();
        _browser.Last.HasExited = true;

        Tick();
        Tick();

        Assert.Equal(PageState.Failed, _page.State);
    }

    [Fact]
    public void AWindowThatKeepsLeaving_IsGivenUpOn()
    {
        GetInside();
        _windows.Stays = false;

        for (var i = 0; i < 30; i++)
        {
            Tick();
        }

        Assert.True(_browser.Last.WasStopped);
        Assert.Contains("bleibt nicht", _page.Problem, StringComparison.Ordinal);
    }

    [Fact]
    public void AnotherAddressOrKey_EndsTheBrowser_AndTheNextOneGetsThem()
    {
        GetInside();

        _page.Point(Address, "another-key");

        Assert.True(_browser.Last.WasStopped);
        Tick();
        Assert.Single(_browser.Started);
        _browser.Last.HasExited = true;
        Tick();
        Tick();
        Assert.Equal(2, _browser.Started.Count);
        Assert.Equal("another-key", _browser.Started[1].Key);
    }

    [Fact]
    public void TheSameAddressAndKey_ChangeNothing()
    {
        GetInside();

        _page.Point(new Uri(Address.AbsoluteUri), null);

        Assert.False(_browser.Last.WasStopped);
    }

    [Fact]
    public void PoppedOut_ThePageIsLeftAlone_AndComesBackOnRequest()
    {
        GetInside();
        _page.PopOut();
        Assert.Equal(PageState.Outside, _page.State);
        _page.Watched = false;
        Tick();
        Tick(700);
        Assert.Equal(PageState.Outside, _page.State);
        Assert.False(_browser.Last.WasStopped);

        _page.PopIn();
        _page.Watched = true;
        GetInside();
        Assert.Equal(["withdraw", "adopt", "draw", "release", "withdraw", "adopt"], _windows.Done);
    }

    [Fact]
    public void AskingToFillTheScreen_FromTheTab_DoesSo_AndLeavingItReturnsToTheTab()
    {
        GetInside();
        _windows.Asks = true;
        Tick();
        Assert.Equal(PageState.Outside, _page.State);
        Assert.Equal(_windows.Window, _page.OwnWindow);
        Assert.True(_page.IsCovered);
        _page.Watched = false;
        Tick();
        Tick(700);
        Assert.Equal(PageState.Outside, _page.State);
        Tick(3000);
        Assert.False(_page.IsCovered);

        _windows.Asks = false;
        _page.Watched = true;
        GetInside();

        Assert.Equal(["withdraw", "adopt", "draw", "full screen", "withdraw", "adopt"], _windows.Done);
    }

    [Fact]
    public void BackInTheTab_TheKeyboardIsGivenBack_OnceItCan()
    {
        _windows.KeyboardReady = false;
        GetInside();
        Tick();
        Tick();
        Assert.Equal(2, _windows.KeyboardReturns);

        _windows.KeyboardReady = true;
        Tick();
        Tick();

        Assert.Equal(3, _windows.KeyboardReturns);
    }

    [Fact]
    public void TheKeyboard_IsNotAskedForEndlessly_NorForAPageNobodyLooksAt()
    {
        _windows.KeyboardReady = false;
        GetInside();
        for (var i = 0; i < 20; i++)
        {
            Tick();
        }

        var asked = _windows.KeyboardReturns;
        Assert.InRange(asked, 1, 6);

        _windows.Asks = true;
        Tick();
        _windows.Asks = false;
        GetInside();
        _page.Watched = false;
        Tick();

        Assert.Equal(asked, _windows.KeyboardReturns);
    }

    [Fact]
    public void AWindowThatFillsTheScreen_IsGivenTheKeyboard_UntilItHasIt()
    {
        GetInside();
        _windows.KeyboardReady = false;
        _windows.Asks = true;
        Tick();
        Tick();
        Tick();
        Assert.Equal(2, _windows.Fronts);

        _windows.KeyboardReady = true;
        Tick();
        Tick();

        Assert.Equal(3, _windows.Fronts);
    }

    [Fact]
    public void AWindowOfItsOwn_IsNotPulledToTheFront()
    {
        GetInside();
        _page.PopOut();

        Tick();
        Tick();

        Assert.Equal(0, _windows.Fronts);
    }

    [Fact]
    public void AWindowOfItsOwn_StaysOne_WhenItsPageLeavesTheFullScreen()
    {
        GetInside();
        _page.PopOut();
        Assert.False(_page.IsCovered);
        _windows.Asks = false;

        Tick();

        Assert.Equal(PageState.Outside, _page.State);
    }

    [Fact]
    public void ThePoppedOutWindow_IsNamed_AndItsEndIsToldBefore()
    {
        GetInside();
        Assert.Equal((nint)0, _page.OwnWindow);
        _page.PopOut();
        Assert.Equal(_windows.Window, _page.OwnWindow);
        var toldWhileRunning = new List<bool>();
        _page.Ending += (_, _) => toldWhileRunning.Add(!_browser.Last.WasStopped);

        _page.Restart();

        Assert.Equal([true], toldWhileRunning);
        Assert.True(_browser.Last.WasStopped);
    }

    [Fact]
    public void ClosingThePoppedOutWindow_EndsTheBrowser()
    {
        GetInside();
        _page.PopOut();
        _windows.IsThere = false;

        Tick();

        Assert.True(_browser.Last.WasStopped);
    }

    [Fact]
    public void Shutdown_EndsTheBrowser_AndStartsNoOther()
    {
        GetInside();

        _page.Shutdown();

        Assert.True(_browser.Last.WasStopped);
        _browser.Last.HasExited = true;
        Tick();
        Tick();
        Assert.Single(_browser.Started);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void TheArguments_NameThePageAndAProfileOfItsOwn(bool linux)
    {
        var arguments = SystemBrowser.Arguments("http://127.0.0.1:8790/", "/p", linux);

        Assert.Contains("--app=http://127.0.0.1:8790/", arguments);
        Assert.Contains("--user-data-dir=/p", arguments);
        Assert.Equal(linux, arguments.Contains("--ozone-platform=x11"));
        Assert.DoesNotContain(arguments, argument => argument.Contains("remote-debugging", StringComparison.Ordinal));
    }

    [Fact]
    public void TheKey_IsInTheStartFileAndNotInWhatTheBrowserIsStartedWith()
    {
        var folder = Directory.CreateTempSubdirectory("system-landscape-test-");
        try
        {
            var file = StartPage.Write(folder.FullName, Address, "s3cret+/=key");
            var arguments = SystemBrowser.Arguments(new Uri(file).AbsoluteUri, folder.FullName, linux: true);

            Assert.DoesNotContain(arguments, argument => argument.Contains("s3cret", StringComparison.Ordinal));
            Assert.Contains("location.replace(\"http://127.0.0.1:8790/?key=s3cret%2B%2F%3Dkey\")", File.ReadAllText(file), StringComparison.Ordinal);
            if (!OperatingSystem.IsWindows())
            {
                Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(file));
            }

            StartPage.Delete(file);
            Assert.False(File.Exists(file));
        }
        finally
        {
            folder.Delete(recursive: true);
        }
    }

    [Fact]
    public void TheKey_CannotBreakOutOfTheStartPage()
    {
        var folder = Directory.CreateTempSubdirectory("system-landscape-test-");
        try
        {
            var text = File.ReadAllText(StartPage.Write(folder.FullName, Address, "</script><script>alert(1)"));

            Assert.Equal(1, text.Split("</script>").Length - 1);
            Assert.DoesNotContain("alert(1)\"<", text, StringComparison.Ordinal);
        }
        finally
        {
            folder.Delete(recursive: true);
        }
    }
}
