using System.Runtime.InteropServices;
using Avalonia.Controls;
using Avalonia.Threading;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Bridge;
using Meerkat.Plugins.SystemLandscape.Cinema;
using Meerkat.Plugins.SystemLandscape.Install;
using Meerkat.Plugins.SystemLandscape.Settings;
using Meerkat.Plugins.SystemLandscape.ViewModels;
using Meerkat.Plugins.SystemLandscape.Views;
using Meerkat.Plugins.SystemLandscape.Web;
using Meerkat.Ssh;

namespace Meerkat.Plugins.SystemLandscape;

/// <summary>What the widget reaches outside of Meerkat with; tests put their own in its place.</summary>
internal sealed record InfrastructureEnvironment(
    ILaborkarteApi Api, TimeProvider TimeProvider, ICardInstaller Installer, IBrowser Browser, IWebWindows? Windows, BridgeEnvironment Bridge)
{
    public static InfrastructureEnvironment OfThisComputer() => new(
        new HttpLaborkarteApi(),
        TimeProvider.System,
        CardInstaller.OfThisPlugin(),
        new SystemBrowser(),
        OperatingSystem.IsWindows() ? new Win32WebWindows() : X11WebWindows.TryConnect(),
        BridgeEnvironment.OfThisComputer());
}

/// <summary>What the bridge to Meerkat and the cinema screen reach outside of Meerkat with.</summary>
internal sealed record BridgeEnvironment(
    IBridgeApi Api, Func<string?> ReadKey, Lazy<IWindowServer?> Windows, IProcessTree Processes, IMoonlightProcesses Moonlight, IProgramStarter Programs)
{
    public static BridgeEnvironment OfThisComputer()
    {
        var processes = new ProcessTree();
        return new BridgeEnvironment(
            new HttpBridgeApi(),
            BridgeKey.Read,
            new Lazy<IWindowServer?>(() => OperatingSystem.IsWindows() ? Win32WindowServer.TryConnect() : XcbWindowServer.TryConnect()),
            processes,
            new MoonlightProcesses(processes),
            new ProgramStarter());
    }
}

/// <summary>
/// Shows the Laborkarte, a service of the user's own that watches the lab: a chip with the machines that answer
/// and the jobs that run, its alarms, and on its tab the web page of the service itself. It only reads; where
/// none runs on this computer it offers to set up the one that comes with the plugin. Where the user allows it,
/// the buttons of the map run what Meerkat and its plugins offer for a machine.
/// </summary>
public sealed class InfrastructureWidget : IOverlayWidget
{
    public const string WidgetId = "system-landscape";

    private readonly InfrastructureController _controller;
    private readonly InfrastructureViewModel _viewModel;
    private readonly CardSetupViewModel _cardSetup;
    private readonly InfrastructureSettingsPage _settingsPage;
    private readonly IOverlayCommands _commands;
    private readonly IOverlayState _overlay;
    private readonly InfrastructureSettingsSource _source;
    private readonly WebPage _page;
    private readonly CinemaScreen _cinema;
    private readonly MachineBridge _bridge;
    private readonly List<PosixSignalRegistration> _endOfProcess = [];
    private DispatcherTimer? _timer;
    private DispatcherTimer? _pageTimer;
    private InfrastructureView? _view;
    private InfrastructureHeaderView? _headerView;

    /// <summary>Meerkat creates the widget of a plugin with the services it offers; the rest is built here.</summary>
    public InfrastructureWidget(
        IWidgetSettingsStore settingsStore,
        IWidgetSecretStore secretStore,
        IOverlayState overlayState,
        IOverlayCommands overlayCommands,
        IMeerkatApp app,
        MachineRegistry machines,
        ISshClient ssh)
        : this(settingsStore, secretStore, overlayState, overlayCommands, app, machines, ssh, InfrastructureEnvironment.OfThisComputer())
    {
    }

    internal InfrastructureWidget(
        IWidgetSettingsStore settingsStore,
        IWidgetSecretStore secretStore,
        IOverlayState overlayState,
        IOverlayCommands overlayCommands,
        IMeerkatApp app,
        MachineRegistry machines,
        ISshClient ssh,
        InfrastructureEnvironment environment)
    {
        _commands = overlayCommands;
        _overlay = overlayState;
        var source = _source = new InfrastructureSettingsSource(settingsStore, secretStore);
        _page = new WebPage(environment.Browser, environment.Windows, environment.TimeProvider);
        _controller = new InfrastructureController(source, environment.Api, overlayState, environment.TimeProvider);
        _cardSetup = new CardSetupViewModel(source, environment.Api, environment.Installer);
        _viewModel = new InfrastructureViewModel(_controller, overlayCommands, overlayState, _cardSetup, _page);
        _settingsPage = new InfrastructureSettingsPage(source, environment.Api, _cardSetup);
        var bridge = environment.Bridge;
        _cinema = new CinemaScreen(bridge.Windows, bridge.Processes, bridge.Moonlight, environment.TimeProvider, Environment.ProcessId);
        _page.Ending += (_, _) => _cinema.Leave();
        _bridge = new MachineBridge(
            source,
            bridge.Api,
            bridge.ReadKey,
            () => MachineActionsOf(app),
            machines,
            ssh,
            new ServerMenu(settingsStore, source),
            bridge.Programs,
            _cinema,
            overlayCommands,
            environment.TimeProvider);
        _controller.Changed += (_, _) =>
        {
            _cardSetup.Observe(_controller.Snapshot);
            Publish();
        };
        _cardSetup.Installed += (_, _) => _ = _controller.RefreshAsync();
        Publish();
    }

    public event EventHandler? StatusChanged;

    public string Id => WidgetId;

    public string Title => "Infrastruktur";

    public string Icon => "\uE774";

    // The map is a page one works in; the user can switch this off in the settings.
    public bool PrefersFullScreen => true;

    public Control View => _view ??= new InfrastructureView { DataContext = _viewModel };

    public Control HeaderView => _headerView ??= new InfrastructureHeaderView { DataContext = _viewModel };

#pragma warning disable CS0618 // Meerkat still shows a page of one's own; moving to Settings is its own task.
    public IWidgetSettingsPage SettingsPage => _settingsPage;
#pragma warning restore CS0618

    public WidgetStatus? Status { get; private set; }

    public IReadOnlyList<WidgetAlert> Alerts { get; private set; } = [];

    public IReadOnlyList<WidgetAction> Actions =>
        _controller.BaseAddress is { } address
            ?
            [
                new()
                {
                    Id = "open-map",
                    Title = "Infrastrukturkarte im Browser öffnen",
                    Run = (_, _) =>
                    {
                        _commands.OpenUrl(address);
                        return Task.FromResult(WidgetActionResult.Done);
                    },
                },
            ]
            : [];

    internal InfrastructureController Controller => _controller;

    internal WebPage Page => _page;

    internal MachineBridge Bridge => _bridge;

    internal CinemaScreen Cinema => _cinema;

    internal InfrastructureViewModel ViewModel => _viewModel;

    internal CardSetupViewModel CardSetup => _cardSetup;

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _controller.Start();
        _page.Revive();
        _bridge.Start();
        WatchForTheEnd();
        _pageTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(100) };
        _pageTimer.Tick += OnPageTick;
        _pageTimer.Start();
        _timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        _timer.Tick += OnTick;
        _timer.Start();
        _ = _controller.TickAsync();
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        if (_timer is not null)
        {
            _timer.Tick -= OnTick;
            _timer.Stop();
            _timer = null;
        }

        if (_pageTimer is not null)
        {
            _pageTimer.Tick -= OnPageTick;
            _pageTimer.Stop();
            _pageTimer = null;
        }

        // Before the browser goes: the picture of a stream is given back and the stream goes on.
        _bridge.Stop();
        _page.Shutdown();
        StopWatchingForTheEnd();
        _controller.Stop();
        return Task.CompletedTask;
    }

    private void OnTick(object? sender, EventArgs e) => _ = _controller.TickAsync();

    private void OnPageTick(object? sender, EventArgs e)
    {
        TickPage();
        TickMachines();
    }

    /// <summary>Lets the bridge ask what the map wants, and keeps the picture of a stream where it belongs.</summary>
    internal void TickMachines()
    {
        _ = _bridge.TickAsync();
        var page = _page.State == PageState.Outside ? PagePlace.PoppedOut
            : _page is { State: PageState.Inside, Watched: true, Available: true } ? PagePlace.Shown
            : PagePlace.Away;

        // In a window of its own the page takes the screen of the cinema with it.
        _cinema.Tick((uint)(page == PagePlace.PoppedOut ? _page.OwnWindow : _page.Holder), page);
    }

    private static IMeerkatMachines? MachineActionsOf(IMeerkatApp app)
    {
        try
        {
            return app.Machines;
        }
        catch (NotSupportedException)
        {
            return null;
        }
    }

    /// <summary>Tells the page what it has to know and lets it take its next step.</summary>
    internal void TickPage()
    {
        // The secret store may take its time; until it has answered, the page waits.
        var key = _source.ReadKeyAsync();
        if (!key.IsCompletedSuccessfully)
        {
            return;
        }

        var snapshot = _controller.Snapshot;
        _page.Point(_controller.BaseAddress, key.Result);
        _page.Available = snapshot.IsConfigured
            && snapshot.Summary is not null
            && !snapshot.IsUnreachable
            && snapshot.Failure != ApiFailure.Unauthorized;
        _page.Watched = _viewModel.IsViewShown && _viewModel.IsPanelOpen;
        _page.Tick();
    }

    // However Meerkat is told to end, the browser ends with it. (Should it not be told, the browser notices by itself.)
    private void WatchForTheEnd()
    {
        AppDomain.CurrentDomain.ProcessExit += OnProcessExit;
        if (!OperatingSystem.IsWindows())
        {
            foreach (var signal in new[] { PosixSignal.SIGTERM, PosixSignal.SIGINT, PosixSignal.SIGHUP, PosixSignal.SIGQUIT })
            {
                _endOfProcess.Add(PosixSignalRegistration.Create(signal, _ => EndAll()));
            }
        }
    }

    private void StopWatchingForTheEnd()
    {
        AppDomain.CurrentDomain.ProcessExit -= OnProcessExit;
        foreach (var registration in _endOfProcess)
        {
            registration.Dispose();
        }

        _endOfProcess.Clear();
    }

    private void OnProcessExit(object? sender, EventArgs e) => EndAll();

    private void EndAll()
    {
        _cinema.Release();
        _page.Shutdown();
    }

    private void Publish()
    {
        var (status, alerts) = InfrastructureReport.Of(_controller.Snapshot);
        if (status == Status && alerts.SequenceEqual(Alerts))
        {
            return;
        }

        Status = status;
        Alerts = alerts;
        StatusChanged?.Invoke(this, EventArgs.Empty);
    }
}
