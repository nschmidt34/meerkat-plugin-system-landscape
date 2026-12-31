# Laborkarte

A live map of your own infrastructure ("Labor" = lab) together with the Claude Code sessions and agents working on it:
which machines are on, what runs on them, which agent is busy where, and who sent it there.

![The flat map (demo mode, invented data)](docs/example.png)

![The 3D view as space stations (demo mode, invented data)](docs/example-3d.jpg)

* Python 3 standard library only; the web page uses no external libraries or CDN.
* Live updates over Server-Sent Events.
* Two views: **Einfach** (plain everyday language) and **Technik** (metrics, containers, commands).
* **The user interface, the example texts and the code comments are in German.** There is no translation yet.

This map lives in the folder `laborkarte/` of the
[System-Landscape-Plugin repository](https://github.com/nschmidt34/meerkat-plugin-system-landscape). The plugin shows
the same data in the status bar of [Meerkat](https://github.com/dominique-boerner/meerkat); the map also works on its
own, without Meerkat. **All commands below are run inside that folder.**

This is a private hobby project made public, not a product. It is not affiliated with or endorsed by Anthropic.

## Requirements

* Linux or Windows, from the same code. Hosts checked over SSH must be Linux with `bash`, whichever system the map runs on.
* Python 3.9 or newer, standard library only.
* For installing as a service: `systemd` user services on Linux (any current desktop distribution); the Task Scheduler on
  Windows (no administrator rights needed).
* A current browser. Optional: Claude Code on the same machine, `ssh`, `ping`, `docker` on the checked hosts.
* For web pages inside the 3D view and in conferences: Chrome, Chromium or Edge on the computer of the service (not a snap).
* For the host's calendar in conferences on Windows: the Python package `tzdata`, where a calendar names a time zone without
  describing it (the local calendar of Thunderbird does). Linux has these data already.
* Windows was run on Windows 11 only. Checking other machines needs the OpenSSH client (`ssh.exe`) in the path.

## Try it without any setup

    python3 laborkarte.py --demo        # http://127.0.0.1:8799/

Demo mode shows invented machines and agents. It runs no SSH, ping or web checks and does not read `~/.claude`.

## Install

On Linux:

    bash deploy/install.sh

On Windows (PowerShell; the script asks nothing and needs no administrator rights):

    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1

Then open <http://127.0.0.1:8790/>. The script asks nothing and can be run again at any time to update.

| What | Linux | Windows |
|---|---|---|
| Program | `~/.local/opt/laborkarte` (replaced on every install; do not edit files there) | `%LOCALAPPDATA%\laborkarte` (same) |
| Service | systemd user service `laborkarte`, port 8790, this computer only | Task Scheduler task `laborkarte` for your user, started at logon, port 8790, this computer only |
| Your setup | `~/.config/laborkarte/` | `%APPDATA%\laborkarte\` |
| Messages of the service | `journalctl --user -u laborkarte` | `%LOCALAPPDATA%\laborkarte-log\laborkarte.log` (rewritten at every start) |
| Full screen | `laborkarte-kiosk` in `~/.local/bin` | Start menu entry "Laborkarte Vollbild" (runs `deploy\laborkarte-kiosk.ps1`) |

Your setup is a start topology that is created if there is none, and never overwritten. The service runs while you are
logged in. To keep it running after logout on Linux: `loginctl enable-linger`. On Windows the task starts at logon and runs
without a window (`pythonw.exe` of the Python it was installed with); it is restarted after a crash.

Full screen: `laborkarte-kiosk [address]` (Windows: the Start menu entry, or `deploy\laborkarte-kiosk.ps1 [address]` with
`powershell -NoProfile -ExecutionPolicy Bypass -File`) opens `?kiosk=1` of the address, default `http://127.0.0.1:8790/`, in
the app window of Chrome or Chromium, else Firefox kiosk mode (Linux), or of Edge, else Chrome, else Firefox (Windows). The
Windows script finds the browser through its entry in the registry or its usual folder. It downloads
nothing; the browser profile it uses is `~/.cache/laborkarte-kiosk` (Windows: `%LOCALAPPDATA%\laborkarte-kiosk`) and goes
with the uninstall.

On Windows the key file of the LAN mode (`key` in the folder of your setup) is protected only by the permissions of your
user profile; Linux sets it readable for you alone.

Without your own entries you see this computer, its Claude Code sessions and whether the Anthropic API answers. For
that the start topology pings `1.1.1.1` and requests `https://api.anthropic.com/` about every 45 seconds; remove those
`probe` entries if you do not want that.

Remove program and service (your setup is kept):

    bash ~/.local/opt/laborkarte/deploy/uninstall.sh

    powershell -NoProfile -ExecutionPolicy Bypass -File %LOCALAPPDATA%\laborkarte\deploy\uninstall.ps1

Exit codes, for programs that call the scripts (the same for `install.sh` and `install.ps1`):

| Code | Meaning |
|---|---|
| 0 | Done: installed and answering, or removed (or nothing to remove) |
| 1 | Unexpected error |
| 2 | Unknown argument; nothing changed |
| 3 | Something else is already installed under this name (folder, service or command); nothing changed |
| 4 | Another program uses the port; nothing changed |
| 5 | Prerequisite missing (Linux or Windows, Python, systemd user manager or Task Scheduler, complete package); nothing changed |
| 6 | Installed, but the service does not answer: `journalctl --user -u laborkarte`, on Windows the log file above |
| 7 | Your own configuration or topology has an error; nothing changed |

Without systemd (or on Windows without installing) you can simply run `python3 laborkarte.py` (`python laborkarte.py`).

## Add your own machines, step by step

### 1. Let this computer log in to the other machine without a password

(On Windows use the same commands in PowerShell with the OpenSSH client; your `~` is `C:\Users\<you>`. On Windows the options that share one SSH connection between the checks are left out, so each check logs in
anew; whether OpenSSH for Windows would accept them has not been tried.)

Use a separate key and, if possible, a separate user without administrator rights on the other machine: the key has no
passphrase because the service has to use it unattended. Replace `user` and `192.0.2.20` with your values.

    ssh-keygen -t ed25519 -N '' -f ~/.ssh/laborkarte
    ssh-copy-id -i ~/.ssh/laborkarte.pub user@192.0.2.20

Add to `~/.ssh/config`:

    Host server
        HostName 192.0.2.20
        User user
        IdentityFile ~/.ssh/laborkarte

Connect once by hand (this also stores the host key): `ssh server true`

### 2. Describe your machines

Replace the content of `topology.json` in the folder of your setup (`~/.config/laborkarte/` on Linux, `%APPDATA%\laborkarte\`
on Windows) with this and adjust names and addresses. It shows this
computer, one server that is always on and one website. The words `server` and `192.0.2.20` are placeholders.

```json
{
  "title": "Mein Labor",
  "home": "nb",
  "world": [2380, 1230],
  "zones": [
    {"id": "home", "label": "Zu Hause", "rect": [40, 60, 1400, 1100], "color": "#34d399"},
    {"id": "cloud", "label": "Internet", "rect": [1480, 60, 860, 1100], "color": "#60a5fa"}
  ],
  "nodes": [
    {"id": "claude", "kind": "claude", "label": "Claude Code", "zone": "home", "pos": [300, 200], "virtual": true},
    {"id": "nb", "kind": "host", "label": "Mein Rechner", "zone": "home", "pos": [300, 400], "icon": "laptop", "color": "#4c8dff",
     "probe": {"type": "local"},
     "components": [
       {"id": "nb.claude", "label": "Claude Code", "sg": "Dienste", "optional": true,
        "check": {"type": "process", "name": "claude"}}
     ]},
    {"id": "vm", "kind": "host", "label": "server", "zone": "home", "pos": [900, 400], "icon": "server", "color": "#be123c",
     "always_on": true, "probe": {"type": "ssh", "alias": "server", "ping": "192.0.2.20"},
     "components": [
       {"id": "vm.web", "label": "Webserver", "sg": "Dienste", "match": ["nginx"],
        "check": {"type": "systemd", "name": "nginx.service"}}
     ]},
    {"id": "internet", "kind": "network", "label": "Internet", "zone": "cloud", "pos": [1900, 200], "icon": "globe",
     "small": true, "probe": {"type": "ping", "addr": "1.1.1.1"}},
    {"id": "website", "kind": "cloud", "label": "Meine Webseite", "zone": "cloud", "pos": [1700, 500], "icon": "cloud",
     "probe": {"type": "https", "url": "https://example.com/", "expect": [200]}},
    {"id": "anthropic", "kind": "cloud", "label": "Anthropic", "zone": "cloud", "pos": [2100, 500], "icon": "spark",
     "probe": {"type": "https", "url": "https://api.anthropic.com/", "expect": [200, 401, 403, 404, 405]}}
  ],
  "edges": [
    {"a": "claude", "b": "nb", "type": "run"},
    {"a": "nb", "b": "vm"},
    {"a": "nb", "b": "internet"},
    {"a": "internet", "b": "website"},
    {"a": "internet", "b": "anthropic"}
  ],
  "matches": {"vm": ["ssh\\s+(?:-\\S+\\s+)*server\\b", "192\\.0\\.2\\.20"]},
  "tool_targets": {"WebFetch": ["internet"], "WebSearch": ["internet"]}
}
```

`matches` is how the map knows that a command such as `ssh server uptime` is work on that machine. `pos` only decides
the column and the order of the cards within an area.

### 3. Check and apply

    python3 ~/.local/opt/laborkarte/laborkarte.py --check
    systemctl --user restart laborkarte

On Windows: `python %LOCALAPPDATA%\laborkarte\laborkarte.py --check`, then `schtasks /End /TN laborkarte` and `schtasks /Run /TN laborkarte`.

`--check` says which file it read, or what is wrong in it. Reload the page in the browser afterwards.

### 4. Add more

Each new machine needs an entry in `nodes`, a line in `edges` (for example `{"a": "nb", "b": "nas"}`) and, so that
agents are shown on it, an entry in `matches` (for example `"nas": ["\\bnas\\b"]`).

A machine that is sometimes off (it then counts as asleep, not as broken):

```json
{"id": "nas", "kind": "host", "label": "nas", "zone": "home", "pos": [900, 700], "icon": "server",
 "may_be_off": true, "probe": {"type": "ssh", "alias": "nas", "ping": "192.0.2.30"}}
```

A device without SSH, only pinged (router, printer, board):

```json
{"id": "router", "kind": "device", "label": "Router", "zone": "home", "pos": [300, 800], "icon": "router",
 "probe": {"type": "ping", "addr": "192.0.2.1"}}
```

Services on a machine go into its `components`. A Docker container, a systemd timer (for example a nightly backup,
shown with its last run) and a user service:

```json
[
  {"id": "vm.db", "label": "Datenbank", "sg": "Dienste", "check": {"type": "docker", "name": "postgres"}},
  {"id": "vm.borg", "label": "Backup", "sg": "Sicherungen", "backup": true, "check": {"type": "timer", "name": "backup"}},
  {"id": "vm.sync", "label": "Sync", "sg": "Dienste", "check": {"type": "systemd-user", "name": "syncthing.service"}}
]
```

### If something does not work

| You see | Try |
|---|---|
| "Anmeldung/Abfrage fehlgeschlagen" | `ssh -o BatchMode=yes server true` must work without any question |
| The SSH alias uses `ProxyJump` or `ProxyCommand` | add `"proxy": true` to the node's `probe` |
| The service does not start | `python3 ~/.local/opt/laborkarte/laborkarte.py --check`, then `journalctl --user -u laborkarte` (Windows: the log file named above) |

A larger example with two sites, a printer and a cloud server is in `config/topology.example.json`.

## Using the page

`Ü` fit, `G` screen mode, `T` activity list, `I` alerts, `Esc` clear selection; the buttons show their keys. The mouse
wheel zooms, dragging with the left or the right button pans, card headers can be moved (remembered in the browser). In
screen mode the bars are hidden; moving the mouse shows the button that leaves it. "Shell öffnen" opens a terminal window over the map
(on this computer, see below). An open page reloads by itself after an update of the map, and connects again after an
error of a proxy in between.

Where the map is opened on the computer of the service, the service also keeps the settings of the page (view, camera,
windows, gamepad layout) in `oberflaeche.json` next to your `config.json`, so that another browser profile, such as the one
of the full screen, starts with them.

A click on a component opens its own page: the text you gave it (`what`), a link to its web page (`link`), who works on it
and a few values asked from the machine at that moment, with fixed read-only commands: for a `docker` check the image,
state, start, restarts, CPU and memory; for `systemd` and `systemd-user` the description, state, memory, restarts and
whether it starts at boot; for `process` the number of processes, CPU, memory and running time. No logs, command lines or
environment variables are read. Windows computers and the demo are not asked; there the page shows what the running
monitoring already knows.

## 3D view

The `2D | 3D` switch at the top right (keys `2` and `3`, or the address parameter `?view=3d`) turns the map into a 3D
scene of **space stations** in orbit: one for Claude Code, one for the computers at home, one for internet services,
outposts for further zones; a click on a name flies there. Below them turns the Earth, with the Moon opposite (pictures by
NASA, `web/erde/CREDITS.md`). The city setting of earlier versions is gone.

Running jobs travel between the places, and a click on a module, a name or an agent opens its details. Agents carry their
name only; where several stand close together they share one sign. The names of the machines stand as fixed signs on the
platforms, like the name plates on a desk, and the names of the components reach out from the rim into space. Two ways to look, switched with `F`: *Strategy* (`WASD`
moves, `Q`/`E` turn, wheel zooms, right button turns and tilts, `Ü` shows everything) and *Free flight* (the mouse is
captured and turns the view, `WASD` flies, `Space`/`E` up, `Ctrl`/`C`/`Q` down, `Shift` faster, `Esc` releases the mouse,
right click closes the details). Flying starts at the pace of the zoom you came from and gets finer close to a machine.
`V` or `Enter` switches to full screen, `M` shows or hides the small map, `L` the name signs, `H` the help, `O` the
settings. The small map and the activity list are windows: drag them by their head, resize them at the corner, close them,
or choose corner and size in the settings. The settings also have mouse and flight speed, field of view, the time of day,
shadows, the graphics quality and how much is animated, down to nothing. VR is in the code and has not been tried with a
headset. The 3D code is vendored (three.js r170, MIT, `web/vendor/`), nothing is loaded from elsewhere.

**Fly-through** (button "Rundflug", key `P`): a calm flight over every station, machine and service, again and again, with
the controls hidden. A click, a key or a gamepad button ends it.

**Look around** (the small round button above the router, the internet node, Claude Code and each outpost): the camera
goes straight above that place and circles slowly; `A`/`D` change to the next place. The same button, `Esc`, right click
or `B` on the gamepad go back.

**Loading.** Before the view appears, a short bar says that it is being prepared: shapes, textures and shaders are loaded
once, so that the first camera flight does not stutter.

**Jump to a part.** `X` (button "Springen") opens a list as in an editor: type a few letters of a
station, machine, service or running job and press `Enter`; the camera flies there. Word beginnings count, and the last
places are on top.

**Following a job.** A command or a request to Claude sent from the workspace with "Verfolgen" is followed by the camera
to the machines it touches, also those of the helpers Claude sends out, and back. Turning or zooming yourself takes the
camera back; "Wieder mitfliegen" hands it over again.

**While the map is looked at in the tab of Meerkat**, a copy of the page open elsewhere and not focused stops drawing
and keeps its last picture, so that the computer draws the map only once.

**Roads and agents.** Connections run as roads with several lanes over the middle of each station; a
node with the icon `router` stands in that middle. Every running job has a lane of its own, and a helper that sets out
rides there in a shuttle and ends up at the component it works on. The components of a machine carry a name label that
opens their details.

**Looks that the topology file decides:**

* A machine on the ring of a station with more than eight components gets a round platform of its own, next to the station,
  with the components in a circle.
* A node or a component with `"logo"` shows that logo as a turning 3D sign: `anthropic`, `bluetooth`, `borgbackup`,
  `claude`, `cloudflare`, `debian`, `discord`, `docker`, `github`, `gitlab`, `hetzner`, `joplin`, `mailgun`, `raspberrypi`,
  `relay`, `signal`, `trivy`. A component without a logo can show a sign of `web/icons.js` with `"icon"`.
* A node with `"ixp": true` in the middle of a station (an exchange point, say) is drawn as a motorway junction with exit
  signs that carry the names of the other nodes there, and their `"ort"` (a place) where you give one. Its traffic follows
  the jobs, transfers and network rates the map knows of.
* An edge with `"medium": "coax"` is drawn as a coaxial cable.

**Web pages in the scene.** A web link opened from the 3D view is shown as a screen inside the scene. For that the
service starts a headless Chrome or Edge of this computer (not a snap) with a profile of its own, loads the page in it,
streams its picture to the map and passes clicks and keys back; it ends the browser again when no screen is open. The
endpoints for this answer only requests from this computer, on Linux only from a browser of the same user (**on Windows the
service cannot check that**: another user of the computer can use them). Pages opened this way are loaded without the
sign-ins of your own browser.

What a headless browser would not show is drawn into the picture: questions of the page (`alert`, `confirm`, `prompt`;
they wait for your answer), lists of `select` fields and suggestion lists, pickers for date, time and colour, and tooltips.

What you sign into on these screens stays signed in: the cookies that would end with the browser are kept in a file in
that browser profile, readable by your user only, and set again at the next start. `"canvas_keep_logins": false` turns
this off. A device of yours with a self-signed certificate can be named in `canvas_trust_spki` (a list of the SHA-256
values of its public key, base64); only for those keys the browser of the screens shows no warning.

**Buttons on the map (with Meerkat).** If the System-Landscape-Plugin runs in Meerkat on this computer and its setting
"Die Karte darf Aktionen ausführen" is on, the panel of a machine gets buttons: wake, shut down, restart, a shell, your
menu entries and streams, as far as Meerkat and its plugins offer them for that machine. In the space station setting a
stream is shown on the screen of a cinema ship; seen from the side, the picture of the stream is part of the scene (Linux
with X11 or XWayland, and Windows). If a stream started from the page ends again within 40 seconds, it is started once
more; `stream_ready` in `config.json` lets the service wait for a machine that answers before it can deliver a picture.
Who may use this and how it works: [docs/BRIDGE.md](docs/BRIDGE.md).

## Gamepad (3D view)

An Xbox controller or another pad the browser knows can steer the 3D view, over USB or Bluetooth. Click into the map once
and press a button on the pad.

| Pad | In the 3D view |
|---|---|
| Left stick | move |
| Right stick | look around, like the mouse (leaves the strategy view for free flight, Y goes back) |
| RT / LT | forward / back, the further you pull the faster (strategy view: zoom) |
| LB / RB | down / up |
| A | select what is at the dot in the middle, or press the chosen button |
| D-pad | choose a button on the information panel (for example Wake) |
| B / Y / Start / Back / X | close / strategy or free flight / overview / map / name signs |
| Conference shooter | RT fires, X changes the weapon |

3D workspace: left stick or D-pad turn the ring, A confirms, B goes back. Inside a window the D-pad sends the arrow keys, A is
Enter, X Backspace, Y Tab, Start Esc, and the left stick scrolls; text is still typed on the keyboard. Seats and conference
windows: the right stick is a mouse pointer, A presses (hold to drag), B stands up or closes.

**If buttons or sticks do the wrong thing** (common over Bluetooth), press **J** on the keyboard: move both sticks and both
triggers once, let go, then follow the steps. Space skips a step, Esc cancels. The result is kept per controller in
`gamepad.json` in your configuration folder.

## Shell in the scene and 3D workspace

> **What they are.** Both give the web page real terminals: whoever operates the map then runs any command
> **with all your rights**, on this computer and over your SSH keys on the machines of your topology.

On Linux and Windows both are there from the start. The first time you enter the workspace or click "Shell öffnen", the map shows a
warning and asks; **until you confirm, the service starts no shell and no Claude Code**. The answer is kept in the file
`shell-consent` next to your `config.json`, readable only by you. To take it back, delete that file (open shells keep
running until you restart the service). To switch the two off, each has its own key in `config.json`
(`~/.config/laborkarte/`, on Windows `%APPDATA%\laborkarte\`); restart the service afterwards (`systemctl --user restart laborkarte`,
on Windows `schtasks /End /TN laborkarte` and `schtasks /Run /TN laborkarte`):

```json
{"shell": false, "workspace": false}
```

While both are `false` the service does not load the code for them and has no endpoint under `/api/shell/`. The service
says in its log at every start when they are on. Open the map as `http://127.0.0.1:8790/`: under any other name,
`localhost` included, the two are not offered. They never run as root, on Windows never with an administrator token
("Run as administrator", an administrator's SSH session, or an administrator account with User Account Control switched off).

**What the question does not do.** It is there so that nobody opens a terminal without knowing what that means. It is not
a lock: every program that already runs as your user can use the shells and answer the question itself, **also if you
have never opened a shell or the workspace yourself**. That includes
sandboxed programs with access to the local network (Flatpak, Snap, a container in the host network): through the
Laborkarte they would get out of their sandbox. The service does not try to turn these away, because it cannot do so
reliably: seen from outside, a sandboxed browser (Firefox on Ubuntu is a Snap) looks like any other sandboxed program,
and a list of accepted browsers would lock out some and be easy to get around. A container with a network of its own
(the Docker default) does not reach the shells, because they only answer over loopback. If you run programs you do not
trust with your account, set both to `false`.

* **`shell`: a terminal in the scene.** In the 3D view the panel of a machine gets "Shell öffnen", which puts a terminal as
  a screen into the scene: a shell on this computer for the node with a `local` probe, `ssh` for a node with an `ssh` probe
  (its `alias`; a node may name another one in `shell`). Nothing is woken (no `ProxyCommand`, unless the probe has
  `proxy: true`). Without this switch the button appears only with the bridge and lets Meerkat open your terminal program.
* **`workspace`: the 3D workspace.** A button "Arbeitsplatz" (key `B`, or the ring above your computer) puts you in a circle
  of screens: Claude Code (only if `claude` is installed here, otherwise that row is missing), command lines of this
  computer, and browser windows (the screens of "Web pages in the scene"). `A`/`D` turn, `W`/`S` change the row, `Enter`
  confirms, right click goes back. With "Verfolgen" (`T`) the camera follows a command or a request to Claude across the
  map and returns with the answer. A `claude-settings.json` next to your `config.json` is passed to the Claude windows.
  Closing the page ends the terminals after 15 minutes (the ones in the scene after 90 seconds).
* **Claude Code sessions from your own terminals** (Linux, needs `screen`): a session started as
  `screen -S claude-work claude` (any name that begins with `claude-`) appears on a free Claude place of the workspace,
  in the size of its terminal window. Both show the same session and both can type into it. Leaving the workspace only
  detaches; the session goes on in your terminal.

Both need Linux or Windows 10 1809 or newer (not offered on macOS: the service cannot tell there who is on the other
end). On Windows the command line is PowerShell (`pwsh` if installed, else Windows PowerShell), `ssh` is the OpenSSH
client, and Claude Code is used if `claude.exe` is found (an `npm` install with only `claude.cmd` is not used). Tried on
Windows 11 with Edge: shell in the scene and command line in the workspace; **not tried there: Claude Code in the
workspace and `ssh` to another machine**. See "Privacy and security" for who can use them.

## Conference mode

> **What guests see.** Guests see **everything you see**, including the windows of the 3D workspace and the shells: every
> command, every answer, and any password or private text that is on one of those screens. They can only watch, never type
> into your windows. Hide a window or pause before you show something that is not for them.

You start a session from the card (or right in the 3D scene: key K or the button "Konferenz"; the conference platform
appears only while a session runs),
send the invite link, let each guest in from the waiting room (J or N) and can throw anyone out again (click their
figure). Guests look around
the 3D scene, can watch the 3D workspace and follow you in tracking mode, and take one of ten seats in a conference area
with a shared screen: a whiteboard with four pages (drawing, notes, pasted images), a shared web browser and your
windows. There is a short text chat and no audio. Up to 16 guests. The interface is German; the design and the wire
format are in [docs/CONFERENCE.md](docs/CONFERENCE.md).

* **Guided tour.** Anybody can offer one; the others are asked and, if they say yes, their camera follows the guide until
  they leave it. It moves the camera and the seat only.
* **Appointments.** The host creates them in the card and gets a calendar file (`.ics`) or a prefilled "new event" form of
  Outlook on the web; the card itself sends nothing. While an appointment is pending the invite link stays the same, also
  after a restart. **The card opens the conference by itself two minutes before** (guests still have to be let in) and
  closes a conference it opened once the appointment is over and nobody is there. One minute before the start a countdown
  runs for everybody, and at the start all are beamed to the table. With `countdown_weapons` (off unless you set it) the
  countdown also switches on harmless paint "weapons" (button "Ohne Waffen").
* **Your calendar.** The card can read it, and only read it: a subscription link (`https`/`webcal`), an `.ics` file, or the
  local calendar of Thunderbird. Events that contain the invite link count as appointments; then the link stays the same
  for good. On the screen of the room the host can show a week view: conference appointments with title, everything else
  only as busy times. Guests who may act can propose a follow-up time there, the host confirms it.
  Tried with made-up calendars only, not with a real Outlook or Thunderbird one.

Guests do not use the card's port. While a session runs, and only then, the service listens on a second port (8795) with
its own short list of routes. A firewall on your computer may have to let that port in.

`config.json`, all keys optional; `"conference": false` switches the feature off:

```json
{"conference": {"port": 8795, "bind": "0.0.0.0", "public_url": "", "relay": null, "block": [], "web": null, "countdown_weapons": false}}
```

| Key | Meaning |
|---|---|
| `port`, `bind` | Where guests connect. The link for your home network is `http://<address>:<port>/#<code>` |
| `public_url` | Address under which guests from outside reach that port; gives a second link. `https://` only |
| `relay` | `{"ssh": "<host from ~/.ssh/config>", "remote": "<address>:<port>"}`: while a session runs, the service keeps `ssh -N -R <remote>:127.0.0.1:<port>` open to your own server. `remote` must be a loopback or private address there |
| `block` | Further addresses or networks the conference browser must not reach, for example your fixed internet address |
| `countdown_weapons` | `true` switches the harmless paint "weapons" on for everybody during the countdown before an appointment. Default `false` |
| `web` | The shared browser. Unset: on under Linux, off under Windows and macOS (see below); `true`/`false` to force |

**Guests from the internet** need a server of your own that does TLS and passes requests to the forwarded port. With
Caddy on that server this is all:

    konf.example.org {
        reverse_proxy 127.0.0.1:18795
    }

and on your computer:

```json
{"conference": {"public_url": "https://konf.example.org",
                "relay": {"ssh": "myserver", "remote": "127.0.0.1:18795"}}}
```

With another proxy, pass `X-Forwarded-Proto` and do not buffer `/api/stream`. The proxy **must** append the guest's
address to `X-Forwarded-For` (Caddy does): all requests arrive from 127.0.0.1, and without that header the service cannot
tell guests apart, so the limits per guest apply to all of them together and removing someone only blocks the browser's
cookie. When a session with a relay starts, the service also runs `ssh <host> 'echo $SSH_CLIENT'` once to learn your
public address and keep the conference browser away from it. The link for the home network is plain HTTP: whoever can read that
network can read the invite code, the guest's cookie and everything shown. Use the `https` link if you do not trust it.

**What protects you.**

* The guest port is closed while no session runs. Note that the card starts one by itself for an appointment you made or
  that your calendar holds.
* The invite code alone does not let anyone in; you admit each guest. Someone you turn down or remove stays out (their
  cookie and address); "Neuer Link" replaces the code, lifts those bans and keeps everyone who is already in. "Sitzung
  beenden" invalidates the link and every cookie and closes the port.
* The guest port has no route to a shell, to the canvases, to the bridge or to anything that changes your machines.
* Your windows are only read. Watching neither keeps a shell alive nor resizes or navigates anything.
* The conference browser is steered by your guests but runs on your computer, so it is not your canvas browser: a
  throw-away profile per session, no downloads or file dialogs, and every connection goes through a filter of the service
  that only lets public IPv4 addresses through, never this computer or your networks. Links such as `mailto:` would start
  programs on your computer: under Linux they end in do-nothing stand-ins for `xdg-open`. Keys reach the page only for
  typing, editing and moving, never as browser shortcuts. Before the first page the service checks that the browser
  really uses the filter, that WebRTC cannot get around it and that such links are caught, and stays closed otherwise.
* **Windows and macOS** have no way to catch those links from outside the browser, so the shared browser is off there.
  Chrome and Edge hand `mailto:` to the program registered for it without asking, before any setting in their profile is
  looked at (Chromium's source, read in December 2026), and on Windows they start that program themselves, so there is no
  program in the `PATH` to stand in for. A policy in the registry would apply to your whole browser; the service does not
  touch it. `"web": true` turns the shared browser on anyway; then a page a guest opens can start your mail program.
* The session is controlled only over `http://127.0.0.1:<port>` by a browser of your own user (on Windows the service
  cannot check the user), like the shells.

**What does not protect you.**

* Guests surf with **your** internet address. Services that trust that address are open to them. Without a relay the
  service cannot know your router's public address: put it into `block` if the router answers on it from inside.
* Hiding applies to the window and to its place in the ring until you show it again. While a terminal is hidden, guests
  see only the Claude sessions of visible Claude windows on the map, because any other session might run in the hidden one.
* Pausing and hiding take effect for what is read afterwards; what a guest has seen or saved stays with them. What is
  still on a terminal after a pause is visible again.
* Connections are limited per guest and per address, but someone with many addresses can still crowd the guest port.
* As with the shells, every program that already runs as your user can start a session.

## Topology file

| Key | Meaning |
|---|---|
| `title` | Shown in the header |
| `home` | Id of the node that is the computer running Claude Code and this service (default `nb`) |
| `world`, `sworld` | Nominal canvas size (technical and simple view) |
| `zones` | Areas: `id`, `label`, `plain`, `rect`, `color`; `under` puts a zone below another (second site) |
| `nodes` | Cards, see below |
| `edges` | `a`, `b`, `type` (`link` = network, used for routes; `service`; `run`), `label`, `plain`, `bus`, `sbus`, `drop`, `medium` (`"coax"`, 3D only) |
| `matches` | Per node id, regular expressions that recognise this machine in a shell command |
| `command_words` | Your own commands that reach other machines (added to `ssh`, `scp`, `curl`, `git`, ...) |
| `tool_targets` | Which node a Claude Code tool talks to, e.g. `"WebFetch": ["internet"]` |
| `transfers` | Backups and other transfers the map shows while they run, see below |

**Nodes:** `id`, `kind` (`claude`, `host`, `device`, `network`, `cloud`, `remote`), `label`, `sub`, `zone`, `pos` and
`spos` (only column and order matter), `color`, `icon` (a name from `web/icons.js`), `friendly` (`name`, `what`,
`short` for the simple view), `role`, `links`, `may_be_off`, `always_on`, `small`, `wide`, `probe`, `components`, and for
the [bridge](docs/BRIDGE.md) `meerkat` (name or address of this machine in Meerkat, where the map would not find it by
itself) and `cinema` (the cinema ship belongs to this node and is always there), for the 3D view `logo`, `ixp` and `ort`
(see [3D view](#3d-view)), and `aus_absicht`: names of Docker containers that are switched off on purpose and are not
listed while they are not running.

**Transfers** are found by their process on an `ssh` or Linux `local` machine; while one runs, and 90 seconds after, a
line appears in the activity list and, in 3D, a lane along its way:

```json
{"transfers": [
  {"id": "backup", "on": "vm", "match": "borg (create|prune)", "chain": ["vm", "internet"], "label": "Backup"}
]}
```

`on` is the node to look at, `match` an extended regular expression for the command line (it must begin with a letter or
digit), `chain` the nodes the data passes, `label` the text of the activity list.

**Probes** (`probe.type`):

| Type | What it does |
|---|---|
| `local` | Metrics of this computer; on Windows fewer, see "What it reads" |
| `ssh` | Metrics over SSH. `alias`: a host from your `~/.ssh/config`. `ping`: address to ping first (set it for machines that may be off). `proxy: true`: allow `ProxyCommand`/`ProxyJump` from your SSH config (off by default, so that for example a wake-on-LAN proxy is never triggered) |
| `ping` | `addr` |
| `https` | `url`, `expect` (list of good status codes); also warns before the certificate expires |
| `dns` | `name` |
| `printer` | Reads a status file, see below |
| `disk` | `source`: name of a command in the configuration that prints `df -Pm` output |
| `devices` | The node's state comes from the device list, see below |

SSH uses key authentication in batch mode; connect once by hand first so the host key is known.

**Components** of a node: `id` (letters, digits, `_ . -`), `label`, `note`, `check` (`type`: `systemd`,
`systemd-user`, `process`, `docker`, `timer`, `self`, `none`, plus `name`), `match` (patterns in commands), `probe` (`url`,
`expect`), `optional`, `group`, `pl` (plain name), `sg` (group in the simple view; `Dienste` and `Bauteile` are not
shown as groups on the card), `backup` (show the last run next to the group), `link`, `what` (a sentence for the page
of the component), `logo`, `icon`.

`self` is the Laborkarte itself: the component is up while the card delivers values for its own computer (a `local`
probe), on every system alike; the start topology uses it for `nb.laborkarte`. On a Windows computer the `local` node can
also check `process` (by program name, with or without `.exe`) and `docker`; `systemd`, `systemd-user` and `timer`
checks show no state there.

## Configuration file

`config.json` in the folder of your setup (`~/.config/laborkarte/` on Linux, `%APPDATA%\laborkarte\` on Windows), all keys optional (see `config/config.example.json`): `port`, `bind`, `topology`,
`claude_projects`, `allowed_hosts`, `key_file`, `ssh_agent`, `printer_status_file`, `sources`, `bridge` (default `true`;
`false` removes the [bridge](docs/BRIDGE.md)), `shell` and `workspace` (default `true`, Linux and Windows, see
[Shell in the scene and 3D workspace](#shell-in-the-scene-and-3d-workspace)), `conference` (see
[Conference mode](#conference-mode)), `canvas_keep_logins` and `canvas_trust_spki` (see [3D view](#3d-view)),
`stream_ready` (see [docs/BRIDGE.md](docs/BRIDGE.md)).

`sources` maps a name to a command given as a list (run without a shell, as your user):

* the name used by a `disk` probe: prints `df -Pm` output;
* `devices`: prints one line per test device, `DEV id|group|variant|unixtime-last-seen`. A node lists devices with
  `vdevices` (`[{"id": ..., "name": ...}]`) or takes a whole group with `vdev_group`. A device is silent after 15 minutes.

`printer_status_file` is a file your own program rewrites at least every 30 seconds, containing either `aus` (off),
`fehler` (no connection) or one line
`tag|STATE|percent|layer|layers|remaining_min|nozzle|nozzle_target|bed|bed_target|file|error`
with `STATE` such as `RUNNING`, `PREPARE`, `PAUSE`, `FINISH`, `IDLE`. No such program is included.

## What it reads

* `~/.claude/projects/*/*.jsonl` and `.../subagents/agent-*.jsonl` (plus `*.meta.json`; on Windows
  `%USERPROFILE%\.claude\projects`): the Claude Code transcripts of the current user. This is an internal format of Claude Code and may change without notice.
* On this computer and on `ssh` hosts: CPU, memory, GPU, load, network counters, disk usage, temperatures, the names of
  the five busiest processes, number of logins, and the state of the services, containers and timers you list.
  On Windows, this computer is measured without extra programs: CPU, memory, uptime, network counters (all interfaces
  except loopback), usage of the system drive, and the `process` and `docker` checks. Windows has no load average, and
  swap, GPU, temperature, busiest processes and logins are left out rather than guessed. Other computers are measured
  over SSH as on Linux.

By itself it only reads; what the buttons of the map do is done by Meerkat, see [docs/BRIDGE.md](docs/BRIDGE.md), and
what you type into a shell or the 3D workspace runs only after you have confirmed the security question. It writes the
access key file (LAN mode), the key of the bridge (`~/.config/laborkarte/bridge.key`), your answer to that question (`shell-consent`), the log file on
Windows, and temporary files and SSH control sockets in `$XDG_RUNTIME_DIR` (Windows: the folder `laborkarte-run` in your temporary folder, without SSH control sockets).
It also writes `oberflaeche.json` (settings of the page). With the 3D workspace on Linux it reads
`~/.claude/sessions/*.json` and, for the processes named there, their environment (only the name of the `screen` session
is taken from it) and terminal size, to find the Claude Code sessions that run in a `screen`.
With appointments it writes `termine.json` (with the invite code) and, if you enter a calendar, `kalender.json` (with its
link), both readable by you only, next to `shell-consent`; the web screens keep their sign-ins in their browser profile.
A calendar you entered is fetched every three minutes.

## Privacy and security

**Whoever can open the page can read your Claude Code work:** session titles, your prompts, agent briefs, Claude's
replies, shell commands, file paths and the beginning of tool results.

* The service listens on `127.0.0.1` only. Local requests need no key, so **every user and program on this computer**
  can read it. Do not run it on a shared machine.
* Requests are only accepted with a loopback `Host` header (`127.0.0.1`, `localhost`, `::1`, or names in
  `allowed_hosts`) or a valid key. This stops foreign web pages from reading it through DNS rebinding. No CORS headers
  are sent, and the page cannot be framed.
* `--lan` (or `"bind": "0.0.0.0"`) makes other computers need the key in `key` in the folder of your setup (`?key=...` once,
  then a cookie). It is **plain HTTP without TLS**: the key and everything shown can be read on the network, and the
  `?key=` address stays in the browser history. Only use it in a network you trust; better use an SSH tunnel. There is
  no protection against someone flooding the service.
* Behind a reverse proxy or tunnel on the same machine all requests look local. Do not expose it that way unless the
  proxy does its own authentication.
* Credentials are blanked before display (`lk/util.py`): common token formats, private keys, headers, passwords in
  URLs, flags, `name=value` pairs and some password pipes. **This is pattern matching and best effort, not a
  guarantee.** A password written in a sentence, an unlabelled short secret in a file Claude printed, or an unusual
  tool will get through.
* **The buttons of the map** (only while the plugin in Meerkat allows them) wake, shut down and restart machines and start
  programs. They answer only on this computer, with a session token for the page and a key file for the plugin. On Linux
  the page has to be open in a browser of the same user; **on Windows the service cannot check that**. Details and limits:
  [docs/BRIDGE.md](docs/BRIDGE.md#who-may-talk-to-it).
* **Shell in the scene and 3D workspace** (Linux and Windows, on unless switched off, asked for once before the first
  terminal). The service answers them only over loopback, only with the `Host` header `127.0.0.1:<port>`, only with the
  matching `Origin` (so no foreign web page, also not through DNS rebinding), never with the headers a proxy adds, only
  for a connection that belongs to the user the service runs as, and with a token of the running service. The LAN key
  does not open them. **What this cannot keep out, the question included:** every program that already runs as your user,
  also a sandboxed one with access to the local network (Flatpak, Snap, a container in the host network). A port
  forwarding or proxy of your own that adds no headers makes others look local. Set both to `false` if any of that
  applies to you.
* **Conference mode** opens a second port while a session runs, to the home network and, with a relay, to the internet.
  See [Conference mode](#conference-mode) for what guests see and what keeps them out.
* The topology and configuration files are trusted input: they name hosts and commands to run. Do not use files from
  others without reading them.

## HTTP interface

`/api/stream` (SSE), `/api/state`, `/api/summary` (compact), `/api/topology`, `/api/ticker`, `/api/job/<id>`,
`/api/node/<id>`, `/healthz`. All `GET`. With a key, send it as the cookie `lk_key` or as `?key=`. The `POST` endpoints of
the bridge are in [docs/BRIDGE.md](docs/BRIDGE.md). `POST /api/shell/*` exists only while `shell` or `workspace` is on,
`/api/conf/*` only with the conference mode ([docs/CONFERENCE.md](docs/CONFERENCE.md)).

### Names the System-Landscape-Plugin expects

The [System-Landscape-Plugin](https://github.com/nschmidt34/meerkat-plugin-system-landscape) reads `/api/summary`,
`/api/topology`, `/api/state` and `/api/ticker`. Besides that it relies on these names in your topology. The example
topology uses all of them; keep them if you want to use the plugin:

| Name | Used for |
|---|---|
| node id `nb` | The computer running Claude Code (also the default of `home`) |
| node id `vm` | The server that is always on |
| node id `anthropic` | The Claude API; model requests flow there |
| node id `internet` | With `anthropic` and a node of kind `claude`: the 2D map shows Claude Code and the API above it in a column of their own |
| component id ending in `.borg` | The main backup, whose last run is shown |
| group `sg: "Sicherungen"` | The backups group on a card |
| groups `sg: "Dienste"` and `sg: "Bauteile"` | Ordinary services and hardware parts, not listed as groups on the card |

## Tests

    python3 -m unittest discover -s tests

(`python -m unittest discover -s tests` on Windows.) A few tests ask Windows itself and are skipped elsewhere; one needs
`bash` and is skipped on Windows. The tests with a real browser start a Chrome, Chromium or Edge and are skipped without
one; `LK_TEST_BROWSER` names another program to use (in a container a script that adds `--no-sandbox`). One test of the
keys in the 3D workspace needs the Python package `playwright` on Linux, and the calendar tests with named time zones need
time zone data (`tzdata` on Windows); without these they are skipped.

## License

MIT, see [LICENSE](LICENSE).
