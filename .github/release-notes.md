The Laborkarte that comes with the plugin now has the bridge and a much newer map. In 2.1.0 the buttons on the map and the cinema screen needed a Laborkarte that serves `/api/bridge/`, and the one in the zip did not; this one does.

New in the Laborkarte (1.26.1):
- **Buttons on the map** (off until you switch on "Die Karte darf Aktionen ausführen"): wake, shut down and restart, a shell, your menu entries of the Server widget, using what Meerkat and its plugins offer for the machine.
- **Cinema screen:** in the space station view a ship with a screen for the Moonlight stream of a machine (Linux with X11; needs a Moonlight plugin newer than 1.2.0, one that offers "Stream in a window"). Seen from the side, the picture of the stream is part of the scene.
- **Roads and helpers in the space stations:** connections run as roads with a lane for every running job, and a helper that sets out rides there in a shuttle with a card saying where it comes from, where it goes and what it is doing. The home router stands in the middle of its station.
- **Services at a glance:** modules in the space stations carry an icon and a name label that opens their details; a server with more than ten services gets a deck with a tile for each.
- **Flat map:** Claude Code has a card of its own again, with the Anthropic API above it. A helper that was stopped is shown as stopped, and the details say more about what a helper is doing.
- **Shell in the city (Linux only):** real terminals as screens in the 3D scene, for this computer and over `ssh` for your machines.
- **3D workspace (Linux only):** a circle of screens with Claude Code (if it is installed), command lines of this computer and browser windows; a command or request can be followed across the map.
- **The side panel of the 3D view stays on screen** in the strategy camera, also after you turn, move or resize.
- `"home"` in your topology is now honoured by the page, not only by the service.
- An open page reloads by itself after an update of the map.
- On Linux the web pages shown in the 3D view are only given to a browser of the user who runs the Laborkarte.

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` are kept.

**The shell and the workspace are there from the start on Linux, and they give the web page real terminals with all your rights.** The first time you enter the workspace or click "Shell öffnen", the map warns you and asks; until you confirm, the Laborkarte starts no shell and no Claude Code. The question is there so that you know what you allow. It does not keep software out: every program that already runs as your user can use the two and answer the question itself, even if you never opened them yourself, sandboxed ones with access to the local network included (Flatpak, Snap, a container in the host network). To switch them off, set `"shell": false` and `"workspace": false` in `config.json` of the Laborkarte and restart the service. Read [Shell in the scene and 3D workspace](https://github.com/nschmidt34/meerkat-plugin-system-landscape/blob/main/laborkarte/README.md#shell-in-the-scene-and-3d-workspace).

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

Good to know:
- The buttons only work with a Laborkarte on the same computer. On Windows the Laborkarte cannot tell the users of one computer apart: while the switch is on, another user of it can use the buttons.
- Built and tested by the automatic checks. The map was tried in a headless browser on Linux, the buttons and the cinema screen with a stand-in for the plugin and a test picture for the stream, the shell and the workspace with real shells and a stand-in for Claude Code. This version of the Laborkarte has not been run on Windows.
