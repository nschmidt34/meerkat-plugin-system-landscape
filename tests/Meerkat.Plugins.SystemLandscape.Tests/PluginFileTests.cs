using System.Reflection;
using System.Xml.Linq;

namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>What Meerkat looks at before it shows the plugin: the file about it and the contracts it asks for.</summary>
public class PluginFileTests
{
    private static readonly XNamespace Registry = "https://dominique-boerner.github.io/meerkat/registry/1";

    private static readonly Assembly Plugin = typeof(InfrastructureWidget).Assembly;

    [Fact]
    public void FileAboutThePlugin_LiesNextToTheAssemblyAndNamesIt()
    {
        var name = Plugin.GetName().Name!;

        var root = XDocument.Load(Path.Combine(AppContext.BaseDirectory, name + ".xml")).Root!;

        Assert.Equal(Registry + "Plugin", root.Name);
        Assert.Equal(name, root.Element(Registry + "Id")?.Value);
        var description = root.Element(Registry + "Description")!.Value;
        Assert.InRange(description.Length, 1, 240);
        Assert.Equal(Contracts().Major.ToString(System.Globalization.CultureInfo.InvariantCulture), root.Element(Registry + "Contracts")?.Value);
    }

    [Fact]
    public void TheLaborkarte_LiesNextToTheAssembly_WithoutCaches()
    {
        var card = Path.Combine(AppContext.BaseDirectory, "laborkarte");

        foreach (var file in new[] { "laborkarte.py", "LICENSE", "README.md", "deploy/install.sh", "deploy/uninstall.sh", "deploy/common.sh", "deploy/install.ps1", "deploy/uninstall.ps1", "deploy/common.ps1", "deploy/laborkarte-kiosk.ps1", "deploy/portcheck.py", "lk/paths.py", "lk/winstats.py", "deploy/laborkarte.service", "deploy/laborkarte-kiosk", "lk/main.py", "lk/server.py", "lk/bridge.py", "web/bridge.js", "web/c3kino.js", "lk/shell.py", "lk/vt.py", "web/workspace.js", "web/wstrace.js", "web/wsweb.js", "web/consent.js", "web/workspace.css", "lk/conf.py", "lk/guest.py", "lk/room.py", "lk/proxy.py", "lk/confweb.py", "lk/relay.py", "web/conf.js", "web/confboard.js", "web/confhud.js", "web/c3konf.js", "web/guest.html", "web/guest.js", "web/index.html", "config/topology.json" })
        {
            Assert.True(File.Exists(Path.Combine(card, file)), file);
        }

        Assert.Empty(Directory.EnumerateFiles(card, "*.pyc", SearchOption.AllDirectories));
    }

    [Fact]
    public void TheMarkThatAsksForTheScreen_IsTheSameInThePageAndInThePlugin()
    {
        // Windows: the page writes it at the end of its title, the plugin reads it there.
        var page = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "laborkarte", "web", "city3d.js"));

        Assert.Contains($"const FILL_MARK = '{Web.Win32WebWindows.FillMark}';", page, StringComparison.Ordinal);
    }

    [Fact]
    public void Contracts_AreTheOldestThatOfferTheFullScreenPage()
    {
        // Meerkat refuses a plugin built against a later minor version than its own; IOverlayWidget.PrefersFullScreen came with 2.7.
        var contracts = Contracts();

        Assert.Equal((2, 7), (contracts.Major, contracts.Minor));
    }

    private static Version Contracts() =>
        Plugin.GetReferencedAssemblies().Single(reference => reference.Name == "Meerkat.Abstractions").Version!;
}
