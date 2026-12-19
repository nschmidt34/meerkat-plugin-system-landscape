using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Meerkat.Plugins.SystemLandscape.Cinema;

/// <summary>The processes of Moonlight that come from Meerkat: the ones its plugin started for a stream.</summary>
internal interface IMoonlightProcesses
{
    bool AnyRuns();

    /// <summary>Closes their windows as their close button would; for where no window can be seen. False if none took it.</summary>
    bool Close();

    /// <summary>Tells one of them to end, or ends it.</summary>
    void End(int processId, bool force);
}

internal sealed class MoonlightProcesses(IProcessTree processes) : IMoonlightProcesses
{
    private const string Name = "moonlight";
    private const int TerminateSignal = 15;

    public bool AnyRuns()
    {
        var ours = Ours();
        ours.ForEach(process => process.Dispose());
        return ours.Count > 0;
    }

    public bool Close()
    {
        var closed = false;
        foreach (var process in Ours())
        {
            using (process)
            {
                try
                {
                    closed |= process.CloseMainWindow();
                }
                catch (InvalidOperationException)
                {
                    // It has ended meanwhile.
                }
            }
        }

        return closed;
    }

    public void End(int processId, bool force)
    {
        if (!force && !OperatingSystem.IsWindows())
        {
            _ = kill(processId, TerminateSignal);
            return;
        }

        try
        {
            using var process = Process.GetProcessById(processId);
            process.Kill();
        }
        catch (Exception exception) when (exception is ArgumentException or InvalidOperationException or Win32Exception)
        {
            // It has ended meanwhile, or is not ours to end.
        }
    }

    private List<Process> Ours()
    {
        // Linux tells process names apart by case, and Moonlight comes with both spellings.
        var found = new List<Process>();
        foreach (var process in OperatingSystem.IsWindows()
            ? Process.GetProcessesByName(Name)
            : [.. Process.GetProcessesByName(Name), .. Process.GetProcessesByName("Moonlight")])
        {
            if (IsFromMeerkat(process.Id))
            {
                found.Add(process);
            }
            else
            {
                process.Dispose();
            }
        }

        return found;
    }

    private bool IsFromMeerkat(int processId)
    {
        for (var depth = 0; depth < 32 && processId > 1; depth++)
        {
            if (processes.ParentOf(processId) is not { } parent)
            {
                break;
            }

            if (parent == Environment.ProcessId)
            {
                return true;
            }

            processId = parent;
        }

        return false;
    }

#pragma warning disable IDE1006 // The name of the C library.
    [DllImport("libc", SetLastError = true)]
    private static extern int kill(int processId, int signal);
#pragma warning restore IDE1006
}
