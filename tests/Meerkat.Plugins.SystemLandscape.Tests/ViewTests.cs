using Avalonia;
using Avalonia.Controls;
using Meerkat.Plugins.SystemLandscape.Views;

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
    public Task Page_ShowsTheMapAndTheHeaderInEverydayWords() => Headless.Run(async () =>
    {
        var (_, widget, window) = await ShowAsync();

        var map = window.All<MapControl>().Single();
        Assert.True(map.IsEffectivelyVisible);
        Assert.Equal(7, map.Layout.Nodes.Count);
        Assert.True(map.Bounds.Height > 150, "the map has a height");
        Assert.Equal(map.Layout.Height * map.Zoom, map.Bounds.Height, 0.6);
        Assert.Equal("Alles in Ordnung", window.Classed<TextBlock>("health").Text);
        Assert.Equal("Claude arbeitet mit 2 Helfern", window.Classed<TextBlock>("claude").Text);
        Assert.False(window.Classed<Border>("problem").IsEffectivelyVisible);
        Assert.False(window.Classed<Border>("detail").IsEffectivelyVisible);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task AClickOnAMachine_ShowsItsDetails_AndAnotherClickOrTheCrossHidesThem() => Headless.Run(async () =>
    {
        var (_, widget, window) = await ShowAsync(width: 1500);
        var map = window.All<MapControl>().Single();
        var server = map.Layout.Find("srv1")!;

        window.ClickAt(Point(window, map, Header(server)));
        Assert.Equal("srv1", map.SelectedId);
        Assert.Equal("srv1", widget.ViewModel.SelectedId);
        var detail = window.Classed<Border>("detail");
        Assert.True(detail.IsEffectivelyVisible);
        Assert.Equal("Server one", window.Classed<TextBlock>("detailTitle").Text);
        Assert.Equal("Achtung", window.Classed<TextBlock>("detailState").Text);
        Assert.Equal("disk almost full", window.Classed<TextBlock>("detailMessage").Text);
        var lines = window.All<TextBlock>().Where(text => text.Classes.Contains("detailLine")).Select(text => text.Text).ToList();
        Assert.Equal(["CPU 96 %", "RAM 7,4 GB von 29,9 GB (25 %)", "GPU 42 %"], lines);
        var jobs = window.All<TextBlock>().Where(text => text.Classes.Contains("detailJob")).Select(text => text.Text).ToList();
        Assert.Equal(["Assistant: arbeitet", "Anna: arbeitet (hier nur Zwischenstation)"], jobs);

        window.ClickAt(Point(window, map, Header(map.Layout.Find("srv1")!)));
        Assert.Null(map.SelectedId);
        Assert.False(detail.IsEffectivelyVisible);

        window.ClickAt(Point(window, map, Header(map.Layout.Find("srv1")!)));
        window.Click(window.Classed<Button>("closeDetail"));
        Assert.Null(widget.ViewModel.SelectedId);
        Assert.False(detail.IsEffectivelyVisible);

        window.ClickAt(Point(window, map, new Meerkat.Plugins.SystemLandscape.Map.Pt(2, 2)));
        Assert.Null(map.SelectedId);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheLinksOfAMachine_AreOpenedThroughTheShell_AndOnlyTheSafeOnes() => Headless.Run(async () =>
    {
        var (setup, widget, window) = await ShowAsync(width: 1500);
        var map = window.All<MapControl>().Single();

        window.ClickAt(Point(window, map, Header(map.Layout.Find("vm")!)));
        var links = window.All<Button>().Where(button => button.Classes.Contains("link")).ToList();
        Assert.Equal(["Control panel"], links.Select(button => button.Content));
        window.Click(links[0]);

        Assert.Equal([new Uri("https://panel.example/")], setup.Overlay.Opened);

        // Whatever a link looks like when it gets here, only http and https without credentials pass.
        widget.ViewModel.OpenLinkCommand.Execute(new ViewModels.LinkRow("x", new Uri("file:///etc/passwd")));
        widget.ViewModel.OpenLinkCommand.Execute(new ViewModels.LinkRow("x", new Uri("https://u:p@panel.example/")));
        widget.ViewModel.OpenLinkCommand.Execute(null);
        Assert.Single(setup.Overlay.Opened);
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
        Assert.False(window.All<MapControl>().Single().IsEffectivelyVisible);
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
        Assert.True(window.All<MapControl>().Single().IsEffectivelyVisible);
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
    public Task AMapWithoutTheLayout_IsDrawnFromTheSummary() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Api.Topology = Api.ApiResult<Model.LabTopology>.Failed(Api.ApiFailure.NotFound, "none");
        var (_, widget, window) = await ShowAsync(setup);

        var map = window.All<MapControl>().Single();
        Assert.True(map.IsEffectivelyVisible);
        Assert.Equal(7, map.Layout.Nodes.Count);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheMapFillsALargePage_AndStaysReadableInASmallOne() => Headless.Run(async () =>
    {
        var (_, widget, window) = await ShowAsync(width: 432);
        var map = window.All<MapControl>().Single();
        Assert.InRange(map.Bounds.Width, 400, 432);
        Assert.True(map.Zoom >= MapLayoutLimit);

        window.Width = 1500;
        window.Height = 800;
        Headless.Settle();

        Assert.InRange(map.Bounds.Width, 1480, 1500);
        Assert.True(map.Zoom > 1, "a large page is used by drawing larger");
        Assert.False(map.Layout.IsStacked);
        Assert.InRange(map.Bounds.Height, map.ViewportHeight - 3, map.ViewportHeight + 1);
        Assert.All(map.Layout.Zones, zone => Assert.InRange(zone.Box.Bottom, map.Layout.Height - 5, map.Layout.Height));
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task AClickOnAFigure_ShowsWhoItIsAndWhoSentIt() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Api.Answer(AgentTests.Summary);
        var (_, widget, window) = await ShowAsync(setup, 1500);
        var map = window.All<MapControl>().Single();
        var ida = map.Layout.Figures.Single(figure => figure.Job.Name == "Ida");

        window.ClickAt(Point(window, map, ida.Box.Center));

        Assert.Equal("a:ida", widget.ViewModel.SelectedId);
        Assert.Equal("Ida", window.Classed<TextBlock>("detailTitle").Text);
        Assert.Equal("Arbeitet gerade", window.Classed<TextBlock>("detailState").Text);
        Assert.Equal("Helfer, losgeschickt von Nora", window.Classed<TextBlock>("detailSubtitle").Text);
        var lines = window.All<TextBlock>().Where(text => text.Classes.Contains("detailNote")).Select(text => text.Text).ToList();
        Assert.Equal(["Du → Claude A → Nora → Ida", "Auftrag A: Write the report", "Aufgabe: Changes", "Wo: Cloud VM"], lines);
        await widget.StopAsync(CancellationToken.None);
    });

    [Theory]
    [InlineData(592, 0)]
    [InlineData(1500, 1)]
    public Task TheDetails_StandBesideTheMap_OrOverItOnANarrowPage(double width, int column) => Headless.Run(async () =>
    {
        var (_, widget, window) = await ShowAsync(width: width);
        var map = window.All<MapControl>().Single();
        var before = map.Bounds.Width;

        widget.ViewModel.SelectedId = "vm";
        Headless.Settle();

        var detail = window.Classed<Border>("detail");
        Assert.Equal(column, Grid.GetColumn(detail));
        Assert.Equal(column == 1, map.Bounds.Width < before);
        await widget.StopAsync(CancellationToken.None);
    });

    private const double MapLayoutLimit = Meerkat.Plugins.SystemLandscape.Map.MapLayout.MinZoom;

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

    private static Meerkat.Plugins.SystemLandscape.Map.Pt Header(Meerkat.Plugins.SystemLandscape.Map.MapNode node) =>
        new(node.Box.Center.X, node.Box.Y + 10);

    private static Point Point(Window window, MapControl map, Meerkat.Plugins.SystemLandscape.Map.Pt point) =>
        map.TranslatePoint(map.ToControl(point), window) ?? throw new InvalidOperationException("The map is not in the window.");
}
