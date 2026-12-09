using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Meerkat.Plugins.SystemLandscape.Install;

/// <summary>How the setup script ended and the last lines it wrote. No exit code: it did not run to its end.</summary>
/// <param name="ExitCode">What the script returned; its numbers are told in <c>laborkarte/README.md</c>.</param>
/// <param name="Output">The last lines of its normal output.</param>
/// <param name="Errors">The last lines of its error output, where it says what went wrong.</param>
public sealed record CardInstallResult(int? ExitCode, string Output, string Errors = "")
{
    public bool Succeeded => ExitCode == 0;
}

/// <summary>The systems the Laborkarte can be set up on.</summary>
public enum CardSystem
{
    /// <summary>A system the setup does not exist for: the plugin is a client alone there.</summary>
    Other,
    Linux,
    Windows,
}

/// <summary>
/// Where the setup puts things and how it is undone, as it says so before it runs. The texts are in the words of the
/// scripts <c>install.sh</c> and <c>install.ps1</c> of the Laborkarte: keep them true to the scripts.
/// </summary>
/// <param name="Program">Where the program is copied to, replaced as a whole at every setup.</param>
/// <param name="Kiosk">What is put in place for the full-screen view.</param>
/// <param name="Setup">The folder of the user's own files, where the first topology is put if there is none.</param>
/// <param name="Service">What is set up so that the Laborkarte runs, and when.</param>
/// <param name="Transcripts">The Claude Code logs the Laborkarte reads.</param>
/// <param name="Remove">How the Laborkarte is removed again.</param>
/// <param name="Logs">Where to look when the service does not answer.</param>
/// <param name="Prerequisites">What the setup needs, in the words of the message when it is missing.</param>
public sealed record CardPlaces(string Program, string Kiosk, string Setup, string Service, string Transcripts, string Remove, string Logs, string Prerequisites)
{
    /// <summary>A file in the folder of the user's own files, written the way this system writes paths.</summary>
    public string InSetup(string file) => Setup + (Setup.Contains('\\', StringComparison.Ordinal) ? '\\' : '/') + file;

    public static CardPlaces Linux { get; } = new(
        "~/.local/opt/laborkarte",
        "der Befehl laborkarte-kiosk nach ~/.local/bin",
        "~/.config/laborkarte",
        "Der Benutzerdienst „laborkarte“ wird eingerichtet und gestartet; er läuft künftig, solange du angemeldet bist.",
        "~/.claude/projects",
        "bash ~/.local/opt/laborkarte/deploy/uninstall.sh",
        "journalctl --user -u laborkarte",
        "Linux, Python ab 3.9, systemctl --user oder ein vollständiges Paket");

    public static CardPlaces Windows { get; } = new(
        "%LOCALAPPDATA%\\laborkarte",
        "dazu kommt der Eintrag „Laborkarte Vollbild“ ins Startmenü",
        "%APPDATA%\\laborkarte",
        "Eine geplante Aufgabe „laborkarte“ wird für deinen Benutzer eingerichtet (ohne Administratorrechte) und gestartet; sie läuft künftig nach jeder Anmeldung.",
        "%USERPROFILE%\\.claude\\projects",
        "powershell.exe -NoProfile -ExecutionPolicy Bypass -File %LOCALAPPDATA%\\laborkarte\\deploy\\uninstall.ps1",
        "die Datei %LOCALAPPDATA%\\laborkarte-log\\laborkarte.log",
        "Windows, Python ab 3.9, die Aufgabenplanung oder ein vollständiges Paket");
}

/// <summary>Sets up the Laborkarte that comes with the plugin. Only ever called after the user confirmed it.</summary>
public interface ICardInstaller
{
    /// <summary>Whether this operating system can set up the Laborkarte at all: Linux (systemd) and Windows (Task Scheduler).</summary>
    bool Supported { get; }

    /// <summary>The setup script, or null where it cannot be used: on another system, or it did not come with this build.</summary>
    string? Script { get; }

    /// <summary>The program and its arguments as they are started, for the question before the setup runs.</summary>
    string Command { get; }

    /// <summary>What the setup does on this system, in words.</summary>
    CardPlaces Places { get; }

    /// <summary>The port the service will listen on after the setup.</summary>
    int Port { get; }

    Task<CardInstallResult> RunAsync();
}

/// <summary>
/// Runs the setup script from the folder of the plugin, and no other program: <c>bash laborkarte/deploy/install.sh</c>
/// on Linux, <c>powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File laborkarte\deploy\install.ps1</c> on
/// Windows. Through bash or PowerShell, because what Meerkat unpacks from the zip of a release is not marked as
/// executable, and a script of the zip would not run under the policy of PowerShell without the one argument. Nothing
/// else is handed to the script, and nobody can answer it: its input is closed.
/// </summary>
public sealed class CardInstaller : ICardInstaller
{
    internal const int KeptLines = ProcessCapture.KeptLines;

    private const int DefaultPort = 8790;
    private const int MaxConfigBytes = 64 * 1024;

    private readonly TimeSpan _limit;
    private readonly string _configFile;
    private readonly CardSystem _system;

    public CardInstaller(string pluginFolder, CardSystem system, TimeSpan? limit = null, string? configFile = null)
    {
        _system = system;
        _configFile = configFile ?? DefaultConfigFile(system);
        var name = system == CardSystem.Windows ? "install.ps1" : "install.sh";
        var script = Path.Combine(pluginFolder, "laborkarte", "deploy", name);
        Supported = system != CardSystem.Other;
        Script = Supported && Path.IsPathRooted(script) && File.Exists(script) ? script : null;
        _limit = limit ?? TimeSpan.FromMinutes(2);
    }

    public bool Supported { get; }

    public string? Script { get; }

    public CardPlaces Places => _system == CardSystem.Windows ? CardPlaces.Windows : CardPlaces.Linux;

    /// <summary>The program as the user is told it, by its name; it is started by its full name where that is known.</summary>
    public string Command => Script is null ? string.Empty : _system == CardSystem.Windows
        ? $"powershell.exe {string.Join(' ', WindowsArguments(Script))}"
        : $"bash {Script}";

    /// <summary>"port" of the user's own configuration of the Laborkarte, which the script goes by, or 8790.</summary>
    public int Port
    {
        get
        {
            try
            {
                var file = new FileInfo(_configFile);
                if (!file.Exists || file.Length > MaxConfigBytes)
                {
                    return DefaultPort;
                }

                using var document = JsonDocument.Parse(File.ReadAllText(file.FullName));
                if (document.RootElement.ValueKind == JsonValueKind.Object && document.RootElement.TryGetProperty("port", out var value)
                    && int.TryParse(value.ToString(), NumberStyles.None, CultureInfo.InvariantCulture, out var port) && port is > 0 and < 65536)
                {
                    return port;
                }
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
            {
                // The script reads the same file and says what is wrong with it.
            }

            return DefaultPort;
        }
    }

    /// <summary>The script next to the assembly of the plugin, wherever Meerkat loaded it from.</summary>
    public static CardInstaller OfThisPlugin() =>
        new(Path.GetDirectoryName(typeof(CardInstaller).Assembly.Location) ?? string.Empty, ThisSystem());

    public static CardSystem ThisSystem() =>
        OperatingSystem.IsLinux() ? CardSystem.Linux : OperatingSystem.IsWindows() ? CardSystem.Windows : CardSystem.Other;

    public Task<CardInstallResult> RunAsync() =>
        Script is null
            ? Task.FromResult(new CardInstallResult(null, "Das Einrichtungsskript fehlt."))
            : ProcessCapture.RunAsync(Start(Script), _limit);

    private ProcessStartInfo Start(string script)
    {
        if (_system != CardSystem.Windows)
        {
            return new ProcessStartInfo("bash") { ArgumentList = { script } };
        }

        // By its full name, so that nothing earlier in the search path of the program is started in its place.
        var shell = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe");
        var start = new ProcessStartInfo(File.Exists(shell) ? shell : "powershell.exe");
        foreach (var argument in WindowsArguments(script))
        {
            start.ArgumentList.Add(argument);
        }

        return start;
    }

    private static string[] WindowsArguments(string script) =>
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script];

    private static string DefaultConfigFile(CardSystem system) => system == CardSystem.Windows
        ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "laborkarte", "config.json")
        : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config", "laborkarte", "config.json");
}

/// <summary>
/// Runs one program to its end without a shell, without anything to read, and keeps the last lines it wrote. The
/// same on every system: it starts what it is given, so that the tests can give it a stand-in program.
/// </summary>
internal static class ProcessCapture
{
    internal const int KeptLines = 12;
    private const int KeptLineLength = 300;

    public static async Task<CardInstallResult> RunAsync(ProcessStartInfo start, TimeSpan limit)
    {
        var written = new LastLines();
        var complaints = new LastLines();
        start.RedirectStandardInput = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        start.UseShellExecute = false;
        start.StandardOutputEncoding = Encoding.UTF8;       // what the scripts write, on both systems
        start.StandardErrorEncoding = Encoding.UTF8;
        start.CreateNoWindow = true;
        using var process = new Process { StartInfo = start, EnableRaisingEvents = true };
        var exited = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        process.Exited += (_, _) => exited.TrySetResult();
        process.OutputDataReceived += (_, e) => written.Add(e.Data);
        process.ErrorDataReceived += (_, e) => complaints.Add(e.Data);
        try
        {
            process.Start();
        }
        catch (Win32Exception)
        {
            return new CardInstallResult(null, $"{start.FileName} konnte nicht gestartet werden.");
        }

        process.StandardInput.Close();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        try
        {
            await exited.Task.WaitAsync(limit).ConfigureAwait(false);
        }
        catch (TimeoutException)
        {
            process.Kill(entireProcessTree: true);
            complaints.Add("Abgebrochen: Das Skript war nicht rechtzeitig fertig.");
            return new CardInstallResult(null, written.ToString(), complaints.ToString());
        }

        // What the script wrote last may still be on its way; something it left running may hold the pipe open for good.
        await Task.WhenAny(process.WaitForExitAsync(), Task.Delay(TimeSpan.FromSeconds(1))).ConfigureAwait(false);
        return new CardInstallResult(process.ExitCode, written.ToString(), complaints.ToString());
    }

    /// <summary>The last few lines of one channel; they arrive on threads of the process.</summary>
    private sealed class LastLines
    {
        private readonly Queue<string> _lines = new();

        public void Add(string? line)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                return;
            }

            lock (_lines)
            {
                _lines.Enqueue(line.Length > KeptLineLength ? line[..KeptLineLength] : line);
                while (_lines.Count > KeptLines)
                {
                    _lines.Dequeue();
                }
            }
        }

        public override string ToString()
        {
            lock (_lines)
            {
                return string.Join('\n', _lines);
            }
        }
    }
}
