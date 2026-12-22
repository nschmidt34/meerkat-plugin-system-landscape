# Conference mode (multiplayer) - design and interface

Target version: card 1.27.0. The host runs a session from their card; guests join with an invite link, look around the
3D scene read-only, sit down in a conference area and work together on a screen in front of the seats.

## Decisions of the owner (do not change them)

* Guests come from the home network **and** from the internet (through a relay with TLS).
* Guests see **everything** the host sees, including the windows of the 3D workspace (terminals, Claude Code, browser
  windows) - read-only. They can never type into, click into, open or close any of them.
* No audio. A short text chat in the room.
* The interface is German, like the rest of the card.

## Two listeners, never mixed

* The card service (port 8790, as before) is the **host** side. New routes are under `POST /api/conf/*` and are guarded
  like the canvas/shell routes (loopback, same user on Linux, `X-LK-Page: 1`, session token in `X-LK-Conf`).
* A **guest listener** (own `ThreadingHTTPServer`, own handler class, default `0.0.0.0:8795`) exists only while a
  session runs. It has an allow-list of routes. It contains no route that reaches shell input, canvas input of the
  host's windows, the bridge, or anything that changes the lab. It never trusts loopback: requests through the relay
  arrive from 127.0.0.1.

Config (`config.json`), all optional:

    "conference": {"port": 8795, "bind": "0.0.0.0", "public_url": "", "relay": null, "block": [], "web": null}

`public_url` must be `https://`, `relay.remote` a loopback or private address of the relay server. `"conference": false` switches the feature off. `relay` = `{"ssh": "<ssh host alias>", "remote": "<addr>:<port>"}`: while a
session runs the service keeps `ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o BatchMode=yes
-R <remote>:127.0.0.1:<port> <alias>` running and ends it with the session.

## Invite, waiting room, guests

* `start` creates an invite code (`secrets.token_urlsafe(24)`). Links: `http://<lan-ip>:8795/#<code>` and, if set,
  `<public_url>/#<code>`. The code sits in the fragment so no proxy logs it.
* `GET /` without a guest cookie serves `web/guest.html` (+ `guest.js`, `guest.css`): name field, join button.
* `POST /api/join {code, name}` -> `{pid, state:"waiting"}`, cookie `lk_guest=<random>; HttpOnly; SameSite=Strict; Path=/`
  (+ `Secure` when `X-Forwarded-Proto: https`).
* `GET /api/me` -> `{state: "waiting"|"admitted"|"denied"|"ended"}`. The host admits each guest with one click.
* Admitted: `GET /` serves `index.html` with `<meta name="lk-guest" content="1">` added to `<head>` (the CSP forbids inline
  script), plus the static files of `web/`, plus the read routes with the same shapes as the card: `/api/topology`,
  `/api/state`, `/api/stream` (SSE), `/api/ticker`, `/api/job/<id>`, `/api/node/<id>`.
* At most 16 guests, names 1-24 printable characters, join attempts rate limited, every POST needs `X-LK-Page: 1`,
  no CORS headers, request bodies limited. Same security headers as the card.
* `stop`, or the service ending, invalidates everything and closes open streams.

## Room API (identical for host and guests)

Host: `POST /api/conf/room/<op>` with `X-LK-Page: 1` and `X-LK-Conf: <token>`; images `GET /api/conf/room/image/<id>` with the same headers.
Guest: `POST /api/room/<op>` with `X-LK-Page: 1` and the cookie; images `GET /api/room/image/<id>`.
The client therefore only differs in base path and headers. Images and frames are fetched with `fetch` and decoded with
`createImageBitmap` (no `<img src>`).

### `poll`

Request `{rev, wait, pos: [x,y,z,yaw,pitch]|null, pointer: [x,y]|null}` (`wait` seconds, 0-2; the server returns at once
when something newer than `rev` exists).

Response:

    {"rev": 12, "full": false, "paused": false, "locked": false,
     "me": {"id": "p2", "host": false, "seat": 3},
     "people": [{"id": "p1", "name": "Alex", "color": "#38bdf8", "host": true, "seat": null, "pos": [..]|null, "pointer": [x,y]|null}],
     "view": {"surface": "board", "page": 0, "window": null, "by": "p1"},
     "web": {"url": "", "open": false},
     "events": [...],                      // when full=false: everything after rev
     "items": [...], "chat": [...],        // only when full=true (first poll, or rev too old)
     "lobby": [{"id": "p3", "name": "..."}]}   // host only

Events: `{"t":"add","item":{}}`, `{"t":"update","item":{}}`, `{"t":"del","id":"i7"}`, `{"t":"clear","page":0}`,
`{"t":"chat","msg":{"by":"p2","name":"..","text":"..","at":0}}`.

Items (board coordinates 1600x900, four pages 0-3):

    {"id":"i7","by":"p2","page":0,"type":"stroke","color":"#111827","width":6,"pts":[[x,y],...]}
    type "line"|"rect"|"ellipse": "a":[x,y],"b":[x,y]
    type "text"|"note": "x","y","text" (<=500)
    type "image": "x","y","w","h","image":"<image id>"
    "marker" is a stroke with "alpha": 0.35

### `op` (request `{op, ...}`, response `{ok:true, rev, id?}` or an HTTP error with `{error}`)

`seat {seat: 0-9}` (one person per seat), `stand {}`, `add {item}` (server sets id and by), `update {id, patch}`,
`del {id}`, `clear {page}`, `view {view:{surface:"board"|"web"|"window", page, window}}`, `chat {text}`.
Host only: `lock {on}` (while locked only the host draws, switches and uses the web), `pause {on}` (guests get no windows,
no state updates and no room content; they see "pausiert"), `admit {pid, ok}`, `kick {pid}`, `hide {window, hidden}`.
Drawing, switching and the web need a seat (the host always may).

`shooter {on}` and `shot {w: "mg"|"rail", to: [x,y,z], hit: id|null}` belong to a hidden just-for-fun feature
(`web/c3shoot.js`). A shot changes nothing in the room: the service checks it (types, limits, rate, seen as origin the
camera position it already knows) and passes it in `poll` (`shots`) only to participants who switched the mode on
themselves; only they can be hit, and only they learn who else takes part.

### `upload`

Raw body, `Content-Type` image/png|jpeg|gif|webp, at most 5 MiB, 100 MiB per session; the type is checked by its magic
bytes, SVG is refused. Response `{id}`; then `op add` with an image item.

### `windows`, `screen`, `frames` - the host's windows, read-only

* `windows {}` -> `{"windows":[{"id":"s3","kind":"claude"|"shell"|"web","title":"Claude 1","slot":0|null,"cols":118,"rows":34,"hidden":false}]}`.
  Guests never get hidden ones. Covers the open shells of `lk/shell.py` and the open canvases of `lk/canvas.py`
  (workspace and city).
* `screen {id, seq, wait}` -> the same shape as `Session.view` (`seq, alive, rows?, back?, cursor?`). No scroll-back for
  guests. Reading must not keep a shell alive (`used` stays untouched).
* `frames {want: {id: seen}}` -> the same binary format as `lk/canvas.py` `frames`. Includes the id `conf-web` (below).
  Reading a host canvas must not resize, navigate or type.

### `web` - a browser for the room

`web {action:"open", url}`, `{action:"nav", nav:"back"|"forward"|"reload"|"goto", url?}`, `{action:"input", events:[...]}`
(event format of `canvas.cdp_input`), `{action:"close"}`. Picture through `frames` with id `conf-web`.

This browser is driven by guests from the internet, on the host's machine, so it is **not** the host's canvas browser:

* own throw-away profile (new per session, deleted after it), no logins of the host;
* every connection goes through a filtering HTTP proxy of the service (loopback, stdlib only): only hosts whose **all**
  resolved addresses are public (no loopback, private, link-local, CGNAT 100.64/10, multicast, reserved, unspecified,
  IPv4-mapped/6to4/NAT64 forms of those); the proxy connects to the very address it checked (no second lookup);
* Chrome flags: `--proxy-server`, `--proxy-bypass-list=<-loopback>`, `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`,
  `--disable-quic`; downloads denied; only http/https (`canvas.check_url`).

The card on loopback trusts processes of the same user, so a page in this browser that reached `127.0.0.1:8790` would get a
shell. That must be impossible, also through redirects, DNS rebinding, service workers, WebSockets and popups.

## Host session routes

`POST /api/conf/session {}` -> `{available, active, token, links:{lan, public}, relay:{state, error}, port}` (the token is
needed for everything else, like the shell token). `POST /api/conf/start {name}`, `POST /api/conf/stop {}`.

## Client (web/)

* New modules `web/conf.js` (API, session panel of the host, room UI), `web/c3konf.js` (the conference area in the 3D
  scene), `web/conf.css`, `web/guest.html|js|css`. Keep edits to existing files small.
* HUD button "Konferenz". Host: panel with start (first a clear warning: guests read all open terminals, Claude windows
  and browser windows, including passwords or private things shown there), the two links with copy buttons, waiting
  room with "Reinlassen"/"Ablehnen", participants with "Rauswerfen" (asks first), "Übertragung pausieren", per window "verbergen",
  "Sitzung beenden". A visible marker while a session runs.
* The host can run a session without the panel, from inside the scene (`web/confhud.js`, host only): the key G or the
  button "Konferenz" open a card in the middle of the picture; the platform appears only while a session runs, and then
  its screen and its sign open the card too (start with
  the same warning, invite link with copy button, waiting room, participants, "Neuer Link", end). While somebody knocks, J lets them in
  and N refuses them, also with the pointer locked and in fullscreen; inside the 3D workspace, where keys go to the
  terminals, it is Alt+Shift+J and Alt+Shift+N. Clicking a participant's figure or name (also under the crosshair), or
  "Rauswerfen" in the people list of the seat view, asks and then removes them.
* The conference area belongs to the space station setting (look at how `c3kino.js` adds its ship and seat): a platform
  with 10 seats in an arc and a large screen in front. Participants appear as small figures with name labels: seated ones
  on their seat, others where their camera is (positions come from `poll`).
* Click on a free seat: the camera is held there (mouse/WASD no longer move it). Seated, the screen fills the view as a
  2D overlay aligned with the 3D screen. Switching like in the 3D workspace: A/D or arrow keys (and tabs on top) go through
  "Whiteboard 1-4", "Web", and the host's windows ("Fenster"). "Folgen" (default on) shows what the last presenter
  switched to; switching yourself with the toggle "für alle" on sends `view`, otherwise only your own view changes and
  "Folgen" goes off. Esc or right click stands up.
* Whiteboard tools: pen, marker, line, rectangle, ellipse, text, sticky note, eraser (deletes items), image paste (Ctrl+V
  via the `paste` event, works on plain http) and drag&drop and file button, move/resize images and notes, undo own last
  item, clear page (with confirm in the page, no browser dialogs), laser pointer for others.
* Web surface: address line, back/reload, mouse, wheel and keyboard forwarded; only for seated participants (and not while
  locked).
* Guest mode (`meta[name=lk-guest]`): no control that changes anything (shell buttons, "Leinwände", bridge actions,
  shell/workspace calls are not there at all). The 3D workspace opens read-only and shows the host's windows. Everything
  else (map, free flight, details) works as for the host.
* All names, chat texts, titles go into the DOM with `textContent` or are drawn on canvas; never `innerHTML`.

## Guests in the 3D workspace and in tracking mode (owner: guests may enter the workspace, watch, and see the tracking)

Guests enter the workspace like the host does (portal in the scene, HUD button, key), read-only, and see the same ring of
windows in the same places, live. With "Gastgeber folgen" (default on) their view turns to the window the host is looking
at and shows whether the host is typing there; switching with A/D/W/S or a click turns following off.

* The host's client sends `ws` in `poll`:
  `{"open": bool, "slot": 0-17, "typing": bool, "windows": {"<slot>": "<window id>"}, "trace": null | {...}}` (`null` when
  neither the workspace nor a trace is on). Slot = row*6+col (row 0 Claude, 1 shell, 2 browser).
* `poll` returns it to everyone as `host_ws` (guests: without hidden windows), and each person has
  `"at": "room"|"map"|"workspace"`. The host also polls while a session runs and the workspace is open. The host sees
  how many are in the workspace ("2 sehen zu").
* A hidden window keeps its place in the ring for guests and reads "verborgen"; nothing of its content or title is sent.

### Tracking mode ("Verfolgen", `web/wstrace.js`)

* While the host's trace runs, `ws.trace` = `{"n": <counter>, "kind": "shell"|"claude", "text": "...", "session": "<claude
  session id>"|null, "t": <seconds>, "slot": 3, "local": "<node id>", "follow": bool}`; `null` again when it is closed.
* Following guests (in the workspace or on the map) get the same camera flight, path, step list and command/answer card,
  run by their own `showTrail` with their own data: screens via `screen`, the Claude events via `/api/job/`, targets via
  the room op `route {text}` -> `{targets, comps}` (read-only, same answer as `/api/shell/route`). Guests who are seated in
  the conference or have turned following off are not moved; they see a small offer "Gastgeber verfolgt einen Auftrag -
  mitfliegen". When the host's trace ends and the host is back in the workspace, following guests return there too.
* A trace from a hidden window is not sent to guests at all. Nor is it while paused.

## Interface details (fixed by the server, `lk/conf.py`, `lk/guest.py`, `lk/room.py`)

* **Paths.** Room calls are `POST <base>/<name>` with name `poll`, `op`, `upload`, `windows`, `screen`, `frames`, `web`, `route`
  (`<base>` = `/api/conf/room` for the host, `/api/room` for guests). `route` is its own path, not an `op`. JSON bodies need
  `Content-Type: application/json`, `upload` the image type.
* **Errors** are an HTTP status with `{"error": "<German text>"}`: 400 bad request, 401 host token, 403 not allowed (no seat,
  locked, not admitted), 404 unknown or gone (also a hidden window), 409 conflict (seat taken), 410 session over
  (`"state": "ended"`), 413 too big, 415 wrong image type, 423 paused (`"paused": true`), 429 too many.
* **Host session routes** answer only over `http://127.0.0.1:<port>` (not `localhost`), like the shells. With
  `"conference": false` they do not exist (404). `links.lan`/`links.public` are `null` while no session runs; `relay.state` is
  `off`, `connecting`, `up` or `error`.
* **Guest page before admission** may load only `/`, `/guest.js`, `/guest.css` and `/api/me`: `guest.html` must get along with
  these two files (no other stylesheet, script, image or font).
* `GET /api/me` -> `{state, pid, name}`; without a cookie 401 `{"state":"none"}`, with a cookie of an earlier session
  `{"state":"ended"}`. `POST /api/join` with a valid cookie returns the existing participant. After `stop` the guest port
  answers 410 / `{"state":"ended"}` for a moment and then closes: treat a failing connection as ended, too.
* **`poll`** also takes `at`: `"room"|"map"|"workspace"` (else derived from the seat). The response always carries
  `web: {url, open}` and `host_ws`. A guest who has not polled, streamed or called anything for 30 s loses the seat and
  leaves the list until the next call. While paused a guest gets `rev: 0`, no `pos`/`pointer`, `events: []` and no items:
  keep sending `rev: 0`, the first poll after the pause is a full one.
* **`host_ws` for guests** has hidden windows removed from `windows`, an extra `"hidden": [slot, ...]` (those places read
  "verborgen"), `trace: null` for a hidden window and `typing: false` there.
* **Items.** `color` is `#rrggbb`, `width` 1-100, optional `alpha` 0.05-1; `text`/`note` may also carry `w`, `h`, `size`
  (8-200) and `width` (the font size of the client follows it). Unknown fields are dropped. A patch in `update` changes position, size, text, color, width, alpha and points, never
  `type`, `page`, `image` or `by`. Every seated participant may change and delete any item.
* **`windows`** entries: `{id, kind, title, slot, cols, rows, hidden}`, browser windows also `url`. Titles are
  `Claude N`, `Kommandozeile N`, `Browser N`, `Shell <node>`.
* **`screen`** `wait` at most 10 s. **`frames`** `{want, wait}` with `wait` 0-5 s (default 1); unknown, hidden or closed
  ids (also `conf-web` without a page) come back in `gone`; `info` covers only the ids asked for.
* **`web`** response `{ok, rev, editable?}`; `editable` after a mouse release, like the canvases.
* **Hiding** covers the window id and its place (slot): a window opened later in that place is hidden too, a browser
  window that is not yet assigned to a place counts as hidden while a browser place is hidden. For the host, `windows`
  also returns `closed: [{id, kind, title, slot}]` (hidden, not open); `hide {window: id, hidden: false}` shows both.
* **Hidden terminals and Claude:** while any terminal window is hidden, guests get only Claude sessions that belong to a
  visible Claude window (map, stream, ticker, job and node views, tracking), since `/clear`, `/resume` or `claude` in a
  command line start sessions nobody reports. The sessions recorded for hidden windows are always left out.
* **Paused:** `/api/state`, `/api/ticker`, `/api/job/`, `/api/node/` answer 423, the stream only sends `: pause` comments;
  `/api/topology` stays. What was logged during a pause (also the result of a command that ran into it) stays out of the
  guests' ticker and job events afterwards; jobs that worked during a pause show only texts logged after it, and a traced
  input typed during a pause is not sent.
* **Guest topology** is the card's without the `meerkat` addresses of the nodes.
* **Joining:** 10 attempts a minute per source (behind the relay the last `X-Forwarded-For` entry, which the proxy must
  set); wrong codes also share 60 a minute, so strangers cannot lock invited people out. At most 3 waiting per source.
  Names of the host or of another participant (compared without case, width and extra spaces) and "Gastgeber" are refused
  (409). Who is turned down or removed stays out, by cookie and by source (403).
* **New link:** `POST /api/conf/newlink {}` (like `start`) returns the session info with a new code; bans are lifted,
  people waiting with the old link are dropped, admitted guests stay.
* **Limits of the guest port:** every request has absolute deadlines for headers (20 s, admitted guests including idle
  75 s), body (20 s, uploads 60 s) and answer; only an admitted guest's `/api/stream` has none. Bodies of strangers are
  not read beyond 64 KiB. Per address 24 unauthenticated connections (from loopback 160), per source 8 such requests at
  a time, per guest 40 connections and 12 `/api/` requests at a time, one `poll` answer at a time. Removing a guest cuts
  their connections. Headers with defects or blanks in a name, and any body on `GET`, are answered with 400.
* **Board:** all items together at most 2 MiB as JSON ("die Tafel ist voll").
* **Pictures:** every frame of a GIF or WebP must lie inside the stated size (at most 500 frames); the client checks the
  decoded size again.
* **Conference browser:** IPv4 only (devices in a home network have public IPv6 addresses); addresses of this computer and
  of networks it has a route to (all routing tables) are refused even if they are public, and with a relay also the own
  public address (learned once from the relay server's `$SSH_CLIENT`). Optional `"block": ["<address or net>", ...]` in
  `"conference"` for further ones.
* **Links to programs** (`mailto:` and the like): caught under Linux by stand-ins for `xdg-open` and friends first in the
  browser's `PATH`; no switch or preference of Chromium prevents them. On Windows and macOS the conference browser is off
  unless `"web": true`. Looked at again for Windows (Chromium's source, December 2026): `GetBlockState` in
  `external_protocol_handler.cc` returns "do not block" for `mailto` before it reads a preference of the profile, and
  `platform_util_win.cc` starts the handler with `ShellExecute` inside the browser. What is left would be a policy in the
  registry (all of the user's browser) or containing the whole browser; a `sandbox` header added over DevTools was not
  taken, as it cannot be shown to cover every way into such a link. That the headless browser does launch such a
  link is known from Linux, where the self-test relies on it; nothing of this was tried on a Windows computer.
* **Keys:** only typing, editing and moving (no function keys, no Alt, with Ctrl only a, y, z and cursor keys, no
  clipboard shortcuts); key codes are set by the service. Paste arrives as `text`. A closed or crashed page ends the
  browser; `web.open` is then false and the next `open` starts a new one.
* **Before the first page** the browser must send loopback and unknown names to the filter, send nothing via WebRTC from
  a cross-site frame, and (Linux) hand a `mailto:` link to the stand-in; otherwise the web stays off.

## Conventions

Python 3.9+, standard library only, Linux and Windows from one code base (on Windows there are no shells; the conference
still works). No new external JS libraries, no CDN. German comments and UI texts, matching the existing style and density.
Tests: `python3 -m unittest discover -s tests` in `laborkarte/`.
