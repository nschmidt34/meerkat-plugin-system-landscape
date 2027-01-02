**Unreleased**
- The question before *Laborkarte einrichten* now says that the terminal and the 3D workspace are switched on from the start, and that the card asks once more before the first terminal starts.

---

**2.8.3** fixes, on Linux, two things with the card in the tab of the panel:
- Under Mutter (the window manager of GNOME), Xfwm (Xfce) and Openbox the keyboard was lost once the card had gone into the tab or had filled the screen. KWin (KDE) was not affected.
- Under Mutter the full screen opened behind the panel.

On both systems the labels of the buttons *Eigenes Fenster* and *Zurück in den Reiter* are now drawn in the text font; their words stood far apart.

Tried in a virtual machine (Debian 13, Meerkat 2.12.0, no graphics card, keys typed by a program) under KWin, Openbox, Xfwm and Mutter without GNOME Shell. Not tried with a real keyboard in a desktop session, and not by hand on Windows, where the handling of the keyboard is as before.

It carries the same Laborkarte 1.70.5 as 2.8.1, which need not be set up again.

---

**2.8.2** fixed, on Windows, two things with the card in the tab of the panel:
- After changes of the full screen the card could stay drawn shifted.
- Keys such as `V` could take effect only after a click into the card.

It carries the same Laborkarte 1.70.5 as 2.8.1, which need not be set up again.

---

**2.8.1** fixed, on Windows:
- Full screen works while the card sits in the tab of the panel.
- *Own window* closes the panel and comes to the front (the panel closes on Linux too).
- After bringing its window up the card takes keys such as `Esc` without a click.

It carries the Laborkarte 1.70.5. A Laborkarte that is already set up is not updated by the plugin: run its install script again.

---

Since 2.7.0 (released as 2.8.0): a new 3D view for the Laborkarte.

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

2.8.0 was released without a try on Windows by hand.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.
