# System-Landscape-Plugin

![The 3D view: the stations of a lab in orbit above Europe](docs/flythrough.jpg)

A plugin for [Meerkat](https://github.com/dominique-boerner/meerkat) 2.x, from one code base for Linux and Windows,
that shows the machines and cloud services
of your own infrastructure and the Claude Code sessions and agents that work on them: a chip in the status bar, its
alarms as cards, and in its tab the live map of the Laborkarte: flat, or in 3D as space stations in orbit. The tab is called "Infrastruktur"; the assembly is
`Meerkat.Plugins.SystemLandscape`, the id of the widget `system-landscape`.

**It comes with the Laborkarte.** The plugin does not look at any machine itself. The looking is done by the
Laborkarte ("Labor" = lab), a small Python service in the folder [`laborkarte/`](laborkarte/README.md) of this
repository and of every release. It runs on your computer, watches what you describe in a file you write, and has a
web page of its own. **The Laborkarte runs on Linux and on Windows.** On both you can set it up with a button of the
plugin or by hand; it can also run on another computer and the plugin is told its address. See
[Set up the Laborkarte](#set-up-the-laborkarte).

**The texts of the widget and of the Laborkarte are German.**

This is an independent project, not affiliated with or endorsed by the Meerkat project or by Anthropic.

![The flat map (demo mode, invented data)](laborkarte/docs/example.png)

![The 3D view as space stations (demo mode, invented data)](laborkarte/docs/example-3d.jpg)

**Contents:** [What it does](#what-it-does) · [All functions](#all-functions) · [Buttons on the map](#buttons-on-the-map) ·
[What it can change, send and store](#what-it-can-change-send-and-store) · [Requirements](#requirements) ·
[Install](#install) · [Set up the Laborkarte](#set-up-the-laborkarte) · [Settings](#settings) ·
[What is tested and what is not](#what-is-tested-and-what-is-not) · [Laborkarte in detail](laborkarte/README.md)

## What it does

- **Status bar:** the chip "Infrastruktur" with the machines that answer, of all, and the jobs that run, such as
  `4/8 · 3 aktiv`. It is yellow or red while the service has a warning or an error. If the service cannot be
  reached for a while, the chip says so in yellow, once; a short outage says nothing.
- **Alarms:** warnings and errors of the service are handed to Meerkat as alerts, with their own title and time
  as long as they stay the same.
- **Page:** the web page of the Laborkarte itself, inside the tab: the flat map, the 3D view (space stations in
  orbit), free flight with mouse and `W A S D`, everything the page does. The plugin has no map of its own. It starts the Chrome or Chromium (Linux)
  or the Edge or Chrome (Windows) that is on the computer, with a profile of its own, and holds its window in the tab
  (on Linux over X11 or XWayland, on Windows as a child window).
  - The browser is started when the tab is looked at for the first time. While the tab or the panel is closed it is
    told that it cannot be seen and draws nothing; after ten minutes it is ended. It ends with the plugin and with
    Meerkat, also when Meerkat is killed.
  - "Eigenes Fenster" gives the page a window of its own on the desktop and closes the panel, which would lie over
    it; "Zurück in den Reiter" takes it back.
  - The full screen button of the map fills the whole screen straight from the tab; leaving the full screen (the same
    button or Esc) puts the page back into the tab. On Windows the browser cannot fill the screen with a window that
    sits inside another program's; the page there asks the plugin through its window title, and the plugin lays the
    window over the screen itself. This needs the Laborkarte that comes with this version.
  - Without a usable browser the tab says so and offers to open the page in your usual one.
- **Header and action search:** whether all is well and how many helpers Claude has, "Eigenes Fenster", a button that
  opens the page in your usual browser, one that loads the page anew, and the settings.
- **Setup:** on Linux and Windows, where no Laborkarte runs on this computer yet, the page and the settings offer to
  set up the one that came with the plugin. Where the setup cannot work (any other system), they say so instead, and
  that the Laborkarte has to run on a Linux or Windows computer and its address goes into the settings.
- **Settings:** address, optional access key, how often to ask, and whether the map may run actions.

## All functions

The first table is the plugin in Meerkat, everything after it the Laborkarte, which also works without Meerkat in any
current browser. In the column "Where", L is Linux and W is Windows; "L, W" means the code is there for both, and
[What is tested and what is not](#what-is-tested-and-what-is-not) says what has really been tried.

### The plugin in Meerkat

| Function | What it gives you | Where, and what it needs |
|---|---|---|
| Status bar chip | machines that answer and jobs that run, yellow or red on warnings and errors | L, W |
| Alerts | warnings and errors of the service as Meerkat alerts | L, W |
| Tab "Infrastruktur" | the whole page of the Laborkarte inside Meerkat | L: Chrome or Chromium (no snap) and X11 or XWayland. W: Edge or Chrome |
| Own window, full screen | the map on a window of its own or over the whole screen, and back | L, W |
| Header and action search | how things are, open in your browser, reload, settings | L, W |
| Setup | sets up the Laborkarte that comes with the plugin | L: systemd user session. W: Task Scheduler. Python 3.9 or newer |
| Settings | address, access key (kept in the secret store), intervals, whether the map may act | L, W |
| Buttons on the map | wake, shut down, restart into, shell, menu entries, streams (off unless you switch it on) | L, W; the matching Meerkat plugins |
| Cinema screen | a Moonlight stream on a screen in the map, watched from any angle | L (X11/XWayland), W; Moonlight plugin |

### The map: flat (2D)

| Function | What it gives you | Where, and what it needs |
|---|---|---|
| Areas and cards | your machines, devices and cloud services with state, load and their services, containers, timers and backups | L, W; other machines over `ssh` and have to be Linux |
| Own computer | measured directly | L; W with fewer values (no GPU, temperature, load, processes, logins) |
| Checks | `ssh`, `ping`, `https` (with certificate expiry), `dns`, printer status file, disk, virtual test devices | L, W; `ping`, `ssh`, `docker` where used |
| Claude Code | sessions and helpers as figures on the machine they work on, who sent them and what they do | Claude Code on the computer of the service |
| Activity list | what is happening, filtered by running, problems or all | L, W |
| Transfers | a backup or another copy shows while its process runs | named in the topology; found on Linux machines |
| Two languages of detail | "Einfach" (everyday words) and "Technik" (metrics, containers, commands); the texts are German | L, W |
| Panels and component pages | details of a machine; for a component its own page with a few live values | live values for Linux machines |
| Alarms, screen mode | list of warnings; `G` for a wall screen; kiosk scripts for a full-screen start | L, W; Chrome, Chromium, Edge or Firefox |
| Demo mode | invented machines and agents, asks nothing and reads no transcripts | `--demo` |

### The map: 3D

| Function | What it gives you | Where, and what it needs |
|---|---|---|
| Space stations | your lab in orbit above Earth and Moon; time of day, graphics quality, amount of animation | a browser with WebGL |
| Fly-through | a calm endless flight over every machine and service, for a second screen or a visitor | L, W |
| Look around | the camera circles above the router, the internet node, Claude Code or an outpost | L, W |
| Movable windows | small map and activity list: drag, resize, close, pick a corner | L, W |
| Kept settings | view, camera, windows and gamepad layout are kept by the service, also for the full screen | L, W; on the computer of the service |
| Moving around | strategy view, free flight, mouse, keyboard, gamepad with calibration, small map, overview | L, W |
| Jump to a part | `X`: type a few letters, the camera flies there | L, W |
| Agents under way | helpers ride on lanes to the component they work on | L, W |
| Following a job | the camera follows a command or a request to Claude to the machines it touches | 3D workspace |
| Shaped by your topology | platform for large machines, logos of services as 3D signs, motorway junction for an exchange node, coaxial cable | L, W |
| Prepared before shown | a short loading bar, then a smooth first flight | L, W |
| VR | WebXR button | in the code, **never tried with a headset** |

### Shells, workspace and web pages in the scene

| Function | What it gives you | Where, and what it needs |
|---|---|---|
| Shell | a real terminal on a screen in the scene or in a window over the flat map; local or over `ssh` | L, W 10 1809 or newer; asks once before the first one; can be switched off |
| 3D workspace | a circle of screens: Claude Code, command lines, browser windows | L, W; the Claude row needs `claude` installed (on W not tried) |
| Sessions from your terminals | Claude Code started in a `screen` named `claude-...` appears in the workspace, watched and typed into from both | L; needs `screen` |
| Web pages | a web link opens as a screen in the scene, operated with mouse and keyboard | Chrome or Edge (no snap) on the computer of the service; the map opened there |
| Dialogs and pickers | questions of a page, lists, date, time and colour pickers, tooltips are drawn into the picture | as above |
| Staying signed in | what you sign into on these screens stays signed in (can be switched off) | as above |

### Conference: show your lab to others

| Function | What it gives you | Where, and what it needs |
|---|---|---|
| Invite and admit | guests join by link, wait, and are let in one by one; up to 16 | L, W; guests from outside need a server of your own with TLS |
| Seats and screen | a meeting area with a whiteboard of four pages, your windows, a shared web browser and a text chat (no audio) | the shared browser is off on W unless you force it |
| Watch only | guests see the map, your terminals and windows but cannot type into them; you can hide a window or pause | L, W |
| Guided tour | one offers to lead, the others decide whether to follow | L, W |
| Appointments | create them, get an `.ics` file or an Outlook "new event" link; the card opens by itself two minutes before, counts down and seats everybody | L, W |
| Your calendar | read only: subscription link, `.ics` file or Thunderbird's local calendar; week view with busy times and follow-up proposals | L, W (W may need `tzdata`); not tried with a real Outlook or Thunderbird calendar |

### Running it

| Function | What it gives you | Where, and what it needs |
|---|---|---|
| Install, update, remove | one script each, without administrator rights, your own files are kept | L, W |
| Check of your setup | `--check` says what is wrong in your configuration or topology | L, W |
| Network access | off by default; `--lan` with an access key (plain HTTP) | L, W |
| HTTP interface | summary, state, topology and ticker as JSON, live stream of events | L, W |
| Bridge to Meerkat | the buttons of the map; documented in [docs/BRIDGE.md](laborkarte/docs/BRIDGE.md) | L, W |

## Buttons on the map

Switched on with "Die Karte darf Aktionen ausführen" in the settings (**off** unless you do it), the page of the map
can act on your machines. It does so through the bridge of the Laborkarte: the plugin asks the service what its page
wants and does it with what Meerkat and its plugins offer for that machine at that moment. Nothing is done a second
way; a plugin that is not installed offers no button. The Laborkarte in `laborkarte/` has this bridge from version 1.10.0
on, see [its description](laborkarte/docs/BRIDGE.md); an installed one gets it by running the setup again. It works only
with a Laborkarte on this computer.

The machines are the ones of Meerkat's list; the Laborkarte matches them to its own by name or address.

| On the map | What happens | Needs |
|---|---|---|
| Wake, shut down, restart into … | the action of the plugin for that machine; what it asks about, the page asks about first | such as the Wake-on-LAN and EFI boot manager plugins |
| Shell | in the flat map a terminal window over the map, where the Laborkarte offers one for that machine; else Meerkat opens your terminal program with `ssh` to the machine | |
| Server-Reiter öffnen | Meerkat shows the page of the Server widget (flat map) | a machine the Server widget watches |
| A link of the map, in the tab | it opens in your own browser, not in the browser of the tab (flat map; http and https without user name or password) | |
| Menu entries | the program of the entry, started without a shell, with your rights | entries of your own, written into the settings file: `WidgetSettings.server.Machines[].MenuEntries` once, from where the plugin copies them into `WidgetSettings.system-landscape.MapMenu` and keeps them, as the Server widget may drop them when it saves |
| Stream on the cinema screen | a stream in a window, which is laid over the screen in the map | the Moonlight plugin with the action `stream-window` |

**The cinema screen** is the window of Moonlight itself, moved over the page where the page shows its screen, with
video, mouse and keyboard (keys reach the stream while the pointer is over the picture and Meerkat has the keyboard).
It works on Linux (X11 or XWayland) and on Windows. On Windows the window of Moonlight loses its title bar while it is
in Meerkat and gets it back when it leaves; watched from the side, it sits in a window of Meerkat's left of all screens,
because Windows keeps nothing of a window that is cut off. Should Meerkat be ended by force on Windows, the window of the
stream is destroyed with it. With
another tab chosen, the panel closed (both only while the page is in the tab) or the page silent for six seconds the
picture is hidden and the stream goes on, with its sound. With "Eigenes Fenster" the screen goes along into that
window, and into the full screen from the tab; closing that window while a stream is on it takes the picture along, and the computer
keeps running what was started. Switching the setting or the widget off and quitting Meerkat give the window back;
only "Stream beenden" on the map ends a stream, as Disconnect of Moonlight does. A stream that the page started and that
ends again within 40 seconds is started once more.

In an ordinary browser, outside Meerkat, nothing lays the window of Moonlight over the page: the page draws the picture
of the stream itself, and on KDE the service once brings the browser window of the map in front of the window of
Moonlight if that lies over it.

## What it can change, send and store

- **In normal use it changes nothing** on any machine or on the service: it only reads. That ends where you switch on
  "Die Karte darf Aktionen ausführen", see [Buttons on the map](#buttons-on-the-map).
- **With that switch on**, whatever the page of the map asks for is done: machines are woken, shut down or restarted,
  losing unsaved work on them, terminals and your own programs are started, streams begin and end. The protection is
  that of the Laborkarte: its page has to show a token, and the plugin a key from
  `~/.config/laborkarte/bridge.key`, which only your user can read. The plugin talks to a service on this computer
  only (loopback address), sends it the names and addresses of your machines, what can be done with them and the
  titles of your menu entries, and runs only what is offered at that moment; an action that asks first runs only
  after the page fetched and showed the question. Whether the user clicked is the page's word: **a program on this
  computer that can act as your user can do all of this anyway, and one that takes over the port while the service is
  down would be handed the key** and could ask for the same things. Leave the switch off if you do not use the
  buttons.
- **It starts a browser**, as described above, with a profile folder of its own below your local application data
  (`Meerkat/system-landscape-browser`). Your own browser profile is not touched. With an access key the browser is
  first given a file that only your user can read and that passes the key on to the service; it is deleted shortly
  after. The key is never an argument of a program. The service answers the key with a cookie, which stays in that
  profile; after "Schlüssel entfernen" the cookies of the profile are deleted the next time the tab starts its browser.
- **A shell in the 3D view and the 3D workspace are there on Linux and Windows.** The Laborkarte can put real terminals (and Claude
  Code) into its 3D view. They run with all your rights, start only after you confirmed the question of the map, and are
  switched off in the `config.json` of the Laborkarte, not in Meerkat; see
  [its description](laborkarte/README.md#shell-in-the-scene-and-3d-workspace).
- **A conference mode can open your map to guests.** Nothing listens for guests while no session runs. You start one,
  **or the card starts one by itself two minutes before an appointment** that you created in it or that your calendar
  holds; guests still have to be let in by you. While one
  runs, the Laborkarte accepts connections from your network on a second port (8795); everybody you let in reads all of
  the map and your open terminals and browser windows, but cannot type into them. See
  [Conference mode](laborkarte/README.md#conference-mode).
- **Web pages inside the 3D view.** If you open a web link from the 3D view, the Laborkarte service starts a second,
  headless Chrome or Edge of this computer with a profile of its own, loads that page in it and shows its picture in
  the scene. This works only when the map is opened on the computer the service runs on. What you sign into there stays
  signed in, in that profile, unless `canvas_keep_logins` is `false`.
- **Your calendar, only if you enter it** in the conference window: the Laborkarte fetches the link every three minutes
  or reads the file or Thunderbird's local calendar, and writes nothing to it. The link is kept in a file only your user
  can read.
- **One button changes your computer: "Laborkarte einrichten".** On every system but Linux and Windows there is no
  such button. On Linux and Windows it is offered only while nothing
  answers at the address of the settings, and only if that address is the one the setup serves (`http`, `127.0.0.1`
  or `localhost`, port 8790 or the `port` of the `config.json` of the Laborkarte, in `~/.config/laborkarte/` on Linux
  and `%APPDATA%\laborkarte\` on Windows). It first says what will happen and runs only after "Jetzt einrichten". It then
  runs one program, on Linux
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
  When you open the page of a component, it asks that machine for a few values of it with fixed read-only commands.
  It listens on this computer only and asks for no key there, so **every user and program of this computer can read
  that**. With the first topology it also keeps checking whether `1.1.1.1` and `api.anthropic.com` answer. Read
  [its own README](laborkarte/README.md#privacy-and-security) before you press the button.
- **Removing the plugin does not remove the service**, see [Remove](#remove).
- **The plugin sends** `GET` requests to the one address you set (by default the loopback address of this computer)
  and, with the switch for the buttons of the map on, the `POST` of the bridge to it;
  the browser it starts loads the page from that address. With an `http` address that is not on this computer, the
  access key travels unencrypted.
- **It opens in your browser** only the address from the settings, when you click. Links inside the page are the
  page's own business and open in the browser the plugin started.
- **It stores** the address and the two intervals in the settings file of Meerkat under
  `WidgetSettings.system-landscape`, and the access key in the secret store.
- **It shows on screen** what the page of the service shows, among it the titles of your Claude Code sessions.

## Requirements

- **Meerkat 2.12.0 or later** (widget contracts 2.7, for the full screen page); an earlier Meerkat does not load this plugin.
- **Linux or Windows**, from one code base and one assembly; where the systems differ, the plugin asks the system at
  run time. See [What is tested and what is not](#what-is-tested-and-what-is-not).
- **For the map in the tab:** on Linux Google Chrome or Chromium (not the snap) and an X11 or XWayland display; on
  Windows the Edge that comes with Windows, or Chrome. No administrator rights and nothing to install on top. Where a
  policy of an organisation forbids the browser to be started like this, the tab says so and offers the usual browser.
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

With a source whose contracts are newer than 2.7 the plugin only loads in a Meerkat at least as new, and the test
`Contracts_AreTheOldestThatOfferTheFullScreenPage` fails to say so. Releases are built with the package.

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
| "Die Karte darf Aktionen ausführen" | off | Lets the buttons of the map act, see [Buttons on the map](#buttons-on-the-map). Without effect unless the address is on this computer. |

"Verbindung prüfen" reads the summary once with the stored settings and says what came back.

## How it asks

- The plugin itself asks only `GET /api/summary`, for the chip, the alarms and the words in the header. Everything
  else is asked by the page in the browser.
- Nothing is asked while Meerkat is hidden. A request has five seconds; answers over 4 MiB are not read;
  redirects are not followed, and no proxy is used.
- The one exception is the bridge, while the switch for the buttons is on: it keeps one `POST /api/bridge/poll`
  open with the service of this computer, also while Meerkat is hidden, as the map may be open in your browser.
  The service holds it for up to a second, so this is about one request a second.
- The plugin sends the access key in the cookie `lk_key`. The browser gets it once as `?key=` and the service answers
  with the same cookie. The button that opens the page in your usual browser opens the plain address.
- After three failed requests in a row the status bar shows one warning ("Laborkarte nicht erreichbar",
  "… Zugriffsschlüssel abgelehnt" or "… antwortet unerwartet").

## What it expects of the Laborkarte

The Laborkarte of this repository fits. Any other service has to answer `/api/summary` and serve its own page at the
address of the settings. Fields of the summary that are not known are ignored, fields that are missing get defaults.

## What is tested and what is not

**Automated tests** run without a display and reach no machine. The Laborkarte, the settings, the secret store,
the clock and the setup script are stand-ins; two tests of the HTTP client talk to a socket of their own on the
loopback address. The tests of the process that runs the setup start a small program of their own
(`tests/Meerkat.Plugins.SystemLandscape.TestTool`), which is the same on Linux and Windows and is built with them;
one more test runs a small script through the real `bash` and is skipped, and said to be, where there is no Linux; one
runs a small script through the real PowerShell and is skipped where there is no Windows.
The Laborkarte has tests of its own in `laborkarte/tests`; they were run on Linux and on Windows 11 (Python 3.12), where the
few that need `bash` or Windows itself are skipped on the other system.

**2.8.3** mends what showed on Linux under other window managers than KWin: under Mutter, Xfwm and Openbox the
keyboard was lost once the card had gone into the tab or had filled the screen, and under Mutter the full screen opened
behind the panel. The two text buttons of the header are drawn in the text font, on both systems. The changes of the
keyboard are covered by automated tests with a stand-in for the desktop, and were tried in Meerkat 2.12.0 in a virtual
machine with Debian 13 without a graphics card, with keys typed by a program, under KWin, Openbox, Xfwm and Mutter
without GNOME Shell. They were not tried with a real keyboard in a desktop session. 2.8.3 was not tried by hand on
Windows.

**2.8.2** mends two more things that showed in the tab on Windows 11: after changes of the full screen the card could
stay drawn shifted, and keys such as `V` could take effect only after a click. The plugin now puts the window the
browser draws into back where it belongs, and tells the browser that it is the active window when it gives it the
keyboard. Both are covered by automated tests with a stand-in for the browser's window, and were tried on Windows 11 in
Meerkat 2.12.0 with the Edge that comes with it, there without a picture of a Moonlight stream on the card.

**2.8.1** (with Laborkarte 1.70.5) mends two things that showed when 2.8.0 was tried on Windows 11: the full screen
button of the map in the tab filled only the tab there, and "Eigenes Fenster" opened its window under the panel. Both
are covered by automated tests, which stand in for Windows, and were tried on Windows 11 in Meerkat 2.12.0 with the
Edge that comes with it.

**What is new in the Laborkarte with 2.8.0** (space stations only, Earth and Moon, the new internet junction, the new
keys, fly-through, look around, movable windows, kept settings, transfers, sessions from your terminals) was tried on
Linux only: the tests of the Laborkarte were run (kept settings, transfers and sessions from your terminals have tests of
their own), the demo was clicked through in 2D and 3D in a headless Chrome with software rendering, and the plugin was
loaded in Meerkat 2.12.0 on a virtual X server, where its tab showed the demo in 2D and 3D. It has not been tried on
Windows before this release, sessions from your terminals not with a real Claude Code session, and no guest from outside
has seen it.

**What came with 2.7.0** (jump list, component pages, dialogs and pickers, kept sign-ins, guided tour, appointments,
calendar, week view) has not been tried by hand on Windows, the calendar not with a real Outlook or Thunderbird, and the
guided tour and appointments not with real guests from outside. The plugin itself is the one of 2.6.3.

**The buttons on the map** are covered by automated tests with stand-ins for the service, the plugins, the X server
and every program; on the side of the Laborkarte by tests of its own. Apart from the cinema screen (below) they were not tried on Windows, and the bridge of
the Laborkarte in `laborkarte/` has not yet been tried with a real desktop, a real stream or a real machine.

**The cinema screen on Windows** was tried on Windows 11 with the classes of the plugin in a test program, Edge as the
page and a Direct3D test window standing in for the picture of a stream: laid over the page, keyboard by the pointer,
watched from the side (30 new pictures a second at most, the page asks for up to 15; also while the test window of
Meerkat was minimised), own window and back, stop, release. The service read the real Moonlight's start window. Not
tried: a real stream, Meerkat itself, and screen scaling other than the one of that computer.

**The map in the tab on Windows** was tried with version 2.0.0 in Meerkat 2.7.0 on Windows 11 with the Edge that comes
with it, against the Laborkarte: flat map, 3D city, free flight with captured mouse and keys, other tab and closed panel
(the browser used next to no CPU) and back, own window and back, an access key from the credential store (in no command
line), Meerkat killed (no Edge left behind), and the button "Laborkarte einrichten" up to the new map in the tab (the
task runs without administrator rights; Python was already there). The automated tests pass there. Not tried: Windows
10, Chrome instead of Edge, several screens with different scaling, and a computer managed by an organisation.

**The Laborkarte on Windows** (Windows 11, Python 3.12, one computer): `install.ps1` set up the Task Scheduler task,
the service answered on the loopback address and measured the computer (CPU, memory, uptime, network, disk, a
`process` check, ping, an HTTPS check), and the client of the plugin read all four answers from it. The runner of
the plugin ran `install.ps1` through the real PowerShell with the arguments given above and ended with code 0. The Start menu entry
"Laborkarte Vollbild" opened Edge in app mode on the page of the service (window titled "Laborkarte"), and the removal took
the entry and the browser profile away. The component `nb.laborkarte` showed "up". The exit
codes 2, 3, 4 and 7 of `install.ps1` and `uninstall.ps1` (also from the installed copy) were tried. Not tried on Windows: the full-screen view with Chrome or Firefox, the button inside Meerkat, the start of the task at a real logon, checking a
Linux computer over `ssh` from Windows, the `docker` check, and a second user or a computer without Python.

**Full screen from the tab on Windows** was tried on Windows 11 with Edge, on one screen of 1920x1080 scaled to 150 percent,
with the plugin's own classes for the page and its window in a test program whose window stood in for the tab, not in
Meerkat: from the tab and back by the button of the page and by Esc, with the demo of the Laborkarte and with a small
test page, under a panel that stays on top, and for a window of its own also after the browser had refused it. Not
tried: in Meerkat itself, Chrome, several screens.

**The map in the tab on Linux** was tried with version 2.0.0 in Meerkat 2.9.0 and Google Chrome on a virtual X server
(Xvfb with openbox, software rendering, not a real desktop) against the demo of the Laborkarte: flat map, 3D city, free
flight with captured mouse and keys, other tab and closed panel (the browser used no CPU) and back, another panel
width, own window and back, reload, plugin switched off, Meerkat ended and Meerkat killed (no browser left behind), an
access key from a real keyring (in no command line), service gone, and no Chrome on the computer.

**The release build of 2.0.0** was started once more on both systems: on Linux (Meerkat 2.9.0, Chrome, virtual X server)
the tab with the flat map, the space stations in 3D, and the offer to set up a Laborkarte where none runs; on Windows 11
(Meerkat 2.9.0, Edge) the same and the setup itself up to the new map in the tab.

**Not tried:** VR (the code is there, no headset was), Firefox, the web pages inside the 3D view from within Meerkat, and
a computer managed by an organisation.

**Known limits:** the page is a window of its own inside the panel, so anything Meerkat draws over that area while the
tab is shown is behind it. Links of the page open in the browser of the plugin, without your sign-ins.

## No warranty

This is a private project, provided as is, without warranty of any kind and without any promise of support.
You use it at your own risk; see [LICENSE](LICENSE).

## License

MIT, see [LICENSE](LICENSE); the Laborkarte carries the same licence in `laborkarte/LICENSE`. What is taken from
elsewhere is listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
