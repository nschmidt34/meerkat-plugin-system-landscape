# The bridge to Meerkat

The page of the map can ask for things to be done: wake, shut down, restart, open a shell, run a menu entry, start a
stream. The service does none of this itself. The [System-Landscape-Plugin](https://github.com/nschmidt34/meerkat-plugin-system-landscape)
in [Meerkat](https://github.com/dominique-boerner/meerkat) asks the service what the page wants and does it with what
Meerkat and its plugins offer for that machine at that moment. The service only passes messages on.

    page  --POST /api/bridge/state, /call-->  service  <--POST /api/bridge/poll--  plugin in Meerkat

The plugin does this only while its setting "Die Karte darf Aktionen ausführen" is on (off by default). Without a
plugin that asks, `state` says `{"available": false}` and the page shows no button.

## Who may talk to it

Only programs on the computer of the service: every endpoint wants a loopback connection and exactly one loopback `Host`
header with the port of the service. Requests with the headers of a reverse proxy are refused. A key for `--lan` does not
open the bridge.

| Endpoint | Caller | What it has to show |
|---|---|---|
| `POST /api/bridge/poll` | the plugin | the header `X-LK-Bridge` with the key from `~/.config/laborkarte/bridge.key`; no `Origin` header (a browser always sends one) |
| `POST /api/bridge/state` | the page | its own `Origin`, `Content-Type: application/json`, the header `X-LK-Page: 1`; on Linux the connection has to belong to the user of the service |
| `POST /api/bridge/call` | the page | the same, and the header `X-LK-Token` with the token from `state` (new at every start of the service) |

The key is created at the first start of the service, readable by its user only (mode 0600), and reused afterwards. It is
in `.config/laborkarte/` of the home folder on Windows too, not in `%APPDATA%`, because that is where the plugin looks.

**Limits of this protection.** A program that runs as your user can read the key and can do all of this anyway. On
**Windows** the service cannot tell which user a connection belongs to: while the switch of the plugin is on, another
user of the same computer who imitates the page can use the buttons. Do not switch it on there on a shared computer.
Whether somebody clicked is the word of the page.

`"bridge": false` in `config.json` switches the bridge off; the demo mode never has it.

## Which machine is which node

The plugin sends the machines of Meerkat's list. A node of the topology belongs to a machine if

1. its key `meerkat` is the name or the address of the machine (a node with this key matches only that way; `""` excludes
   it), otherwise
2. `probe.alias`, `probe.addr`, `probe.ping` or `label` of the node is the name or the address. A node with a `local`
   probe also matches `127.0.0.1`, `localhost` and `::1`.

Upper and lower case do not matter. A node has at most one machine.

## Plugin: `poll`

Request (the plugin repeats it all the time; at most 256 KiB and 64 machines):

```json
{"v": 1,
 "machines": [{"id": "…", "name": "gpubox", "address": "192.0.2.20",
               "actions": [{"key": "WidgetId/ActionId", "title": "Shut down …", "chooser": false}],
               "terminal": true,
               "menu": [{"i": 0, "title": "games", "ask": true}]}],
 "screen": {"state": "none", "title": "", "text": ""},
 "results": [{"id": 1, "ok": true, "message": "…", "details": null, "choices": null, "confirm": null}]}
```

Reply, held for up to one second while there is nothing to do:

```json
{"commands": [{"id": 2, "op": "run", "machine": "…", "action": "WidgetId/ActionId", "choice": null}],
 "online": {"<machine id>": true}}
```

| `op` | Fields | Result expected |
|---|---|---|
| `choices` | `machine`, `action`, `choice` | `choices: [{id, title, hint}]`, `message`, `details` |
| `confirm` | `machine`, `action`, `choice` | `confirm: {title, message, button}` or `null` if the action asks nothing |
| `run` | `machine`, `action`, `choice` | `ok`, `message`, `details` |
| `terminal` | `machine` | `ok`, `message` |
| `menu` | `machine`, `i` | `ok`, `message` |
| `screen` | `rect: {x, y, w, h, vw, vh}` (CSS pixels of the page), `visible`, `watch` | none |
| `open` | `url` (only http and https): a link clicked in the tab, to be opened in the user's browser | `ok`, `message` |
| `server` | `machine`: show the page of the Server widget; a machine the widget watches is sent with `"server": true` | `ok`, `message` |
| `stream-stop` | | `ok`, `message` |

The service passes on only actions and menu entries that the plugin offers at that moment. A command the plugin has not
fetched when the page gives up (60 seconds) is taken back.

The `screen` of the request says what is on the cinema screen: `state` is `none`, `starting`, `live` or another word of
the plugin, `title` the name of the stream, `text` a message for the page.

`watch` is `true` with `visible: false` while the page looks at the running stream from the side: the window then stays
out of sight and the page draws the picture itself. It asks its own service for it (`/api/canvas/stream`, the token of
the canvases, only the same user of the computer), which reads the window of Moonlight from the X server, on Windows with
`PrintWindow`, and there only a window of `moonlight.exe` of that user.

## Page: `state` and `call`

`state` answers `{"available": false}` while no plugin has asked for ten seconds, otherwise

```json
{"available": true, "token": "…", "screen": {"state": "none", "title": "", "text": ""},
 "nodes": {"<node id>": {"machine": "…", "online": true, "actions": [], "terminal": true, "menu": []}}}
```

`call` takes `{"op": …, "node": "<node id>", "action": …, "choice": {"id": …, "title": …}, "i": …}` (for `screen`: `rect`,
`visible` and `watch`) and answers with the result of the plugin, or `{"error": …}` with status 400 (bad request), 401 (old
token), 403 (not allowed) or 409 (not offered, or Meerkat does not answer).

## The buttons and the cinema screen

`web/bridge.js` adds the buttons to the panel of a machine and asks before anything that the plugin marks so. In the
space station setting of the 3D view a stream has a screen of its own: a ship docks at the machine that streams (or
stays at the node with `"cinema": true`), and the window of Moonlight is laid over its screen (Linux with X11, and
Windows). Seen from the side, the screen shows the picture of
the stream as part of the scene (Linux with X11 or XWayland, and Windows).

## Starting a stream: waiting for the machine

A machine that has just booted often answers before it can deliver a picture (Sunshine on Windows while the login is still
running), and a stream started then fails. `config.json` can name a check per node, `"stream_ready": {"gpubox":
["/path/to/check", "argument"]}`. The service runs it before a stream action of that node and waits as long as it ends with
exit code 3, at most 60 seconds. Every other exit code and every error starts the stream at once. If a stream that the page
started ends within 40 seconds without anybody having stopped it, the page starts it once more.

## Outside Meerkat

Only the tab of the plugin puts the window of Moonlight onto the screen. In an ordinary browser the page draws the picture
itself, also from the seat. On KDE, if the window of Moonlight stays a window of its own and lies over the browser window of
the card for a few seconds while the page draws that picture, the service raises the browser window once (`lk/stream.py`).
