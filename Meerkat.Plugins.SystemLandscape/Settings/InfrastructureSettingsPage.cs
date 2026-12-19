using System.Globalization;
using Avalonia.Controls;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Bridge;
using Meerkat.Plugins.SystemLandscape.ViewModels;
using Meerkat.Plugins.SystemLandscape.Views;

namespace Meerkat.Plugins.SystemLandscape.Settings;

#pragma warning disable CS0618 // Meerkat still shows a page of one's own; moving to Settings is its own task.
public sealed class InfrastructureSettingsPage(InfrastructureSettingsSource source, ILaborkarteApi api, CardSetupViewModel cardSetup) : IWidgetSettingsPage
#pragma warning restore CS0618
{
    public Control CreateView() => new InfrastructureSettingsView { DataContext = new InfrastructureSettingsPageViewModel(source, api, cardSetup) };
}

/// <summary>
/// The address, the access key and the intervals. The settings window has no save button: every value is stored
/// as soon as it is complete and valid, and what is not valid is said next to it and not stored.
/// </summary>
public sealed partial class InfrastructureSettingsPageViewModel : ObservableObject
{
    private readonly InfrastructureSettingsSource _source;
    private readonly ILaborkarteApi _api;

    [ObservableProperty]
    private string _baseUrl;

    [ObservableProperty]
    private string _statusSeconds;

    [ObservableProperty]
    private string _liveSeconds;

    /// <summary>A newly entered key; it travels from the box to the secret store and never back.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(ShowStoredKeyPlaceholder))]
    private string _accessKey = string.Empty;

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(ShowStoredKeyPlaceholder))]
    private bool _hasStoredKey;

    [ObservableProperty]
    private string _urlProblem = string.Empty;

    [ObservableProperty]
    private string _intervalProblem = string.Empty;

    [ObservableProperty]
    private string _keyMessage = string.Empty;

    [ObservableProperty]
    private bool _keyMessageIsProblem;

    [ObservableProperty]
    private string _testMessage = string.Empty;

    [ObservableProperty]
    private bool _testFailed;

    [ObservableProperty]
    private bool _isTesting;

    [ObservableProperty]
    private bool _allowMapActions;

    /// <summary>Why the switch has no effect, where it has none.</summary>
    [ObservableProperty]
    private string _actionsNote = string.Empty;

    public InfrastructureSettingsPageViewModel(InfrastructureSettingsSource source, ILaborkarteApi api, CardSetupViewModel cardSetup)
    {
        CardSetup = cardSetup;
        _source = source;
        _api = api;
        var current = source.Current;
        _baseUrl = current.BaseUrl;
        _statusSeconds = current.StatusIntervalSeconds.ToString(CultureInfo.InvariantCulture);
        _liveSeconds = current.LiveIntervalSeconds.ToString(CultureInfo.InvariantCulture);
        _allowMapActions = current.AllowMapActions;
        NoteActions();
        Initialization = ReadStoredKeyAsync();
        _ = cardSetup.ProbeAsync();
    }

    /// <summary>The offer to set up the Laborkarte, the same as on the page.</summary>
    public CardSetupViewModel CardSetup { get; }

    /// <summary>Completes when it is known whether a key is stored.</summary>
    public Task Initialization { get; }

    /// <summary>The key itself is never read back into the page; dots stand in for it.</summary>
    public bool ShowStoredKeyPlaceholder => HasStoredKey && AccessKey.Length == 0;

    public bool HasUrlProblem => UrlProblem.Length > 0;

    public bool HasIntervalProblem => IntervalProblem.Length > 0;

    public bool HasKeyMessage => KeyMessage.Length > 0;

    public bool HasTestMessage => TestMessage.Length > 0;

    public bool HasActionsNote => ActionsNote.Length > 0;

    partial void OnActionsNoteChanged(string value) => OnPropertyChanged(nameof(HasActionsNote));

    partial void OnAllowMapActionsChanged(bool value)
    {
        if (value != _source.Current.AllowMapActions)
        {
            _source.Update(settings => settings.AllowMapActions = value);
        }

        NoteActions();
    }

    private void NoteActions() =>
        ActionsNote = AllowMapActions && !(_source.Current.BaseAddress is { } address && MachineBridge.IsThisComputer(address))
            ? "Wirkt nur, wenn die Laborkarte auf diesem Rechner läuft (Adresse 127.0.0.1 oder localhost)."
            : string.Empty;

    partial void OnUrlProblemChanged(string value) => OnPropertyChanged(nameof(HasUrlProblem));

    partial void OnIntervalProblemChanged(string value) => OnPropertyChanged(nameof(HasIntervalProblem));

    partial void OnKeyMessageChanged(string value) => OnPropertyChanged(nameof(HasKeyMessage));

    partial void OnTestMessageChanged(string value) => OnPropertyChanged(nameof(HasTestMessage));

    /// <summary>Stores the address when it is one; otherwise says what is wrong and keeps the one stored last.</summary>
    [RelayCommand]
    private void StoreUrl()
    {
        if (!InfrastructureSettings.TryParseBaseAddress(BaseUrl, out _, out var problem))
        {
            UrlProblem = problem;
            return;
        }

        UrlProblem = string.Empty;
        var text = BaseUrl.Trim();
        if (text != _source.Current.BaseUrl)
        {
            _source.Update(settings => settings.BaseUrl = text);
            NoteActions();
            _ = CardSetup.ProbeAsync();
        }
    }

    [RelayCommand]
    private void StoreIntervals()
    {
        if (!int.TryParse(StatusSeconds.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var status)
            || status is < InfrastructureSettings.MinStatusSeconds or > InfrastructureSettings.MaxStatusSeconds)
        {
            IntervalProblem = $"Abfrage bei geschlossenem Panel: eine Zahl von {InfrastructureSettings.MinStatusSeconds} bis {InfrastructureSettings.MaxStatusSeconds} Sekunden.";
            return;
        }

        if (!int.TryParse(LiveSeconds.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var live)
            || live is < InfrastructureSettings.MinLiveSeconds or > InfrastructureSettings.MaxLiveSeconds)
        {
            IntervalProblem = $"Abfrage bei geöffnetem Panel: eine Zahl von {InfrastructureSettings.MinLiveSeconds} bis {InfrastructureSettings.MaxLiveSeconds} Sekunden.";
            return;
        }

        IntervalProblem = string.Empty;
        if (status != _source.Current.StatusIntervalSeconds || live != _source.Current.LiveIntervalSeconds)
        {
            _source.Update(settings =>
            {
                settings.StatusIntervalSeconds = status;
                settings.LiveIntervalSeconds = live;
            });
        }
    }

    /// <summary>Puts a newly entered key into the secret store; an empty box keeps the stored one.</summary>
    [RelayCommand]
    private void StoreKey()
    {
        var key = AccessKey.Trim();
        if (key.Length == 0)
        {
            return;
        }

        if (!HttpLaborkarteApi.IsValidKey(key))
        {
            KeyMessage = "Der Schlüssel darf nur sichtbare Zeichen ohne Leerzeichen, Komma, Semikolon, Anführungszeichen und Backslash enthalten.";
            KeyMessageIsProblem = true;
            return;
        }

        try
        {
            _source.WriteKey(key);
        }
        catch (Exception)
        {
            KeyMessage = "Der Schlüssel konnte nicht im Schlüsselbund gespeichert werden.";
            KeyMessageIsProblem = true;
            return;
        }

        AccessKey = string.Empty;
        HasStoredKey = true;
        KeyMessage = "Der Schlüssel ist im Schlüsselbund gespeichert.";
        KeyMessageIsProblem = false;
    }

    [RelayCommand]
    private void RemoveKey()
    {
        try
        {
            _source.DeleteKey();
        }
        catch (Exception)
        {
            KeyMessage = "Der Schlüssel konnte nicht aus dem Schlüsselbund entfernt werden.";
            KeyMessageIsProblem = true;
            return;
        }

        AccessKey = string.Empty;
        HasStoredKey = false;
        KeyMessage = "Der Schlüssel ist entfernt.";
        KeyMessageIsProblem = false;
    }

    /// <summary>One read of the summary with the stored settings, to see whether the address and the key are right.</summary>
    [RelayCommand]
    private async Task TestAsync()
    {
        if (!InfrastructureSettings.TryParseBaseAddress(_source.Current.BaseUrl, out var address, out var problem))
        {
            TestMessage = problem;
            TestFailed = true;
            return;
        }

        IsTesting = true;
        try
        {
            var key = await _source.ReadKeyAsync();
            var result = await _api.GetSummaryAsync(address, key, CancellationToken.None);
            TestFailed = !result.IsOk;
            TestMessage = result.Value is { } summary
                ? $"Verbunden: {summary.HostsOnline} von {summary.HostsTotal} Rechnern erreichbar, {summary.Jobs.Run} Aufträge aktiv."
                : result.Message;
        }
        finally
        {
            IsTesting = false;
        }
    }

    private async Task ReadStoredKeyAsync() => HasStoredKey = !string.IsNullOrEmpty(await _source.ReadKeyAsync());
}
