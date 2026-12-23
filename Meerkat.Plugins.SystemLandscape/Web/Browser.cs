using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace Meerkat.Plugins.SystemLandscape.Web;

/// <summary>A browser that was started for the page of the tab.</summary>
public interface IBrowserProcess
{
    bool HasExited { get; }

    /// <summary>Whether a process is the browser that was started, or one of its own.</summary>
    bool Owns(int processId);

    /// <summary>Ends the browser and everything it started. Does not wait for it; safe to call again.</summary>
    void Stop();
}

/// <summary>The browser of this computer that can show the page in the tab.</summary>
public interface IBrowser
{
    /// <summary>Whether there is a browser to start.</summary>
    bool IsInstalled { get; }

    /// <summary>Starts it on the page. Throws <see cref="BrowserException"/> with words for the user if that cannot be done.</summary>
    IBrowserProcess Start(Uri address, string? accessKey);
}

/// <summary>Why no browser could be started. The text is for the user and never contains the access key.</summary>
public sealed class BrowserException(string message) : Exception(message);

/// <summary>
/// Chrome or Chromium on Linux, Edge or Chrome on Windows, in app mode and with a profile of its own, so that
/// it has nothing to do with the browser the user surfs with.
/// </summary>
internal sealed class SystemBrowser : IBrowser
{
    internal const string WindowClass = "MeerkatSystemLandscape";

    private static readonly string[] LinuxNames =
        ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge-stable", "microsoft-edge", "brave-browser"];

    private readonly Lazy<string?> _program = new(FindProgram);

    public bool IsInstalled => _program.Value is not null;

    public IBrowserProcess Start(Uri address, string? accessKey)
    {
        var program = _program.Value ?? throw new BrowserException("Auf diesem Computer wurde kein passender Browser gefunden.");
        string? startFile = null;
        // Tells the page that it runs in the tab: its links are then handed to the user's browser (web/bridge.js).
        address = new UriBuilder(address) { Fragment = "meerkat" }.Uri;
        try
        {
            var profile = ProfileFolder();
            CreatePrivateFolder(profile);
            var target = address.AbsoluteUri;
            if (!string.IsNullOrEmpty(accessKey))
            {
                startFile = StartPage.Write(StartFolder(profile), address, accessKey);
                target = new Uri(startFile).AbsoluteUri;
            }

            if (OperatingSystem.IsWindows())
            {
                ForgetKeyCookie(profile, !string.IsNullOrEmpty(accessKey));
                return WindowsBrowserProcess.Start(program, Arguments(target, profile, linux: false), startFile);
            }

            EndLeftover(profile);
            ForgetKeyCookie(profile, !string.IsNullOrEmpty(accessKey));
            SeedPreferences(profile);
            return LinuxBrowserProcess.Start(program, Arguments(target, profile, linux: true), startFile);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or Win32Exception or InvalidOperationException)
        {
            StartPage.Delete(startFile);
            throw new BrowserException("Der Browser für die Karte ließ sich nicht starten. Vielleicht verbietet es eine Richtlinie dieses Computers.");
        }
    }

    /// <summary>What the browser is started with. The access key is never among it.</summary>
    internal static IReadOnlyList<string> Arguments(string target, string profile, bool linux)
    {
        List<string> arguments =
        [
            "--app=" + target,
            "--user-data-dir=" + profile,
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-sync",
            "--disable-extensions",
            "--disable-background-mode",
            "--hide-crash-restore-bubble",
            "--disable-features=Translate,msImplicitSignin",      // Edge would sign the new profile in with the Windows account
            "--window-size=1280,800",
        ];
        if (linux)
        {
            arguments.Add("--ozone-platform=x11");
            arguments.Add("--class=" + WindowClass);
            arguments.Add("--password-store=basic");
        }

        return arguments;
    }

    /// <summary>
    /// The service answers an access key with a cookie, which the profile keeps. A marker notes that a key was given;
    /// the first start without one deletes the cookies of the profile, so that a removed key is gone from there too.
    /// </summary>
    internal static void ForgetKeyCookie(string profile, bool hasKey)
    {
        var marker = Path.Combine(profile, "laborkarte-key-given");
        if (hasKey)
        {
            File.WriteAllText(marker, string.Empty);
            return;
        }

        if (!File.Exists(marker))
        {
            return;
        }

        string[] folders = [Path.Combine(profile, "Default", "Network"), Path.Combine(profile, "Default")];
        foreach (var file in folders.SelectMany(folder => new[] { Path.Combine(folder, "Cookies"), Path.Combine(folder, "Cookies-journal") }))
        {
            if (File.Exists(file))
            {
                File.Delete(file);
            }
        }

        File.Delete(marker);
    }

    internal static string ProfileFolder()
    {
        var data = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.DoNotVerify);
        return Path.Combine(data, "Meerkat", "system-landscape-browser");
    }

    // On Linux the folder of the session lies in memory and is gone with it; on Windows the profile is the user's alone.
    private static string StartFolder(string profile)
    {
        var runtime = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR");
        var folder = OperatingSystem.IsLinux() && !string.IsNullOrEmpty(runtime) ? Path.Combine(runtime, "meerkat-system-landscape") : profile;
        CreatePrivateFolder(folder);
        return folder;
    }

    private static void CreatePrivateFolder(string folder)
    {
        if (OperatingSystem.IsWindows())
        {
            Directory.CreateDirectory(folder);
        }
        else
        {
            Directory.CreateDirectory(folder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }
    }

    private static string? FindProgram()
    {
        if (OperatingSystem.IsWindows())
        {
            return WindowsCandidates().FirstOrDefault(File.Exists);
        }

        if (!OperatingSystem.IsLinux())
        {
            return null;
        }

        var folders = (Environment.GetEnvironmentVariable("PATH") ?? string.Empty).Split(':', StringSplitOptions.RemoveEmptyEntries);
        foreach (var name in LinuxNames)
        {
            foreach (var folder in folders)
            {
                var path = Path.Combine(folder, name);

                // A browser from the Snap store may not use a profile outside of its own folders.
                if (File.Exists(path) && !IsSnap(path))
                {
                    return path;
                }
            }
        }

        return null;
    }

    private static IEnumerable<string> WindowsCandidates()
    {
        string[] roots =
        [
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        ];
        foreach (var program in new[] { @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe" })
        {
            foreach (var root in roots.Where(root => root.Length > 0))
            {
                yield return Path.Combine(root, program);
            }
        }
    }

    private static bool IsSnap(string path)
    {
        try
        {
            var target = File.ResolveLinkTarget(path, returnFinalTarget: true)?.FullName ?? path;
            if (target.StartsWith("/snap/", StringComparison.Ordinal) || target == "/usr/bin/snap")
            {
                return true;
            }

            // Ubuntu's chromium-browser is a small script that starts the snap.
            var info = new FileInfo(target);
            return info.Length < 16 * 1024 && File.ReadAllText(target).Contains("/snap/bin/", StringComparison.Ordinal);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    // Without a title bar of its own, the page fills the whole window. Written once; the browser keeps it.
    private static void SeedPreferences(string profile)
    {
        var folder = Path.Combine(profile, "Default");
        var file = Path.Combine(folder, "Preferences");
        if (!File.Exists(file))
        {
            CreatePrivateFolder(folder);
            File.WriteAllText(file, """{"browser":{"custom_chrome_frame":false},"translate":{"enabled":false}}""");
        }
    }

    // A browser that still runs on the profile would take over the page and leave nothing to hold. The lock names
    // its process; only a process that was started with this very profile is ended.
    private static void EndLeftover(string profile)
    {
        try
        {
            var owner = new FileInfo(Path.Combine(profile, "SingletonLock")).LinkTarget;
            var dash = owner?.LastIndexOf('-') ?? -1;
            if (dash < 0 || !int.TryParse(owner![(dash + 1)..], NumberStyles.None, CultureInfo.InvariantCulture, out var id))
            {
                return;
            }

            var command = File.ReadAllText($"/proc/{id.ToString(CultureInfo.InvariantCulture)}/cmdline");
            if (!command.Contains("--user-data-dir=" + profile, StringComparison.Ordinal))
            {
                return;
            }

            using var process = Process.GetProcessById(id);
            process.Kill();
            process.WaitForExit(3000);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or ArgumentException or InvalidOperationException or Win32Exception)
        {
            // No such process any more, or not one of ours.
        }
    }
}

/// <summary>
/// The page that takes the access key to the Laborkarte: a file only the user can read, which sends the browser
/// on to the address with the key; the service answers with a cookie. So the key is in no command line.
/// </summary>
internal static class StartPage
{
    public static string Write(string folder, Uri address, string accessKey)
    {
        var target = new UriBuilder(address) { Query = "key=" + Uri.EscapeDataString(accessKey) }.Uri.AbsoluteUri;
        // One from a run that was killed before it could tidy up.
        foreach (var leftover in Directory.EnumerateFiles(folder, "start-*.html"))
        {
            Delete(leftover);
        }

        var path = Path.Combine(folder, "start-" + Path.GetRandomFileName() + ".html");
        var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
        if (!OperatingSystem.IsWindows())
        {
            options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        }

        using var writer = new StreamWriter(new FileStream(path, options));
        writer.Write("<!doctype html><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\"><script>location.replace(");
        writer.Write(JsonSerializer.Serialize(target));
        writer.Write(")</script>");
        return path;
    }

    public static void Delete(string? path)
    {
        if (path is null)
        {
            return;
        }

        try
        {
            File.Delete(path);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            // Still being read; it is tried again when the browser ends.
        }
    }
}

/// <summary>
/// The browser under a small shell that ends it as soon as its input closes: that happens when the plugin closes
/// it and also when Meerkat is gone, however it went.
/// </summary>
internal sealed class LinuxBrowserProcess : IBrowserProcess
{
    private const string Script = """
        "$@" </dev/null >/dev/null 2>&1 &
        browser=$!
        exec 3<&0
        (
            read _ <&3
            kill "$browser" 2>/dev/null
            for second in 1 2 3 4 5; do
                kill -0 "$browser" 2>/dev/null || exit 0
                sleep 1
            done
            kill -9 "$browser" 2>/dev/null
        ) &
        watcher=$!
        wait "$browser"
        kill "$watcher" 2>/dev/null
        exit 0
        """;

    private readonly Process _shell;
    private readonly int _id;
    private string? _startFile;
    private int _stopped;

    private LinuxBrowserProcess(Process shell, string? startFile)
    {
        _shell = shell;
        _id = shell.Id;
        _startFile = startFile;
        if (startFile is not null)
        {
            _ = Task.Delay(TimeSpan.FromSeconds(30)).ContinueWith(_ => StartPage.Delete(startFile), TaskScheduler.Default);
        }
    }

    public bool HasExited
    {
        get
        {
            if (!_shell.HasExited)
            {
                return false;
            }

            StartPage.Delete(Interlocked.Exchange(ref _startFile, null));
            return true;
        }
    }

    public static LinuxBrowserProcess Start(string program, IReadOnlyList<string> arguments, string? startFile)
    {
        var start = new ProcessStartInfo("/bin/sh") { UseShellExecute = false, RedirectStandardInput = true };
        start.ArgumentList.Add("-c");
        start.ArgumentList.Add(Script);
        start.ArgumentList.Add("meerkat-system-landscape");
        start.ArgumentList.Add(program);
        foreach (var argument in arguments)
        {
            start.ArgumentList.Add(argument);
        }

        return new LinuxBrowserProcess(Process.Start(start) ?? throw new InvalidOperationException("No process."), startFile);
    }

    public bool Owns(int processId)
    {
        for (var depth = 0; depth < 16 && processId > 1; depth++)
        {
            if (processId == _id)
            {
                return true;
            }

            if (ParentOf(processId) is not { } parent)
            {
                return false;
            }

            processId = parent;
        }

        return false;
    }

    public void Stop()
    {
        if (Interlocked.Exchange(ref _stopped, 1) != 0)
        {
            return;
        }

        StartPage.Delete(Interlocked.Exchange(ref _startFile, null));
        try
        {
            _shell.StandardInput.Close();
        }
        catch (Exception exception) when (exception is IOException or InvalidOperationException)
        {
            // It has ended by itself.
        }
    }

    // "pid (name) state ppid …"; the name may hold spaces and brackets of its own.
    private static int? ParentOf(int processId)
    {
        try
        {
            var stat = File.ReadAllText($"/proc/{processId.ToString(CultureInfo.InvariantCulture)}/stat");
            return stat[(stat.LastIndexOf(')') + 1)..].Split(' ', StringSplitOptions.RemoveEmptyEntries) is [_, var parent, ..]
                && int.TryParse(parent, CultureInfo.InvariantCulture, out var id)
                    ? id
                    : null;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }
}

/// <summary>
/// The browser in a job object that Windows empties as soon as its last handle is closed: that happens when the
/// plugin ends it and also when Meerkat is gone, however it went. Needs no rights beyond the user's.
/// </summary>
internal sealed class WindowsBrowserProcess : IBrowserProcess
{
    private const int ExtendedLimitInformation = 9;
    private const uint KillOnJobClose = 0x2000;
    private const uint QueryLimitedInformation = 0x1000;

    private readonly Lock _gate = new();
    private readonly Process _main;
    private nint _job;
    private string? _startFile;

    private WindowsBrowserProcess(Process main, nint job, string? startFile)
    {
        _main = main;
        _job = job;
        _startFile = startFile;
        if (startFile is not null)
        {
            _ = Task.Delay(TimeSpan.FromSeconds(30)).ContinueWith(_ => StartPage.Delete(startFile), TaskScheduler.Default);
        }
    }

    public bool HasExited
    {
        get
        {
            if (!_main.HasExited || HasOthers())
            {
                return false;
            }

            Stop();
            return true;
        }
    }

    // Edge sometimes hands over to a second process of itself; that one is in the job too.
    private bool HasOthers()
    {
        lock (_gate)
        {
            return _job != 0
                && QueryInformationJobObject(_job, BasicAccountingInformation, out var counts, (uint)Marshal.SizeOf<Accounting>(), 0)
                && counts.ActiveProcesses > 0;
        }
    }

    public static WindowsBrowserProcess Start(string program, IReadOnlyList<string> arguments, string? startFile)
    {
        var job = CreateJobObjectW(0, null);
        if (job == 0)
        {
            throw new Win32Exception();
        }

        var limits = new ExtendedLimits { Basic = { LimitFlags = KillOnJobClose } };
        if (!SetInformationJobObject(job, ExtendedLimitInformation, ref limits, (uint)Marshal.SizeOf<ExtendedLimits>()))
        {
            var error = new Win32Exception();
            CloseHandle(job);
            throw error;
        }

        Process? main = null;
        try
        {
            var start = new ProcessStartInfo(program) { UseShellExecute = false };
            foreach (var argument in arguments)
            {
                start.ArgumentList.Add(argument);
            }

            main = Process.Start(start) ?? throw new InvalidOperationException("No process.");
            if (!AssignProcessToJobObject(job, main.Handle))
            {
                throw new Win32Exception();
            }

            return new WindowsBrowserProcess(main, job, startFile);
        }
        catch
        {
            try
            {
                main?.Kill(entireProcessTree: true);
            }
            catch (Exception exception) when (exception is InvalidOperationException or Win32Exception)
            {
                // It has ended by itself.
            }

            CloseHandle(job);
            throw;
        }
    }

    public bool Owns(int processId)
    {
        lock (_gate)
        {
            if (_job == 0)
            {
                return false;
            }

            var process = OpenProcess(QueryLimitedInformation, false, (uint)processId);
            if (process == 0)
            {
                return false;
            }

            var owns = IsProcessInJob(process, _job, out var inside) && inside;
            CloseHandle(process);
            return owns;
        }
    }

    public void Stop()
    {
        lock (_gate)
        {
            if (_job != 0)
            {
                CloseHandle(_job);
                _job = 0;
            }
        }

        StartPage.Delete(Interlocked.Exchange(ref _startFile, null));
    }

    private const int BasicAccountingInformation = 1;

    [StructLayout(LayoutKind.Sequential)]
    private struct Accounting
    {
        public long TotalUserTime;
        public long TotalKernelTime;
        public long ThisPeriodTotalUserTime;
        public long ThisPeriodTotalKernelTime;
        public uint TotalPageFaultCount;
        public uint TotalProcesses;
        public uint ActiveProcesses;
        public uint TotalTerminatedProcesses;
    }

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryInformationJobObject(nint job, int infoClass, out Accounting info, uint length, nint returned);

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public nuint MinimumWorkingSetSize;
        public nuint MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public nuint Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimits
    {
        public BasicLimits Basic;
        public ulong ReadOperations;
        public ulong WriteOperations;
        public ulong OtherOperations;
        public ulong ReadTransfers;
        public ulong WriteTransfers;
        public ulong OtherTransfers;
        public nuint ProcessMemoryLimit;
        public nuint JobMemoryLimit;
        public nuint PeakProcessMemoryUsed;
        public nuint PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern nint CreateJobObjectW(nint attributes, string? name);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetInformationJobObject(nint job, int infoClass, ref ExtendedLimits info, uint length);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AssignProcessToJobObject(nint job, nint process);

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsProcessInJob(nint process, nint job, [MarshalAs(UnmanagedType.Bool)] out bool result);

    [DllImport("kernel32.dll")]
    private static extern nint OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, uint processId);

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(nint handle);
}
