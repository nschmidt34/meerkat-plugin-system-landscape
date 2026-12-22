using System.Runtime.CompilerServices;
using Meerkat.Abstractions;
using Meerkat.Abstractions.Notes;
using Meerkat.Plugins.SystemLandscape.Bridge;
using Meerkat.Plugins.SystemLandscape.Cinema;
using Meerkat.Ssh;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>What Meerkat offers for machines, as the plugins would have it.</summary>
internal sealed class FakeApp : IMeerkatApp, IMeerkatMachines
{
    public IMeerkatReports Reports => throw new NotSupportedException();

    public IMeerkatNotes Notes => throw new NotSupportedException();

    public IMeerkatMachines Machines => this;

    public IMachineActions Actions => throw new NotSupportedException();

    public event EventHandler? Changed
    {
        add { }
        remove { }
    }

    public Func<WidgetMachine, IReadOnlyList<WidgetMachineActionOffer>> Offer { get; set; } = _ => [];

    public List<WidgetMachine> Asked { get; } = [];

    public IReadOnlyList<WidgetMachineActionOffer> ActionsFor(WidgetMachine machine)
    {
        Asked.Add(machine);
        return Offer(machine);
    }
}

internal sealed class FakeSsh : ISshClient
{
    public List<SshTarget> Terminals { get; } = [];

    public Exception? Refuses { get; set; }

    public void OpenTerminal(SshTarget target)
    {
        if (Refuses is { } why)
        {
            throw why;
        }

        Terminals.Add(target);
    }

    public Task<SshResult> RunAsync(SshTarget target, string command, HostKeyPolicy policy, CancellationToken cancellationToken) =>
        throw new NotSupportedException("The plugin runs nothing over SSH itself.");

    public async IAsyncEnumerable<SshOutputLine> StreamAsync(
        SshTarget target, string command, HostKeyPolicy policy, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        await Task.CompletedTask;
        throw new NotSupportedException();
#pragma warning disable CS0162 // An iterator needs one.
        yield break;
#pragma warning restore CS0162
    }

    public Task ForgetHostKeyAsync(SshTarget target, CancellationToken cancellationToken) => throw new NotSupportedException();
}

/// <summary>Stands in for the service: hands out the commands it is given and writes down what came back.</summary>
internal sealed class FakeBridgeApi : IBridgeApi
{
    private int _id;

    public List<(Uri Address, string Key, BridgePoll Poll)> Polls { get; } = [];

    public List<BridgeCommand> Waiting { get; } = [];

    public Dictionary<string, bool> Online { get; } = [];

    public int Status { get; set; } = 200;

    /// <summary>Queues a command and says under which number.</summary>
    public int Send(BridgeCommand command)
    {
        var id = ++_id;
        Waiting.Add(command with { Id = id });
        return id;
    }

    /// <summary>As a service that was started anew does.</summary>
    public void CountAnew() => _id = 0;

    public IEnumerable<BridgeResult> Results(int id) => Polls.SelectMany(poll => poll.Poll.Results).Where(result => result.Id == id);

    public Task<BridgeAnswer> PollAsync(Uri baseAddress, string key, BridgePoll poll, CancellationToken cancellationToken)
    {
        Polls.Add((baseAddress, key, poll));
        if (Status != 200)
        {
            return Task.FromResult(new BridgeAnswer(Status, null));
        }

        var reply = new BridgeReply([.. Waiting], new Dictionary<string, bool>(Online));
        Waiting.Clear();
        return Task.FromResult(new BridgeAnswer(200, reply));
    }
}

internal sealed class FakeProcesses : IProcessTree
{
    public Dictionary<int, (int Parent, string Name)> Known { get; } = [];

    public int? ParentOf(int processId) => Known.TryGetValue(processId, out var process) ? process.Parent : null;

    public string? NameOf(int processId) => Known.TryGetValue(processId, out var process) ? process.Name : null;
}

internal sealed class FakeMoonlight : IMoonlightProcesses
{
    public bool Runs { get; set; } = true;

    public bool Closes { get; set; } = true;

    public int CloseCalls { get; private set; }

    public List<(int ProcessId, bool Force)> Ended { get; } = [];

    public bool AnyRuns() => Runs;

    public bool Close()
    {
        CloseCalls++;
        return Closes;
    }

    public void End(int processId, bool force) => Ended.Add((processId, force));
}

internal sealed class FakePrograms : IProgramStarter
{
    public List<(string Program, IReadOnlyList<string> Arguments)> Started { get; } = [];

    public Task<int> Exit { get; set; } = Task.FromResult(0);

    public Task<int> Start(string program, IReadOnlyList<string> arguments)
    {
        if (program == "missing")
        {
            throw new FileNotFoundException("'missing' wurde nicht gefunden.");
        }

        Started.Add((program, arguments));
        return Exit;
    }
}

internal sealed class FakeWindow
{
    public required uint Id { get; init; }

    public string Title { get; set; } = string.Empty;

    public string Class { get; set; } = string.Empty;

    public int? ProcessId { get; set; }

    public uint Parent { get; set; }

    public int X { get; set; }

    public int Y { get; set; }

    public int Width { get; set; }

    public int Height { get; set; }

    public bool IsMapped { get; set; }

    /// <summary>Whether the window manager still looks after it.</summary>
    public bool IsManaged { get; set; }
}

/// <summary>An X server with a window manager, as far as the plugin sees one.</summary>
internal sealed class FakeXServer : IWindowServer
{
    private const uint Frame = 2;
    private readonly List<uint> _stack = [];
    private uint _next = 100;

    public uint Root => 1;

    public Dictionary<uint, FakeWindow> All { get; } = [];

    public HashSet<uint> Protected { get; } = [];

    public List<uint> AskedToClose { get; } = [];

    /// <summary>The window the pointer is over; 0 for none of them.</summary>
    public uint Pointed { get; set; }

    public uint Focus { get; set; }

    /// <summary>A window on the screen, framed by the window manager.</summary>
    public FakeWindow Add(string title, int? process = null, string @class = "moonlight Moonlight", int width = 1280, int height = 720)
    {
        var window = new FakeWindow
        {
            Id = _next++,
            Title = title,
            Class = @class,
            ProcessId = process,
            Parent = Frame,
            Width = width,
            Height = height,
            IsMapped = true,
            IsManaged = true,
        };
        All.Add(window.Id, window);
        _stack.Add(window.Id);
        return window;
    }

    /// <summary>A window inside another one, such as that of the browser in the holder of the page.</summary>
    public FakeWindow Inside(uint parent)
    {
        var window = Add("Laborkarte", @class: "browser", width: All[parent].Width, height: All[parent].Height);
        Reparent(window.Id, parent, 0, 0);
        window.IsMapped = true;
        return window;
    }

    public IReadOnlyList<uint> Clients() => [.. All.Values.Where(window => window.IsManaged).Select(window => window.Id)];

    public WindowInfo? Describe(uint window) =>
        All.TryGetValue(window, out var found) ? new WindowInfo(found.Title, found.Class, found.ProcessId, found.IsMapped) : null;

    public WindowPlace? Locate(uint window) => All.TryGetValue(window, out var found)
        ? new WindowPlace(found.Parent, found.X, found.Y, found.Width, found.Height, found.IsMapped)
        : null;

    public (int X, int Y) PositionOnScreen(uint window) => (320, 180);

    public uint CreateHolder()
    {
        var holder = _next++;
        All.Add(holder, new FakeWindow { Id = holder, Parent = Root, Width = 640, Height = 360 });
        _stack.Add(holder);
        return holder;
    }

    public void Withdraw(uint window)
    {
        if (All.TryGetValue(window, out var found))
        {
            (found.IsMapped, found.IsManaged, found.Parent) = (false, false, Root);
        }
    }

    public bool IsWithdrawn(uint window) => All.TryGetValue(window, out var found) && !found.IsManaged && found.Parent == Root && !found.IsMapped;

    /// <summary>As on Windows, where a picture is only kept in a window of its own out of sight; 0 as on X.</summary>
    public uint OutOfSight { get; set; }

    public uint Aside(int width, int height)
    {
        if (OutOfSight != 0)
        {
            MoveResize(OutOfSight, -width - 100, 0, width, height);
        }

        return OutOfSight;
    }

    public bool Reparent(uint window, uint parent, int x, int y)
    {
        if (!All.TryGetValue(window, out var found) || (parent != Root && !All.ContainsKey(parent)))
        {
            return false;
        }

        (found.Parent, found.X, found.Y, found.IsManaged) = (parent, x, y, false);
        Raise(window);
        return true;
    }

    public void MoveResize(uint window, int x, int y, int width, int height)
    {
        if (All.TryGetValue(window, out var found))
        {
            (found.X, found.Y, found.Width, found.Height) = (x, y, width, height);
        }
    }

    public void Map(uint window)
    {
        if (All.TryGetValue(window, out var found))
        {
            found.IsMapped = true;
            if (found.Parent == Root && found.Title.Length > 0)
            {
                (found.Parent, found.IsManaged) = (Frame, true);
            }
        }
    }

    public void Unmap(uint window)
    {
        if (All.TryGetValue(window, out var found))
        {
            found.IsMapped = false;
        }
    }

    public void Protect(uint window, bool protect)
    {
        if (protect)
        {
            Protected.Add(window);
        }
        else
        {
            Protected.Remove(window);
        }
    }

    public void AskToClose(uint window) => AskedToClose.Add(window);

    public void Drain()
    {
    }

    public IReadOnlyList<uint> ChildrenOf(uint window) => [.. _stack.Where(id => All.TryGetValue(id, out var child) && child.Parent == window)];

    public void Raise(uint window)
    {
        _stack.Remove(window);
        _stack.Add(window);
    }

    // The path from the screen down to the window that is pointed at.
    public uint PointerChild(uint window)
    {
        var current = Pointed;
        while (All.TryGetValue(current, out var found))
        {
            if (found.Parent == window || (window == Root && !All.ContainsKey(found.Parent)))
            {
                return current;
            }

            current = found.Parent;
        }

        return 0;
    }

    public uint InputFocus() => Focus;

    public void GiveFocus(uint window) => Focus = window;

    public void Destroy(uint window)
    {
        All.Remove(window);
        _stack.Remove(window);
    }
}
