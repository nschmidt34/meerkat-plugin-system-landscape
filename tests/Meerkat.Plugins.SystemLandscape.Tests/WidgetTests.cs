using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Ssh;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>The widget as Meerkat sees it: chip, cards, actions, and what happens when the service goes.</summary>
public class WidgetTests
{
    private static async Task<InfrastructureWidget> StartedAsync(Setup setup)
    {
        var widget = setup.Create();
        await widget.StartAsync(CancellationToken.None);
        await Headless.Until(() => widget.Controller.Snapshot.Summary is not null || widget.Controller.Snapshot.FailureCount > 0, "the first answer");
        return widget;
    }

    [Fact]
    public void TheWidget_HasItsFixedIdAndASinglePublicConstructorOfTheShellServices() => Headless.Run(() =>
    {
        var widget = new Setup().Create();

        Assert.Equal("system-landscape", widget.Id);
        Assert.Equal("Infrastruktur", widget.Title);
        Assert.Equal("", widget.Icon);
        Assert.Null(widget.Status);
        var constructor = Assert.Single(typeof(InfrastructureWidget).GetConstructors());
        Assert.Equal(
            [
                typeof(IWidgetSettingsStore), typeof(IWidgetSecretStore), typeof(IOverlayState), typeof(IOverlayCommands),
                typeof(IMeerkatApp), typeof(MachineRegistry), typeof(ISshClient),
            ],
            constructor.GetParameters().Select(parameter => parameter.ParameterType));
    });

    [Fact]
    public Task Chip_ShowsMachinesAndJobs_AndRaisesStatusChangedOnlyForNews() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = setup.Create();
        var raised = 0;
        widget.StatusChanged += (_, _) => raised++;

        await widget.StartAsync(CancellationToken.None);
        await Headless.Until(() => widget.Status is not null, "the chip");
        Assert.Equal(new WidgetStatus("Infrastruktur", "4/5 · 3 aktiv", WidgetSeverity.Ok), widget.Status);
        Assert.Empty(widget.Alerts);
        var after = raised;

        // The same state again: Meerkat is not bothered.
        await widget.Controller.RefreshAsync();
        await widget.Controller.RefreshAsync();
        Assert.Equal(after, raised);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task Alerts_ComeFromTheService_AndGoWhenItIsFine() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Api.Answer(Samples.SummaryWithAlerts("""[{"key": "down:nas", "severity": "error", "title": "NAS unreachable", "text": "no answer", "since": 1796570000}]"""));
        var widget = await StartedAsync(setup);

        Assert.Equal(WidgetSeverity.Error, widget.Status!.Severity);
        var alert = Assert.Single(widget.Alerts);
        Assert.Equal("NAS unreachable", alert.Title);
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1796570000), alert.Since);

        setup.Api.Answer(Samples.Summary);
        await widget.Controller.RefreshAsync();
        Assert.Equal(WidgetSeverity.Ok, widget.Status!.Severity);
        Assert.Empty(widget.Alerts);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task ANoServiceFromTheStart_GivesNoChipAtFirst_AndOneWarningLater() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Api.Fail(ApiFailure.Unreachable, "Die Laborkarte ist nicht erreichbar.");
        var widget = await StartedAsync(setup);
        Assert.Null(widget.Status);
        Assert.Empty(widget.Alerts);

        var raised = 0;
        widget.StatusChanged += (_, _) => raised++;
        for (var i = 0; i < 6; i++)
        {
            setup.Time.Advance(TimeSpan.FromSeconds(15));
            await widget.Controller.TickAsync();
        }

        Assert.Equal(new WidgetStatus("Infrastruktur", "nicht erreichbar", WidgetSeverity.Warning), widget.Status);
        Assert.Equal("Laborkarte nicht erreichbar", Assert.Single(widget.Alerts).Title);
        Assert.Equal(1, raised);

        setup.Api.Answer(Samples.Summary);
        setup.Time.Advance(TimeSpan.FromSeconds(15));
        await widget.Controller.TickAsync();
        Assert.Equal(WidgetSeverity.Ok, widget.Status!.Severity);
        Assert.Empty(widget.Alerts);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task TheServiceGoingAway_DoesNotCrashAnything() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = await StartedAsync(setup);
        var window = Headless.Show(new Avalonia.Controls.StackPanel { Children = { widget.HeaderView, widget.View } });

        setup.Api.Throws = new HttpRequestException("gone");
        for (var i = 0; i < 5; i++)
        {
            setup.Time.Advance(TimeSpan.FromSeconds(15));
            await widget.Controller.TickAsync();
            Headless.Settle();
        }

        Assert.Equal(WidgetSeverity.Warning, widget.Status!.Severity);
        Assert.True(widget.ViewModel.HasProblem);
        Assert.False(widget.ViewModel.HasHealth);
        Assert.False(widget.ViewModel.IsInside);
        window.Close();
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task Settings_ChangedByHand_AreFollowed() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = await StartedAsync(setup);

        setup.Store.EditFile("""{"BaseUrl": "http://127.0.0.1:8123/"}""");
        await Headless.Until(() => setup.Api.SummaryCalls.Count > 1, "a new request");

        Assert.Equal("http://127.0.0.1:8123/", setup.Api.SummaryCalls[^1].Address.ToString());
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task Action_OpensTheMapInTheBrowser_AndOnlyWhenThereIsAnAddress() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = await StartedAsync(setup);

        var action = Assert.Single(widget.Actions);
        Assert.Equal("open-map", action.Id);
        Assert.Equal(WidgetActionResult.Done, await action.Run(null, CancellationToken.None));
        Assert.Equal([new Uri("http://127.0.0.1:8790/")], setup.Overlay.Opened);

        setup.Store.EditFile("""{"BaseUrl": "nonsense"}""");
        Assert.Empty(widget.Actions);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task StoppingTheWidget_StopsTheAsking() => Headless.Run(async () =>
    {
        var setup = new Setup();
        var widget = await StartedAsync(setup);
        var calls = setup.Api.SummaryCalls.Count;

        await widget.StopAsync(CancellationToken.None);
        setup.Time.Advance(TimeSpan.FromMinutes(5));
        await widget.Controller.TickAsync();
        setup.Overlay.Show(true, true);
        await Task.Delay(100);

        Assert.Equal(calls, setup.Api.SummaryCalls.Count);
    });
}
