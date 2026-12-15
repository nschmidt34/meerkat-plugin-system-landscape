# Notes for coding assistants

This project is a plugin for [Meerkat](https://github.com/dominique-boerner/meerkat) 2.x on Linux and Windows,
from one code base. The automated tests run on both; it was loaded into Meerkat on Linux only: claim no more for
Windows than has been run there. The Laborkarte it reads from runs on Linux and on Windows (one code base too). Meerkat loads the assembly from its plugins folder; every public class in it that implements `IOverlayWidget`
becomes a widget. The contracts come as the package `DominiqueBoerner.Meerkat.Abstractions` from nuget.org, or
from the source tree named by `MeerkatSource`; read its types instead of guessing them, and
`docs/building-widgets.md` of Meerkat for how they are meant to be used. Stay on the contracts 2.0.0: a Meerkat
refuses a plugin built against a later minor version than its own. See [README.md](README.md) for building,
behaviour and settings.
`Meerkat.Plugins.SystemLandscape/Meerkat.Plugins.SystemLandscape.xml` is what the plugin says
about itself: keep it true. `Version` in the project is what a release tag `v…` has to name, see
`.github/workflows/release.yml`.

"System-Landscape-Plugin" is the name of the project, "System Landscape" the one in the list of plugins,
"Infrastruktur" the tab. "Laborkarte" is the service the widget reads from; it lives in `laborkarte/` (Python
standard library, `python3 -m unittest discover -s tests` in that folder) and goes into the zip of a release.

## Commands

- `dotnet test Meerkat.Plugins.SystemLandscape.slnx -c Release` runs the tests. They need no display and no
  Laborkarte: the service is a stand-in, apart from two tests of the HTTP client that talk to a socket of
  their own on the loopback address. Where the real runner of the setup is tested it starts
  `tests/Meerkat.Plugins.SystemLandscape.TestTool`, one small program that is the same on both systems (no `bash`,
  `seq` or `sleep`); the one test that needs the real `bash` is a `LinuxFact` and the one that needs the real PowerShell a `WindowsFact`;
  each is skipped elsewhere.
- `dotnet build Meerkat.Plugins.SystemLandscape/Meerkat.Plugins.SystemLandscape.csproj -c Release -t:InstallPlugin`
  installs the plugin for the user. Do not run it, and do not end Meerkat, without being asked.

## Rules

- **One code base for Linux and Windows.** No `#if`; where the systems differ, ask `OperatingSystem.IsLinux()` or
  `IsWindows()` at run time. Keep tests free of what only one system has, or make them a `LinuxFact`.
- The setup of the Laborkarte exists on Linux (systemd user service, `install.sh`) and on Windows (Task Scheduler task,
  `install.ps1`); `ICardInstaller.Supported` says which. Where it cannot run, the page says where the Laborkarte can run;
  offer no button that cannot do what it says. The question before the setup (`CardPlaces`) must stay true to what the
  scripts do on each system.
- The Laborkarte (`laborkarte/`) is one code base for both systems as well: Python standard library only, no second
  fork; where the systems differ it asks `sys.platform == "win32"` at run time (paths in `lk/paths.py`, the measurement of
  Windows in `lk/winstats.py`). What Windows does not tell is left out, never invented.
- The widget only reads: GET requests to `/api/summary`, `/api/topology`, `/api/state` and `/api/ticker`, nothing else, never a change of
  anything on the service or on a machine. The one exception is the setup of the bundled Laborkarte below.
- The access key goes into `IWidgetSecretStore` only, and onto the wire only in a cookie: not in the settings,
  an address, a log, a message or a test name. Error texts never contain it.
- Only http and https addresses without a user name or a password are opened, through
  `IOverlayCommands.OpenUrl`.
- The only program ever started, and only on Linux and Windows, is `bash` with `laborkarte/deploy/install.sh` or the
  PowerShell of Windows with `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File laborkarte/deploy/install.ps1`
  next to the assembly, and only after
  the user pressed "Laborkarte einrichten" and confirmed what the question says. Keep that question true to the
  script, keep `Install/` free of anything the user typed, and let no test run the real script.
- Nothing is asked while Meerkat is hidden (`IOverlayState.IsVisible`); the pace is the status interval while
  the panel is closed and the live interval while it is open. A service that is gone is one quiet warning,
  not a stream of alerts.
- The map is drawn by `MapControl` itself, without a web view. Its geometry is in `Map/MapLayout.cs`, which
  has no Avalonia types, so that it is tested without a display.
- The 3D city is drawn by `CityControl` itself, also without a web view or a graphics library. Scene, camera and
  projection are in `City/` and have no Avalonia types (tested without a display); `CityView` lays the controls over
  it. It reads the same model as the flat map and chooses through the same `SelectedId`. The 3D settings are saved
  with `UpdateQuietly`: a setting of the look must not reset the snapshot.
- Nothing about anybody's own setup (host names, addresses, paths, domains) belongs in this repository: samples
  and tests use invented machines; the only address in the code is the loopback default.
- Do not change the id of the widget (`system-landscape`) or the key of the access key in the secret store.
- Meerkat creates the widget with the services of its shell: keep one public constructor that asks for
  those only.
- Meerkat brings the contracts, Avalonia and the toolkit; they are built against, not copied. Keep the
  output to what the plugin alone needs, and keep it the same for the same sources.
  Never write into the folder of the plugin.
