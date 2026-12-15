using Avalonia.Controls;
using Avalonia.Threading;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Install;
using Meerkat.Plugins.SystemLandscape.Settings;
using Meerkat.Plugins.SystemLandscape.ViewModels;
using Meerkat.Plugins.SystemLandscape.Views;

namespace Meerkat.Plugins.SystemLandscape;

/// <summary>What the widget reaches outside of Meerkat with; tests put their own in its place.</summary>
internal sealed record InfrastructureEnvironment(ILaborkarteApi Api, TimeProvider TimeProvider, ICardInstaller Installer)
{
    public static InfrastructureEnvironment OfThisComputer() => new(new HttpLaborkarteApi(), TimeProvider.System, CardInstaller.OfThisPlugin());
}

/// <summary>
/// Shows the Laborkarte, a service of the user's own that watches the lab: a chip with the machines that answer
/// and the jobs that run, its alarms, and a small map of the lab on its page. It only reads from the service; where
/// none runs on this computer it offers to set up the one that comes with the plugin.
/// </summary>
public sealed class InfrastructureWidget : IOverlayWidget
{
    public const string WidgetId = "system-landscape";

    private readonly InfrastructureController _controller;
    private readonly InfrastructureViewModel _viewModel;
    private readonly CardSetupViewModel _cardSetup;
    private readonly InfrastructureSettingsPage _settingsPage;
    private readonly IOverlayCommands _commands;
    private DispatcherTimer? _timer;
    private InfrastructureView? _view;
    private InfrastructureHeaderView? _headerView;

    /// <summary>Meerkat creates the widget of a plugin with the services it offers; the rest is built here.</summary>
    public InfrastructureWidget(IWidgetSettingsStore settingsStore, IWidgetSecretStore secretStore, IOverlayState overlayState, IOverlayCommands overlayCommands)
        : this(settingsStore, secretStore, overlayState, overlayCommands, InfrastructureEnvironment.OfThisComputer())
    {
    }

    internal InfrastructureWidget(
        IWidgetSettingsStore settingsStore,
        IWidgetSecretStore secretStore,
        IOverlayState overlayState,
        IOverlayCommands overlayCommands,
        InfrastructureEnvironment environment)
    {
        _commands = overlayCommands;
        var source = new InfrastructureSettingsSource(settingsStore, secretStore);
        _controller = new InfrastructureController(source, environment.Api, overlayState, environment.TimeProvider);
        _cardSetup = new CardSetupViewModel(source, environment.Api, environment.Installer);
        _viewModel = new InfrastructureViewModel(_controller, overlayCommands, _cardSetup, source);
        _settingsPage = new InfrastructureSettingsPage(source, environment.Api, _cardSetup);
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

    public Control View => _view ??= new InfrastructureView { DataContext = _viewModel };

    public Control HeaderView => _headerView ??= new InfrastructureHeaderView { DataContext = _viewModel };

    public IWidgetSettingsPage SettingsPage => _settingsPage;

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

    internal InfrastructureViewModel ViewModel => _viewModel;

    internal CardSetupViewModel CardSetup => _cardSetup;

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _controller.Start();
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

        _controller.Stop();
        return Task.CompletedTask;
    }

    private void OnTick(object? sender, EventArgs e) => _ = _controller.TickAsync();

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
