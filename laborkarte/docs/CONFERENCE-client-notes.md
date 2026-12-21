# Conference mode: notes from the web client

What the client in `web/` does where `CONFERENCE.md` leaves room. Checked against the service at `95224c5`.

## Files

`conf.js` (session, panel, poll loop, following), `confboard.js` (shared screen: whiteboard, web, host windows),
`c3konf.js` (platform, seats, figures in the scene), `confhud.js` (the host's card and keys inside the scene), `conf.css`, and the door page `guest.html` / `guest.js` / `guest.css`.

## Use of the interface

* `poll`: `rev: -1` first, `rev: 0` while paused. `wait` is 0 (first call, or a laser pointer is in use), 0.4 s with
  others present, else 1.5 s.
* `ws` from the host is also sent while the workspace is closed, as long as windows exist, so that a guest can walk into
  the workspace and find every window in its place. Guests send `{"open": true}` while in the workspace; the service
  ignores it (`at` is enough).
* `pointer` carries no surface or page. The client sends it only with the laser tool on a whiteboard page that is the
  shared one, and draws the others' pointers only while showing the shared view. If pointers should ever work on a
  private page too, the field needs `surface` and `page`.
* `trace.n` is a counter seeded from the clock (mod 1e9), so reloading the host page does not repeat numbers.
* `windows` is not called by a guest while paused (it would answer 423).
* `text`/`note`: the font size follows `width`; notes also send `w` and `h`.
* `/api/me` answers `denied` for a removed guest as well; the wording on the door page covers both cases.
* `guest.html` has an empty `data:` icon so that nothing beyond the four paths allowed before admission is requested.
* "Follow the host" is per page load, not stored: somebody who once turned by himself follows again next time.

## Not covered by the client

* VR: no seats or conference screen controls.
* The conference room exists only in the space station setting; going there switches the setting.

## Seen while testing, no change in `lk/` from this side

* Where Chrome cannot use its own sandbox (Ubuntu 23.10+ with AppArmor restricting user namespaces, a browser not from
  the distribution), opening a web page in the conference fails with "Browser antwortet nicht (Browser.getVersion)".
  The message does not say why.
