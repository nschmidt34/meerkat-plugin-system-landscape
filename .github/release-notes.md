The map can now act on your machines through Meerkat, and it can fill the whole screen.

New:
- **Buttons on the map** (off until you switch on "Die Karte darf Aktionen ausführen"): wake, shut down and restart, a shell, your menu entries of the Server widget, using what Meerkat and its plugins offer for the machine.
- **Cinema screen:** a Moonlight stream laid over the screen in the map (Linux with X11; needs the Moonlight plugin).
- **Full screen** straight from the tab (Linux).

**The buttons and the cinema screen need a Laborkarte that serves `/api/bridge/`. The one in this zip does not have it yet**, so with it the map looks and behaves as in 2.0.0.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

Good to know:
- Built and tested by the automatic checks on Linux and Windows. The new buttons, the cinema screen and the full screen were used on one Linux computer; on Windows they have not been tried by hand.

