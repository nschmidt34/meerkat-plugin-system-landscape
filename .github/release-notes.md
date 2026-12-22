The 3D view of the Laborkarte can now be steered with a gamepad.

New in the Laborkarte (1.29.0):
- **Gamepad:** city, free flight, the information panel with its buttons (for example Wake), the 3D workspace, the seats and the conference windows. An Xbox controller over USB or Bluetooth, or another pad the browser knows.
- **Calibration** with the J key for pads the browser numbers differently, stored per controller in `gamepad.json` next to your configuration.

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\\laborkarte`) are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

Good to know:
- The steps of the calibration are in German, like the map itself.
- Tried with a real Xbox Wireless Controller over Bluetooth in Firefox on Linux (city view and calibration), everything else with a simulated pad. Not tried on Windows or macOS, and not inside the Meerkat tab.
