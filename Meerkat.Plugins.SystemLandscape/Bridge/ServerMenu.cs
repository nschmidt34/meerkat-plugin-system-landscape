using System.ComponentModel;
using System.Diagnostics;
using System.Text.Json.Serialization;
using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Settings;

namespace Meerkat.Plugins.SystemLandscape.Bridge;

/// <summary>An entry of the user's own in the menu of a machine, as the Server widget keeps it.</summary>
public sealed class ServerMenuEntry
{
    public string? Title { get; set; }

    public string? Program { get; set; }

    public List<string?>? Arguments { get; set; }

    public bool AskFirst { get; set; }

    [JsonIgnore]
    public string DisplayName => string.IsNullOrWhiteSpace(Title) ? Path.GetFileName(Program ?? string.Empty) : Title.Trim();
}

/// <summary>
/// The menu entries of the user's own for the machines. They come from the section of the Server widget in the
/// settings file, where they were written by hand. A Server widget that does not know them drops them when it
/// saves its settings, so the first ones found are copied into this widget's settings and kept there.
/// </summary>
internal sealed class ServerMenu(IWidgetSettingsStore store, InfrastructureSettingsSource source)
{
    private const string Section = "server";

    public IReadOnlyDictionary<string, IReadOnlyList<ServerMenuEntry>> Read()
    {
        if (source.Current.MapMenu is { Count: > 0 } kept)
        {
            return kept.Select(pair => (pair.Key, Entries: Usable(pair.Value)))
                .Where(pair => pair.Entries.Count > 0)
                .ToDictionary(pair => pair.Key, pair => (IReadOnlyList<ServerMenuEntry>)pair.Entries);
        }

        var menus = new Dictionary<string, IReadOnlyList<ServerMenuEntry>>();
        foreach (var machine in store.Load<ServerSection>(Section).Machines ?? [])
        {
            var entries = Usable(machine?.MenuEntries);
            if (!string.IsNullOrEmpty(machine?.MachineId) && entries.Count > 0)
            {
                menus.TryAdd(machine.MachineId, entries);
            }
        }

        if (menus.Count > 0)
        {
            source.Update(settings => settings.MapMenu = menus.ToDictionary(pair => pair.Key, pair => pair.Value.ToList<ServerMenuEntry?>()));
        }

        return menus;
    }

    /// <summary>The ids of the machines the Server widget watches.</summary>
    public IReadOnlySet<string> Watched() =>
        (store.Load<ServerSection>(Section).Machines ?? []).Select(machine => machine?.MachineId).OfType<string>().Where(id => id.Length > 0).ToHashSet();

    // As the Server widget did: an entry that names no program is left out.
    private static List<ServerMenuEntry> Usable(List<ServerMenuEntry?>? entries) =>
        [.. (entries ?? []).Where(entry => !string.IsNullOrWhiteSpace(entry?.Program)).Select(entry => entry!)];

    // As much of the settings of the Server widget as is of interest here.
    internal sealed class ServerSection
    {
        public List<ServerMachine?>? Machines { get; set; }
    }

    internal sealed class ServerMachine
    {
        public string? MachineId { get; set; }

        public List<ServerMenuEntry?>? MenuEntries { get; set; }
    }
}

internal interface IProgramStarter
{
    /// <summary>
    /// Starts a program of the user, without a shell: every argument arrives as it is, except that a leading "~"
    /// stands for the home folder. The task ends with the exit code when the program does, which may take long.
    /// </summary>
    /// <exception cref="Exception">The program could not be started.</exception>
    Task<int> Start(string program, IReadOnlyList<string> arguments);
}

internal sealed class ProgramStarter(string? home = null, string? searchPath = null) : IProgramStarter
{
    private readonly string _home = home ?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    private readonly string _searchPath = searchPath ?? Environment.GetEnvironmentVariable("PATH") ?? string.Empty;

    public Task<int> Start(string program, IReadOnlyList<string> arguments)
    {
        var name = ExpandHome(program.Trim());
        var path = _searchPath;
        if (!OperatingSystem.IsWindows())
        {
            path = Extended(path);

            // Looked up here: Process would also look next to Meerkat and in the current folder.
            name = name.Contains('/', StringComparison.Ordinal)
                ? Path.Combine(_home, name)
                : path.Split(':', StringSplitOptions.RemoveEmptyEntries)
                    .Where(Path.IsPathRooted)
                    .Select(folder => Path.Combine(folder, name))
                    .FirstOrDefault(IsExecutable)
                    ?? throw new FileNotFoundException($"'{name}' wurde nicht gefunden.");
        }

        var start = new ProcessStartInfo(name) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = _home };
        foreach (var argument in arguments)
        {
            start.ArgumentList.Add(ExpandHome(argument));
        }

        start.Environment["PATH"] = path;
        return Follow(Run(start));
    }

    // Windows finds out only while starting that there is no such program; say it as elsewhere.
    private static Process Run(ProcessStartInfo start)
    {
        try
        {
            return Process.Start(start) ?? throw new InvalidOperationException($"'{start.FileName}' ließ sich nicht starten.");
        }
        catch (Win32Exception exception) when (exception.NativeErrorCode is 2 or 3)
        {
            throw new FileNotFoundException($"'{start.FileName}' wurde nicht gefunden.", exception);
        }
    }

    private static async Task<int> Follow(Process process)
    {
        using (process)
        {
            await process.WaitForExitAsync().ConfigureAwait(false);
            return process.ExitCode;
        }
    }

    private static bool IsExecutable(string file) =>
        !OperatingSystem.IsWindows()
        && File.Exists(file)
        && (File.GetUnixFileMode(file) & (UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute)) != 0;

    // Started by the desktop at sign-in, Meerkat may lack the folders that a shell would add.
    private string Extended(string path)
    {
        var folders = path.Split(':', StringSplitOptions.RemoveEmptyEntries).ToList();
        var own = $"{_home.TrimEnd('/')}/.local/bin";
        if (!folders.Contains(own))
        {
            folders.Insert(0, own);
        }

        folders.AddRange(new[] { "/usr/local/bin", "/usr/bin", "/bin", "/snap/bin" }.Where(folder => !folders.Contains(folder)));
        return string.Join(':', folders);
    }

    private string ExpandHome(string text) =>
        text == "~" ? _home
        : text.StartsWith("~/", StringComparison.Ordinal) ? $"{_home.TrimEnd('/')}{text[1..]}"
        : text;
}
