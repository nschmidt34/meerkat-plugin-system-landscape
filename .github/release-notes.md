The flat map of the Laborkarte can now do what the 3D view does when you click on something.

New in the Laborkarte (1.30.0):
- **Component pages:** a click on a component opens its page in the flat map too.
- **Shell:** "Shell öffnen" opens a movable terminal window over the flat map.
- **Mouse:** the wheel zooms freely, also in a narrow window, and dragging with the right button moves the map.

New in the plugin, with the buttons of the map switched on:
- A link clicked in the tab opens in your own browser.
- "Server-Reiter öffnen" shows the Server widget for a machine it watches.

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\\laborkarte`) are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

Good to know:
- Tried on Linux, in a browser and by the author inside the Meerkat tab. The new functions were not tried on Windows or macOS beyond the automated tests.
