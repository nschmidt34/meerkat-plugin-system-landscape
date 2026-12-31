using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Model;
using Meerkat.Plugins.SystemLandscape.Web;

namespace Meerkat.Plugins.SystemLandscape.ViewModels;

/// <summary>The tab and its header: what the Laborkarte says in short, and how it is with its page in the tab.</summary>
public sealed partial class InfrastructureViewModel : ObservableObject
{
    private readonly InfrastructureController _controller;
    private readonly IOverlayCommands _commands;
    private readonly IOverlayState _overlay;
    private readonly WebPage _page;

    [ObservableProperty]
    private string _connectionText = string.Empty;

    [ObservableProperty]
    private bool _hasProblem;

    /// <summary>"Alles in Ordnung", or how many notes there are; empty while nothing is known.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(HasHealth))]
    private string _healthText = string.Empty;

    [ObservableProperty]
    private bool _isHealthy;

    [ObservableProperty]
    private string _claudeText = string.Empty;

    [ObservableProperty]
    private bool _isClaudeWorking;

    /// <summary>The window to put into the tab; 0 while there never was one.</summary>
    [ObservableProperty]
    private nint _holder;

    /// <summary>Whether the page is in the holder, to be shown where the holder is.</summary>
    [ObservableProperty]
    private bool _isInside;

    /// <summary>What stands where the page belongs while it is not there.</summary>
    [ObservableProperty]
    private string _pageMessage = string.Empty;

    [ObservableProperty]
    private bool _canPopOut;

    [ObservableProperty]
    private bool _canPopIn;

    [ObservableProperty]
    private bool _canRetry;

    /// <summary>Whether the message comes with a button that opens the page in the browser of the user.</summary>
    [ObservableProperty]
    private bool _offersBrowser;

    public InfrastructureViewModel(InfrastructureController controller, IOverlayCommands commands, IOverlayState overlay, CardSetupViewModel cardSetup, WebPage page)
    {
        CardSetup = cardSetup;
        _controller = controller;
        _commands = commands;
        _overlay = overlay;
        _page = page;
        controller.Changed += (_, _) => Update();
        page.Changed += (_, _) => UpdatePage();
        Update();
    }

    /// <summary>Raised when the page was given a window of its own while the panel is open, which would lie over it.</summary>
    public event EventHandler? PanelInTheWay;

    public CardSetupViewModel CardSetup { get; }

    public bool HasHealth => HealthText.Length > 0;

    /// <summary>The address of the map in the browser, if the settings name one.</summary>
    public bool CanOpenBrowser => _controller.BaseAddress is not null;

    public string HandleKind => _page.HandleKind;

    /// <summary>Whether the panel is open; the page leaves with it at once and comes back when it has arrived.</summary>
    public bool IsPanelOpen => _overlay is { IsVisible: true, IsPanelOpen: true };

    /// <summary>Set by the view: whether the tab is the one that is chosen.</summary>
    public bool IsViewShown { get; set; }

    [RelayCommand]
    private Task Reload()
    {
        _page.Restart();
        return _controller.RefreshAsync();
    }

    [RelayCommand]
    private void PopOut()
    {
        _page.PopOut();
        if (_page.State == PageState.Outside && IsPanelOpen)
        {
            PanelInTheWay?.Invoke(this, EventArgs.Empty);
        }
    }

    [RelayCommand]
    private void PopIn() => _page.PopIn();

    [RelayCommand]
    private void OpenSettings() => _commands.OpenSettings();

    /// <summary>Hands the address of the map to the browser of the user; the address was checked when the settings were read.</summary>
    [RelayCommand]
    private void OpenBrowser()
    {
        if (_controller.BaseAddress is { } address)
        {
            _commands.OpenUrl(address);
        }
    }

    private void Update()
    {
        var snapshot = _controller.Snapshot;
        HasProblem = snapshot.ConfigProblem is not null || snapshot.Failure != ApiFailure.None;
        ConnectionText = snapshot.ConfigProblem
            ?? (snapshot.Failure != ApiFailure.None
                ? snapshot.Message + (snapshot.LastOk is { } last ? $" Letzter Stand von {last.ToLocalTime():HH:mm:ss}." : string.Empty)
                : string.Empty);
        UpdateHeader(snapshot.ConfigProblem is null && !snapshot.IsUnreachable ? snapshot.Summary : null);
        OnPropertyChanged(nameof(CanOpenBrowser));
        UpdatePage();
    }

    private void UpdateHeader(LabSummary? summary)
    {
        if (summary is null)
        {
            HealthText = string.Empty;
            ClaudeText = string.Empty;
            IsClaudeWorking = false;
            return;
        }

        var notes = summary.Alerts.Count(alert => alert.Level != AlertLevel.Info);
        IsHealthy = notes == 0;
        HealthText = notes == 0 ? "Alles in Ordnung" : $"{notes} {(notes > 1 ? "Hinweise" : "Hinweis")} – bitte ansehen";
        var helpers = summary.Active.Count(job => !job.IsSession && job.State == JobState.Run);
        IsClaudeWorking = summary.Active.Any(job => job.State == JobState.Run);
        ClaudeText = !IsClaudeWorking ? "Claude ruht gerade"
            : helpers == 0 ? "Claude arbeitet"
            : $"Claude arbeitet mit {helpers} {(helpers > 1 ? "Helfern" : "Helfer")}";
    }

    private void UpdatePage()
    {
        var state = _page.State;
        Holder = _page.Holder;
        var covered = _page.IsCovered;
        IsInside = covered || (state == PageState.Inside && _page.Available);
        CanPopOut = covered || state == PageState.Inside;
        CanPopIn = !covered && state == PageState.Outside;
        CanRetry = state == PageState.Failed;
        OffersBrowser = CanOpenBrowser && (state == PageState.Failed || !_page.IsSupported || !_page.HasBrowser);
        PageMessage = covered ? string.Empty : Message(state);
    }

    private string Message(PageState state)
    {
        var snapshot = _controller.Snapshot;
        if (!snapshot.IsConfigured)
        {
            return string.Empty;
        }

        if (!_page.IsSupported)
        {
            return "Auf diesem System kann die Karte nicht hier im Reiter erscheinen. Sie öffnet sich in deinem Browser.";
        }

        if (!_page.HasBrowser)
        {
            return OperatingSystem.IsWindows()
                ? "Um die Karte hier im Reiter zu zeigen, braucht es Microsoft Edge oder Google Chrome. Keiner von beiden wurde gefunden."
                : "Um die Karte hier im Reiter zu zeigen, braucht es Google Chrome oder Chromium (nicht als Snap). Keiner wurde gefunden.";
        }

        return state switch
        {
            PageState.Failed => _page.Problem,
            PageState.Outside => "Die Karte ist in einem eigenen Fenster.",
            _ when snapshot.Summary is null && snapshot.Failure == ApiFailure.None => "Die Laborkarte wird gesucht …",
            _ when !_page.Available => "Die Karte erscheint hier, sobald die Laborkarte antwortet.",
            PageState.Inside => string.Empty,
            _ => "Die Karte wird geladen …",
        };
    }
}
