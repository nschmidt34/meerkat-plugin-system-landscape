using Meerkat.Plugins.SystemLandscape.Api;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>When the widget asks, and what it does with the answers. No display and no clock of its own.</summary>
public class ControllerTests
{
    private static InfrastructureController Started(Setup setup)
    {
        setup.Controller.Start();
        return setup.Controller;
    }

    [Fact]
    public async Task WithTheStatusBarOnly_ItAsksEveryFifteenSeconds()
    {
        var setup = new Setup();
        var controller = Started(setup);

        await controller.TickAsync();
        setup.Time.Advance(TimeSpan.FromSeconds(14));
        await controller.TickAsync();
        Assert.Single(setup.Api.SummaryCalls);

        setup.Time.Advance(TimeSpan.FromSeconds(1));
        await controller.TickAsync();
        Assert.Equal(2, setup.Api.SummaryCalls.Count);
        Assert.NotNull(controller.Snapshot.Summary);
        Assert.Equal(Setup.Start.AddSeconds(15), controller.Snapshot.LastOk);
    }

    [Fact]
    public async Task WithThePanelOpen_ItAsksEveryThreeSeconds()
    {
        var setup = new Setup();
        setup.Overlay.Show(true, panelOpen: true);
        var controller = Started(setup);

        for (var second = 0; second < 10; second++)
        {
            await controller.TickAsync();
            setup.Time.Advance(TimeSpan.FromSeconds(1));
        }

        Assert.Equal(4, setup.Api.SummaryCalls.Count);
    }

    [Fact]
    public async Task WhileMeerkatIsHidden_ItAsksNothing()
    {
        var setup = new Setup();
        setup.Overlay.Show(false, panelOpen: true);
        var controller = Started(setup);

        for (var minute = 0; minute < 5; minute++)
        {
            setup.Time.Advance(TimeSpan.FromMinutes(1));
            await controller.TickAsync();
            await controller.RefreshAsync();
        }

        Assert.Empty(setup.Api.SummaryCalls);
        Assert.Empty(setup.Api.TopologyCalls);
        setup.Overlay.Show(true, panelOpen: false);
        await Task.Delay(100);
        Assert.Single(setup.Api.SummaryCalls);
    }

    [Fact]
    public async Task OpeningThePanel_LooksAtOnceIfTheLastLookIsOld()
    {
        var setup = new Setup();
        var controller = Started(setup);
        await controller.TickAsync();
        setup.Time.Advance(TimeSpan.FromSeconds(5));

        setup.Overlay.Show(true, panelOpen: true);
        await Task.Delay(100);

        Assert.Equal(2, setup.Api.SummaryCalls.Count);
    }

    [Fact]
    public async Task ANotStartedController_AsksNothing()
    {
        var setup = new Setup();

        await setup.Controller.TickAsync();
        await setup.Controller.RefreshAsync();
        Assert.Empty(setup.Api.SummaryCalls);

        setup.Controller.Start();
        setup.Controller.Stop();
        await setup.Controller.TickAsync();
        Assert.Empty(setup.Api.SummaryCalls);
    }

    [Fact]
    public async Task TheLayout_IsReadOnceAndAgainWhenItIsOldOrAMachineIsNew()
    {
        var setup = new Setup();
        var controller = Started(setup);

        await controller.TickAsync();
        Assert.Single(setup.Api.TopologyCalls);
        Assert.NotNull(controller.Snapshot.Topology);

        setup.Time.Advance(TimeSpan.FromSeconds(20));
        await controller.TickAsync();
        Assert.Single(setup.Api.TopologyCalls);

        setup.Time.Advance(TimeSpan.FromMinutes(6));
        await controller.TickAsync();
        Assert.Equal(2, setup.Api.TopologyCalls.Count);

        // A machine the layout does not know: read again, but not more often than every half minute.
        setup.Api.Answer(Samples.Summary.Replace("\"nodes\": [", "\"nodes\": [{\"id\": \"new\", \"pos\": [1, 1], \"state\": \"on\"},", StringComparison.Ordinal));
        setup.Time.Advance(TimeSpan.FromSeconds(15));
        await controller.TickAsync();
        Assert.Equal(2, setup.Api.TopologyCalls.Count);
        setup.Time.Advance(TimeSpan.FromSeconds(15));
        await controller.TickAsync();
        Assert.Equal(3, setup.Api.TopologyCalls.Count);
    }

    [Fact]
    public async Task WithoutALayout_TheMapStillHasTheSummary()
    {
        var setup = new Setup();
        setup.Api.Topology = ApiResult<Model.LabTopology>.Failed(ApiFailure.NotFound, "none");
        var controller = Started(setup);

        await controller.TickAsync();

        Assert.NotNull(controller.Snapshot.Summary);
        Assert.Null(controller.Snapshot.Topology);
        Assert.Equal(ApiFailure.None, controller.Snapshot.Failure);
    }

    [Fact]
    public async Task FailedRequests_AreCountedAndKeepTheLastAnswer()
    {
        var setup = new Setup();
        var controller = Started(setup);
        await controller.TickAsync();
        var summary = controller.Snapshot.Summary;
        setup.Api.Fail(ApiFailure.Unreachable, "gone");

        for (var i = 0; i < 4; i++)
        {
            setup.Time.Advance(TimeSpan.FromSeconds(15));
            await controller.TickAsync();
        }

        var snapshot = controller.Snapshot;
        Assert.Equal(4, snapshot.FailureCount);
        Assert.Equal(Setup.Start.AddSeconds(15), snapshot.FailingSince);
        Assert.Same(summary, snapshot.Summary);
        Assert.True(snapshot.IsUnreachable);
        Assert.Null(snapshot.Current);
        Assert.Equal("gone", snapshot.Message);

        setup.Api.Answer(Samples.Summary);
        setup.Time.Advance(TimeSpan.FromSeconds(15));
        await controller.TickAsync();
        Assert.Equal(0, controller.Snapshot.FailureCount);
        Assert.False(controller.Snapshot.IsUnreachable);
        Assert.Null(controller.Snapshot.FailingSince);
    }

    [Fact]
    public async Task AFailingService_IsAskedNoMoreOftenThanEveryFiveSeconds()
    {
        var setup = new Setup();
        setup.Overlay.Show(true, panelOpen: true);
        setup.Api.Fail(ApiFailure.Unreachable);
        var controller = Started(setup);

        for (var second = 0; second < 20; second++)
        {
            await controller.TickAsync();
            setup.Time.Advance(TimeSpan.FromSeconds(1));
        }

        Assert.InRange(setup.Api.SummaryCalls.Count, 3, 5);
    }

    [Fact]
    public async Task AnExceptionOfTheApi_IsAFailureAndNoCrash()
    {
        var setup = new Setup();
        setup.Api.Throws = new InvalidDataException("boom with topsecretkey");
        var controller = Started(setup);

        await controller.TickAsync();

        Assert.Equal(1, controller.Snapshot.FailureCount);
        Assert.DoesNotContain("topsecretkey", controller.Snapshot.Message, StringComparison.Ordinal);
        setup.Api.Throws = null;
        setup.Time.Advance(TimeSpan.FromSeconds(15));
        await controller.TickAsync();
        Assert.Equal(0, controller.Snapshot.FailureCount);
    }

    [Fact]
    public async Task AnUnusableAddress_AsksNothingAndSaysWhy()
    {
        var setup = new Setup();
        setup.Store.EditFile("""{"BaseUrl": "ftp://nowhere/"}""");
        var controller = Started(setup);

        await controller.TickAsync();
        await controller.RefreshAsync();

        Assert.Empty(setup.Api.SummaryCalls);
        Assert.False(controller.Snapshot.IsConfigured);
        Assert.Contains("http", controller.Snapshot.ConfigProblem, StringComparison.Ordinal);
        Assert.Null(controller.BaseAddress);
    }

    [Fact]
    public async Task ChangingTheSettings_StartsOverWithTheNewAddress()
    {
        var setup = new Setup();
        var controller = Started(setup);
        await controller.TickAsync();
        Assert.NotNull(controller.Snapshot.Summary);
        var changes = 0;
        controller.Changed += (_, _) => changes++;

        setup.Source.Update(settings => settings.BaseUrl = "http://127.0.0.1:9999");
        await Task.Delay(100);

        Assert.True(changes > 0);
        Assert.Equal("http://127.0.0.1:9999/", setup.Api.SummaryCalls[^1].Address.ToString());
        Assert.Equal(2, setup.Api.TopologyCalls.Count);
    }

    [Fact]
    public async Task AnAnswerForAnOldAddress_IsDropped()
    {
        var setup = new Setup();
        var controller = Started(setup);
        var gate = setup.Api.Gate = new TaskCompletionSource();
        var pending = controller.TickAsync();
        await Task.Delay(50);

        setup.Source.Update(settings => settings.BaseUrl = "http://127.0.0.1:9999/");
        gate.TrySetResult();
        await pending;

        Assert.Null(controller.Snapshot.Summary);
    }

    [Fact]
    public async Task Stopping_CancelsWhatIsInFlight()
    {
        var setup = new Setup();
        var controller = Started(setup);
        var gate = setup.Api.Gate = new TaskCompletionSource();
        var pending = controller.TickAsync();
        await Task.Delay(50);

        controller.Stop();
        await pending;

        Assert.Null(controller.Snapshot.Summary);
        Assert.False(gate.Task.IsCompleted);
    }
}
