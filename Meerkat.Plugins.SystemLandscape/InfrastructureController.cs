using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Model;
using Meerkat.Plugins.SystemLandscape.Settings;

namespace Meerkat.Plugins.SystemLandscape;

/// <summary>
/// Asks the Laborkarte for its state, as rarely as the user's view allows: not at all while Meerkat is hidden,
/// every status interval while only the status bar shows it and every live interval while the panel is open.
/// It is driven by <see cref="TickAsync"/>, so that a test can drive it without a clock of its own.
/// </summary>
public sealed class InfrastructureController
{
    private static readonly TimeSpan MinPause = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan TopologyMaxAge = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan TopologyRetry = TimeSpan.FromSeconds(30);

    private readonly InfrastructureSettingsSource _source;
    private readonly ILaborkarteApi _api;
    private readonly IOverlayState _overlay;
    private readonly TimeProvider _time;
    private CancellationTokenSource? _stop;
    private bool _busy;
    private int _generation;
    private DateTimeOffset? _lastPoll;
    private bool _lastPollForPanel;
    private DateTimeOffset? _topologyAt;
    private DateTimeOffset? _topologyTried;

    public InfrastructureController(InfrastructureSettingsSource source, ILaborkarteApi api, IOverlayState overlay, TimeProvider time)
    {
        _source = source;
        _api = api;
        _overlay = overlay;
        _time = time;
        Snapshot = InfrastructureSnapshot.Empty with { ConfigProblem = ConfigProblemOf(source.Current) };
        source.Changed += (_, _) => OnSettingsChanged();
    }

    /// <summary>Raised after every answer, from the thread that called <see cref="TickAsync"/> or <see cref="RefreshAsync"/>.</summary>
    public event EventHandler? Changed;

    public InfrastructureSnapshot Snapshot { get; private set; }

    public bool IsRunning => _stop is not null;

    public Uri? BaseAddress => _source.Current.BaseAddress;

    public void Start()
    {
        _stop?.Dispose();
        _stop = new CancellationTokenSource();
        _overlay.Changed += OnOverlayChanged;
    }

    public void Stop()
    {
        _overlay.Changed -= OnOverlayChanged;
        _generation++;
        _stop?.Cancel();
        _stop?.Dispose();
        _stop = null;
    }

    /// <summary>Asks if it is time to.</summary>
    public async Task TickAsync()
    {
        if (!IsRunning || !_overlay.IsVisible || _busy)
        {
            return;
        }

        var settings = _source.Current;
        if (settings.BaseAddress is null)
        {
            return;
        }

        var interval = _overlay.IsPanelOpen ? settings.LiveInterval : settings.StatusInterval;
        if (Snapshot.FailureCount > 0 && interval < MinPause)
        {
            interval = MinPause;
        }

        // A panel that just opened lacks what only it shows, and does not wait for it.
        var lacking = _overlay.IsPanelOpen && !_lastPollForPanel && Snapshot.FailureCount == 0;
        if (!lacking && _lastPoll is { } last && _time.GetUtcNow() - last < interval)
        {
            return;
        }

        await PollAsync().ConfigureAwait(true);
    }

    /// <summary>Asks now, whether it is time or not; used by the refresh button. Hidden Meerkat still asks nothing.</summary>
    public async Task RefreshAsync()
    {
        if (IsRunning && _overlay.IsVisible && !_busy && _source.Current.BaseAddress is not null)
        {
            await PollAsync().ConfigureAwait(true);
        }
    }

    private void OnOverlayChanged(object? sender, EventArgs e)
    {
        // Back on screen, or the panel just opened: look at once if the last look is older than the live interval.
        if (_overlay.IsVisible)
        {
            _ = TickAsync();
        }
    }

    private void OnSettingsChanged()
    {
        _generation++;
        _lastPoll = null;
        _topologyAt = null;
        _topologyTried = null;
        Snapshot = InfrastructureSnapshot.Empty with { ConfigProblem = ConfigProblemOf(_source.Current) };
        Changed?.Invoke(this, EventArgs.Empty);
        if (IsRunning)
        {
            _ = TickAsync();
        }
    }

    private static string? ConfigProblemOf(InfrastructureSettings settings) =>
        InfrastructureSettings.TryParseBaseAddress(settings.BaseUrl, out _, out var problem) ? null : problem;

    private async Task PollAsync()
    {
        if (_source.Current.BaseAddress is not { } address || _stop is not { } stop)
        {
            return;
        }

        _busy = true;
        var generation = _generation;
        try
        {
            _lastPoll = _time.GetUtcNow();
            var forPanel = _overlay.IsPanelOpen;
            _lastPollForPanel = forPanel;
            var key = await _source.ReadKeyAsync().ConfigureAwait(true);
            var result = await _api.GetSummaryAsync(address, key, stop.Token).ConfigureAwait(true);
            if (generation != _generation)
            {
                return;
            }

            if (!result.IsOk)
            {
                var failingSince = Snapshot.FailureCount > 0 ? Snapshot.FailingSince : _time.GetUtcNow();
                Snapshot = Snapshot with
                {
                    Failure = result.Failure,
                    Message = result.Message,
                    FailureCount = Snapshot.FailureCount + 1,
                    FailingSince = failingSince,
                };
                Changed?.Invoke(this, EventArgs.Empty);
                return;
            }

            var summary = result.Value!;
            var topology = Snapshot.Topology;
            if (NeedsTopology(topology, summary))
            {
                _topologyTried = _time.GetUtcNow();
                var topologyResult = await _api.GetTopologyAsync(address, key, stop.Token).ConfigureAwait(true);
                if (generation != _generation)
                {
                    return;
                }

                // Without a layout the map is drawn from the summary alone; a missing layout is no failure.
                if (topologyResult.IsOk)
                {
                    topology = topologyResult.Value;
                    _topologyAt = _time.GetUtcNow();
                }
            }

            var state = Snapshot.State;
            var activity = Snapshot.Activity;
            if (forPanel)
            {
                // Neither is a failure if it is missing: an older Laborkarte may not have it.
                var stateResult = await _api.GetStateAsync(address, key, stop.Token).ConfigureAwait(true);
                var activityResult = await _api.GetActivityAsync(address, key, stop.Token).ConfigureAwait(true);
                if (generation != _generation)
                {
                    return;
                }

                state = stateResult.IsOk ? stateResult.Value : null;
                activity = activityResult.IsOk ? activityResult.Value! : [];
            }

            Snapshot = new InfrastructureSnapshot(summary, topology, ApiFailure.None, string.Empty, 0, null, _time.GetUtcNow(), null)
            {
                State = state,
                Activity = activity,
            };
            Changed?.Invoke(this, EventArgs.Empty);
        }
        catch (OperationCanceledException)
        {
            // Stopped, or the settings changed: the answer is of no use any more.
        }
        catch (Exception) when (generation == _generation)
        {
            // Whatever else goes wrong is a failed request, not a reason to take Meerkat down with it.
            Snapshot = Snapshot with
            {
                Failure = ApiFailure.BadAnswer,
                Message = "Die Antwort der Laborkarte konnte nicht verarbeitet werden.",
                FailureCount = Snapshot.FailureCount + 1,
                FailingSince = Snapshot.FailureCount > 0 ? Snapshot.FailingSince : _time.GetUtcNow(),
            };
            Changed?.Invoke(this, EventArgs.Empty);
        }
        finally
        {
            _busy = false;
        }
    }

    private bool NeedsTopology(LabTopology? topology, LabSummary summary)
    {
        var now = _time.GetUtcNow();
        if (_topologyTried is { } tried && now - tried < TopologyRetry)
        {
            return false;
        }

        return topology is null
            || _topologyAt is not { } at
            || now - at > TopologyMaxAge
            || summary.Nodes.Any(node => topology.Nodes.All(known => known.Id != node.Id));
    }
}
