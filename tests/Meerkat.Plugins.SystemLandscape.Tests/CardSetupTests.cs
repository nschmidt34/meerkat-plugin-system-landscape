using Avalonia.Controls;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Install;
using Meerkat.Plugins.SystemLandscape.Settings;
using Meerkat.Plugins.SystemLandscape.ViewModels;
using Meerkat.Plugins.SystemLandscape.Views;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>The offer to set up the Laborkarte: when it is made, and that nothing runs without the two clicks.</summary>
public class CardSetupTests
{
    private static Setup NoCard()
    {
        var setup = new Setup();
        setup.Installer.Script = "/somewhere/laborkarte/deploy/install.sh";
        setup.Api.Fail(ApiFailure.Unreachable);
        return setup;
    }

    private static async Task<CardSetupViewModel> OfferedAsync(Setup setup)
    {
        await setup.CardSetup.ProbeAsync();
        Assert.True(setup.CardSetup.IsOffered);
        return setup.CardSetup;
    }

    [Theory]
    [InlineData(ApiFailure.Unreachable, true)]
    [InlineData(ApiFailure.TimedOut, true)]
    [InlineData(ApiFailure.Unauthorized, false)]
    [InlineData(ApiFailure.NotFound, false)]
    [InlineData(ApiFailure.ServerError, false)]
    [InlineData(ApiFailure.BadAnswer, false)]
    public async Task Offer_IsMadeOnlyWhileNothingAnswers(ApiFailure failure, bool offered)
    {
        var setup = NoCard();
        setup.Api.Fail(failure);

        await setup.CardSetup.ProbeAsync();

        Assert.Equal(offered, setup.CardSetup.IsOffered);
    }

    [Theory]
    [InlineData("http://127.0.0.1:8790/", true)]
    [InlineData("http://localhost:8790", true)]
    [InlineData("http://127.0.0.1:8799/", false)]
    [InlineData("https://127.0.0.1:8790/", false)]
    [InlineData("http://127.0.0.1:8790/map/", false)]
    [InlineData("http://192.0.2.7:8790/", false)]
    [InlineData("https://lab.example/", false)]
    public async Task Offer_IsMadeOnlyForTheAddressTheSetupServes(string url, bool offered)
    {
        var setup = NoCard();
        setup.Source.Update(settings => settings.BaseUrl = url);

        await setup.CardSetup.ProbeAsync();

        Assert.Equal(offered, setup.CardSetup.IsOffered);
        // An address the setup would not serve is not even asked about.
        Assert.Equal(offered ? 1 : 0, setup.Api.SummaryCalls.Count);
    }

    [Fact]
    public async Task Offer_IsNeverMade_WithoutAScript()
    {
        var setup = NoCard();
        setup.Installer.Script = null;

        await setup.CardSetup.ProbeAsync();

        Assert.False(setup.CardSetup.IsOffered);
        Assert.False(setup.CardSetup.IsShown);
    }

    [Fact]
    public Task Offer_NeverAppearsWhileACardRuns_AndWaitsAfterOneThatJustStopped() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Installer.Script = "/somewhere/laborkarte/deploy/install.sh";
        var widget = await setup.StartAsync();
        await Headless.Until(() => widget.Controller.Snapshot.Summary is not null, "the first answer");
        var card = widget.CardSetup;
        Assert.False(card.IsShown);

        setup.Api.Fail(ApiFailure.Unreachable);
        for (var failures = 1; failures <= InfrastructureSnapshot.FailuresBeforeReporting; failures++)
        {
            await widget.Controller.RefreshAsync();
            Assert.Equal(failures >= InfrastructureSnapshot.FailuresBeforeReporting, card.IsOffered);
        }

        setup.Api.Answer(Samples.Summary);
        await widget.Controller.RefreshAsync();
        Assert.False(card.IsShown);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public async Task NothingRuns_BeforeTheUserAskedAndConfirmed()
    {
        var setup = NoCard();
        var card = await OfferedAsync(setup);

        await card.InstallCommand.ExecuteAsync(null);
        card.AskCommand.Execute(null);
        Assert.True(card.IsAsking);
        Assert.Contains("~/.local/opt/laborkarte (bei jeder Einrichtung ganz ersetzt), der Befehl laborkarte-kiosk nach ~/.local/bin.", card.Question, StringComparison.Ordinal);
        Assert.Contains("~/.claude/projects", card.Question, StringComparison.Ordinal);
        Assert.Contains("8790", card.Question, StringComparison.Ordinal);
        Assert.Contains("Terminal und 3D-Arbeitsplatz sind darin von Anfang an eingeschaltet.", card.Question, StringComparison.Ordinal);
        Assert.Contains("bash /somewhere/laborkarte/deploy/install.sh", card.Question, StringComparison.Ordinal);
        card.CancelCommand.Execute(null);
        await card.InstallCommand.ExecuteAsync(null);

        Assert.Equal(0, setup.Installer.Runs);
        Assert.True(card.IsOffered);
    }

    [Fact]
    public async Task Success_IsSaid_AndTheOfferIsGone()
    {
        var setup = NoCard();
        var card = await OfferedAsync(setup);
        var installed = 0;
        card.Installed += (_, _) => installed++;
        setup.Installer.Result = new CardInstallResult(0, "all done");

        card.AskCommand.Execute(null);
        await card.InstallCommand.ExecuteAsync(null);

        Assert.Equal((1, 1), (setup.Installer.Runs, installed));
        Assert.True(card.IsFinished);
        Assert.False(card.Failed);
        Assert.Contains("läuft unter http://127.0.0.1:8790/", card.ResultText, StringComparison.Ordinal);
        Assert.Equal("all done", card.ResultDetails);
        card.CloseCommand.Execute(null);
        Assert.False(card.IsShown);
    }

    [Theory]
    [InlineData(1, "Code 1")]
    [InlineData(2, "Code 2")]
    [InlineData(3, "schon eine andere Karte vorhanden")]
    [InlineData(4, "Port ist schon von einem anderen Programm belegt")]
    [InlineData(5, "Voraussetzung fehlt")]
    [InlineData(6, "antwortet nicht")]
    [InlineData(7, "fehlerhaft")]
    [InlineData(null, "nicht zu Ende gelaufen")]
    public async Task Failure_SaysWhatTheCodeMeans_ShowsWhatTheScriptSaid_AndCanBeTriedAgain(int? code, string words)
    {
        var setup = NoCard();
        var card = await OfferedAsync(setup);
        setup.Installer.Result = new CardInstallResult(code, "normal output", "Laborkarte: first reason\nLaborkarte: second reason");

        card.AskCommand.Execute(null);
        await card.InstallCommand.ExecuteAsync(null);

        Assert.True(card.Failed);
        Assert.Contains(words, card.ResultText, StringComparison.Ordinal);
        Assert.Equal("first reason\nsecond reason", card.ResultDetails);
        card.CloseCommand.Execute(null);
        Assert.True(card.IsOffered);
    }

    [Fact]
    public async Task Offer_FollowsThePortOfTheUsersOwnConfiguration()
    {
        var setup = NoCard();
        setup.Installer.Port = 9000;
        await setup.CardSetup.ProbeAsync();
        Assert.False(setup.CardSetup.IsOffered);

        setup.Source.Update(settings => settings.BaseUrl = "http://127.0.0.1:9000/");
        var card = await OfferedAsync(setup);
        card.AskCommand.Execute(null);
        Assert.Contains("Port 9000", card.Question, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null, 8790)]
    [InlineData("{}", 8790)]
    [InlineData("{\"port\": 9000, \"bind\": \"127.0.0.1\"}", 9000)]
    [InlineData("{\"port\": \"9001\"}", 9001)]
    [InlineData("{\"port\": 70000}", 8790)]
    [InlineData("{\"port\": null}", 8790)]
    [InlineData("[1]", 8790)]
    [InlineData("not json", 8790)]
    public void Port_IsReadFromTheConfigurationOfTheCard(string? content, int expected)
    {
        var folder = Directory.CreateTempSubdirectory("system-landscape-test-").FullName;
        try
        {
            var file = Path.Combine(folder, "config.json");
            if (content is not null)
            {
                File.WriteAllText(file, content);
            }

            Assert.Equal(expected, new CardInstaller(folder, CardSystem.Linux, configFile: file).Port);
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ACardThatAppearedMeanwhile_IsNotInstalledOver()
    {
        var setup = NoCard();
        var card = await OfferedAsync(setup);
        card.AskCommand.Execute(null);
        setup.Api.Answer(Samples.Summary);

        await card.InstallCommand.ExecuteAsync(null);

        Assert.Equal(0, setup.Installer.Runs);
        Assert.Contains("nichts ausgeführt", card.ResultText, StringComparison.Ordinal);
    }

    [Fact]
    public Task Page_OffersTheSetup_AndTwoClicksRunIt() => Headless.Run(async () =>
    {
        var setup = NoCard();
        setup.Installer.Result = new CardInstallResult(0, "done");
        setup.Installer.OnRun = () => setup.Api.Answer(Samples.Summary);
        var widget = await setup.StartAsync();
        var window = Headless.Show(widget.View, 900);
        await Headless.Until(() => widget.CardSetup.IsOffered, "the offer");

        window.Click(Button(window, "SetupButton"));
        Assert.Equal(0, setup.Installer.Runs);
        Assert.True(window.Classed<TextBlock>("setupQuestion").IsEffectivelyVisible);

        window.Click(Button(window, "ConfirmButton"));
        await Headless.Until(() => widget.CardSetup.IsFinished, "the end of the setup");
        Assert.Equal(1, setup.Installer.Runs);
        Assert.True(window.Classed<TextBlock>("setupResult").IsEffectivelyVisible);
        window.Click(Button(window, "CloseButton"));
        Assert.False(window.Classed<Border>("setup").IsEffectivelyVisible);
        await widget.StopAsync(CancellationToken.None);
    });

    [Fact]
    public Task SettingsPage_LooksOnce_AndOffersTheSetup() => Headless.Run(async () =>
    {
        var setup = NoCard();
        var widget = setup.Create();

        var window = Headless.Show(widget.SettingsPage.CreateView(), 700);
        await Headless.Until(() => window.Classed<Border>("setup").IsEffectivelyVisible, "the offer");

        Assert.Single(setup.Api.SummaryCalls);
        Assert.Equal(0, setup.Installer.Runs);
    });

    [Fact]
    public void Script_IsTheOneNextToThePlugin_ForTheSystemItRunsOn()
    {
        var folder = Path.GetDirectoryName(typeof(InfrastructureWidget).Assembly.Location)!;
        var shell = Path.Combine(folder, "laborkarte", "deploy", "install.sh");
        var powershell = Path.Combine(folder, "laborkarte", "deploy", "install.ps1");

        Assert.Equal(shell, new CardInstaller(folder, CardSystem.Linux).Script);
        Assert.Equal(powershell, new CardInstaller(folder, CardSystem.Windows).Script);
        Assert.Null(new CardInstaller(folder, CardSystem.Other).Script);
        Assert.False(new CardInstaller(folder, CardSystem.Other).Supported);
        Assert.True(new CardInstaller(folder, CardSystem.Windows).Supported);
        Assert.Null(new CardInstaller(Path.Combine(folder, "nowhere"), CardSystem.Linux).Script);
        Assert.Null(new CardInstaller(string.Empty, CardSystem.Windows).Script);
    }

    [Fact]
    public void Command_SaysWhatIsStarted_WithTheArgumentsThatAreUsed()
    {
        var folder = Path.GetDirectoryName(typeof(InfrastructureWidget).Assembly.Location)!;

        Assert.Equal($"bash {Path.Combine(folder, "laborkarte", "deploy", "install.sh")}", new CardInstaller(folder, CardSystem.Linux).Command);
        Assert.Equal(
            $"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File {Path.Combine(folder, "laborkarte", "deploy", "install.ps1")}",
            new CardInstaller(folder, CardSystem.Windows).Command);
        Assert.Equal(string.Empty, new CardInstaller(string.Empty, CardSystem.Windows).Command);
    }

    [Fact]
    public async Task Question_OnWindows_NamesTheFoldersAndTheTaskOfWindows()
    {
        var setup = NoCard();
        setup.Installer.Places = CardPlaces.Windows;
        setup.Installer.Script = @"C:\plugins\laborkarte\deploy\install.ps1";
        var card = await OfferedAsync(setup);

        card.AskCommand.Execute(null);

        foreach (var text in new[] { @"%LOCALAPPDATA%\laborkarte (bei jeder", @"%APPDATA%\laborkarte\topology.json", "geplante Aufgabe „laborkarte“", "Eintrag „Laborkarte Vollbild“ ins Startmenü", "Port 8790", @"%USERPROFILE%\.claude\projects", "uninstall.ps1", @"C:\plugins\laborkarte\deploy\install.ps1" })
        {
            Assert.Contains(text, card.Question, StringComparison.Ordinal);
        }

        Assert.DoesNotContain("~/", card.Question, StringComparison.Ordinal);
        Assert.DoesNotContain("systemd", card.Question, StringComparison.Ordinal);
        Assert.DoesNotContain("Benutzerdienst", card.Question, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Failure_OnWindows_PointsToTheLogAndTheFoldersOfWindows()
    {
        var setup = NoCard();
        setup.Installer.Places = CardPlaces.Windows;
        var card = await OfferedAsync(setup);
        setup.Installer.Result = new CardInstallResult(6, string.Empty);
        card.AskCommand.Execute(null);

        await card.InstallCommand.ExecuteAsync(null);
        Assert.Contains(@"%LOCALAPPDATA%\laborkarte-log\laborkarte.log", card.ResultText, StringComparison.Ordinal);
        card.CloseCommand.Execute(null);

        setup.Installer.Result = new CardInstallResult(4, string.Empty);
        card.AskCommand.Execute(null);
        await card.InstallCommand.ExecuteAsync(null);
        Assert.Contains(@"%APPDATA%\laborkarte\config.json", card.ResultText, StringComparison.Ordinal);
        Assert.DoesNotContain("journalctl", card.ResultText, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Runner_RunsTheProgram_WithoutInput_AndKeepsItsLastLines()
    {
        var result = await ProcessCapture.RunAsync(TestTool.Start("script"), TimeSpan.FromMinutes(2));

        Assert.Equal(7, result.ExitCode);
        Assert.False(result.Succeeded);
        var lines = result.Output.Split('\n');
        Assert.Equal(CardInstaller.KeptLines, lines.Length);
        Assert.Contains("line 20", lines);
        Assert.Contains("nobody to ask", lines);
        Assert.Equal("on the other channel", result.Errors);
    }

    [Fact]
    public async Task Runner_DoesNotWaitForeverForTheProgram_OrForWhatItLeftRunning()
    {
        var aborted = await ProcessCapture.RunAsync(TestTool.Start("hang"), TimeSpan.FromSeconds(1));
        Assert.Null(aborted.ExitCode);
        Assert.Contains("Abgebrochen", aborted.Errors, StringComparison.Ordinal);
        Assert.Equal("started", aborted.Output);

        var watch = System.Diagnostics.Stopwatch.StartNew();
        var done = await ProcessCapture.RunAsync(TestTool.Start("leave"), TimeSpan.FromMinutes(2));
        Assert.True(done.Succeeded);
        Assert.Equal("left something behind", done.Output);
        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(4), $"took {watch.Elapsed}");
    }

    [Fact]
    public async Task Runner_SaysSoWhenTheProgramCannotBeStarted()
    {
        var result = await ProcessCapture.RunAsync(new System.Diagnostics.ProcessStartInfo(Path.Combine(AppContext.BaseDirectory, "no-such-program")), TimeSpan.FromMinutes(2));

        Assert.Null(result.ExitCode);
        Assert.Contains("konnte nicht gestartet werden", result.Output, StringComparison.Ordinal);
    }

    // The real bash, only where there is one to rely on: a Linux system. Elsewhere the setup is not offered at all.
    [LinuxFact]
    public async Task Bash_RunsTheScript_WithoutInput()
    {
        using var plugin = new FakePluginFolder("""
            if read -r answer; then echo "somebody answered"; else echo "nobody to ask"; fi
            echo "on the other channel" >&2
            exit 7
            """);

        var result = await new CardInstaller(plugin.Path, CardSystem.Linux).RunAsync();

        Assert.Equal(7, result.ExitCode);
        Assert.Equal("nobody to ask", result.Output);
        Assert.Equal("on the other channel", result.Errors);
    }

    // The real PowerShell, only where there is one to rely on: a Windows system.
    [WindowsFact]
    public async Task PowerShell_RunsTheScript_WithoutInput_AndKeepsTheNonAsciiLetters()
    {
        using var plugin = new FakePluginFolder("""
            [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
            if ($null -eq [Console]::In.ReadLine()) { [Console]::Out.WriteLine('nobody to ask, läuft') } else { [Console]::Out.WriteLine('somebody answered') }
            [Console]::Error.WriteLine('on the other channel')
            exit 7
            """, "install.ps1");

        var result = await new CardInstaller(plugin.Path, CardSystem.Windows).RunAsync();

        Assert.Equal(7, result.ExitCode);
        Assert.Equal("nobody to ask, läuft", result.Output);
        Assert.Equal("on the other channel", result.Errors);
    }

    [Fact]
    public async Task OtherSystems_GetNoOffer_ButAHintWhereTheLaborkarteCanRun()
    {
        var setup = new Setup();
        setup.Installer.Supported = false;
        setup.Api.Fail(ApiFailure.Unreachable);

        await setup.CardSetup.ProbeAsync();

        Assert.False(setup.CardSetup.IsOffered);
        Assert.True(setup.CardSetup.IsHinted);
        Assert.True(setup.CardSetup.IsShown);
        Assert.Contains("Linux- oder Windows-Rechner", setup.CardSetup.Hint, StringComparison.Ordinal);
        setup.CardSetup.AskCommand.Execute(null);
        await setup.CardSetup.InstallCommand.ExecuteAsync(null);
        Assert.False(setup.CardSetup.IsAsking);
        Assert.Equal(0, setup.Installer.Runs);
    }

    [Theory]
    [InlineData(ApiFailure.Unreachable, "http://127.0.0.1:8790/", true)]
    [InlineData(ApiFailure.TimedOut, "https://lab.example/", true)]
    [InlineData(ApiFailure.Unauthorized, "http://127.0.0.1:8790/", false)]
    [InlineData(ApiFailure.ServerError, "https://lab.example/", false)]
    public async Task Hint_IsGivenOnlyWhileNothingAnswers(ApiFailure failure, string url, bool hinted)
    {
        var setup = new Setup();
        setup.Installer.Supported = false;
        setup.Api.Fail(failure);
        setup.Source.Update(settings => settings.BaseUrl = url);

        await setup.CardSetup.ProbeAsync();

        Assert.Equal(hinted, setup.CardSetup.IsHinted);
        Assert.False(setup.CardSetup.IsOffered);
    }

    [Fact]
    public async Task Hint_IsNotGivenWhereTheSetupWorks_OrWhereACardRuns()
    {
        var setup = NoCard();
        await setup.CardSetup.ProbeAsync();
        Assert.True(setup.CardSetup.IsOffered);
        Assert.False(setup.CardSetup.IsHinted);

        var running = new Setup();
        running.Installer.Supported = false;
        running.Api.Answer(Samples.Summary);
        await running.CardSetup.ProbeAsync();
        Assert.False(running.CardSetup.IsShown);
    }

    [Fact]
    public Task Page_ShowsTheHint_WhereTheSetupCannotRun() => Headless.Run(async () =>
    {
        var setup = new Setup();
        setup.Installer.Supported = false;
        setup.Api.Fail(ApiFailure.Unreachable);
        var widget = await setup.StartAsync();
        var window = Headless.Show(widget.View, 900);
        await Headless.Until(() => widget.CardSetup.IsHinted, "the hint");

        Assert.True(window.Classed<TextBlock>("setupHint").IsEffectivelyVisible);
        Assert.DoesNotContain(window.All<Button>(), button => button.Name == "SetupButton" && button.IsEffectivelyVisible);
        await widget.StopAsync(CancellationToken.None);
    });

    private static Button Button(Window window, string name) => window.All<Button>().Single(button => button.Name == name);

    private sealed class FakePluginFolder : IDisposable
    {
        public FakePluginFolder(string script, string name = "install.sh")
        {
            Path = Directory.CreateTempSubdirectory("system-landscape-test-").FullName;
            var deploy = Directory.CreateDirectory(System.IO.Path.Combine(Path, "laborkarte", "deploy")).FullName;
            File.WriteAllText(System.IO.Path.Combine(deploy, name), script.ReplaceLineEndings("\n") + "\n", new System.Text.UTF8Encoding(encoderShouldEmitUTF8Identifier: name.EndsWith(".ps1", StringComparison.Ordinal)));
        }

        public string Path { get; }

        public void Dispose() => Directory.Delete(Path, recursive: true);
    }
}
