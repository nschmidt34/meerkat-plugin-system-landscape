A new 3D view for the Laborkarte (1.70.3). The plugin itself works as in 2.6.3.

**Changed, please note:**
- The **city setting is gone**; the 3D view is the space stations.
- **Keys have moved:** `F` strategy / free flight (was `V`), `V` full screen, `Ü` overview (was `F`), `X` jump to a part (was `Ctrl+N` / `Ctrl+K`), `B` workspace (was `Q`), `G` screen mode (was `K`), `K` conference (was `G`). Every button shows its key.

New in the Laborkarte:
- Earth and Moon below and opposite the stations (pictures by NASA).
- The exchange node (`"ixp": true`) is a motorway junction with exit signs; a node may name its place (`"ort"`).
- **Fly-through** (`P`): a calm endless flight over everything. **Look around:** the camera circles above one place.
- The names of machines and components are fixed signs on the stations instead of labels over the picture.
- Agents carry their name only and share a sign where they stand close; they ride up to the component they work on.
- The small map and the activity list are windows you can move, resize and close.
- The service keeps the settings of the page, also for the full screen.
- **Transfers:** backups and other copies show while their process runs (`"transfers"` in the topology).
- Docker containers switched off on purpose can be left out (`"aus_absicht"`).
- **Claude Code sessions from your own terminals** (Linux): started in a `screen` named `claude-...`, they appear in the 3D workspace and can be typed into from both.
- Free flight goes at the pace of your zoom; full screen is offered again after a reload.
- Conference: fewer dropped connections behind a proxy, images of guests cannot fill the room, a follow-up proposal that changed meanwhile is not confirmed by mistake, the calendar file reminds two minutes before.

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\\laborkarte`) are kept.

This release has not been tried on Windows by hand.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.
