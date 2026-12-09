using System.Diagnostics;

// A stand-in for the setup script, for the tests of the process runner. It is the same on every system,
// instead of bash, seq, read and sleep, which are not on every system.
switch (args.FirstOrDefault())
{
    case "script":
        // Many lines, a look at its input, the other channel, and an exit code that is not 0.
        for (var line = 1; line <= 20; line++)
        {
            Console.Out.Write($"line {line}\n");
        }

        Console.Out.Write(Console.In.ReadLine() is null ? "nobody to ask\n" : "somebody answered\n");
        Console.Out.Flush();
        Console.Error.Write("on the other channel\n");
        Console.Error.Flush();
        return 7;
    case "hang":
        Console.Out.Write("started\n");
        Console.Out.Flush();
        Thread.Sleep(TimeSpan.FromSeconds(60));
        break;
    case "sleep":
        Thread.Sleep(TimeSpan.FromSeconds(double.Parse(args[1], System.Globalization.CultureInfo.InvariantCulture)));
        break;
    case "leave":
        // Starts a program that keeps the output open for longer than this one lives. Standard input is
        // redirected so that the other two streams are handed on to it on every system.
        using (var left = Process.Start(new ProcessStartInfo(Environment.ProcessPath!, ["sleep", "5"])
        {
            UseShellExecute = false,
            RedirectStandardInput = true,
        }))
        {
            left!.StandardInput.Close();
        }

        Console.Out.Write("left something behind\n");
        break;
    default:
        Console.Out.Write("nothing to do\n");
        break;
}

return 0;
