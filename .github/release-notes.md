The Laborkarte that comes with the plugin can now be shared: invite guests by link into your 3D scene.

New in the Laborkarte (1.27.0):
- **Conference mode.** Press G in the 3D view (or the button "Konferenz") to start a session and copy the invite link. Guests wait until you let them in (J) or refuse them (N), and you can throw anyone out again. Whoever is removed stays out until you make a new link.
- **Guests look around** your scene, can enter the 3D workspace to watch, follow your view there, and see the tracking of a command.
- **A conference platform in space** appears while a session runs: ten seats, a large screen with a whiteboard of four pages (draw, write, sticky notes, paste pictures), a shared web browser and your windows. A short text chat; no sound.
- **From outside your network** an SSH relay to a server of your own with a TLS reverse proxy can be configured.

**Read this before you invite anybody.** Guests read everything you see on the map and in your open terminals, Claude windows and browser windows, including passwords and private things shown there; they cannot type into them. You can pause the transmission or hide single windows. The link inside your own network is plain, unencrypted HTTP. Read [Conference mode](https://github.com/nschmidt34/meerkat-plugin-system-landscape/blob/main/laborkarte/README.md#conference-mode).

**A Laborkarte you have already set up is not updated by the plugin.** Run `laborkarte/deploy/install.sh` (Windows: `install.ps1`) from the folder of the plugin again. Your own files in `.config/laborkarte` are kept.

Needs:
- Meerkat 2.12.0 or later on Linux (X11 or XWayland, Chrome or Chromium, not the snap) or Windows (Edge or Chrome).
- Python 3.9 or newer for the Laborkarte.

Good to know:
- The shell and the 3D workspace exist on Linux only, so on Windows there are no windows to watch.
- The shared web browser of the conference is off on Windows and macOS, because a web page there could start programs of the host.
- Tried on Linux with automated tests, two security reviews of the guest access, headless browsers including Firefox, and one host with one guest on the same computer. Not tried: Windows, macOS, a second physical device, and the relay over the internet.
