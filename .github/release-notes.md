The plugin and its Laborkarte are now much more complete on Windows.

New in the Laborkarte (1.28.0):
- **Windows: shell in the 3D view and the 3D workspace**, with PowerShell and the OpenSSH client (Windows 10 1809 or later). Same rules as on Linux: the map asks before the first terminal, and only a browser of your own user is served. Not offered when the service runs with an administrator token.
- **Windows: the Moonlight stream on the cinema screen** is part of the scene.
- **Windows: the full screen button** works straight from the Meerkat tab.
- A small surprise for conference sessions.

**Fixed:** on Windows, Edge signed the browser profiles of the plugin in with your Windows account. It no longer does for new sign-ins; to be rid of an earlier one, close Meerkat and delete the folder `%LOCALAPPDATA%\Meerkat\system-landscape-browser`.

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\laborkarte`) are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

Good to know:
- The shared web browser of the conference stays off on Windows and macOS, because a web page there could start programs of the host.
- Tried on Windows 11 with automated tests and, for the shell, with the real Edge. Not tried there: Claude Code in the workspace, ssh from a workspace window to another machine, a real Moonlight stream on the cinema screen, the new functions inside Meerkat itself, several monitors. macOS: not tried.
