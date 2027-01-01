using System.Text.Json;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Bridge;
using Meerkat.Plugins.SystemLandscape.Cinema;
using Meerkat.Plugins.SystemLandscape.Install;
using Meerkat.Plugins.SystemLandscape.Model;
using Meerkat.Plugins.SystemLandscape.Settings;
using Meerkat.Plugins.SystemLandscape.ViewModels;
using Meerkat.Plugins.SystemLandscape.Web;
using Meerkat.Ssh;

namespace Meerkat.Plugins.SystemLandscape.Tests;

internal sealed class FakeOverlay : IOverlayState, IOverlayCommands
{
    public bool IsVisible { get; private set; } = true;

    public bool IsPanelOpen { get; private set; }

    public string PanelHotkeyText => "Ctrl+Alt+M";

    public int SettingsOpened { get; private set; }

    public List<Uri> Opened { get; } = [];

    public event EventHandler? Changed;

    public void Show(bool isVisible, bool panelOpen)
    {
        IsVisible = isVisible;
        IsPanelOpen = panelOpen;
        Changed?.Invoke(this, EventArgs.Empty);
    }

    public void OpenSettings() => SettingsOpened++;

    public void OpenUrl(Uri url) => Opened.Add(url);

    public List<string> Shown { get; } = [];

    public void ShowWidget(string widgetId) => Shown.Add(widgetId);
}

/// <summary>Keeps settings as text, as Meerkat does, so that only what survives that comes back.</summary>
internal sealed class FakeStore : IWidgetSettingsStore
{
    private readonly Dictionary<string, string> _settings = [];

    public event EventHandler? Reloaded;

    public T Load<T>(string widgetId)
        where T : class, new() => _settings.TryGetValue(widgetId, out var json) ? JsonSerializer.Deserialize<T>(json)! : new T();

    public void Save<T>(string widgetId, T settings)
        where T : class => _settings[widgetId] = JsonSerializer.Serialize(settings);

    public InfrastructureSettings Saved => Load<InfrastructureSettings>(InfrastructureWidget.WidgetId);

    /// <summary>The text of the settings file, to look for what must not be in it.</summary>
    public string Text => string.Join("\n", _settings.Values);

    public void EditFile(string json)
    {
        _settings[InfrastructureWidget.WidgetId] = json;
        Reloaded?.Invoke(this, EventArgs.Empty);
    }
}

internal sealed class FakeSecrets : IWidgetSecretStore
{
    public Dictionary<string, string> Stored { get; } = [];

    public string? Read(string key) => Stored.GetValueOrDefault(key);

    public void Write(string key, string secret) => Stored[key] = secret;

    public void Delete(string key) => Stored.Remove(key);
}

internal sealed class FakeTime(DateTimeOffset start) : TimeProvider
{
    public DateTimeOffset Now { get; set; } = start;

    public override TimeZoneInfo LocalTimeZone => TimeZoneInfo.Utc;

    public override DateTimeOffset GetUtcNow() => Now;

    public void Advance(TimeSpan span) => Now += span;
}

/// <summary>Stands in for the Laborkarte: answers what it is told to and writes down what was asked.</summary>
internal sealed class FakeApi : ILaborkarteApi
{
    public ApiResult<LabSummary> Summary { get; set; } = ApiResult<LabSummary>.Ok(LabJson.ParseSummary(Samples.Summary));

    public List<(Uri Address, string? Key)> SummaryCalls { get; } = [];

    /// <summary>When set, the next summary request waits for it.</summary>
    public TaskCompletionSource? Gate { get; set; }

    public Exception? Throws { get; set; }

    public void Fail(ApiFailure failure, string message = "failed") => Summary = ApiResult<LabSummary>.Failed(failure, message);

    public void Answer(string summaryJson) => Summary = ApiResult<LabSummary>.Ok(LabJson.ParseSummary(summaryJson));

    public async Task<ApiResult<LabSummary>> GetSummaryAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken)
    {
        SummaryCalls.Add((baseAddress, accessKey));
        if (Throws is { } exception)
        {
            throw exception;
        }

        if (Gate is { } gate)
        {
            Gate = null;
            await gate.Task.WaitAsync(cancellationToken);
        }

        return Summary;
    }
}

/// <summary>Stands in for the setup script: no test runs the real one.</summary>
internal sealed class FakeInstaller : ICardInstaller
{
    public bool Supported { get; set; } = true;

    public string? Script { get; set; }

    public string Command => Script is null ? string.Empty : $"bash {Script}";

    public CardPlaces Places { get; set; } = CardPlaces.Linux;

    public int Port { get; set; } = 8790;

    public CardInstallResult Result { get; set; } = new(0, string.Empty);

    public int Runs { get; private set; }

    /// <summary>What a run brings about, such as a service that answers from then on.</summary>
    public Action? OnRun { get; set; }

    public Task<CardInstallResult> RunAsync()
    {
        Runs++;
        OnRun?.Invoke();
        return Task.FromResult(Result);
    }
}

/// <summary>Stands in for Chrome or Edge: nothing is started.</summary>
internal sealed class FakeBrowser : IBrowser
{
    public bool IsInstalled { get; set; } = true;

    public string? Refuses { get; set; }

    public List<(Uri Address, string? Key, FakeBrowserProcess Process)> Started { get; } = [];

    public FakeBrowserProcess Last => Started[^1].Process;

    public IBrowserProcess Start(Uri address, string? accessKey)
    {
        if (Refuses is { } why)
        {
            throw new BrowserException(why);
        }

        var process = new FakeBrowserProcess();
        Started.Add((address, accessKey, process));
        return process;
    }
}

internal sealed class FakeBrowserProcess : IBrowserProcess
{
    public bool HasExited { get; set; }

    public bool WasStopped { get; private set; }

    public bool Owns(int processId) => true;

    public void Stop() => WasStopped = true;
}

/// <summary>Stands in for the desktop: one window of a browser, which does what it is told.</summary>
internal sealed class FakeWindows : IWebWindows
{
    public string HandleKind => "FAKE";

    public nint Window { get; set; } = 42;

    public bool IsThere { get; set; } = true;

    public AdoptStep NextAdopt { get; set; } = AdoptStep.Done;

    public bool Stays { get; set; } = true;

    public bool Running { get; private set; } = true;

    public List<string> Done { get; } = [];

    public nint Holder() => 7;

    public nint Find(IBrowserProcess process) => Window;

    public bool Exists(nint window) => IsThere;

    public void BeginAdopt(nint window) => Done.Add("withdraw");

    public AdoptStep Adopt(nint window, nint holder, bool late)
    {
        if (NextAdopt == AdoptStep.Done)
        {
            Done.Add("adopt");
        }

        return NextAdopt;
    }

    public bool Keep(nint window, nint holder) => Stays;

    public void SetRunning(nint window, bool running)
    {
        Running = running;
        Done.Add(running ? "draw" : "pause");
    }

    public void Release(nint window) => Done.Add("release");

    public bool? Asks { get; set; }

    public bool? TakeFullScreenRequest(nint window)
    {
        var asked = Asks;
        Asks = null;
        return asked;
    }

    public void ShowFullScreen(nint window, nint holder) => Done.Add("full screen");

    /// <summary>What the keyboard is asked: false as long as it is too early.</summary>
    public bool KeyboardReady { get; set; } = true;

    public int KeyboardReturns { get; private set; }

    public int Fronts { get; private set; }

    public bool ReturnKeyboard(nint window, nint holder)
    {
        KeyboardReturns++;
        return KeyboardReady;
    }

    public bool FocusFullScreen(nint window, nint holder)
    {
        Fronts++;
        return KeyboardReady;
    }
}

internal sealed class Setup
{
    public FakeBrowser Browser { get; } = new();

    public FakeWindows Windows { get; } = new();

    public static readonly DateTimeOffset Start = new(2026, 12, 6, 12, 0, 0, TimeSpan.Zero);

    public FakeOverlay Overlay { get; } = new();

    public FakeStore Store { get; } = new();

    public FakeSecrets Secrets { get; } = new();

    public FakeTime Time { get; } = new(Start);

    public FakeApi Api { get; } = new();

    public FakeInstaller Installer { get; } = new();

    public CardSetupViewModel CardSetup => field ??= new CardSetupViewModel(Source, Api, Installer);

    public InfrastructureSettingsSource Source => field ??= new InfrastructureSettingsSource(Store, Secrets);

    public InfrastructureController Controller => field ??= new InfrastructureController(Source, Api, Overlay, Time);

    public FakeApp App { get; } = new();

    public MachineRegistry Machines => field ??= new MachineRegistry(Store, Secrets);

    public FakeSsh Ssh { get; } = new();

    public FakeBridgeApi Bridge { get; } = new();

    public string? BridgeKey { get; set; } = "bridge-key";

    public FakeXServer X { get; } = new();

    public bool HasXServer { get; set; } = true;

    public FakeProcesses Processes { get; } = new();

    public FakeMoonlight Moonlight { get; } = new();

    public FakePrograms Programs { get; } = new();

    public Lazy<IWindowServer?> XServer => new(() => HasXServer ? X : null);

    public InfrastructureWidget Create() => new(
        Store,
        Secrets,
        Overlay,
        Overlay,
        App,
        Machines,
        Ssh,
        new InfrastructureEnvironment(
            Api, Time, Installer, Browser, Windows, new BridgeEnvironment(Bridge, () => BridgeKey, XServer, Processes, Moonlight, Programs)));

    /// <summary>A widget that is started and has looked once.</summary>
    public async Task<InfrastructureWidget> StartAsync()
    {
        var widget = Create();
        await widget.StartAsync(CancellationToken.None);
        await widget.Controller.TickAsync();
        return widget;
    }
}
