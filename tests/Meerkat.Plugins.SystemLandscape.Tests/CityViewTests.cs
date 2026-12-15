using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Input;
using Meerkat.Plugins.SystemLandscape.City;
using Meerkat.Plugins.SystemLandscape.Settings;
using Meerkat.Plugins.SystemLandscape.ViewModels;
using Meerkat.Plugins.SystemLandscape.Views;

namespace Meerkat.Plugins.SystemLandscape.Tests;

public class CityViewTests
{
    private static async Task<(Setup Setup, InfrastructureWidget Widget, Window Window, CityControl City)> ShowCityAsync(Setup? given = null, bool rotate = false)
    {
        var setup = given ?? new Setup();
        var widget = setup.Create();
        await widget.StartAsync(CancellationToken.None);
        await Headless.Until(() => widget.Controller.Snapshot.Summary is not null, "the first answer");
        DockPanel.SetDock(widget.HeaderView!, Dock.Top);
        var window = Headless.Show(new DockPanel { Children = { widget.HeaderView!, widget.View } }, 1100, 720);
        widget.ViewModel.AutoRotate = rotate;
        widget.ViewModel.Is3D = true;
        Draw(window);
        var city = window.All<CityControl>().Single();

        // The first picture glides in; wait until the camera has come to rest, so that what was drawn is where it stays.
        await Rest(city);
        Draw(window);
        return (setup, widget, window, city);
    }

    // Lets the dispatcher run (its timers move the camera) until the first picture has glided in.
    private static async Task Rest(CityControl city)
    {
        for (var i = 0; i < 40; i++)
        {
            await Task.Delay(15);
            Headless.Settle();
            city.Advance();
        }
    }

    private static void Draw(Window window)
    {
        Headless.Settle();
        AvaloniaHeadlessPlatform.ForceRenderTimerTick();
        Headless.Settle();
        window.CaptureRenderedFrame()?.Dispose();
        Headless.Settle();
    }

    private static Point InWindow(Window window, CityControl city, Point point) =>
        city.TranslatePoint(point, window) ?? throw new InvalidOperationException("The city is not in the window.");

    [Fact]
    public Task TheButton_ChangesFromTheFlatMapToTheCity_AndBack() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = setup.Create();
        await widget.StartAsync(CancellationToken.None);
        await Headless.Until(() => widget.Controller.Snapshot.Summary is not null, "the first answer");
        DockPanel.SetDock(widget.HeaderView!, Dock.Top);
        var window = Headless.Show(new DockPanel { Children = { widget.HeaderView!, widget.View } }, 1100, 720);
        var map = window.All<MapControl>().Single();
        Assert.True(map.IsEffectivelyVisible);
        Assert.Empty(window.All<CityControl>());
        Assert.Equal("3D", window.Classed<Button>("viewToggle").Content);

        window.Click(window.Classed<Button>("viewToggle"));

        var city = window.All<CityControl>().Single();
        Assert.False(map.IsEffectivelyVisible);
        Assert.True(city.IsEffectivelyVisible);
        Assert.Equal("2D", window.Classed<Button>("viewToggle").Content);
        window.Click(window.Classed<Button>("viewToggle"));
        Assert.True(map.IsEffectivelyVisible);
        Assert.False(city.IsEffectivelyVisible);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheCity_ShowsEveryMachine_AndTheSameAnswersAsTheFlatMap() => Headless.Run(async () =>
    {
        var (_, widget, window, city) = await ShowCityAsync();

        Assert.NotNull(city.Scene);
        Assert.Equal(7, city.Scene!.Nodes.Count);
        Assert.Equal(NodeStateOf(widget, "srv1"), city.Scene.Node("srv1")!.State);
        Assert.NotEmpty(city.Scene.RoutesOf(widget.ViewModel.Summary));
        Assert.All(city.Scene.Nodes, node => Assert.NotNull(city.ScreenOf(node.Id)));
        await widget.StopAsync(CancellationToken.None);
    });

    private static Model.NodeState NodeStateOf(InfrastructureWidget widget, string id) =>
        widget.ViewModel.Summary!.Nodes.Single(node => node.Id == id).State;

    [Fact]
    public Task AClickOnABuilding_ChoosesItsMachine_AndTheDetailsOpenAsOnTheFlatMap() => Headless.Run(async () =>
    {
        var (_, widget, window, city) = await ShowCityAsync();
        var at = city.ScreenOf("vm")!.Value;

        window.ClickAt(InWindow(window, city, at));

        Assert.Equal("vm", widget.ViewModel.SelectedId);
        Assert.True(widget.ViewModel.HasDetail);
        Assert.True(window.Classed<Border>("detail").IsEffectivelyVisible);
        Assert.Equal("Cloud VM", window.Classed<TextBlock>("detailTitle").Text);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task AClickOnEmptyGround_ChoosesNothing() => Headless.Run(async () =>
    {
        var (_, widget, window, city) = await ShowCityAsync();
        widget.ViewModel.SelectedId = "vm";
        Draw(window);

        window.ClickAt(InWindow(window, city, new Point(8, city.Bounds.Height - 8)));

        Assert.Null(widget.ViewModel.SelectedId);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task Dragging_MovesTheView_AndDoesNotChooseAnything() => Headless.Run(async () =>
    {
        var (_, widget, window, city) = await ShowCityAsync();
        var from = InWindow(window, city, city.ScreenOf("vm")!.Value);
        var before = city.Camera.Target;

        window.MouseMove(from, RawInputModifiers.None);
        window.MouseDown(from, MouseButton.Left, RawInputModifiers.None);
        window.MouseMove(from + new Point(60, 30), RawInputModifiers.LeftMouseButton);
        window.MouseUp(from + new Point(60, 30), MouseButton.Left, RawInputModifiers.None);
        Headless.Settle();

        Assert.Null(widget.ViewModel.SelectedId);
        Assert.NotEqual(before, city.Camera.Target);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task InFlight_TheKeysMoveTheCameraAndTheMouseLooksAround() => Headless.Run(async () =>
    {
        var (_, widget, window, city) = await ShowCityAsync();
        widget.ViewModel.CameraMode = CameraMode.Fly;
        Draw(window);
        Assert.Equal(CameraMode.Fly, city.Camera.Mode);
        var start = city.Camera.FlyPosition;
        city.Focus();

        window.KeyPress(Key.W, RawInputModifiers.None, PhysicalKey.W, "w");
        Thread.Sleep(80);
        city.Advance();
        Thread.Sleep(80);
        city.Advance();
        window.KeyRelease(Key.W, RawInputModifiers.None, PhysicalKey.W, "w");

        Assert.True((city.Camera.FlyPosition - start).Length > 0.05, "W flies forward");
        var yaw = city.Camera.FlyYaw;
        var middle = InWindow(window, city, new Point(city.Bounds.Width / 2, city.Bounds.Height / 2));
        window.MouseMove(middle, RawInputModifiers.None);
        window.MouseDown(middle, MouseButton.Right, RawInputModifiers.None);
        window.MouseMove(middle + new Point(80, 0), RawInputModifiers.RightMouseButton);
        window.MouseUp(middle + new Point(80, 0), MouseButton.Right, RawInputModifiers.None);
        Assert.NotEqual(yaw, city.Camera.FlyYaw);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task InFlight_TheMouseLooksAroundWithoutAButton_UntilEscGivesItBack() => Headless.Run(async () =>
    {
        var (_, widget, window, city) = await ShowCityAsync();
        widget.ViewModel.CameraMode = CameraMode.Fly;
        Draw(window);
        city.Focus();
        var middle = InWindow(window, city, new Point(city.Bounds.Width / 2, city.Bounds.Height / 2));
        window.MouseMove(middle, RawInputModifiers.None);
        var yaw = city.Camera.FlyYaw;
        window.MouseMove(middle + new Point(60, 0), RawInputModifiers.None);
        Assert.NotEqual(yaw, city.Camera.FlyYaw);

        // A pointer that rests away from the middle does not keep turning the view.
        yaw = city.Camera.FlyYaw;
        for (var i = 0; i < 4; i++)
        {
            window.MouseMove(middle + new Point(60, 0), RawInputModifiers.None);
        }

        Assert.Equal(yaw, city.Camera.FlyYaw);

        // Esc gives the mouse back: moving no longer turns the view.
        window.KeyPress(Key.Escape, RawInputModifiers.None, PhysicalKey.Escape, null);
        window.KeyRelease(Key.Escape, RawInputModifiers.None, PhysicalKey.Escape, null);
        yaw = city.Camera.FlyYaw;
        window.MouseMove(middle + new Point(120, 10), RawInputModifiers.None);
        window.MouseMove(middle + new Point(180, 20), RawInputModifiers.None);
        Assert.Equal(yaw, city.Camera.FlyYaw);

        // The next click takes it again (and chooses nothing).
        window.MouseDown(middle, MouseButton.Left, RawInputModifiers.None);
        window.MouseUp(middle, MouseButton.Left, RawInputModifiers.None);
        window.MouseMove(middle + new Point(40, 0), RawInputModifiers.None);
        window.MouseMove(middle + new Point(90, 0), RawInputModifiers.None);
        Assert.NotEqual(yaw, city.Camera.FlyYaw);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task InFlight_TheSteeringKeysStayWithTheCity_AndNoKeyStaysPressedWhenTheWindowIsLeft() => Headless.Run(async () =>
    {
        var (_, widget, window, city) = await ShowCityAsync();
        widget.ViewModel.CameraMode = CameraMode.Fly;
        Draw(window);
        city.Focus();
        foreach (var (key, physical) in new[] { (Key.Down, PhysicalKey.ArrowDown), (Key.Left, PhysicalKey.ArrowLeft), (Key.Space, PhysicalKey.Space), (Key.Tab, PhysicalKey.Tab) })
        {
            window.KeyPress(key, RawInputModifiers.None, physical, null);
            window.KeyRelease(key, RawInputModifiers.None, physical, null);
        }

        Assert.True(city.IsFocused, "the arrow keys and Space keep the focus on the city");

        for (var i = 0; i < 70; i++)
        {
            await Task.Delay(20);
            city.Advance();
        }

        var start = city.Camera.FlyPosition;
        window.KeyPress(Key.W, RawInputModifiers.None, PhysicalKey.W, "w");
        await Task.Delay(60);
        city.Advance();
        var moved = (city.Camera.FlyPosition - start).Length;
        Assert.True(moved > 0, "W flies");

        // The focus goes away while W is down; the key release never comes. The flight must stop.
        window.FocusManager?.Focus(null);
        Headless.Settle();
        Assert.False(city.IsFocused);
        var stop = city.Camera.FlyPosition;
        await Task.Delay(60);
        city.Advance();
        Assert.Equal(stop, city.Camera.FlyPosition);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheSettingsPanel_HasTheSensitivitySlider_ThatChangesTheMouse_AndIsRemembered() => Headless.Run(async () =>
    {
        var (setup, widget, window, city) = await ShowCityAsync();
        Assert.DoesNotContain(window.All<Slider>(), slider => slider.IsEffectivelyVisible);

        window.Click(window.All<Button>().Single(button => button.Content as string == "Einstellungen"));

        var sliders = window.All<Slider>().Where(slider => slider.IsEffectivelyVisible).ToList();
        Assert.Equal(3, sliders.Count);
        sliders[0].Value = 2.5;
        Headless.Settle();
        Assert.Equal(2.5, widget.ViewModel.Sensitivity);
        Assert.Equal(2.5, city.Sensitivity);
        await Headless.Until(() => setup.Store.Load<InfrastructureSettings>(InfrastructureWidget.WidgetId).Sensitivity3D == 2.5, "the saved sensitivity");
        Assert.True(setup.Store.Load<InfrastructureSettings>(InfrastructureWidget.WidgetId).View3D);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheCity_TurnsByItselfUnlessSwitchedOff() => Headless.Run(async () =>
    {
        var (_, widget, _, city) = await ShowCityAsync(rotate: true);
        var yaw = city.Camera.Yaw;

        await Headless.Until(() => city.Camera.Yaw > yaw + 0.02, "the turning of the city");

        widget.ViewModel.AutoRotate = false;
        await Rest(city);
        var still = city.Camera.Yaw;
        await Rest(city);
        Assert.Equal(still, city.Camera.Yaw, 3);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheChosenView_IsKeptForTheNextStart() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Store.EditFile("""{"View3D": true, "Sensitivity3D": 1.7, "InvertY3D": true}""");

        var widget = setup.Create();

        Assert.True(widget.ViewModel.Is3D);
        Assert.Equal(1.7, widget.ViewModel.Sensitivity);
        Assert.True(widget.ViewModel.InvertY);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task AbsurdSettings_AreHeldInsideTheirLimits() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Store.EditFile("""{"Sensitivity3D": 900, "Speed3D": -4, "FieldOfView3D": 500}""");

        var widget = setup.Create();

        Assert.Equal(4, widget.ViewModel.Sensitivity);
        Assert.Equal(0.1, widget.ViewModel.MoveSpeed);
        Assert.Equal(110, widget.ViewModel.FieldOfView);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheBrowserButton_OpensTheCityOfTheServiceWhileTheCityIsShown() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Store.EditFile("""{"BaseUrl": "https://lab.example:8443/map"}""");
        var (_, widget, window, _) = await ShowCityAsync(setup);

        window.Click(window.Classed<Button>("openBrowser"));

        Assert.Equal([new Uri("https://lab.example:8443/map/?view=3d")], setup.Overlay.Opened);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task AClickOnAPart_ChoosesItsMachine_AsTheFlatMapDoes() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Api.Topology = Api.ApiResult<Model.LabTopology>.Ok(Model.LabJson.ParseTopology(CityTests.RichTopology()));
        var (_, widget, window, city) = await ShowCityAsync(setup);
        var part = city.Scene!.Part("ollama")!;
        Assert.Equal(6, city.Scene.Parts.Count);

        city.Camera.FocusOn(part.Center, 6, part.Height);
        await Rest(city);
        await Rest(city);
        Draw(window);
        var at = city.ScreenOf("ollama");
        Assert.NotNull(at);
        window.ClickAt(InWindow(window, city, at!.Value));

        Assert.Equal("srv1", widget.ViewModel.SelectedId);
        Assert.Equal("Server one", window.Classed<TextBlock>("detailTitle").Text);
        await widget.StopAsync(CancellationToken.None);
    });
}
