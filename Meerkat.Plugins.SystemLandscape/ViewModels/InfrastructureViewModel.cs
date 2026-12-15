using System.Collections.ObjectModel;
using System.Globalization;
using Avalonia.Media;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Map;
using Meerkat.Plugins.SystemLandscape.Model;
using Meerkat.Plugins.SystemLandscape.Settings;

namespace Meerkat.Plugins.SystemLandscape.ViewModels;

public sealed record LinkRow(string Label, Uri Url);

/// <summary>A part of a machine in the details, with how it is doing in a word.</summary>
public sealed record PartRow(string Name, string Info, string StateClass);

public sealed partial class InfrastructureViewModel : ObservableObject
{
    private static readonly CultureInfo German = CultureInfo.GetCultureInfo("de-DE");

    private readonly InfrastructureController _controller;
    private readonly IOverlayCommands _commands;
    private readonly InfrastructureSettingsSource? _settings;
    private CancellationTokenSource? _saving;

    [ObservableProperty]
    private LabTopology? _topology;

    [ObservableProperty]
    private LabSummary? _summary;

    [ObservableProperty]
    private LabState? _state;

    [ObservableProperty]
    private IReadOnlyList<LabActivity> _activity = [];

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(HasDetail))]
    private string? _selectedId;

    [ObservableProperty]
    private string _connectionText = string.Empty;

    [ObservableProperty]
    private bool _hasProblem;

    /// <summary>"Alles in Ordnung", or how many notes there are; empty while nothing is known.</summary>
    [ObservableProperty]
    private string _healthText = string.Empty;

    [ObservableProperty]
    private bool _isHealthy;

    [ObservableProperty]
    private string _claudeText = string.Empty;

    [ObservableProperty]
    private bool _isClaudeWorking;

    [ObservableProperty]
    private string _detailTitle = string.Empty;

    [ObservableProperty]
    private string _detailSubtitle = string.Empty;

    [ObservableProperty]
    private string _detailState = string.Empty;

    [ObservableProperty]
    private string _detailStateClass = "unknown";

    [ObservableProperty]
    private string _detailSentence = string.Empty;

    [ObservableProperty]
    private string _detailIcon = "server";

    [ObservableProperty]
    private IBrush _detailColor = Brushes.Gray;

    [ObservableProperty]
    private IBrush _detailTint = Brushes.Transparent;

    /// <summary>The technical name of what is chosen: label, host name and address as the service gives them.</summary>
    [ObservableProperty]
    private string _detailTechnical = string.Empty;

    [ObservableProperty]
    private string _detailMessage = string.Empty;

    public InfrastructureViewModel(InfrastructureController controller, IOverlayCommands commands, CardSetupViewModel cardSetup, InfrastructureSettingsSource? settings = null)
    {
        CardSetup = cardSetup;
        _controller = controller;
        _commands = commands;
        _settings = settings;
        if (settings is not null)
        {
            var saved = settings.Current;
            _is3D = saved.View3D;
            _sensitivity = saved.Sensitivity3D;
            _moveSpeed = saved.Speed3D;
            _fieldOfView = saved.FieldOfView3D;
            _invertY = saved.InvertY3D;
            _showLabels = saved.Labels3D;
            _autoRotate = saved.AutoRotate3D;
        }

        controller.Changed += (_, _) => Update();
        Update();
    }

    public CardSetupViewModel CardSetup { get; }

    /// <summary>The page shows the city in three dimensions instead of the flat map.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(ViewToggleText), nameof(ViewToggleTip), nameof(BrowserTip))]
    private bool _is3D;

    [ObservableProperty]
    private City.CameraMode _cameraMode = City.CameraMode.Map;

    [ObservableProperty]
    private bool _isCityFullscreen;

    [ObservableProperty]
    private bool _showCitySettings;

    /// <summary>How far the mouse turns the view, as a factor.</summary>
    [ObservableProperty]
    private double _sensitivity = 1;

    [ObservableProperty]
    private double _moveSpeed = 1;

    [ObservableProperty]
    private double _fieldOfView = 62;

    [ObservableProperty]
    private bool _invertY;

    [ObservableProperty]
    private bool _showLabels = true;

    [ObservableProperty]
    private bool _autoRotate = true;

    /// <summary>What the button in the header offers: the other view.</summary>
    public string ViewToggleText => Is3D ? "2D" : "3D";

    public string ViewToggleTip => Is3D ? "Zur flachen Karte" : "Als Stadt in 3D ansehen";

    public string BrowserTip => Is3D ? "3D-Stadt im Browser öffnen" : "Karte im Browser öffnen";

    public bool IsMapMode
    {
        get => CameraMode == City.CameraMode.Map;
        set
        {
            if (value)
            {
                CameraMode = City.CameraMode.Map;
            }
        }
    }

    public bool IsFlyMode
    {
        get => CameraMode == City.CameraMode.Fly;
        set
        {
            if (value)
            {
                CameraMode = City.CameraMode.Fly;
            }
        }
    }

    [RelayCommand]
    private void ToggleView() => Is3D = !Is3D;

    [RelayCommand]
    private void ToggleCitySettings() => ShowCitySettings = !ShowCitySettings;

    public ObservableCollection<string> DetailNotes { get; } = [];

    public ObservableCollection<string> DetailJobs { get; } = [];

    public ObservableCollection<PartRow> DetailParts { get; } = [];

    /// <summary>The virtual test devices of the chosen machine.</summary>
    public ObservableCollection<PartRow> DetailDevices { get; } = [];

    public ObservableCollection<string> DetailLines { get; } = [];

    public ObservableCollection<LinkRow> DetailLinks { get; } = [];

    public bool HasMap => Summary is not null || Topology is not null;

    public bool HasHealth => HealthText.Length > 0;

    public bool HasDetail => SelectedId is not null && DetailTitle.Length > 0;

    public bool HasDetailMessage => DetailMessage.Length > 0;

    public bool HasDetailJobs => DetailJobs.Count > 0;

    public bool HasDetailParts => DetailParts.Count > 0;

    public bool HasDetailDevices => DetailDevices.Count > 0;

    public bool HasDetailLinks => DetailLinks.Count > 0;

    public bool HasDetailTechnical => DetailTechnical.Length > 0 || DetailLines.Count > 0 || DetailMessage.Length > 0;

    /// <summary>The address of the map in the browser, if the settings name one.</summary>
    public bool CanOpenBrowser => _controller.BaseAddress is not null;

    [RelayCommand]
    private Task Refresh() => _controller.RefreshAsync();

    [RelayCommand]
    private void OpenSettings() => _commands.OpenSettings();

    /// <summary>Hands the address of the map to the browser; the address was checked when the settings were read.</summary>
    [RelayCommand]
    private void OpenBrowser()
    {
        if (_controller.BaseAddress is { } address)
        {
            // The page of the service opens the city by itself with this parameter; it is no secret and no setting.
            _commands.OpenUrl(Is3D ? new UriBuilder(address) { Query = "view=3d" }.Uri : address);
        }
    }

    [RelayCommand]
    private void CloseDetail() => SelectedId = null;

    /// <summary>Only a web address of a component is opened, and only with http or https and without credentials.</summary>
    [RelayCommand]
    private void OpenLink(LinkRow? link)
    {
        if (link is not null && LabJson.TryParseWebAddress(link.Url.OriginalString, out var address))
        {
            _commands.OpenUrl(address);
        }
    }

    partial void OnSelectedIdChanged(string? value) => UpdateDetail();

    partial void OnCameraModeChanged(City.CameraMode value)
    {
        OnPropertyChanged(nameof(IsMapMode));
        OnPropertyChanged(nameof(IsFlyMode));
    }

    partial void OnIs3DChanged(bool value) => Remember();

    partial void OnSensitivityChanged(double value) => Remember();

    partial void OnMoveSpeedChanged(double value) => Remember();

    partial void OnFieldOfViewChanged(double value) => Remember();

    partial void OnInvertYChanged(bool value) => Remember();

    partial void OnShowLabelsChanged(bool value) => Remember();

    partial void OnAutoRotateChanged(bool value) => Remember();

    // Sliders send a value for every pixel; the file is written when they rest.
    private void Remember()
    {
        if (_settings is null)
        {
            return;
        }

        _saving?.Cancel();
        var source = _saving = new CancellationTokenSource();
        _ = Task.Delay(600, source.Token).ContinueWith(
            _ => Avalonia.Threading.Dispatcher.UIThread.Post(() =>
            {
                if (!source.IsCancellationRequested)
                {
                    _settings.UpdateQuietly(settings =>
                    {
                        settings.View3D = Is3D;
                        settings.Sensitivity3D = Sensitivity;
                        settings.Speed3D = MoveSpeed;
                        settings.FieldOfView3D = FieldOfView;
                        settings.InvertY3D = InvertY;
                        settings.Labels3D = ShowLabels;
                        settings.AutoRotate3D = AutoRotate;
                    });
                }
            }),
            CancellationToken.None,
            TaskContinuationOptions.OnlyOnRanToCompletion,
            TaskScheduler.Default);
    }

    partial void OnSummaryChanged(LabSummary? value) => OnPropertyChanged(nameof(HasMap));

    partial void OnTopologyChanged(LabTopology? value) => OnPropertyChanged(nameof(HasMap));

    partial void OnHealthTextChanged(string value) => OnPropertyChanged(nameof(HasHealth));

    private void Update()
    {
        var snapshot = _controller.Snapshot;
        // A service that has been gone for a while has no jobs to show: they would only be stale.
        var shown = snapshot.IsUnreachable && snapshot.Summary is { } stale ? stale with { Active = [] } : snapshot.Summary;
        Topology = snapshot.Topology;
        State = snapshot.State;
        Activity = snapshot.Activity;
        Summary = shown;
        HasProblem = snapshot.ConfigProblem is not null || snapshot.Failure != Api.ApiFailure.None;
        ConnectionText = snapshot.ConfigProblem
            ?? (snapshot.Failure != Api.ApiFailure.None
                ? snapshot.Message + (snapshot.LastOk is { } last ? $" Letzter Stand von {last.ToLocalTime():HH:mm:ss}." : string.Empty)
                : string.Empty);
        UpdateHeader(snapshot.ConfigProblem is null && !snapshot.IsUnreachable ? snapshot.Summary : null);
        OnPropertyChanged(nameof(CanOpenBrowser));
        UpdateDetail();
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

    private void UpdateDetail()
    {
        var summary = _controller.Snapshot.Summary;
        var topology = _controller.Snapshot.Topology;
        var status = summary?.Nodes.FirstOrDefault(node => node.Id == SelectedId);
        var node = topology?.Nodes.FirstOrDefault(each => each.Id == SelectedId);
        var chosen = summary?.Active.FirstOrDefault(job => job.Id == SelectedId);
        if (chosen is not null && status is null && node is null)
        {
            ShowJob(chosen, summary!, topology);
        }
        else if (SelectedId is not null && (status is not null || node is not null))
        {
            ShowNode(node ?? MapLayout.TopologyOf(summary!).Nodes.First(each => each.Id == SelectedId), status, summary, topology);
        }
        else
        {
            DetailTitle = DetailSubtitle = DetailState = DetailSentence = DetailTechnical = DetailMessage = string.Empty;
            DetailStateClass = "unknown";
            Replace(DetailNotes, []);
            Replace(DetailJobs, []);
            Replace(DetailParts, []);
            Replace(DetailDevices, []);
            Replace(DetailLines, []);
            Replace(DetailLinks, []);
        }

        OnPropertyChanged(nameof(HasDetail));
        OnPropertyChanged(nameof(HasDetailMessage));
        OnPropertyChanged(nameof(HasDetailJobs));
        OnPropertyChanged(nameof(HasDetailParts));
        OnPropertyChanged(nameof(HasDetailDevices));
        OnPropertyChanged(nameof(HasDetailLinks));
        OnPropertyChanged(nameof(HasDetailTechnical));
    }

    // The details of a machine in everyday words first, the technical ones below.
    private void ShowNode(LabNode node, LabNodeStatus? status, LabSummary? summary, LabTopology? topology)
    {
        var state = status?.State ?? NodeState.Unknown;
        var detail = _controller.Snapshot.State?.Nodes.GetValueOrDefault(node.Id);
        var nodes = topology?.Nodes ?? (summary is null ? [node] : MapLayout.TopologyOf(summary).Nodes);
        var here = (summary?.Active ?? [])
            .Where(Crew.IsOnDuty)
            .SelectMany(job => Crew.WorkplacesOf(job, nodes).Where(place => place.NodeId == node.Id).Select(place => (Job: job, place.Via)))
            .OrderBy(each => each.Job.Mark, StringComparer.Ordinal)
            .ThenBy(each => each.Job.IsSession ? 0 : 1)
            .ThenBy(each => each.Job.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
        var busy = Words.IsBusy(node.Id, here);
        var printing = detail?.Printer is { IsPrinting: true } && state != NodeState.Off;

        DetailTitle = node.PlainName;
        DetailSubtitle = node.FriendlyWhat.Length > 0 ? node.FriendlyWhat : node.Sub ?? string.Empty;
        DetailState = printing ? "Druckt gerade" : Words.Status(node, state, busy);
        DetailStateClass = state.ToString().ToLowerInvariant();
        DetailSentence = Words.Sentence(node, state, busy);
        var now = summary?.Time ?? DateTimeOffset.UnixEpoch;
        if (node.IsRemote && state == NodeState.Off && detail is not null && summary is not null)
        {
            var seen = Words.LastSeen(detail.Seen, now);
            DetailSentence += $" {char.ToUpper(seen[0], German)}{seen[1..]}.";
        }

        SetSymbol(node.Icon, node.Color);

        var notes = new List<string>();
        if (printing && detail!.Printer is { } printer)
        {
            notes.Add($"{printer.Percent:0} % gedruckt" + (printer.RemainingMinutes is { } minutes ? ", " + Words.Remaining(minutes) : string.Empty));
        }

        if (state is NodeState.On or NodeState.Warn && Words.Load(status?.Cpu, status?.Gpu) is var (_, word))
        {
            notes.Add("Auslastung: " + word);
        }

        if (state == NodeState.On && detail?.UptimeSeconds is { } uptime)
        {
            var up = TimeSpan.FromSeconds(Math.Min(uptime, 1e9));
            notes.Add($"Läuft seit {(up.TotalDays >= 1 ? $"{(int)up.TotalDays} Tg." : up.TotalHours >= 1 ? $"{(int)up.TotalHours} Std." : $"{(int)up.TotalMinutes} Min.")} ohne Neustart.");
        }

        if (state == NodeState.On && node.IsOutside && detail?.LatencyMilliseconds is { } milliseconds)
        {
            notes.Add($"Antwortet {(milliseconds < 300 ? "schnell" : milliseconds < 1000 ? "normal" : "langsam")}.");
        }

        Replace(DetailNotes, notes);

        var doing = _controller.Snapshot.State?.Doing;
        Replace(DetailJobs, here.Select(each =>
        {
            var text = doing?.GetValueOrDefault(each.Job.Id) ?? StateText(each.Job.State);
            var sender = each.Job.Mark.Length > 0 ? $" ({Crew.SenderText(each.Job)})" : string.Empty;
            return $"{Crew.NameOf(each.Job)}{sender}: {text}{(each.Via ? " (hier nur Zwischenstation)" : string.Empty)}";
        }).ToList());

        Replace(DetailParts, node.Components.Select(part =>
        {
            var value = detail?.Parts.GetValueOrDefault(part.Id);
            var asleep = state == NodeState.Off || (part.Optional && value == "down");
            var info = detail is not null && summary is not null && detail.LastRuns.TryGetValue(part.Id, out var last) ? "zuletzt " + Words.Ago(summary.Time - last)
                : value == "up" && !asleep ? "läuft"
                : value == "down" ? (part.Optional || asleep ? "aus" : "läuft nicht")
                : string.Empty;
            return new PartRow(part.PlainName, info, asleep ? "off" : value == "up" ? "on" : value == "down" ? "down" : "unknown");
        }).ToList());

        Replace(DetailDevices, (detail?.Devices ?? []).Select(device => new PartRow(
            device.Name,
            Words.Device(device.State) + (summary is null ? string.Empty : " · " + Words.LastSeen(device.Seen, now)),
            device.State switch { DeviceState.Up => "on", DeviceState.Silent => "warn", DeviceState.Off => "off", _ => "unknown" })).ToList());

        DetailTechnical = string.Join(" · ", new[] { status?.Label ?? node.Label, node.Sub, node.Role }.Where(text => !string.IsNullOrWhiteSpace(text)));
        DetailMessage = status?.Message ?? string.Empty;
        Replace(DetailLines, status is null ? [] : Measurements(status));
        Replace(DetailLinks, node.Links.Select(link => new LinkRow(link.Label, link.Url)).ToList());
    }

    // The details of a figure: what it is, who sent it, what it does and where.
    private void ShowJob(LabJob job, LabSummary summary, LabTopology? topology)
    {
        var nodes = topology?.Nodes ?? MapLayout.TopologyOf(summary).Nodes;
        var places = Crew.WorkplacesOf(job, nodes).Select(place =>
        {
            var node = nodes.First(each => each.Id == place.NodeId);
            var parts = node.Components.Where(part => place.Comps.Contains(part.Id)).Select(part => part.PlainName).ToList();
            return node.PlainName + (parts.Count > 0 ? $" ({string.Join(", ", parts)})" : string.Empty) + (place.Via ? " (Zwischenstation)" : string.Empty);
        });
        var session = summary.Active.FirstOrDefault(each => each.IsSession && each.Mark == job.Mark && job.Mark.Length > 0);
        var color = JobColors.Of(job);
        DetailTitle = Crew.NameOf(job);
        DetailSubtitle = job.IsSession ? "Dein Auftrag an Claude" : "Helfer, losgeschickt von " + Crew.SenderOf(job);
        DetailState = job.State switch { JobState.Run => "Arbeitet gerade", JobState.Wait => "Wartet", _ => "Ist fertig" };
        DetailStateClass = job.State switch { JobState.Run => "on", JobState.Wait => "warn", _ => "off" };
        DetailSentence = _controller.Snapshot.State?.Doing.GetValueOrDefault(job.Id) ?? string.Empty;
        SetSymbol(job.IsSession ? "brain" : "working", $"#{color.R:x2}{color.G:x2}{color.B:x2}");

        var notes = new List<string> { Crew.ChainOf(job, summary.Active) };
        if (job.Mark.Length > 0)
        {
            notes.Add($"Auftrag {job.Mark}{(session is null ? string.Empty : ": " + session.Label)}");
        }

        if (!job.IsSession && job.Label.Length > 0 && job.Label != job.Name)
        {
            notes.Add("Aufgabe: " + job.Label);
        }

        notes.Add("Wo: " + string.Join(", ", places));
        Replace(DetailNotes, notes);
        Replace(DetailJobs, []);
        Replace(DetailParts, []);
        Replace(DetailDevices, []);
        DetailTechnical = Shorten(job.Current, 200);
        DetailMessage = string.Empty;
        Replace(DetailLines, []);
        Replace(DetailLinks, []);
    }

    private void SetSymbol(string icon, string? color)
    {
        var rgb = Rgb.TryParse(color, out var parsed) ? parsed : new Rgb(107, 122, 153);
        DetailIcon = icon;
        DetailColor = new Avalonia.Media.Immutable.ImmutableSolidColorBrush(Color.FromRgb(rgb.R, rgb.G, rgb.B));
        DetailTint = new Avalonia.Media.Immutable.ImmutableSolidColorBrush(Color.FromArgb(44, rgb.R, rgb.G, rgb.B));
    }

    public static string StateText(JobState state) => state switch
    {
        JobState.Run => "arbeitet",
        JobState.Wait => "wartet",
        _ => "fertig",
    };

    internal static List<string> Measurements(LabNodeStatus status)
    {
        var lines = new List<string>();
        if (status.Cpu is { } cpu)
        {
            lines.Add($"CPU {cpu.ToString("0", German)} %");
        }

        if (status.RamUsed is { } used && status.RamTotal is > 0 and var total)
        {
            lines.Add($"RAM {Gigabytes(used)} von {Gigabytes(total)} ({(used / total * 100).ToString("0", German)} %)");
        }

        if (status.Gpu is { } gpu)
        {
            lines.Add($"GPU {gpu.ToString("0", German)} %");
        }

        return lines;
    }

    private static string Gigabytes(double megabytes) =>
        megabytes >= 1024 ? $"{(megabytes / 1024).ToString("0.0", German)} GB" : $"{megabytes.ToString("0", German)} MB";

    private static string Shorten(string text, int length) => text.Length <= length ? text : text[..(length - 1)] + "…";

    private static void Replace<T>(ObservableCollection<T> collection, IReadOnlyList<T> items)
    {
        if (collection.SequenceEqual(items))
        {
            return;
        }

        collection.Clear();
        foreach (var item in items)
        {
            collection.Add(item);
        }
    }
}
