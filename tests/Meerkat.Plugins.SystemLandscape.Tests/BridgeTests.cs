using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Bridge;
using Meerkat.Plugins.SystemLandscape.Cinema;
using Meerkat.Ssh;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>What the map asks for and what is done about it. No service, machine or program is real.</summary>
public class BridgeTests
{
    private sealed class Rig
    {
        public Rig(bool allowed = true, string address = "http://127.0.0.1:8790/")
        {
            Setup.Source.Update(settings =>
            {
                settings.AllowMapActions = allowed;
                settings.BaseUrl = address;
            });
            Setup.Machines.Save(new SshMachine { Id = "m1", Name = "tower", Address = "192.0.2.10", User = "me" });
            Setup.App.Offer = machine =>
            [
                new WidgetMachineActionOffer("wol", new WidgetMachineAction
                {
                    Id = "wake",
                    Title = "Wake",
                    Run = (_, _) =>
                    {
                        Ran.Add(("wake", null));
                        return Wake;
                    },
                }),
                new WidgetMachineActionOffer("efi", new WidgetMachineAction
                {
                    Id = "restart-into",
                    Title = "Restart into …",
                    Chooser = new WidgetMachineChooser
                    {
                        LoadingText = "…",
                        ChooseText = "Restart",
                        Load = _ => Task.FromResult(new WidgetMachineChoices("Which one?", [new("0003", "Windows", "0003")]) { Details = "two" }),
                    },
                    Confirm = choice => new WidgetActionConfirmation($"Restart into {choice!.Title}?", "Work is lost.", "Restart"),
                    Run = (choice, _) =>
                    {
                        Ran.Add(("restart", choice));
                        return Task.FromResult(WidgetActionResult.Success("Restarting.", "soon"));
                    },
                }),
            ];
            var cinema = new CinemaScreen(Setup.XServer, Setup.Processes, Setup.Moonlight, Setup.Time, 1000);
            Bridge = new MachineBridge(
                Setup.Source,
                Setup.Bridge,
                () => Setup.BridgeKey,
                () => Setup.App,
                Setup.Machines,
                Setup.Ssh,
                new ServerMenu(Setup.Store, Setup.Source),
                Setup.Programs,
                cinema,
                Commands,
                Setup.Time)
            {
                ProgramWatch = TimeSpan.FromMilliseconds(50),
            };
            Bridge.Start();
        }

        public Setup Setup { get; } = new();

        public FakeOverlay Commands { get; } = new();

        public MachineBridge Bridge { get; }

        public List<(string What, WidgetMachineChoice? Choice)> Ran { get; } = [];

        public Task<WidgetActionResult> Wake { get; set; } = Task.FromResult(WidgetActionResult.Success("Woken."));

        /// <summary>Has the command fetched and done, and its result brought back.</summary>
        public async Task<BridgeResult?> DoAsync(BridgeCommand command)
        {
            var id = Setup.Bridge.Send(command);
            await Bridge.TickAsync();
            await Bridge.TickAsync();
            return Setup.Bridge.Results(id).SingleOrDefault();
        }
    }

    private static BridgeCommand Op(string op, string? action = null, BridgeChoice? choice = null, int? i = null) =>
        new(0, op, "m1", action, choice, i);

    [Theory]
    [InlineData("https://example.org/a", true)]
    [InlineData("http://192.168.1.5:8080/", true)]
    [InlineData("file:///etc/passwd", false)]
    [InlineData("mailto:a@example.org", false)]
    [InlineData("calc", false)]
    [InlineData("https://name:secret@example.org/", false)]
    [InlineData(null, false)]
    public async Task OnlyWebAddressesAreOpened(string? url, bool opened)
    {
        var rig = new Rig();

        var result = await rig.DoAsync(new BridgeCommand(0, "open", Url: url));

        Assert.Equal(opened, result!.Ok);
        Assert.Equal(opened ? 1 : 0, rig.Commands.Opened.Count);
    }

    [Fact]
    public async Task TheServerTab_IsShownOnlyForAMachineTheServerWidgetWatches()
    {
        var rig = new Rig();

        var refused = await rig.DoAsync(Op("server"));
        rig.Setup.Store.Save("server", new ServerMenu.ServerSection { Machines = [new ServerMenu.ServerMachine { MachineId = "m1" }] });
        var shown = await rig.DoAsync(Op("server"));

        Assert.False(refused!.Ok);
        Assert.True(shown!.Ok);
        Assert.Equal(["server"], rig.Commands.Shown);
        Assert.True(Assert.Single(rig.Bridge.Machines(), machine => machine.Id == "m1").Server);
    }

    [Fact]
    public async Task Off_UnlessTheUserAllowsIt()
    {
        var rig = new Rig(allowed: false);

        await rig.Bridge.TickAsync();

        Assert.Empty(rig.Setup.Bridge.Polls);
        Assert.False(new Settings.InfrastructureSettings().AllowMapActions);
    }

    [Theory]
    [InlineData("http://127.0.0.1:8790/", true)]
    [InlineData("http://localhost:8790/", true)]
    [InlineData("http://[::1]:8790/", true)]
    [InlineData("http://192.168.1.5:8790/", false)]
    [InlineData("https://lab.example/", false)]
    [InlineData("http://127.0.0.1.example/", false)]
    public async Task OnlyAServiceOnThisComputerIsAsked(string address, bool asked)
    {
        var rig = new Rig(address: address);

        await rig.Bridge.TickAsync();

        Assert.Equal(asked, rig.Setup.Bridge.Polls.Count == 1);
    }

    [Fact]
    public async Task WithoutTheKeyOfTheServiceNothingIsAsked()
    {
        var rig = new Rig();
        rig.Setup.BridgeKey = null;

        await rig.Bridge.TickAsync();

        Assert.Empty(rig.Setup.Bridge.Polls);
    }

    [Fact]
    public void Key_IsReadFromItsFileAndOnlyWhatFitsIntoAHeader()
    {
        var path = Path.GetTempFileName();
        try
        {
            File.WriteAllText(path, "abc-DEF_123\n");
            Assert.Equal("abc-DEF_123", BridgeKey.Read(path));
            File.WriteAllText(path, "two words");
            Assert.Null(BridgeKey.Read(path));
            File.WriteAllText(path, string.Empty);
            Assert.Null(BridgeKey.Read(path));
        }
        finally
        {
            File.Delete(path);
        }

        Assert.Null(BridgeKey.Read(path));
    }

    [Fact]
    public async Task Machines_AreToldWithWhatIsOfferedForThem()
    {
        var rig = new Rig();
        rig.Setup.Store.Save("server", new
        {
            Machines = new[]
            {
                new
                {
                    MachineId = "m1",
                    MenuEntries = new[]
                    {
                        new { Title = "sichern", Program = "~/bin/backup", Arguments = new[] { "a b" }, AskFirst = true },
                        new { Title = "empty", Program = " ", Arguments = Array.Empty<string>(), AskFirst = false },
                        new { Title = "", Program = "/usr/bin/true", Arguments = Array.Empty<string>(), AskFirst = false },
                    },
                },
            },
        });
        rig.Setup.Bridge.Online["m1"] = true;

        await rig.Bridge.TickAsync();
        await rig.Bridge.TickAsync();

        var (address, key, poll) = rig.Setup.Bridge.Polls[^1];
        Assert.Equal("http://127.0.0.1:8790/", address.ToString());
        Assert.Equal("bridge-key", key);
        Assert.Equal(1, poll.V);
        var machine = Assert.Single(poll.Machines);
        Assert.Equal(("m1", "tower", "192.0.2.10", true), (machine.Id, machine.Name, machine.Address, machine.Terminal));
        Assert.Equal([new("wol/wake", "Wake", false), new("efi/restart-into", "Restart into …", true)], machine.Actions);
        Assert.Equal([new(0, "sichern", true), new(1, "true", false)], machine.Menu);
        Assert.Equal("none", poll.Screen.State);

        // The first time nothing was known; after that what the service said.
        Assert.Equal([false, true], rig.Setup.App.Asked.Select(asked => asked.IsOnline));
    }

    [Fact]
    public async Task Run_WithoutAQuestionRunsAtOnce()
    {
        var rig = new Rig();

        var result = await rig.DoAsync(Op("run", "wol/wake"));

        Assert.Equal((true, "Woken."), (result!.Ok, result.Message));
        Assert.Equal("wake", Assert.Single(rig.Ran).What);
    }

    [Fact]
    public async Task Run_OfWhatAsksFirstNeedsAConfirmationForTheSameChoiceAndUsesItUp()
    {
        var rig = new Rig();
        var choice = new BridgeChoice("0003", "Windows");

        var choices = await rig.DoAsync(Op("choices", "efi/restart-into"));
        Assert.Equal((true, "Which one?", "two"), (choices!.Ok, choices.Message, choices.Details));
        Assert.Equal([new("0003", "Windows", "0003")], choices.Choices!);

        var early = await rig.DoAsync(Op("run", "efi/restart-into", choice));
        Assert.False(early!.Ok);

        var confirm = await rig.DoAsync(Op("confirm", "efi/restart-into", choice));
        Assert.Equal(new BridgeConfirmation("Restart into Windows?", "Work is lost.", "Restart"), confirm!.Confirm);
        Assert.Empty(rig.Ran);

        var run = await rig.DoAsync(Op("run", "efi/restart-into", choice));
        Assert.Equal((true, "Restarting.", "soon"), (run!.Ok, run.Message, run.Details));
        Assert.Equal(new WidgetMachineChoice("0003", "Windows", "0003"), Assert.Single(rig.Ran).Choice);

        var again = await rig.DoAsync(Op("run", "efi/restart-into", choice));
        Assert.False(again!.Ok);
        Assert.Single(rig.Ran);
    }

    [Fact]
    public async Task Confirmation_HoldsTwoMinutes()
    {
        var rig = new Rig();
        var choice = new BridgeChoice("0003", "Windows");
        await rig.DoAsync(Op("choices", "efi/restart-into"));
        await rig.DoAsync(Op("confirm", "efi/restart-into", choice));

        rig.Setup.Time.Advance(TimeSpan.FromSeconds(121));
        var run = await rig.DoAsync(Op("run", "efi/restart-into", choice));

        Assert.False(run!.Ok);
        Assert.Empty(rig.Ran);
    }

    [Theory]
    [InlineData("0004", "Windows")]
    [InlineData("0003", "Something else")]
    public async Task OnlyAChoiceTheActionOfferedIsTaken(string id, string title)
    {
        var rig = new Rig();
        await rig.DoAsync(Op("choices", "efi/restart-into"));

        var confirm = await rig.DoAsync(Op("confirm", "efi/restart-into", new BridgeChoice(id, title)));

        Assert.False(confirm!.Ok);
        Assert.Empty(rig.Ran);
    }

    [Fact]
    public async Task WhatIsNotOfferedAtThatMomentDoesNotRun()
    {
        var rig = new Rig();
        rig.Setup.App.Offer = _ => [];

        var result = await rig.DoAsync(Op("run", "wol/wake"));

        Assert.Equal((false, "Das wird gerade nicht angeboten."), (result!.Ok, result.Message));
        Assert.Empty(rig.Ran);
    }

    [Fact]
    public async Task AnActionThatTakesLongLeavesTheExchangeGoingAndIsNotStartedTwice()
    {
        var rig = new Rig();
        var done = new TaskCompletionSource<WidgetActionResult>();
        rig.Wake = done.Task;
        rig.Bridge.InterimAfter = TimeSpan.FromMilliseconds(20);
        var id = rig.Setup.Bridge.Send(Op("run", "wol/wake"));
        await rig.Bridge.TickAsync();

        var second = await rig.DoAsync(Op("run", "wol/wake"));
        Assert.Equal((false, "Das läuft bereits."), (second!.Ok, second.Message));

        await Task.Delay(300);
        await rig.Bridge.TickAsync();
        Assert.Equal("Läuft noch; Meerkat führt es zu Ende.", Assert.Single(rig.Setup.Bridge.Results(id)).Message);

        done.SetResult(WidgetActionResult.Success("Woken."));
        await Task.Delay(50);
        await rig.Bridge.TickAsync();
        Assert.Equal("Woken.", rig.Setup.Bridge.Results(id).Last().Message);
        Assert.Single(rig.Ran);
    }

    [Fact]
    public async Task AnActionThatThrowsIsAFailure()
    {
        var rig = new Rig();
        rig.Wake = Task.FromException<WidgetActionResult>(new InvalidOperationException("no card"));

        var result = await rig.DoAsync(Op("run", "wol/wake"));

        Assert.Equal((false, "no card"), (result!.Ok, result.Details));
    }

    [Fact]
    public async Task Terminal_IsOpenedByMeerkatForTheMachine()
    {
        var rig = new Rig();

        var result = await rig.DoAsync(Op("terminal"));

        Assert.True(result!.Ok);
        var target = Assert.Single(rig.Setup.Ssh.Terminals);
        Assert.Equal(("192.0.2.10", "me"), (target.Address, target.User));

        rig.Setup.Ssh.Refuses = new ArgumentException("not a host");
        var refused = await rig.DoAsync(Op("terminal"));
        Assert.Equal((false, "not a host"), (refused!.Ok, refused.Details));
    }

    [Fact]
    public async Task Menu_StaysAfterTheServerWidgetDroppedItsEntries()
    {
        var rig = new Rig();
        rig.Setup.Store.Save("server", new
        {
            Machines = new[] { new { MachineId = "m1", MenuEntries = new[] { new { Title = "sichern", Program = "backup", AskFirst = true } } } },
        });
        Assert.True((await rig.DoAsync(Op("menu", i: 0)))!.Ok);

        // A Server widget that does not know the entries writes its section without them.
        rig.Setup.Store.Save("server", new { Machines = new[] { new { MachineId = "m1" } } });

        var kept = Assert.Single(new ServerMenu(rig.Setup.Store, rig.Setup.Source).Read()["m1"]);
        Assert.Equal(("sichern", "backup", true), (kept.DisplayName, kept.Program, kept.AskFirst));
        Assert.Equal("backup", Assert.Single(rig.Setup.Store.Saved.MapMenu!["m1"])!.Program);
    }

    [Fact]
    public async Task Menu_StartsTheProgramOfTheEntry()
    {
        var rig = new Rig();
        rig.Setup.Store.Save("server", new
        {
            Machines = new[]
            {
                new { MachineId = "m1", MenuEntries = new[] { new { Title = "sichern", Program = "backup", Arguments = new[] { "a b", "c" } }, new { Title = "gone", Program = "missing", Arguments = Array.Empty<string>() } } },
            },
        });

        var result = await rig.DoAsync(Op("menu", i: 0));

        Assert.Equal((true, "sichern gestartet."), (result!.Ok, result.Message));
        var started = Assert.Single(rig.Setup.Programs.Started);
        Assert.Equal("backup", started.Program);
        Assert.Equal(["a b", "c"], started.Arguments);

        rig.Setup.Programs.Exit = Task.FromResult(3);
        Assert.Equal("sichern endete mit Code 3.", (await rig.DoAsync(Op("menu", i: 0)))!.Message);

        // One that goes on is not waited for.
        rig.Setup.Programs.Exit = new TaskCompletionSource<int>().Task;
        var id = rig.Setup.Bridge.Send(Op("menu", i: 0));
        await rig.Bridge.TickAsync();
        await Task.Delay(300);
        await rig.Bridge.TickAsync();
        Assert.True(Assert.Single(rig.Setup.Bridge.Results(id)).Ok);

        Assert.False((await rig.DoAsync(Op("menu", i: 1)))!.Ok);
        Assert.False((await rig.DoAsync(Op("menu", i: 2)))!.Ok);
        Assert.False((await rig.DoAsync(Op("menu", i: -1)))!.Ok);
    }

    [Fact]
    public async Task AResultDoesNotReachAServiceThatDidNotAsk()
    {
        var rig = new Rig();
        var done = new TaskCompletionSource<WidgetActionResult>();
        rig.Wake = done.Task;
        var id = rig.Setup.Bridge.Send(Op("run", "wol/wake"));
        await rig.Bridge.TickAsync();

        // The service goes and another one starts, which counts from one again.
        rig.Setup.Bridge.Status = 0;
        await rig.Bridge.TickAsync();
        rig.Setup.Bridge.Status = 200;
        rig.Setup.Time.Advance(TimeSpan.FromSeconds(3));
        done.SetResult(WidgetActionResult.Success("Woken."));
        await Task.Delay(50);
        await rig.Bridge.TickAsync();

        Assert.Empty(rig.Setup.Bridge.Results(id));
    }

    [Fact]
    public async Task AFailedExchangeIsNotRepeatedAtOnce()
    {
        var rig = new Rig();
        rig.Setup.Bridge.Status = 403;

        await rig.Bridge.TickAsync();
        await rig.Bridge.TickAsync();
        Assert.Single(rig.Setup.Bridge.Polls);

        rig.Setup.Time.Advance(TimeSpan.FromSeconds(6));
        await rig.Bridge.TickAsync();
        Assert.Equal(2, rig.Setup.Bridge.Polls.Count);
    }

    [Fact]
    public async Task SwitchedOffAgain_NothingIsAskedAndWhatWasConfirmedIsForgotten()
    {
        var rig = new Rig();
        var choice = new BridgeChoice("0003", "Windows");
        await rig.DoAsync(Op("choices", "efi/restart-into"));
        await rig.DoAsync(Op("confirm", "efi/restart-into", choice));

        rig.Setup.Source.Update(settings => settings.AllowMapActions = false);
        var polls = rig.Setup.Bridge.Polls.Count;
        await rig.Bridge.TickAsync();
        Assert.Equal(polls, rig.Setup.Bridge.Polls.Count);

        rig.Setup.Source.Update(settings => settings.AllowMapActions = true);
        var run = await rig.DoAsync(Op("run", "efi/restart-into", choice));
        Assert.False(run!.Ok);
        Assert.Empty(rig.Ran);
    }

    [Fact]
    public async Task Commands_ThatAreUnknownOrHaveNothingToStopSaySo()
    {
        var rig = new Rig();

        Assert.False((await rig.DoAsync(Op("shout")))!.Ok);
        Assert.Equal((false, "Auf der Leinwand läuft kein Stream."), await Stop());

        async Task<(bool, string?)> Stop()
        {
            var result = await rig.DoAsync(Op("stream-stop"));
            return (result!.Ok, result.Message);
        }
    }

    [Fact]
    public void Json_IsAsTheServiceWritesAndReadsIt()
    {
        var poll = new BridgePoll(
            1,
            [new("m1", "tower", "192.0.2.10", [new("wol/wake", "Wake", false)], true, [new(0, "sichern", true)])],
            ScreenReport.None,
            [new(7, true, "ok")]);

        var json = System.Text.Json.JsonSerializer.Serialize(poll, HttpBridgeApi.Json);
        var reply = System.Text.Json.JsonSerializer.Deserialize<BridgeReply>(
            """{"commands":[{"id":7,"op":"screen","rect":{"x":1,"y":2.5,"w":3,"h":4,"vw":5,"vh":6},"visible":true}],"online":{"m1":true}}""",
            HttpBridgeApi.Json)!;

        Assert.Contains("""{"v":1,"machines":[{"id":"m1","name":"tower","address":"192.0.2.10","actions":[{"key":"wol/wake","title":"Wake","chooser":false}],"terminal":true,"menu":[{"i":0,"title":"sichern","ask":true}],"server":false}]""", json);
        Assert.Contains("\"screen\":{\"state\":\"none\",\"title\":\"\",\"text\":\"\"}", json);
        Assert.Contains("\"results\":[{\"id\":7,\"ok\":true,\"message\":\"ok\"", json);
        var command = Assert.Single(reply.Commands!);
        Assert.Equal(new BridgeRect(1, 2.5, 3, 4, 5, 6), command.Rect);
        Assert.True(command.Visible);
        Assert.True(reply.Online!["m1"]);
    }

    [Fact]
    public async Task Programs_AreStartedWithoutAShellAndSayHowTheyEnded()
    {
        var starter = new ProgramStarter();

        Assert.Throws<FileNotFoundException>(() => { _ = starter.Start("no-such-program-anywhere", []); });
        if (OperatingSystem.IsLinux())
        {
            Assert.Equal(0, await starter.Start("true", ["$(false)", "; false"]));
            Assert.Equal(1, await starter.Start("false", []));
        }
    }
}
