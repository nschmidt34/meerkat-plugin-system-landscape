using System.Diagnostics;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>Where the stand-in program lies: next to the tests, built with them, the same on every system.</summary>
internal static class TestTool
{
    private const string Name = "Meerkat.Plugins.SystemLandscape.TestTool";

    public static string Path { get; } = System.IO.Path.Combine(AppContext.BaseDirectory, Name + (OperatingSystem.IsWindows() ? ".exe" : string.Empty));

    /// <summary>How to start the stand-in program with one command, without a shell.</summary>
    public static ProcessStartInfo Start(string command) => new(Path) { ArgumentList = { command } };
}

/// <summary>A test that needs a Windows system, such as one that runs the real PowerShell. It is skipped, and said to be, anywhere else.</summary>
internal sealed class WindowsFactAttribute : FactAttribute
{
    public WindowsFactAttribute()
    {
        if (!OperatingSystem.IsWindows())
        {
            Skip = "Needs Windows.";
        }
    }
}

/// <summary>A test that needs a Linux system, such as one that runs bash. It is skipped, and said to be, anywhere else.</summary>
internal sealed class LinuxFactAttribute : FactAttribute
{
    public LinuxFactAttribute()
    {
        if (!OperatingSystem.IsLinux())
        {
            Skip = "Needs Linux.";
        }
    }
}
