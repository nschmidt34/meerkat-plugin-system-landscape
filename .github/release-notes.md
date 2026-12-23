Fixes for the conference mode.

Fixed in the Laborkarte (1.30.2):
- With the card open twice on the host (Meerkat tab and browser), the host's figure blinked for guests and the state of the 3D workspace jumped. Only one of the pages reports now.
- A guest who is removed now reads that they were logged out ("ausgeloggt").

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\\laborkarte`) are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

