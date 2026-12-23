using Meerkat.Plugins.SystemLandscape.Cinema;

namespace Meerkat.Plugins.SystemLandscape.Bridge;

// What goes back and forth with POST /api/bridge/poll of the Laborkarte (docs/BRIDGE.md there). The names
// travel in camel case.

internal sealed record BridgeAction(string Key, string Title, bool Chooser);

internal sealed record BridgeMenuEntry(int I, string Title, bool Ask);

internal sealed record BridgeMachine(
    string Id, string Name, string Address, IReadOnlyList<BridgeAction> Actions, bool Terminal, IReadOnlyList<BridgeMenuEntry> Menu, bool Server = false);

internal sealed record BridgeChoice(string Id, string Title, string? Hint = null);

internal sealed record BridgeConfirmation(string Title, string Message, string Button);

internal sealed record BridgeResult(
    int Id,
    bool Ok,
    string? Message = null,
    string? Details = null,
    IReadOnlyList<BridgeChoice>? Choices = null,
    BridgeConfirmation? Confirm = null);

internal sealed record BridgePoll(int V, IReadOnlyList<BridgeMachine> Machines, ScreenReport Screen, IReadOnlyList<BridgeResult> Results);

internal sealed record BridgeRect(double X, double Y, double W, double H, double Vw, double Vh);

internal sealed record BridgeCommand(
    int Id,
    string? Op,
    string? Machine = null,
    string? Action = null,
    BridgeChoice? Choice = null,
    int? I = null,
    BridgeRect? Rect = null,
    bool Visible = false,
    bool Watch = false,
    string? Url = null);

internal sealed record BridgeReply(IReadOnlyList<BridgeCommand>? Commands, IReadOnlyDictionary<string, bool>? Online);
