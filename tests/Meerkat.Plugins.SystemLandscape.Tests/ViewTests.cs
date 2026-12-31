using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>The page and the settings page, driven with the mouse.</summary>
public class ViewTests
{
    private static async Task<(Setup Setup, InfrastructureWidget Widget, Window Window)> ShowAsync(Setup? given = null, double width = 592)
    {
        var setup = given ?? new Setup();
        var widget = setup.Create();
        await widget.StartAsync(CancellationToken.None);
        await Headless.Until(() => widget.Controller.Snapshot.Summary is not null || widget.Controller.Snapshot.FailureCount > 0 || widget.Controller.Snapshot.ConfigProblem is not null, "the first answer");
        DockPanel.SetDock(widget.HeaderView!, Dock.Top);
        var window = Headless.Show(new DockPanel { Children = { widget.HeaderView!, widget.View } }, width);
        return (setup, widget, window);
    }

    [Fact]
    public Task Header_SpeaksInEverydayWords() => Headless.Run(async () =>
    {
        var (_, widget, window) = await ShowAsync();

        Assert.Equal("Alles in Ordnung", window.Classed<TextBlock>("health").Text);
        Assert.Equal("Claude arbeitet mit 2 Helfern", window.Classed<TextBlock>("claude").Text);
        Assert.False(window.Classed<Border>("problem").IsEffectivelyVisible);
        await widget.StopAsync(CancellationToken.None);
    });

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public Task AWindowOfItsOwn_IsNotLeftUnderThePanel(bool panelOpen) => Headless.Run(async () =>
    {
        var (setup, widget, window) = await ShowAsync();
        setup.Overlay.Show(true, panelOpen: true);
        await Headless.Until(
            () =>
            {
                widget.ViewModel.IsViewShown = true;
                widget.TickPage();
                setup.Time.Advance(TimeSpan.FromMilliseconds(100));
                return widget.ViewModel.CanPopOut;
            },
            "the page in the tab");
        var keys = new List<Key>();
        window.KeyDown += (_, e) => keys.Add(e.Key);

        setup.Overlay.Show(true, panelOpen);
        if (panelOpen)
        {
            window.Click(window.Classed<Button>("popOut"));
        }
        else
        {
            widget.ViewModel.PopOutCommand.Execute(null);
        }

        Assert.Contains("release", setup.Windows.Done);
        Assert.Equal(panelOpen ? [Key.Escape] : [], keys);
        window.Close();
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task WithoutABrowser_TheTabSaysSoAndOffersTheUsualOne() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Browser.IsInstalled = false;
        var (_, widget, window) = await ShowAsync(setup);
        widget.TickPage();
        await Headless.Until(() => { widget.TickPage(); return widget.ViewModel.PageMessage.Contains("wurde gefunden", StringComparison.Ordinal); }, "the note");

        window.Click(window.Classed<Button>("openInBrowser"));

        Assert.Equal([new Uri("http://127.0.0.1:8790/")], setup.Overlay.Opened);
        Assert.Empty(setup.Browser.Started);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheBrowser_IsStartedOnlyOnceTheTabIsLookedAt() => Headless.Run(async () =>
    {
        var (setup, widget, window) = await ShowAsync();
        for (var i = 0; i < 5; i++)
        {
            widget.TickPage();
        }

        Assert.Empty(setup.Browser.Started);

        setup.Overlay.Show(true, panelOpen: true);
        widget.ViewModel.IsViewShown = true;
        await Headless.Until(() => { widget.TickPage(); return setup.Browser.Started.Count == 1; }, "the start");
        Assert.Equal(new Uri("http://127.0.0.1:8790/"), setup.Browser.Started[0].Address);
        window.Close();
        await widget.StopAsync(CancellationToken.None);
        Assert.True(setup.Browser.Last.WasStopped);
    });

    [Fact]
    public Task ABrowserThatIsRefused_GivesWordsARetryAndTheUsualBrowser() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Browser.Refuses = "Geht hier nicht.";
        var (_, widget, window) = await ShowAsync(setup);
        setup.Overlay.Show(true, panelOpen: true);
        widget.ViewModel.IsViewShown = true;
        await Headless.Until(() => { widget.ViewModel.IsViewShown = true; widget.TickPage(); return widget.ViewModel.CanRetry; }, "the failure");

        Assert.Equal("Geht hier nicht.", widget.ViewModel.PageMessage);
        Assert.True(widget.ViewModel.OffersBrowser);
        window.Close();
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheButton_OpensTheMapInTheBrowserWithTheAddressOfTheSettings() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Store.EditFile("""{"BaseUrl": "https://lab.example:8443/map"}""");
        var (_, widget, window) = await ShowAsync(setup);

        window.Click(window.Classed<Button>("openBrowser"));

        Assert.Equal([new Uri("https://lab.example:8443/map/")], setup.Overlay.Opened);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheButton_IsDisabledWithoutAnAddress_AndThePageSaysWhy() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Store.EditFile("""{"BaseUrl": "ftp://nowhere"}""");
        var (_, widget, window) = await ShowAsync(setup);

        Assert.False(window.Classed<Button>("openBrowser").IsEnabled);
        Assert.True(window.Classed<Border>("problem").IsEffectivelyVisible);
        Assert.Contains("http", window.Classed<TextBlock>("problemText").Text, StringComparison.Ordinal);
        window.Click(window.Classed<Button>("openBrowser"));
        Assert.Empty(setup.Overlay.Opened);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task WhenTheServiceIsGone_ThePageKeepsTheLastStateAndSaysSo() => Headless.Run(async () =>
    {
        var (setup, widget, window) = await ShowAsync();
        setup.Api.Fail(Api.ApiFailure.Unreachable, "Die Laborkarte ist nicht erreichbar.");
        setup.Time.Advance(TimeSpan.FromSeconds(15));
        await widget.Controller.TickAsync();
        Headless.Settle();

        Assert.True(window.Classed<Border>("problem").IsEffectivelyVisible);
        Assert.StartsWith("Die Laborkarte ist nicht erreichbar. Letzter Stand von ", window.Classed<TextBlock>("problemText").Text, StringComparison.Ordinal);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheRefreshButton_AsksAtOnce_AndTheSettingsButtonOpensTheSettings() => Headless.Run(async () =>
    {
        var (setup, widget, window) = await ShowAsync();
        var calls = setup.Api.SummaryCalls.Count;

        window.Click(window.Classed<Button>("refresh"));
        await Headless.Until(() => setup.Api.SummaryCalls.Count == calls + 1, "the request");
        window.Click(window.Classed<Button>("settings"));

        Assert.Equal(1, setup.Overlay.SettingsOpened);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task SettingsPage_StoresWhatIsValid_AndShowsWhatIsNot() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = setup.Create();
        var view = widget.SettingsPage.CreateView();
        var window = Headless.Show(view);
        var url = window.All<TextBox>().Single(box => box.Name == "UrlBox");

        url.Focus();
        url.Text = "ftp://lab";
        window.Click(window.All<TextBox>().Single(box => box.Name == "StatusBox"));
        Assert.True(window.All<TextBlock>().Single(text => text.Name == "UrlProblemText").IsEffectivelyVisible);
        Assert.Equal("http://127.0.0.1:8790/", setup.Store.Saved.BaseUrl);

        url.Focus();
        url.Text = "https://lab.example/";
        window.Click(window.All<TextBox>().Single(box => box.Name == "StatusBox"));
        Assert.Equal("https://lab.example/", setup.Store.Saved.BaseUrl);
        Assert.False(window.All<TextBlock>().Single(text => text.Name == "UrlProblemText").IsEffectivelyVisible);
        window.Close();
    });

    [Fact]
    public Task SettingsPage_TakesTheKeyIntoTheSecretStoreAndEmptiesTheBox() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = setup.Create();
        var view = widget.SettingsPage.CreateView();
        var window = Headless.Show(view);
        var model = (Settings.InfrastructureSettingsPageViewModel)view.DataContext!;
        await model.Initialization;
        var keyBox = window.All<TextBox>().Single(box => box.Name == "KeyBox");

        keyBox.Focus();
        keyBox.Text = "topsecret-key-1";
        Headless.Settle();
        Assert.Equal("topsecret-key-1", model.AccessKey);
        window.Click(window.All<TextBox>().Single(box => box.Name == "StatusBox"));
        Headless.Settle();

        Assert.Equal("topsecret-key-1", setup.Secrets.Stored["system-landscape/access-key"]);
        Assert.True(string.IsNullOrEmpty(keyBox.Text));
        Assert.DoesNotContain("topsecret", setup.Store.Text, StringComparison.Ordinal);
        Assert.True(window.All<TextBlock>().Single(text => text.Name == "StoredKeyPlaceholder").IsEffectivelyVisible);
        Assert.Equal("●", keyBox.PasswordChar.ToString());
        window.Close();
    });
}
