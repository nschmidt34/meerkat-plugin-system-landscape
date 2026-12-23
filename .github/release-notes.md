Two fixes for 2.6.0.

Fixed in the Laborkarte (1.30.1):
- A link clicked in the Meerkat tab opened twice.
- The shell window of the flat map opened behind the page at the side; in a window up to 1080 px wide it could not be seen at all.
- A test of the CPU measurement failed now and then on Windows (the plugin itself was not affected).

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\\laborkarte`) are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

