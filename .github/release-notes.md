Fixes for the conference mode, and for Windows.

Fixed in the Laborkarte (1.30.3):
- A guest flying along the trace of the host stayed out for good when the trace was gone for a moment and came back.
- Under Windows, the browser of the conference could lose requests of a page that opens many connections at once.
- A refused request could end in an aborted connection instead of the message (seen under Windows).

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\\laborkarte`) are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

