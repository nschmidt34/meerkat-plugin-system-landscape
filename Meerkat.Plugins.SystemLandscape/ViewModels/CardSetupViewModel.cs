using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Install;
using Meerkat.Plugins.SystemLandscape.Settings;

namespace Meerkat.Plugins.SystemLandscape.ViewModels;

public enum SetupStage
{
    Idle,
    Asking,
    Running,
    Finished,
}

/// <summary>
/// The offer to set up the Laborkarte that comes with the plugin, shown on the page and on the settings page alike.
/// It is made only while nothing answers at the address of the settings and that is the address the setup serves.
/// Nothing runs before the user has asked for it and then confirmed what will happen. Where the setup cannot work at
/// all (neither Linux nor Windows), there is no offer, only a hint where to run it and where to say so here.
/// </summary>
public sealed partial class CardSetupViewModel : ObservableObject
{
    private readonly InfrastructureSettingsSource _source;
    private readonly ILaborkarteApi _api;
    private readonly ICardInstaller _installer;
    private bool _missing;

    [ObservableProperty]
    private SetupStage _stage;

    [ObservableProperty]
    private bool _failed;

    [ObservableProperty]
    private string _resultText = string.Empty;

    [ObservableProperty]
    private string _resultDetails = string.Empty;

    public CardSetupViewModel(InfrastructureSettingsSource source, ILaborkarteApi api, ICardInstaller installer)
    {
        _source = source;
        _api = api;
        _installer = installer;
    }

    /// <summary>Raised when the script reported success.</summary>
    public event EventHandler? Installed;

    public bool IsOffered => Stage == SetupStage.Idle && _missing && CanServe(_source.Current.BaseAddress);

    public bool IsAsking => Stage == SetupStage.Asking;

    public bool IsRunning => Stage == SetupStage.Running;

    public bool IsFinished => Stage == SetupStage.Finished;

    /// <summary>Nothing answers, and this system cannot set the Laborkarte up: say where it can run.</summary>
    public bool IsHinted => Stage == SetupStage.Idle && _missing && !_installer.Supported;

    public bool IsShown => IsOffered || IsHinted || Stage != SetupStage.Idle;

    public string Hint =>
        "Unter dieser Adresse antwortet keine Laborkarte. Dieses Plugin richtet sie nur unter Linux und Windows ein. "
        + "Betreibe die Laborkarte auf einem Linux- oder Windows-Rechner und trage dessen Adresse hier in den Einstellungen ein "
        + "(bei einer Adresse im Netz auch den Zugriffsschlüssel).";

    public bool HasResultDetails => ResultDetails.Length > 0;

    /// <summary>What will happen, said before it happens.</summary>
    public string Question
    {
        get
        {
            var at = _installer.Places;
            return "Laborkarte auf diesem Rechner einrichten? Das passiert:\n"
                + $"• Das Programm kommt nach {at.Program} (bei jeder Einrichtung ganz ersetzt), {at.Kiosk}.\n"
                + $"• Gibt es noch keine Beschreibung deiner Rechner, wird {at.InSetup("topology.json")} angelegt; eigene Dateien werden nie überschrieben.\n"
                + $"• {at.Service}\n"
                + $"• Er lauscht auf Port {_installer.Port}, ohne eigene Einstellung nur auf diesem Rechner.\n"
                + "• Terminal und 3D-Arbeitsplatz sind darin von Anfang an eingeschaltet. Bevor das erste Terminal startet, fragt die Karte noch einmal nach.\n"
                + $"• Er liest die Protokolle von Claude Code in {at.Transcripts} und zeigt daraus Titel, Aufträge, Antworten und Befehle. "
                + "Jedes Programm und jeder Benutzer dieses Rechners kann das dort lesen.\n"
                + "• Mit der Start-Beschreibung prüft er etwa alle 45 Sekunden, ob 1.1.1.1 und api.anthropic.com antworten.\n"
                + $"Entfernen: {at.Remove}\n"
                + $"Ausgeführt wird jetzt: {_installer.Command}";
        }
    }

    /// <summary>Takes over what the requests of the widget have found out.</summary>
    public void Observe(InfrastructureSnapshot snapshot)
    {
        if (snapshot.Failure is not (ApiFailure.Unreachable or ApiFailure.TimedOut))
        {
            SetMissing(false);
        }
        else if (snapshot.Summary is null || snapshot.IsUnreachable)
        {
            // A service that answered a moment ago may only be restarting; it is given the usual few requests.
            SetMissing(true);
        }
    }

    /// <summary>One look at the address, for the settings page, which has no requests of its own going.</summary>
    public async Task ProbeAsync()
    {
        var address = _source.Current.BaseAddress;
        SetMissing((CanServe(address) || (!_installer.Supported && address is not null)) && !await AnswersAsync(address!));
    }

    [RelayCommand]
    private void Ask()
    {
        if (IsOffered)
        {
            OnPropertyChanged(nameof(Question));
            Stage = SetupStage.Asking;
        }
    }

    [RelayCommand]
    private void Cancel()
    {
        if (Stage == SetupStage.Asking)
        {
            Stage = SetupStage.Idle;
        }
    }

    [RelayCommand]
    private async Task InstallAsync()
    {
        if (Stage != SetupStage.Asking || _source.Current.BaseAddress is not { } address || !CanServe(address))
        {
            return;
        }

        Stage = SetupStage.Running;
        try
        {
            // Never beside a service that is there: look once more before anything runs.
            if (await AnswersAsync(address))
            {
                _missing = false;
                Finish(false, "Unter dieser Adresse antwortet inzwischen etwas. Es wurde nichts ausgeführt.", string.Empty);
                return;
            }

            var result = await Task.Run(_installer.RunAsync);
            if (!result.Succeeded)
            {
                Finish(true, Failure(result.ExitCode), Complaints(result));
                return;
            }

            _missing = false;
            Finish(false, $"Die Laborkarte ist eingerichtet und läuft unter http://127.0.0.1:{_installer.Port}/. Deine Rechner trägst du in {_installer.Places.Setup} ein, siehe README.", result.Output);
            Installed?.Invoke(this, EventArgs.Empty);
        }
        catch (Exception exception)
        {
            // A button must not take Meerkat down with it.
            Finish(true, "Die Einrichtung konnte nicht ausgeführt werden.", exception.Message);
        }
    }

    [RelayCommand]
    private void Close()
    {
        if (Stage == SetupStage.Finished)
        {
            Stage = SetupStage.Idle;
        }
    }

    partial void OnStageChanged(SetupStage value) => Announce();

    // The numbers are those of laborkarte/deploy/install.sh and install.ps1.
    private string Failure(int? exitCode) => exitCode switch
    {
        3 => "Es ist schon eine andere Karte vorhanden. Es wurde nichts geändert.",
        4 => $"Der Port ist schon von einem anderen Programm belegt. Es wurde nichts geändert. Wählst du in {_installer.Places.InSetup("config.json")} einen anderen \"port\", trage dieselbe Adresse auch hier in den Einstellungen ein.",
        5 => $"Eine Voraussetzung fehlt ({_installer.Places.Prerequisites}). Es wurde nichts geändert.",
        6 => $"Installiert, aber der Dienst antwortet nicht. Näheres zeigt: {_installer.Places.Logs}",
        7 => $"Deine eigene Konfiguration oder Beschreibung unter {_installer.Places.Setup} ist fehlerhaft. Es wurde nichts geändert.",
        { } code => $"Die Einrichtung ist nicht gelungen (Ende mit Code {code}).",
        null => "Die Einrichtung ist nicht zu Ende gelaufen.",
    };

    /// <summary>What the script said went wrong, without the name it puts before each line.</summary>
    private static string Complaints(CardInstallResult result)
    {
        var said = result.Errors.Length > 0 ? result.Errors : result.Output;
        return string.Join('\n', said.Split('\n').Select(line => line.StartsWith("Laborkarte: ", StringComparison.Ordinal) ? line["Laborkarte: ".Length..] : line));
    }

    private bool CanServe(Uri? address) =>
        _installer.Script is not null
        && address is { Scheme: "http", AbsolutePath: "/", Host: "127.0.0.1" or "localhost" }
        && address.Port == _installer.Port;

    private async Task<bool> AnswersAsync(Uri address)
    {
        var result = await _api.GetSummaryAsync(address, await _source.ReadKeyAsync(), CancellationToken.None);
        return result.Failure is not (ApiFailure.Unreachable or ApiFailure.TimedOut);
    }

    private void Finish(bool failed, string text, string details)
    {
        Failed = failed;
        ResultText = text;
        ResultDetails = details;
        Stage = SetupStage.Finished;
    }

    private void SetMissing(bool missing)
    {
        if (_missing != missing)
        {
            _missing = missing;
            Announce();
        }
    }

    private void Announce()
    {
        OnPropertyChanged(nameof(IsOffered));
        OnPropertyChanged(nameof(IsHinted));
        OnPropertyChanged(nameof(IsAsking));
        OnPropertyChanged(nameof(IsRunning));
        OnPropertyChanged(nameof(IsFinished));
        OnPropertyChanged(nameof(IsShown));
        OnPropertyChanged(nameof(HasResultDetails));
    }
}
