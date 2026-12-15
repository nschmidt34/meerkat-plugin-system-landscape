using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Markup.Xaml.MarkupExtensions;
using Avalonia.Media.Imaging;
using Meerkat.Plugins.SystemLandscape.Views;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>
/// Pictures of the page and the settings page with invented machines. They are made only when the environment
/// variable INFRASTRUCTURE_SHOTS names a folder for them.
/// </summary>
public class Screenshots
{
    private static readonly string? Folder = Environment.GetEnvironmentVariable("INFRASTRUCTURE_SHOTS");

    private static Window Page(Control content, double width)
    {
        var page = new Border { Padding = new(16, 12), Child = content };
        page[!Border.BackgroundProperty] = new DynamicResourceExtension("Overlay.SurfaceSolid");
        var window = new Window { Content = page, Width = width + 32, SizeToContent = SizeToContent.Height };
        window.Show();
        Headless.Settle();
        return window;
    }

    private static void Save(Window window, string name)
    {
        Headless.Settle();
        AvaloniaHeadlessPlatform.ForceRenderTimerTick();
        Headless.Settle();
        using var frame = window.CaptureRenderedFrame() ?? throw new InvalidOperationException("Nothing was drawn.");
        frame.Save(Path.Combine(Folder!, name + ".png"), new PngBitmapEncoderOptions());
        window.Close();
    }

    [Fact]
    public Task Page_Pictures() => Headless.Run(async () =>
    {
        if (Folder is null)
        {
            return;
        }

        Directory.CreateDirectory(Folder);
        foreach (var (name, width) in new[] { ("01-page", 592d), ("02-page-narrow", 432d) })
        {
            var setup = new Setup();
            var widget = await setup.StartAsync();
            await Headless.Until(() => widget.Controller.Snapshot.Summary is not null, "the answer");
            Save(Page(new StackPanel { Spacing = 12, Children = { widget.HeaderView, widget.View } }, width), name);
            await widget.StopAsync(CancellationToken.None);
        }

        var selected = new Setup();
        var withDetail = await selected.StartAsync();
        await Headless.Until(() => withDetail.Controller.Snapshot.Summary is not null, "the answer");
        var window = Page(new StackPanel { Spacing = 12, Children = { withDetail.HeaderView, withDetail.View } }, 592);
        withDetail.ViewModel.SelectedId = "vm";
        Save(window, "03-details");
        await withDetail.StopAsync(CancellationToken.None);

        var gone = new Setup();
        var offline = await gone.StartAsync();
        await Headless.Until(() => offline.Controller.Snapshot.Summary is not null, "the answer");
        gone.Api.Fail(Api.ApiFailure.Unreachable, "Die Laborkarte ist nicht erreichbar.");
        for (var i = 0; i < 4; i++)
        {
            gone.Time.Advance(TimeSpan.FromSeconds(15));
            await offline.Controller.TickAsync();
        }

        Save(Page(new StackPanel { Spacing = 12, Children = { offline.HeaderView, offline.View } }, 592), "04-gone");
        await offline.StopAsync(CancellationToken.None);

        var settings = new Setup().Create();
        var view = settings.SettingsPage.CreateView();
        Save(Page(view, 592), "05-settings");
    });

    [Fact]
    public Task Setup_Pictures() => Headless.Run(async () =>
    {
        if (Folder is null)
        {
            return;
        }

        Directory.CreateDirectory(Folder);
        foreach (var (name, ask) in new[] { ("10-setup-offer", false), ("11-setup-question", true) })
        {
            var setup = new Setup();
            setup.Installer.Script = "~/.local/share/Meerkat/plugins/Meerkat.Plugins.SystemLandscape/laborkarte/deploy/install.sh";
            setup.Api.Fail(Api.ApiFailure.Unreachable, "Die Laborkarte ist nicht erreichbar.");
            var widget = await setup.StartAsync();
            await Headless.Until(() => widget.CardSetup.IsOffered, "the offer");
            if (ask)
            {
                widget.CardSetup.AskCommand.Execute(null);
            }

            Save(Page(new StackPanel { Spacing = 12, Children = { widget.HeaderView, widget.View } }, 592), name);
            await widget.StopAsync(CancellationToken.None);
        }
    });

    // The page as large as the panel of Meerkat on the screen it is made for.
    private static async Task Large(string samples, string name, string? selected)
    {
        string Read(string file) => File.ReadAllText(Path.Combine(samples, file));
        var setup = new Setup();
        setup.Overlay.Show(true, true);
        setup.Api.Answer(Read("summary.json"));
        setup.Api.Topology = Api.ApiResult<Model.LabTopology>.Ok(Model.LabJson.ParseTopology(Read("topology.json")));
        setup.Api.State = Api.ApiResult<Model.LabState>.Ok(Model.LabJson.ParseState(Read("state.json")));
        setup.Api.Activity = Api.ApiResult<IReadOnlyList<Model.LabActivity>>.Ok(Model.LabJson.ParseTicker(Read("ticker.json")));
        var widget = await setup.StartAsync();
        await Headless.Until(() => widget.Controller.Snapshot.Summary is not null, "the answer");
        var header = widget.HeaderView!;
        DockPanel.SetDock(header, Dock.Top);
        header.Margin = new(0, 0, 0, 6);
        var page = new Border { Padding = new(14, 8), Child = new DockPanel { Children = { header, widget.View } } };
        page[!Border.BackgroundProperty] = new DynamicResourceExtension("Overlay.SurfaceSolid");
        var window = new Window { Content = page, Width = 1498, Height = 776 };
        window.Show();
        Headless.Settle();
        widget.ViewModel.SelectedId = selected;
        Save(window, name);
        await widget.StopAsync(CancellationToken.None);
    }

    /// <summary>The same with the saved answers of a real Laborkarte, if INFRASTRUCTURE_SAMPLES names them.</summary>
    [Fact]
    public Task RealAnswers_Pictures() => Headless.Run(async () =>
    {
        var samples = Environment.GetEnvironmentVariable("INFRASTRUCTURE_SAMPLES");
        if (Folder is null || samples is null)
        {
            return;
        }

        Directory.CreateDirectory(Folder);
        await Large(samples, "08-large", null);
        await Large(samples, "09-large-detail", "vm");

        foreach (var (name, width) in new[] { ("06-real", 592d), ("07-real-narrow", 432d) })
        {
            var setup = new Setup();
            setup.Api.Answer(File.ReadAllText(Path.Combine(samples, "summary.json")));
            setup.Api.Topology = Api.ApiResult<Model.LabTopology>.Ok(Model.LabJson.ParseTopology(File.ReadAllText(Path.Combine(samples, "topology.json"))));
            var widget = await setup.StartAsync();
            await Headless.Until(() => widget.Controller.Snapshot.Summary is not null, "the answer");
            Save(Page(new StackPanel { Spacing = 12, Children = { widget.HeaderView, widget.View } }, width), name);
            await widget.StopAsync(CancellationToken.None);
        }
    });

    [Fact]
    public Task City_Pictures() => Headless.Run(async () =>
    {
        if (Folder is null)
        {
            return;
        }

        Directory.CreateDirectory(Folder);
        var topology = Model.LabJson.ParseTopology(CityTests.RichTopology());
        var summary = Model.LabJson.ParseSummary(Samples.Summary);
        foreach (var (name, mode, yaw, size) in new[] { ("06-city-map", City.CameraMode.Map, 0d, 720d), ("07-city-fly", City.CameraMode.Fly, 0.5, 720d), ("08-city-narrow", City.CameraMode.Map, 0d, 432d) })
        {
            var city = new CityControl { Topology = topology, Summary = summary, Width = size, Height = size * 0.62 };
            var window = Page(city, size);
            if (mode == City.CameraMode.Fly)
            {
                city.Mode = mode;
                city.Camera.Place(new City.Vec3(110, 22, 140), yaw, -0.28);
                city.Camera.Fov = 70;
            }

            city.SelectedId = name == "07-city-fly" ? "srv1" : null;
            city.AutoRotate = false;
            for (var i = 0; i < 60; i++)
            {
                await Task.Delay(15);
                Headless.Settle();
                city.Advance();
            }

            if (name == "06-city-map")
            {
                city.Camera.FocusOn(new City.Vec3(110, 0, 60), 30, 8);
                for (var i = 0; i < 60; i++)
                {
                    await Task.Delay(15);
                    Headless.Settle();
                    city.Advance();
                }
            }

            city.InvalidateVisual();
            Headless.Settle();

            Save(window, name);
        }
    });

    [Fact]
    public Task CityPage_Pictures() => Headless.Run(async () =>
    {
        if (Folder is null)
        {
            return;
        }

        Directory.CreateDirectory(Folder);
        var setup = new Setup();
        setup.Api.Topology = Api.ApiResult<Model.LabTopology>.Ok(Model.LabJson.ParseTopology(CityTests.RichTopology()));
        var widget = setup.Create();
        await widget.StartAsync(CancellationToken.None);
        await Headless.Until(() => widget.Controller.Snapshot.Summary is not null, "the answer");
        DockPanel.SetDock(widget.HeaderView!, Dock.Top);
        var page = new Border { Padding = new(16, 12), Child = new DockPanel { Children = { widget.HeaderView!, widget.View } } };
        page[!Border.BackgroundProperty] = new DynamicResourceExtension("Overlay.SurfaceSolid");
        var window = new Window { Content = page, Width = 1100, Height = 720 };
        window.Show();
        widget.ViewModel.Is3D = true;
        widget.ViewModel.SelectedId = "srv1";
        widget.ViewModel.ShowCitySettings = true;
        for (var i = 0; i < 4; i++)
        {
            Headless.Settle();
        }

        Save(window, "09-city-page");
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task City_Speed() => Headless.Run(async () =>
    {
        if (Folder is null)
        {
            return;
        }

        Directory.CreateDirectory(Folder);
        var real = Environment.GetEnvironmentVariable("CITY_REAL");
        var topology = Model.LabJson.ParseTopology(real is null ? CityTests.RichTopology() : File.ReadAllText(Path.Combine(real, "topology.json")));
        var summary = Model.LabJson.ParseSummary(real is null ? Samples.Summary : File.ReadAllText(Path.Combine(real, "summary.json")));
        var lines = new List<string>();
        foreach (var (name, mode, skip) in new[] { ("warm", City.CameraMode.Map, 0), ("map all", City.CameraMode.Map, 0), ("map nohud", City.CameraMode.Map, 8), ("fly all", City.CameraMode.Fly, 0) })
        {
            CityControl.Skip = skip;
            var city = new CityControl { Topology = topology, Summary = summary, Width = 1100, Height = 680 };
            var window = Page(city, 1100);
            if (mode == City.CameraMode.Fly)
            {
                city.Mode = mode;
                city.Camera.Place(new City.Vec3(110, 22, 140), 0.5, -0.28);
            }

            for (var i = 0; i < 20; i++)
            {
                await Task.Delay(15);
                Headless.Settle();
                city.Advance();
            }

            var times = new List<double>();
            var whole = new List<double>();
            for (var i = 0; i < 25; i++)
            {
                city.Advance();
                var t0 = System.Diagnostics.Stopwatch.GetTimestamp();
                city.InvalidateVisual();
                Headless.Settle();
                AvaloniaHeadlessPlatform.ForceRenderTimerTick();
                using var frame = window.CaptureRenderedFrame();
                whole.Add(System.Diagnostics.Stopwatch.GetElapsedTime(t0).TotalMilliseconds);
                times.Add(city.RenderMs);
            }

            times.Sort();
            whole.Sort();
            lines.Add($"{name}: {city.Phases} faces={city.FaceCount} windows={city.WindowCount} record median={times[times.Count / 2]:F1} ms max={times[^1]:F1} | record+raster median={whole[whole.Count / 2]:F1} ms");
            if (name == "map all" && real is not null)
            {
                Save(window, "real-map");
            }

            window.Close();
        }

        File.WriteAllLines(Path.Combine(Folder!, "speed.txt"), lines);
    });
}
