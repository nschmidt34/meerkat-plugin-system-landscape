using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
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

/// <summary>Sets up the Laborkarte that comes with the plugin. Only ever called after the user confirmed it.</summary>
public interface ICardInstaller
{
    /// <summary>Whether this operating system can set up the Laborkarte at all. The service needs Linux and systemd.</summary>
    bool Supported { get; }

    /// <summary>The setup script, or null where it cannot be used: not on Linux, or it did not come with this build.</summary>
    string? Script { get; }

    /// <summary>The port the service will listen on after the setup.</summary>
    int Port { get; }

    Task<CardInstallResult> RunAsync();
}

/// <summary>
/// Runs <c>bash laborkarte/deploy/install.sh</c> from the folder of the plugin, and no other program. Through
/// bash, because what Meerkat unpacks from the zip of a release is not marked as executable. Nothing is handed to
/// the script, and nobody can answer it: its input is closed.
/// </summary>
public sealed class BashCardInstaller : ICardInstaller
{
    internal const int KeptLines = ProcessCapture.KeptLines;

    private const int DefaultPort = 8790;
    private const int MaxConfigBytes = 64 * 1024;

    private readonly TimeSpan _limit;
    private readonly string _configFile;

    public BashCardInstaller(string pluginFolder, bool isLinux, TimeSpan? limit = null, string? configFile = null)
    {
        _configFile = configFile ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config", "laborkarte", "config.json");
        var script = Path.Combine(pluginFolder, "laborkarte", "deploy", "install.sh");
        Supported = isLinux;
        Script = isLinux && Path.IsPathRooted(script) && File.Exists(script) ? script : null;
        _limit = limit ?? TimeSpan.FromMinutes(2);
    }

    public bool Supported { get; }

    public string? Script { get; }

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
    public static BashCardInstaller OfThisPlugin() =>
        new(Path.GetDirectoryName(typeof(BashCardInstaller).Assembly.Location) ?? string.Empty, OperatingSystem.IsLinux());

    public Task<CardInstallResult> RunAsync() =>
        Script is null
            ? Task.FromResult(new CardInstallResult(null, "Das Einrichtungsskript fehlt."))
            : ProcessCapture.RunAsync(new ProcessStartInfo("bash") { ArgumentList = { Script } }, _limit);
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
