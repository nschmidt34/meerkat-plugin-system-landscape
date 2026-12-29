A much larger Laborkarte (1.48.1). The plugin itself works as in 2.6.3.

New in the Laborkarte:
- **Jump to a part** (`Ctrl+N` / `Ctrl+K`): type a few letters, the camera flies to the station, machine, service or job.
- **Component pages:** a click on a service shows what you wrote about it and a few live values from its machine.
- **Space stations:** a platform of its own for large machines, service logos as 3D signs, a motorway ring for an exchange node (`"ixp": true`), coaxial cables, a new Claude station.
- **Following a job:** the camera follows it to the machines it touches, also those of the helpers, and can be taken back and handed over again.
- A loading bar prepares the 3D view, so that the first flight does not stutter.
- **Web pages in the scene:** questions of a page, lists, date, time and colour pickers are now visible; sign-ins are kept (`canvas_keep_logins`, on by default).
- **Conference:** guided tour, appointments with calendar file or Outlook link, the host's calendar (read only) with a week view and follow-up proposals. **The card opens the conference by itself two minutes before an appointment**; guests still have to be let in. The countdown before an appointment can also switch on harmless paint "weapons"; that is off unless you set `countdown_weapons` in the conference settings.
- **Streams:** `stream_ready` waits for a machine that is still starting; a stream that ends right away is started once more.
- The demo no longer asks any machine for component values.

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` (Windows: `%APPDATA%\\laborkarte`) are kept.

Not tried on Windows by hand, and the calendar not with a real Outlook or Thunderbird. On Windows, calendars that name time zones without describing them need the Python package `tzdata`.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

