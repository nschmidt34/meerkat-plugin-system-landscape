# System-Landscape-Plugin

A plugin for [Meerkat](https://github.com/dominique-boerner/meerkat) 2.x, from one code base for Linux and Windows,
that shows the machines and cloud services
of your own infrastructure and the Claude Code sessions and agents that work on them: a chip in the status bar, its
alarms as cards, and a map drawn in Meerkat itself. The tab is called "Infrastruktur"; the assembly is
`Meerkat.Plugins.SystemLandscape`, the id of the widget `system-landscape`.

**It comes with the Laborkarte.** The plugin does not look at any machine itself. The looking is done by the
Laborkarte ("Labor" = lab), a small Python service in the folder [`laborkarte/`](laborkarte/README.md) of this
repository and of every release. It runs on your computer, watches what you describe in a file you write, and has a
web page of its own. **The Laborkarte runs on Linux and on Windows.** On both you can set it up with a button of the
plugin or by hand; it can also run on another computer and the plugin is told its address. See
[Set up the Laborkarte](#set-up-the-laborkarte).

**The texts of the widget and of the Laborkarte are German.**

This is an independent project, not affiliated with or endorsed by the Meerkat project or by Anthropic.

## What it does

- **Status bar:** the chip "Infrastruktur" with the machines that answer, of all, and the jobs that run, such as
  `4/8 · 3 aktiv`. It is yellow or red while the service has a warning or an error. If the service cannot be
  reached for a while, the chip says so in yellow, once; a short outage says nothing.
- **Alarms:** warnings and errors of the service are handed to Meerkat as alerts, with their own title and time
  as long as they stay the same.
- **Page:** a map in the panel, drawn with Avalonia and not in a web view, after the simple view ("Einfach") of
  the web page of the Laborkarte and in everyday words.
  - Zones stand side by side. Every machine is a card with its symbol in the colour of the device, its everyday
    name, a word for how it is doing ("Erreichbar", "Arbeitet gerade", "Schläft") and a load gauge. A printer
    that prints shows the progress and the time left, a server with grouped services shows its groups.
  - Virtual test devices are small dashed marks on the card of their machine ("läuft", "aus", "meldet sich
    nicht", "wird geprüft"), listed again in its details. A machine at a second site stands on a wide card in a
    frame of its own below its zone, where that zone has the notebook only below the machines; off, it is "Nicht
    verbunden" and says when it was last heard of.
  - On a machine, or on the part of it a job works on, stands a figure for every session and agent: its name and
    who sent it off, in the colour and with the letter of its session. Claude Code and the machine it runs on are
    one card, which lists the sessions; below it "Was gerade passiert" reaches to the bottom.
  - A click on a figure or a machine opens a narrow column of details beside the map (over its right edge in a
    narrow panel), the technical ones at the end.
  - The page is seen as a whole in a large panel, drawn between 0.7 and 1.15 times its natural size; in a narrow
    panel the zones stand below each other and the page scrolls.
- **3D city:** the button "3D" in the header turns the page into a city, drawn by the plugin itself (no web view, no
  graphics library: software projection in Avalonia). Every machine is a building in its own shape, in its colour (grey
  when it sleeps or does not answer, a lamp above it shows how it is doing), the parts of a machine are small houses
  in front of it with a lamp for running or not, lines are streets (network) and cables (services), helpers are figures
  at the machine they work on. Claude is a crystal that hovers above the machine Claude Code runs on, and it uses the
  streets: every running job drives on its own lane in its own colour (vehicles out to the machine, paler ones back
  with the answer, the lane itself glows and flows in that colour), rings and sparks show where somebody works, and a
  list in the corner names the running jobs in the same colours. The city turns slowly by itself while nobody steers
  (switchable in the settings). Two ways to look:
  *Karte* like a strategy game (left button drags the ground, right button turns and tilts, wheel zooms, `W A S D`
  move, `Q` `E` turn, double click flies to a building, `F` shows everything) and *Flug* like the spectator mode of a
  shooter (hold a mouse button to look around, `W A S D` fly, `Space` up, `Ctrl` down, `Shift` faster, wheel sets the
  speed, `V` switches). A click on a building, a part or a figure chooses it and opens the same column of details as on
  the flat map. "Einstellungen" has sliders for the mouse sensitivity, the speed and the field of view; "Vollbild"
  (`F11`) opens the city in a full screen window, `Esc` leaves it. A mini map in the corner shows where the camera
  is and jumps where you click. Avalonia has no pointer lock, so the mouse is not captured: in flight the mouse
  looks with the mouse alone, no button (the pointer is hidden and set back to the middle where the system allows it, otherwise the view turns by the distance moved; `Esc` gives the mouse back, a click takes it again). The choice of view and the settings are remembered. While the city is shown, the
  browser button opens the 3D city of the web page (`?view=3d`; the bundled Laborkarte has it since 1.1.0).
- **Header and action search:** whether all is well and how many helpers Claude has, a button for the other view
  (2D or 3D), and a button that opens the web page of the Laborkarte.
- **Setup:** on Linux and Windows, where no Laborkarte runs on this computer yet, the page and the settings offer to
  set up the one that came with the plugin. Where the setup cannot work (any other system), they say so instead, and
  that the Laborkarte has to run on a Linux or Windows computer and its address goes into the settings.
- **Settings:** address, optional access key, and how often to ask.

## What it can change, send and store

- **In normal use it changes nothing** on any machine or on the service: it only reads.
- **One button changes your computer: "Laborkarte einrichten".** On every system but Linux and Windows there is no
  such button, and the plugin starts no program at all. On Linux and Windows it is offered only while nothing
  answers at the address of the settings, and only if that address is the one the setup serves (`http`, `127.0.0.1`
  or `localhost`, port 8790 or the `port` of the `config.json` of the Laborkarte, in `~/.config/laborkarte/` on Linux
  and `%APPDATA%\laborkarte\` on Windows). It first says what will happen and runs only after "Jetzt einrichten". It then
  runs one program, the only one the plugin ever starts: on Linux
  `bash <folder of the plugin>/laborkarte/deploy/install.sh`, on Windows
  `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File <folder of the plugin>\laborkarte\deploy\install.ps1`
  (the PowerShell of Windows, by its full name, without a shell and without further arguments). The script, with your
  rights, without administrator rights and without asking anything:
  - **Linux:** copies the Laborkarte to `~/.local/opt/laborkarte` (the folder is **replaced as a whole** on every setup
    or update; do not edit files there) and the command `laborkarte-kiosk` to `~/.local/bin`; puts a first topology into
    `~/.config/laborkarte/` if there is none; sets up, enables and starts the systemd **user service** `laborkarte`. It
    **runs only while you are logged in** (`loginctl enable-linger` would keep it running; the plugin does not do that).
  - **Windows:** copies the Laborkarte to `%LOCALAPPDATA%\laborkarte` (replaced as a whole in the same way); puts a first
    topology into `%APPDATA%\laborkarte\` if there is none; puts the entry "Laborkarte Vollbild" into your Start menu
    (the full-screen view in Edge, Chrome or Firefox); registers and starts the Task Scheduler task `laborkarte` for
    your user, which starts the Laborkarte without a window at every logon with the Python it finds (3.9 or newer, which
    has to be installed already).
  - Files of your own are never overwritten. It changes nothing and says so if another installation lies there or another
    program uses the port.
- **What the service then does** is more than the plugin does: it reads the transcripts of Claude Code in
  `~/.claude/projects` and shows from them session titles, your prompts, Claude's replies, commands and file paths.
  It listens on this computer only and asks for no key there, so **every user and program of this computer can read
  that**. With the first topology it also keeps checking whether `1.1.1.1` and `api.anthropic.com` answer. Read
  [its own README](laborkarte/README.md#privacy-and-security) before you press the button.
- **Removing the plugin does not remove the service**, see [Remove](#remove).
- **The plugin sends** `GET` requests to the one address you set (by default the loopback address of this computer),
  and nothing anywhere else. The only thing sent besides the request is the access key, if you entered one. With an
  `http` address that is not on this computer, the key travels unencrypted.
- **It opens in your browser** only what you click: the address from the settings, or a link that the service
  lists for a machine (`http` or `https` without a user name or password).
- **It stores** the address and the two intervals in the settings file of Meerkat under
  `WidgetSettings.system-landscape`, and the access key in the secret store.
- **It shows on screen** what the service says, among it the titles of your Claude Code sessions, the names of
  agents and, in the details of a job, a shortened technical line of what it is doing. The service blanks
  credentials there on a best-effort basis; the plugin does not check that.

## Requirements

- **Meerkat 2.0.0 or later** (widget contracts 2.x); an earlier Meerkat does not load this plugin.
- **Linux or Windows**, from one code base and one assembly; where the systems differ, the plugin asks the system at
  run time. The widget, the map and the settings are the same on both. The automated tests run on both and are green
  there, see [What is tested and what is not](#what-is-tested-and-what-is-not). Meerkat 2.7.0 on
  Windows has loaded it and shown its tab, and the file that tells Meerkat about the plugin (`Platforms`) names both systems.
- **The Laborkarte** needs Python 3.9 or newer and, on Linux, a systemd user session, on Windows the Task Scheduler,
  and what [its README](laborkarte/README.md#requirements) names. It measures the computer it runs on and checks other
  Linux computers over `ssh` and `bash`. Without a Laborkarte of its own the plugin is a client alone: it reads one at
  the address you set.
- The .NET 10 SDK, to build it yourself.
- For an access key only: a secret store of Meerkat that works (on Linux a keyring that offers the Secret Service).

## Build

The contracts of Meerkat come as a package from nuget.org, so this repository is all it takes:

```sh
git clone https://github.com/nschmidt34/meerkat-plugin-system-landscape.git
cd meerkat-plugin-system-landscape
dotnet test Meerkat.Plugins.SystemLandscape.slnx -c Release
```

To build against a source tree of Meerkat instead, give `-p:MeerkatSource=/full/path/to/meerkat` (on Windows
`-p:MeerkatSource=C:\full\path\to\meerkat`), or put a file
`Local.props` next to this README (kept out of git):

```xml
<Project>
  <PropertyGroup>
    <MeerkatSource>/full/path/to/meerkat</MeerkatSource>   <!-- on Windows C:\full\path\to\meerkat -->
  </PropertyGroup>
</Project>
```

With a source whose contracts are newer than 2.0 the plugin only loads in a Meerkat at least as new, and the test
`Contracts_AreTheFirstOfTheirMajorVersion` fails to say so. Releases are built with the package.

## Install

**From a release:** unpack `Meerkat.Plugins.SystemLandscape.zip` into a folder named
`Meerkat.Plugins.SystemLandscape` in the plugins folder of Meerkat (on Linux
`~/.local/share/Meerkat/plugins`, below `$XDG_DATA_HOME` where that is set; on Windows
`%LocalAppData%\Meerkat\plugins`), then restart Meerkat. The folder holds
the assembly and the folder `laborkarte/`.

**From source:** quit Meerkat (its tray menu), run in the folder of this repository, and start Meerkat again:

```sh
dotnet build Meerkat.Plugins.SystemLandscape/Meerkat.Plugins.SystemLandscape.csproj -c Release -t:InstallPlugin
```

This replaces the folder `Meerkat.Plugins.SystemLandscape` in the plugins folder (on Windows the one below
`%LocalAppData%`), or below `-p:PluginsDirectory=…`.

**No approval step.** Meerkat loads plugins from that folder **without asking**. A plugin runs inside Meerkat
with all your rights, and Meerkat's secret store does not separate plugins from each other. Read the code, or
trust whoever you got it from.

## Set up the Laborkarte

**On a system that is neither Linux nor Windows** there is no button and no script to run. Run the Laborkarte on a Linux
or Windows computer (with the steps below), and in the settings of the plugin set the address of that computer, such as
`http://<computer>:8790/`, and its access key. The page and the settings say this where nothing answers. The Laborkarte
listens on its own computer only unless its configuration says otherwise; how to open it to the network, and what the
access key is for, is in [its README](laborkarte/README.md).

**With the button (Linux and Windows):** open the tab "Infrastruktur" or its settings. While no Laborkarte answers, press
"Laborkarte einrichten", read what will happen and confirm. The plugin shows how it ended and, if it failed, what
the script said went wrong. A newer version of the plugin does not update an installed Laborkarte by itself: run the
command below again.

**By hand**, from a clone of this repository or from the folder of the installed plugin:

```sh
bash laborkarte/deploy/install.sh
```

On Windows, in PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File laborkarte\deploy\install.ps1
```

**Then describe your own machines:** edit the topology in `~/.config/laborkarte/` (Windows: `%APPDATA%\laborkarte\`). The format, an example and the
privacy notes are in [laborkarte/README.md](laborkarte/README.md). Just to look at it with invented machines, run
`python3 laborkarte/laborkarte.py --demo` and set the address of the plugin to `http://127.0.0.1:8799/`.

## Remove

Remove the plugin in Meerkat, or quit Meerkat and delete its folder. **A Laborkarte set up from the plugin stays and
keeps running** until you remove it too:

```sh
bash ~/.local/opt/laborkarte/deploy/uninstall.sh
```

On Windows:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File %LOCALAPPDATA%\laborkarte\deploy\uninstall.ps1
```

Your setup in `~/.config/laborkarte/` (Windows: `%APPDATA%\laborkarte\`) is kept.

## Settings

| Setting | Default | What it does |
|---|---|---|
| Address | `http://127.0.0.1:8790/` | Where the Laborkarte listens. http or https, no user name or password in it, no parameters. |
| Access key | none | Only needed if the Laborkarte is reached over the network; from the same computer it lets everything in. Kept in the secret store, never in the settings file. |
| Interval, panel closed | 15 s (5 to 600) | How often the status bar is brought up to date. |
| Interval, panel open | 3 s (1 to 30) | How often the page is brought up to date. |
| 3D (in `settings.json` only) | flat map | `View3D`, `Sensitivity3D` (0.1 to 4), `Speed3D` (0.1 to 5), `FieldOfView3D` (35 to 110), `InvertY3D`, `Labels3D`, `AutoRotate3D`. The page writes them itself when you change the view or move a slider. |

"Verbindung prüfen" reads the summary once with the stored settings and says what came back.

## How it asks

- Only `GET`: `/api/summary` for the chip, the alarms, the machines and the jobs, and `/api/topology` for the
  layout of the map; the layout is read once, again after five minutes, and when the summary names a machine it
  does not contain. Without a layout the map is drawn from the summary alone, without zones and lines. While the
  panel is open also `/api/state` and `/api/ticker`; if they do not answer, the page does without what they hold.
  Of these two only the texts in everyday words and a few numbers and states are read, never a command, a path or
  an output.
- Nothing is asked while Meerkat is hidden. A request has five seconds; answers over 4 MiB are not read;
  redirects are not followed, and no proxy is used.
- The access key travels in the cookie `lk_key`, which the service accepts as well as `?key=`; it is never put
  into an address. Because of this the button that opens the map in the browser opens the plain address: from
  another computer the browser asks for the key itself.
- After three failed requests in a row the status bar shows one warning ("Laborkarte nicht erreichbar",
  "… Zugriffsschlüssel abgelehnt" or "… antwortet unerwartet"). The page keeps the last machines and says when
  they are from.

## What it expects of the Laborkarte

The Laborkarte of this repository fits. Any other service has to answer `/api/summary` and `/api/topology`, and for
the parts of the machines, the printer and "Was gerade passiert" also `/api/state` and `/api/ticker`. Fields it does
not know are ignored, fields that are missing get defaults:

- Everyday names come from the `friendly`, `plain` and `pl` fields of the topology; without them the labels are
  shown.
- The figures need `mark`, `parent`, `parent_name` and `comps` of a job.
- Test devices come from `detail.vdev` (`name`, `state`, `seen`) of a node in `/api/state`, so they appear only
  after the panel was opened.
- A second site needs a zone with `under`, and for its look a node of the kind `remote` with `wide` and
  `detail.seen`, and an edge with `drop`.

Some ids in your topology have a meaning for the plugin. It does not read the settings `home`, `always_on` and
`backup` of a topology; it goes by these ids:

| In the topology | What the plugin does with it |
|---|---|
| Node `nb` | The computer Claude Code runs on. Jobs start there and go to their `targets` over the edges of the type `link`; a job without a target works there. The node of the kind `claude` is drawn as part of it. Without a node `nb` a job is a straight line from the `claude` node. |
| Node `vm` | "Läuft rund um die Uhr" instead of "Bereit". |
| Node `anthropic` | Not named as a place in "Was gerade passiert". |
| Component group (`sg`) other than `Dienste` and `Bauteile` | The card lists the components of the node by group. |
| Group `Sicherungen` | Says when the last run was; a component whose id ends in `.borg` counts first. |

## Pictures

With `INFRASTRUCTURE_SHOTS=/some/folder` set, `dotnet test` also draws the page and the settings with invented
machines into that folder. With `INFRASTRUCTURE_SAMPLES` naming a folder with `summary.json`, `topology.json`,
`state.json` and `ticker.json` as a Laborkarte answers them, it draws those too and checks their layout. Such
answers hold the names and titles of your own setup: keep them out of the repository.

## What is tested and what is not

**Automated tests** run without a display and reach no machine. The Laborkarte, the settings, the secret store,
the clock and the setup script are stand-ins; two tests of the HTTP client talk to a socket of their own on the
loopback address. The tests of the process that runs the setup start a small program of their own
(`tests/Meerkat.Plugins.SystemLandscape.TestTool`), which is the same on Linux and Windows and is built with them;
one more test runs a small script through the real `bash` and is skipped, and said to be, where there is no Linux; one
runs a small script through the real PowerShell and is skipped where there is no Windows.
The Laborkarte has tests of its own in `laborkarte/tests`; they were run on Linux and on Windows 11 (Python 3.12), where the
few that need `bash` or Windows itself are skipped on the other system.

**On Windows** (Windows 11) the automated tests of the plugin were run with the .NET 10 SDK, against the package of
the contracts, and passed. Against a source tree of Meerkat with newer contracts only the test
`Contracts_AreTheFirstOfTheirMajorVersion` fails, as it should (see [Build](#build)). Only the tests were run
there: Meerkat 2.7.0 on Windows loaded the plugin, as it was before this change, listed it as active and showed its tab and its
chip in the bar ("not reachable", as no Laborkarte answered there); nothing was set up, no Laborkarte was read from, and
no access key was stored.

**The Laborkarte on Windows** (Windows 11, Python 3.12, one computer): `install.ps1` set up the Task Scheduler task,
the service answered on the loopback address and measured the computer (CPU, memory, uptime, network, disk, a
`process` check, ping, an HTTPS check), and the client of the plugin read all four answers from it. The runner of
the plugin ran `install.ps1` through the real PowerShell with the arguments given above and ended with code 0. The Start menu entry
"Laborkarte Vollbild" opened Edge in app mode on the page of the service (window titled "Laborkarte"), and the removal took
the entry and the browser profile away. The component `nb.laborkarte` showed "up". The exit
codes 2, 3, 4 and 7 of `install.ps1` and `uninstall.ps1` (also from the installed copy) were tried. Not tried on Windows: the full-screen view with Chrome or Firefox, the button inside Meerkat, the start of the task at a real logon, checking a
Linux computer over `ssh` from Windows, the `docker` check, and a second user or a computer without Python.

**Loaded by Meerkat:** the zip of version 1.0.0, built with the steps of the release workflow and unpacked by
Meerkat's own installer, was loaded by Meerkat built from the tags `v2.0.0` and `v2.4.1` on a virtual X server (Xvfb
with openbox, not a real desktop) with an empty home folder. On `v2.4.1` the button set up the bundled Laborkarte
after the confirmation, the map appeared, and after `uninstall.sh` the offer came back. That container had no
systemd: `systemctl` was a small stand-in, so this does not show how the scripts behave with a real one.

**Real use:** version 1.0.1 has been installed and loaded in Meerkat on the author's Linux desktop (KDE Plasma,
Wayland). The setup button has not been used there, as a Laborkarte of the author's own already runs.

**Not tried:** a light theme, a small panel by eye (tests only), an access key with a real keyring, other Linux
desktops, and of Windows what is not named above: the secret store and opening the page in the browser.

**Known limit:** with many zones, a second site and many helpers the map needs more height, and is drawn down to
0.7 times its natural size.

## No warranty

This is a private project, provided as is, without warranty of any kind and without any promise of support.
You use it at your own risk; see [LICENSE](LICENSE).

## License

MIT, see [LICENSE](LICENSE); the Laborkarte carries the same licence in `laborkarte/LICENSE`. What is taken from
elsewhere is listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
