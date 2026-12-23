using System.Net;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Cinema;
using Meerkat.Plugins.SystemLandscape.Settings;
using Meerkat.Ssh;

namespace Meerkat.Plugins.SystemLandscape.Bridge;

/// <summary>
/// The other end of the buttons of the map: asks the service of this computer what its page wants and does it
/// with what Meerkat and its plugins offer for a machine. Nothing is done here that they do not offer at that
/// moment, and nothing that asks first runs without the page having asked. Only while the user allows it and the
/// service is on this computer. Everything runs on the UI thread and nothing waits on it: <see cref="TickAsync"/>
/// is to be called several times a second.
/// </summary>
internal sealed class MachineBridge
{
    internal static readonly TimeSpan ConfirmationHolds = TimeSpan.FromMinutes(2);
    internal static readonly TimeSpan ChoicesHold = TimeSpan.FromMinutes(10);

    private const string StreamActionId = "stream-window";
    private const string NotOffered = "Das wird gerade nicht angeboten.";
    private const int MostMachines = 64;
    private const int MostResults = 32;
    private const int MostChoices = 200;
    private const int LongestText = 2000;

    private readonly InfrastructureSettingsSource _source;
    private readonly IBridgeApi _api;
    private readonly Func<string?> _readKey;
    private readonly Func<IMeerkatMachines?> _actions;
    private readonly MachineRegistry _machines;
    private readonly ISshClient _ssh;
    private readonly ServerMenu _menu;
    private readonly IProgramStarter _programs;
    private readonly CinemaScreen _cinema;
    private readonly IOverlayCommands _commands;
    private readonly TimeProvider _time;

    private readonly List<BridgeResult> _results = [];
    private readonly Dictionary<(string Machine, string Action, string? Choice), (string? Title, DateTimeOffset Until)> _confirmed = [];
    private readonly Dictionary<(string Machine, string Action), (IReadOnlyList<WidgetMachineChoice> Choices, DateTimeOffset Until)> _offered = [];
    private readonly HashSet<(string Machine, string Action)> _running = [];
    private IReadOnlyDictionary<string, bool> _online = new Dictionary<string, bool>();
    private CancellationTokenSource? _stop;
    private DateTimeOffset _retryAt;
    private Uri? _address;
    private bool _isBusy;
    private bool _isActive;
    private int _lastCommand;

    // Counts the services talked to: a result must not reach one that did not ask for it.
    private int _epoch;

    public MachineBridge(
        InfrastructureSettingsSource source,
        IBridgeApi api,
        Func<string?> readKey,
        Func<IMeerkatMachines?> actions,
        MachineRegistry machines,
        ISshClient ssh,
        ServerMenu menu,
        IProgramStarter programs,
        CinemaScreen cinema,
        IOverlayCommands commands,
        TimeProvider time)
    {
        _source = source;
        _api = api;
        _readKey = readKey;
        _actions = actions;
        _machines = machines;
        _ssh = ssh;
        _menu = menu;
        _programs = programs;
        _cinema = cinema;
        _commands = commands;
        _time = time;
    }

    /// <summary>The page is answered by then, as the service gives up after a minute; what runs goes on.</summary>
    internal TimeSpan InterimAfter { get; set; } = TimeSpan.FromSeconds(45);

    /// <summary>A program of a menu entry that fails within this time is said to have failed.</summary>
    internal TimeSpan ProgramWatch { get; set; } = TimeSpan.FromSeconds(1);

    /// <summary>Whether the user allows it and the service of the settings is one of this computer.</summary>
    public bool IsAllowed => _source.Current is { AllowMapActions: true, BaseAddress: { } address } && IsThisComputer(address);

    internal static bool IsThisComputer(Uri address) =>
        string.Equals(address.Host, "localhost", StringComparison.OrdinalIgnoreCase)
        || (IPAddress.TryParse(address.DnsSafeHost, out var ip) && IPAddress.IsLoopback(ip));

    public void Start()
    {
        _stop?.Dispose();
        _stop = new CancellationTokenSource();
        _retryAt = default;
        _isBusy = false;
    }

    public void Stop()
    {
        _stop?.Cancel();
        _stop?.Dispose();
        _stop = null;
        Forget();
    }

    /// <summary>One exchange with the service, if one is due and none is under way.</summary>
    public async Task TickAsync()
    {
        if (_stop is not { } stop)
        {
            return;
        }

        if (!IsAllowed)
        {
            // Switched off: what was asked for is forgotten and the picture of a stream is given back.
            if (_isActive)
            {
                Forget();
            }

            return;
        }

        var now = _time.GetUtcNow();
        if (_isBusy || now < _retryAt || _source.Current.BaseAddress is not { } address)
        {
            return;
        }

        if (_readKey() is not { } key)
        {
            _retryAt = now + TimeSpan.FromSeconds(5);
            return;
        }

        // Another address is another service.
        if (address != _address)
        {
            _address = address;
            NewService();
        }

        _isBusy = true;
        _isActive = true;
        var epoch = _epoch;
        try
        {
            var sent = _results.ToArray();
            var answer = await _api.PollAsync(address, key, new BridgePoll(1, Machines(), _cinema.Report, sent), stop.Token).ConfigureAwait(true);
            if (stop.IsCancellationRequested || epoch != _epoch || !IsAllowed)
            {
                return;
            }

            if (answer.Reply is not { } reply)
            {
                // No service, one without the bridge, or one that does not take the key.
                _retryAt = _time.GetUtcNow() + TimeSpan.FromSeconds(answer.Status switch { 404 => 30, 403 => 5, _ => 2 });
                NewService();
                return;
            }

            _results.RemoveAll(result => sent.Any(one => ReferenceEquals(one, result)));
            _online = reply.Online ?? _online;
            foreach (var command in reply.Commands ?? [])
            {
                // The service counts from one again after it was started anew.
                if (command.Id <= _lastCommand)
                {
                    NewService();
                }

                _lastCommand = command.Id;
                _ = ExecuteAsync(command, stop.Token);
            }
        }
        catch (OperationCanceledException)
        {
            // Stopped.
        }
        catch (Exception)
        {
            // Whatever goes wrong here is no reason to take Meerkat down with it.
            _retryAt = _time.GetUtcNow() + TimeSpan.FromSeconds(10);
        }
        finally
        {
            if (_stop == stop)
            {
                _isBusy = false;
            }
        }
    }

    /// <summary>The machines of the shared list with what can be done with each right now.</summary>
    internal IReadOnlyList<BridgeMachine> Machines()
    {
        var menus = _menu.Read();
        var watched = _menu.Watched();
        return
        [
            .. _machines.Machines.Take(MostMachines).Select(machine => new BridgeMachine(
                machine.Id,
                machine.DisplayName,
                machine.Address.Trim(),
                [.. Offers(machine).Select(offer => new BridgeAction(offer.Key, offer.Value.Title, offer.Value.Chooser is not null))],
                !string.IsNullOrWhiteSpace(machine.Address),
                menus.TryGetValue(machine.Id, out var entries)
                    ? [.. entries.Select((entry, index) => new BridgeMenuEntry(index, entry.DisplayName, entry.AskFirst))]
                    : [],
                watched.Contains(machine.Id))),
        ];
    }

    // By key, which is the widget or plugin that offers it and the id of the action.
    private Dictionary<string, WidgetMachineAction> Offers(SshMachine machine)
    {
        var offers = new Dictionary<string, WidgetMachineAction>();
        try
        {
            var shown = new WidgetMachine(machine.Id, machine.DisplayName, _online.GetValueOrDefault(machine.Id));
            foreach (var offer in _actions()?.ActionsFor(shown) ?? [])
            {
                offers.TryAdd($"{offer.WidgetId}/{offer.Action.Id}", offer.Action);
            }
        }
        catch (Exception)
        {
            // A widget that fails to say what it offers is left out, not the others.
        }

        return offers;
    }

    private async Task ExecuteAsync(BridgeCommand command, CancellationToken stopped)
    {
        var epoch = _epoch;
        BridgeResult? result;
        try
        {
            var work = command.Op switch
            {
                "screen" => Screen(command),
                "stream-stop" => Task.FromResult<BridgeResult?>(StopStream(command)),
                "choices" => ChoicesAsync(command, stopped),
                "confirm" => Task.FromResult<BridgeResult?>(Confirm(command)),
                "run" => RunAsync(command),
                "terminal" => Task.FromResult<BridgeResult?>(Terminal(command)),
                "menu" => MenuAsync(command),
                "open" => Task.FromResult<BridgeResult?>(Open(command)),
                "server" => Task.FromResult<BridgeResult?>(Server(command)),
                _ => Task.FromResult<BridgeResult?>(Failure(command, "Diesen Befehl kennt das Plugin nicht.")),
            };

            if (command.Op == "run" && !work.IsCompleted)
            {
                var first = await Task.WhenAny(work, Task.Delay(InterimAfter, _time, stopped)).ConfigureAwait(true);
                if (first != work && !stopped.IsCancellationRequested)
                {
                    Deliver(new BridgeResult(command.Id, true, "Läuft noch; Meerkat führt es zu Ende."), epoch);
                }
            }

            result = await work.ConfigureAwait(true);
        }
        catch (OperationCanceledException) when (stopped.IsCancellationRequested)
        {
            return;
        }
        catch (Exception exception)
        {
            result = Failure(command, "Das hat nicht geklappt.", exception.Message);
        }

        if (result is not null && !stopped.IsCancellationRequested)
        {
            Deliver(result, epoch);
        }
    }

    private void Deliver(BridgeResult result, int epoch)
    {
        if (epoch != _epoch)
        {
            return;
        }

        if (_results.Count >= MostResults)
        {
            _results.RemoveAt(0);
        }

        _results.Add(result with { Message = Short(result.Message), Details = Short(result.Details) });
    }

    // Without a result: the page says it again soon.
    private Task<BridgeResult?> Screen(BridgeCommand command)
    {
        if (command.Rect is { } rect)
        {
            _cinema.Place(new ScreenRect(rect.X, rect.Y, rect.W, rect.H, rect.Vw, rect.Vh), command.Visible, command.Watch);
        }

        return Task.FromResult<BridgeResult?>(null);
    }

    private BridgeResult StopStream(BridgeCommand command)
    {
        var stopped = _cinema.Stop(out var message);
        return new BridgeResult(command.Id, stopped, message);
    }

    private (SshMachine Machine, WidgetMachineAction Action)? Find(BridgeCommand command) =>
        command is { Machine: { } id, Action: { } key } && _machines.Find(id) is { } machine && Offers(machine).TryGetValue(key, out var action)
            ? (machine, action)
            : null;

    private async Task<BridgeResult?> ChoicesAsync(BridgeCommand command, CancellationToken stopped)
    {
        if (Find(command) is not var (machine, action))
        {
            return Failure(command, NotOffered);
        }

        if (action.Chooser is not { } chooser)
        {
            return Failure(command, "Hier gibt es nichts zu wählen.");
        }

        var choices = await chooser.Load(stopped).ConfigureAwait(true);
        List<WidgetMachineChoice> offered = [.. choices.Choices.Take(MostChoices)];
        _offered[(machine.Id, command.Action!)] = (offered, _time.GetUtcNow() + ChoicesHold);
        return new BridgeResult(
            command.Id,
            true,
            choices.Text,
            choices.Details,
            [.. offered.Select(choice => new BridgeChoice(choice.Id, choice.Title, choice.Hint))]);
    }

    // What runs is one of the choices as the action gave them, not what the page says one is called.
    private bool TryChoice(BridgeCommand command, SshMachine machine, WidgetMachineAction action, out WidgetMachineChoice? choice)
    {
        choice = null;
        if (action.Chooser is null)
        {
            return true;
        }

        if (command.Choice is { } wanted
            && _offered.TryGetValue((machine.Id, command.Action!), out var offered)
            && offered.Until > _time.GetUtcNow())
        {
            choice = offered.Choices.FirstOrDefault(one => one.Id == wanted.Id && one.Title == wanted.Title);
        }

        return choice is not null;
    }

    private BridgeResult Confirm(BridgeCommand command)
    {
        if (Find(command) is not var (machine, action))
        {
            return Failure(command, NotOffered);
        }

        if (!TryChoice(command, machine, action, out var choice))
        {
            return Failure(command, "Bitte neu auswählen.");
        }

        if (action.Confirm?.Invoke(choice) is not { } asked)
        {
            return new BridgeResult(command.Id, true);
        }

        _confirmed[(machine.Id, command.Action!, choice?.Id)] = (choice?.Title, _time.GetUtcNow() + ConfirmationHolds);
        return new BridgeResult(command.Id, true, Confirm: new BridgeConfirmation(asked.Question, asked.Detail, asked.ConfirmText));
    }

    private async Task<BridgeResult?> RunAsync(BridgeCommand command)
    {
        if (Find(command) is not var (machine, action))
        {
            return Failure(command, NotOffered);
        }

        if (!TryChoice(command, machine, action, out var choice))
        {
            return Failure(command, "Bitte neu auswählen.");
        }

        var key = (machine.Id, command.Action!);
        if (_running.Contains(key))
        {
            return Failure(command, "Das läuft bereits.");
        }

        // Once: the next run of it is asked about again.
        var confirmed = _confirmed.Remove((machine.Id, command.Action!, choice?.Id), out var confirmation)
            && confirmation.Title == choice?.Title
            && confirmation.Until > _time.GetUtcNow();
        if (action.Confirm?.Invoke(choice) is not null && !confirmed)
        {
            return Failure(command, "Das muss erst bestätigt werden.");
        }

        var ticket = command.Action!.EndsWith('/' + StreamActionId, StringComparison.Ordinal)
            ? _cinema.Expect(choice is null ? machine.DisplayName : $"{choice.Title} · {machine.DisplayName}")
            : null;
        var succeeded = false;
        _running.Add(key);
        try
        {
            // Not cancelled: what was started is followed to its end.
            var result = await action.Run(choice, CancellationToken.None).ConfigureAwait(true);
            succeeded = result.Succeeded;
            return new BridgeResult(command.Id, result.Succeeded, result.Message, result.Detail);
        }
        finally
        {
            _running.Remove(key);
            if (ticket is not null)
            {
                _cinema.Started(ticket, succeeded);
            }
        }
    }

    private BridgeResult Terminal(BridgeCommand command)
    {
        if (command.Machine is not { } id || _machines.Find(id) is not { } machine)
        {
            return Failure(command, "Diese Maschine gibt es nicht mehr.");
        }

        try
        {
            _ssh.OpenTerminal(_machines.GetTarget(machine));
            return new BridgeResult(command.Id, true, $"Terminal für {machine.DisplayName} geöffnet.");
        }
        catch (Exception exception)
        {
            return Failure(command, "Das Terminal ließ sich nicht öffnen.", exception.Message);
        }
    }

    // A link of the page: in the tab it would open in the browser of the map, which knows nothing of the user.
    private BridgeResult Open(BridgeCommand command)
    {
        if (!Uri.TryCreate(command.Url, UriKind.Absolute, out var url) || (url.Scheme != Uri.UriSchemeHttp && url.Scheme != Uri.UriSchemeHttps) || url.UserInfo.Length > 0)
        {
            return Failure(command, "Das ist keine Webadresse.");
        }

        _commands.OpenUrl(url);
        return new BridgeResult(command.Id, true, "Im Browser geöffnet.");
    }

    private BridgeResult Server(BridgeCommand command)
    {
        if (command.Machine is not { } id || _machines.Find(id) is null || !_menu.Watched().Contains(id))
        {
            return Failure(command, "Das Server-Widget führt diese Maschine nicht.");
        }

        _commands.ShowWidget("server");
        return new BridgeResult(command.Id, true, "Server-Reiter geöffnet.");
    }

    // Whether an entry asks first is told to the page, which asks before it sends this.
    private async Task<BridgeResult?> MenuAsync(BridgeCommand command)
    {
        if (command is not { Machine: { } id, I: { } index } || _machines.Find(id) is null
            || !_menu.Read().TryGetValue(id, out var entries) || index < 0 || index >= entries.Count)
        {
            return Failure(command, "Diesen Eintrag gibt es nicht.");
        }

        var entry = entries[index];
        Task<int> exit;
        try
        {
            exit = _programs.Start(entry.Program!, [.. (entry.Arguments ?? []).Select(argument => argument ?? string.Empty)]);
        }
        catch (Exception exception)
        {
            return Failure(command, $"{entry.DisplayName} ließ sich nicht starten.", exception.Message);
        }

        // One that cannot do its work usually says so at once; one that runs on is not waited for.
        return await Task.WhenAny(exit, Task.Delay(ProgramWatch, _time)).ConfigureAwait(true) == exit && await exit.ConfigureAwait(true) is var code and not 0
            ? Failure(command, $"{entry.DisplayName} endete mit Code {code}.")
            : new BridgeResult(command.Id, true, $"{entry.DisplayName} gestartet.");
    }

    private void Forget()
    {
        _isActive = false;
        _confirmed.Clear();
        _offered.Clear();
        _online = new Dictionary<string, bool>();
        NewService();
        _cinema.Release();
    }

    private void NewService()
    {
        _results.Clear();
        _lastCommand = 0;
        _epoch++;
    }

    private static BridgeResult Failure(BridgeCommand command, string message, string? details = null) => new(command.Id, false, message, details);

    private static string? Short(string? text) => text is { Length: > LongestText } ? text[..LongestText] + "…" : text;
}
