The Laborkarte that comes with the plugin now has the bridge. In 2.1.0 the buttons on the map and the cinema screen needed a Laborkarte that serves `/api/bridge/`, and the one in the zip did not; this one does.

New in the Laborkarte (1.10.3):
- **Buttons on the map** (off until you switch on "Die Karte darf Aktionen ausführen"): wake, shut down and restart, a shell, your menu entries of the Server widget, using what Meerkat and its plugins offer for the machine.
- **Cinema screen:** in the space station view a ship with a screen for the Moonlight stream of a machine (Linux with X11; needs the Moonlight plugin).
- **The side panel of the 3D view stays on screen** in the strategy camera, also after you turn, move or resize.
- On Linux the web pages shown in the 3D view are only given to a browser of the user who runs the Laborkarte.

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

Good to know:
- The buttons only work with a Laborkarte on the same computer. On Windows the Laborkarte cannot tell the users of one computer apart: while the switch is on, another user of it can use the buttons.
- Built and tested by the automatic checks. The buttons and the cinema screen of the Laborkarte in this zip were tried in a headless browser with a stand-in for the plugin; on Windows they have not been tried by hand.
