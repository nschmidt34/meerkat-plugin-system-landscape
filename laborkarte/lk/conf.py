"""Konferenz-Modus (docs/CONFERENCE.md): Sitzung, Einladung, die Raum-API und die Wege des Gastgebers unter /api/conf/ auf der Karte.

Zwei Zugaenge, nie gemischt: der Gastgeber kommt ueber die Karte (nur 127.0.0.1, derselbe Benutzer, Sitzungsschluessel, wie bei den Shells),
die Gaeste ueber einen eigenen Lauscher (lk/guest.py), den es nur waehrend einer Sitzung gibt. Beide landen in Session.api.
Die Fenster des Gastgebers (Terminals, Leinwaende) werden hier nur gelesen: es gibt von hier keinen Weg zu ihrer Eingabe.
Regel fuer alles, was Gaeste lesen und dabei warten kann: erst holen, dann pruefen (pausiert? verborgen? noch zugelassen?), dann senden."""
import ipaddress
import json
import secrets
import struct
import threading
import time
from urllib.parse import urlsplit

from . import canvas, relay
from . import kalender as kalender_mod
from . import termine as termine_mod
from .canvas import CanvasError
from .confweb import ID as WEB_ID, ConfWeb, own_address
from .paths import expand
from .proxy import Guard
from .room import MAX_IMAGE, Room, RoomError, bad, clean_name, number, whole
from .util import short

DEFAULT_PORT = 8795
MAX_BODY = 256 * 1024
WS_SLOTS = 18               # web/workspace.js: Reihe*6 + Spalte (Claude, Kommandozeile, Browser)
WEB_SLOTS = range(12, WS_SLOTS)
POLL_WAIT_S = 10            # so lange wartet eine Abfrage, bis die vorige desselben Gasts gesendet ist
# dorthin darf die Weiterleitung auf dem Server binden: nur dort, wo nicht das ganze Internet unverschluesselt herankommt
INSIDE = [ipaddress.ip_network(n) for n in ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "::1/128", "fc00::/7")]


def settings(cfg, card_port):
    """Die Angaben "conference" der Konfiguration, geprueft; None, wenn die Konferenz ausgeschaltet ist."""
    raw = cfg.get("conference")
    if raw is False:
        return None
    raw = raw if isinstance(raw, dict) else {}

    def warn(text):
        print(f"laborkarte: Konferenz: {text}", flush=True)

    out = {"port": DEFAULT_PORT, "bind": "0.0.0.0", "public_url": "", "relay": None, "block": [],
           "countdown_weapons": raw.get("countdown_weapons") is True}     # Farbkleckse im Termin-Countdown: ab Werk aus
    port = raw.get("port", DEFAULT_PORT)
    if type(port) is not int or not 0 <= port < 65536 or port == card_port and port:
        warn(f'"port" ist unzulaessig, die Konferenz bleibt aus.')
        return None
    out["port"] = port
    if raw.get("bind"):
        out["bind"] = str(raw["bind"])
    url = str(raw.get("public_url") or "").strip().rstrip("/")
    if url:
        u = urlsplit(url)
        if u.scheme == "https" and u.hostname and not u.query and not u.fragment and url.isprintable() and " " not in url:
            out["public_url"] = url
        else:
            warn('"public_url" muss mit https:// beginnen (ueber http waeren Einladungscode und Bildschirme mitzulesen), sie wird nicht verwendet.')
    if raw.get("relay"):
        if not relay.valid(raw["relay"]):
            warn('"relay" braucht {"ssh": "<Name>", "remote": "<Adresse>:<Port>"}, sie wird nicht verwendet.')
        elif not inside(raw["relay"]["remote"]):
            warn('"relay": "remote" muss auf dem Server eine innere Adresse sein (127.0.0.1:<Port> oder eine private), davor gehoert TLS; '
                 'sie wird nicht verwendet.')
        else:
            out["relay"] = {"ssh": raw["relay"]["ssh"], "remote": raw["relay"]["remote"]}
    for net in raw.get("block") or []:            # weitere Ziele, die der Browser der Konferenz nie erreichen soll (z. B. die eigene feste Adresse)
        try:
            out["block"].append(str(ipaddress.ip_network(str(net), strict=False)))
        except ValueError:
            warn(f'"block": {net!r} ist keine Adresse und kein Netz; die Konferenz bleibt aus.')
            return None
    return out


def inside(remote):
    """Bindet "-R <remote>" nur auf dem Server selbst oder in einem privaten Netz? Nur ein Port heisst: Loopback."""
    host, sep, _ = remote.rpartition(":")
    host = host.strip("[]")
    if not sep or host == "localhost":
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(ip.version == n.version and ip in n for n in INSIDE)


def lan_address(bind):
    return bind if bind not in ("0.0.0.0", "", "::") else own_address()


def workspace_note(ws):
    """Arbeitsplatz und Verfolgung des Gastgebers in Worten, fuers Protokoll: nie, was getippt wurde."""
    trace = ws and ws.get("trace")
    return ("im Arbeitsplatz" if ws and ws.get("open") else "nicht im Arbeitsplatz") + (f", Verfolgung {trace['n']} ({trace['kind']})" if trace else ", keine Verfolgung")


def clean_workspace(v):
    """Was der Gastgeber in "poll" ueber Arbeitsplatz und Verfolgung sagt, nur mit den bekannten Feldern."""
    if v is None:
        return None
    if not isinstance(v, dict):
        raise bad()

    def text(t, n):
        if not isinstance(t, str) or len(t) > n:
            raise bad()
        return t

    windows = v.get("windows") or {}
    if not isinstance(windows, dict) or len(windows) > WS_SLOTS or not all(k.isdigit() and k == str(int(k)) and int(k) < WS_SLOTS for k in windows):
        raise bad()
    trace = v.get("trace")
    if trace is not None:
        if not isinstance(trace, dict) or trace.get("kind") not in ("shell", "claude"):
            raise bad()
        session = trace.get("session")
        trace = {"n": whole(trace.get("n"), 0, 2 ** 53), "kind": trace["kind"], "text": text(trace.get("text", ""), 4000),
                 "session": None if session is None else text(session, 64), "t": number(trace.get("t", 0), 0, 9e11),
                 "slot": whole(trace.get("slot"), 0, WS_SLOTS - 1), "local": text(trace.get("local") or "", 64), "follow": trace.get("follow") is True}
    return {"open": v.get("open") is True, "slot": whole(v.get("slot", 0), 0, WS_SLOTS - 1), "typing": v.get("typing") is True,
            "windows": {k: text(w, 40) for k, w in windows.items() if w is not None}, "trace": trace}


class Session:
    """Eine laufende Konferenz: Raum, Einladung, Browser, Weiterleitung, Lauscher."""

    def __init__(self, conf, host_name, code=None):
        self.conf, self.app = conf, conf.app
        self.opened, self.auto = time.time(), None      # auto: Titel des Termins, fuer den die Karte selbst geoeffnet hat
        self.until = 0                                  # nur selbst geoeffnet: Ende des Termins, fuer den sie offen ist
        self.room = Room(host_name)
        self.code = code or secrets.token_urlsafe(24)
        self.ready = threading.Event()          # gesetzt, wenn alle zu sperrenden Adressen bekannt sind
        self.ready.set()
        self.web = ConfWeb(self.app.cfg, conf.card_port, on_change=self.room.bump, guard=Guard(conf.settings["block"]), ready=self.ready)
        self.server = self.relay = None
        self.held = threading.local()
        self.turns, self.lock = {}, threading.Lock()
        self.tainted = set()                    # Auftraege, die waehrend einer Pause etwas getan haben

    def learn_address(self, settings, agent):
        """Die eigene oeffentliche Adresse vom Server der Weiterleitung erfragen: sie (der eigene Router) darf der Konferenz-Browser nie erreichen."""
        self.ready.clear()

        def run():
            try:
                address = relay.client_address(settings, agent)
                if address:
                    self.web.guard.block(address)
                else:
                    print('laborkarte: Konferenz: die eigene öffentliche Adresse ließ sich nicht ermitteln; bitte unter "block" eintragen.', flush=True)
            finally:
                self.ready.set()

        threading.Thread(target=run, name="konferenz-adresse", daemon=True).start()

    def close(self, wait=1.5):
        self.room.close()
        self.web.gone = True
        if self.relay:
            self.relay.stop()
        if self.server:
            self.server.close_after(wait)
        if wait:
            threading.Thread(target=self.web.close, args=(True,), daemon=True).start()
        else:
            self.web.close(True)

    # ------------------------------------------------------------ Fenster des Gastgebers (nur lesen)
    def _hidden(self):
        """(verborgene Kennungen, verborgene Plaetze). Verborgen bleibt beides: auch was spaeter auf dem Platz aufgeht."""
        with self.room.cond:
            return set(self.room.hidden), {e["slot"] for e in self.room.hidden.values() if e["slot"] is not None}

    def _ws_slots(self):
        ws = self.room.host_ws or {}
        return {wid: int(slot) for slot, wid in ws.get("windows", {}).items()}

    def windows(self):
        slots, (ids, places) = self._ws_slots(), self._hidden()
        out = []
        shells, canvases = self.app.shells, self.app.canvases
        if shells:
            for sid, meta, cols, rows in shells.listing():
                slot = meta.get("slot")
                if slot is None:
                    node = self.app.topo.nodes.get(meta.get("node"), {})
                    kind, title = "shell", f"Shell {node.get('label', '')}".strip()
                else:
                    kind = meta.get("kind", "shell")
                    title = f"{'Claude' if kind == 'claude' else 'Kommandozeile'} {slot % 6 + 1}"
                out.append({"id": sid, "kind": kind, "title": title, "slot": slot, "cols": cols, "rows": rows, "claude": meta.get("claude_session"),
                            "hidden": sid in ids or slot in places})
        if canvases:
            for cid, url, title in canvases.listing():
                slot = slots.get(cid)
                name = f"Browser {slot % 6 + 1}" if slot is not None else (title or urlsplit(url).netloc or "Browser")[:200]
                # noch keinem Platz zugeordnet, waehrend ein Browser-Platz verborgen ist: im Zweifel verborgen
                hidden = cid in ids or (slot in places if slot is not None else any(p in WEB_SLOTS for p in places))
                out.append({"id": cid, "kind": "web", "title": name, "slot": slot, "cols": None, "rows": None, "url": url[:4096], "hidden": hidden})
        for w in out:
            if w["hidden"] and w.get("claude"):
                self.room.note_session(w["id"], w["claude"])
        return sorted(out, key=lambda w: (w["slot"] is None, w["slot"] or 0, w["id"]))

    def is_hidden(self, wid):
        ids, places = self._hidden()
        return wid in ids or bool(places) and any(w["id"] == wid and w["hidden"] for w in self.windows())

    def session_filter(self):
        """-> Funktion: Sitzungs-Kennung -> muss vor Gaesten verborgen bleiben (Karte, Auftragsfluss, Einzelansicht, Verfolgung).

        Solange ein Terminal verborgen ist, kann darin jederzeit eine neue Claude-Sitzung entstehen (/clear, /resume, claude in einer
        Kommandozeile), die nirgends gemeldet wird. Dann sehen Gaeste nur Sitzungen, die nachweislich zu einem sichtbaren Fenster gehoeren."""
        open_windows = self.windows() if self.room.hidden else []
        with self.room.cond:
            recorded = set().union(*self.room.hidden_sessions.values()) if self.room.hidden_sessions else set()
            strict = any(e["kind"] != "web" for e in self.room.hidden.values())
        if not strict:
            return recorded.__contains__
        shown = {w["claude"] for w in open_windows if w.get("claude") and not w["hidden"]} - recorded
        return lambda sid: sid not in shown

    def workspace_for(self, person):
        ws = self.room.host_ws
        if ws is None or person.host:
            return ws
        ids, places = self._hidden()
        known = {int(slot): wid for slot, wid in ws["windows"].items()}
        listed = self.windows()
        gone = places | {slot for slot, wid in known.items() if wid in ids} | {w["slot"] for w in listed if w["hidden"] and w["slot"] is not None}
        blocked = ids | {w["id"] for w in listed if w["hidden"]}
        trace = ws["trace"]
        if trace:
            unsure = ids and trace["slot"] not in known and all(w["slot"] != trace["slot"] for w in listed)
            if (trace["slot"] in gone or unsure or self.room.during_pause(trace["t"])
                    or trace["session"] is not None and self.session_filter()(trace["session"])):
                trace = None
        return {"open": ws["open"], "slot": ws["slot"], "typing": ws["typing"] and ws["slot"] not in gone,
                "windows": {s: w for s, w in ws["windows"].items() if w not in blocked and int(s) not in gone},
                "hidden": sorted(gone), "trace": trace}

    # ------------------------------------------------------------ was Gaeste von der Karte lesen: ohne Verborgenes und ohne die Pausen
    def guest_events(self, events):
        hides, out = self.session_filter(), []
        claude = self.app.claude
        for e in events:
            t, dur = e.get("t", 0), e.get("dur") or 0
            if self.room.during_pause(t - dur if e.get("type") == "result" else t, t if e.get("type") == "result" else t + dur):
                continue
            if e.get("job"):
                with claude.lock:
                    job = claude.jobs.get(e["job"])
                    if job is None and self.room.hidden or job is not None and hides(job.sid):
                        continue
                    if job is not None and job.kind == "agent" and self._paused_work(job):
                        e = dict(e, name="Agent")
            out.append(e)
        return out

    def guest_jobs(self, jobs):
        hides = self.session_filter()
        return [self.guest_job(j) for j in jobs if not hides(j["sid"])]

    def _paused_work(self, job):
        """Hat dieser Auftrag waehrend einer Pause etwas getan? Einmal festgestellt, bleibt es (nur unter app.claude.lock aufrufen)."""
        if job is None or not self.room.pauses:
            return False
        if job.id not in self.tainted:
            paused = self.room.during_pause
            events = job.events
            if paused(job.last_ts) or job.started and paused(job.started) or any(paused(e["t"], e["t"] + (e.get("dur") or 0)) for e in events) \
                    or len(events) == events.maxlen and any((job.started or 0) <= b and events[0]["t"] > a
                                                             for a, b in self.room.pauses if b is not None):    # Verlauf schon weggerutscht
                self.tainted.add(job.id)
        return job.id in self.tainted

    def guest_job(self, d):
        """Eine Zusammenfassung (oder Einzelansicht) ohne die Texte, die aus einer Pause stammen koennen."""
        claude, since = self.app.claude, self.room.pause_end()
        with claude.lock:
            job = claude.jobs.get(d["id"])
            own = self._paused_work(job)
            boss = claude.jobs.get("s:" + d["sid"])
            boss = self._paused_work(boss)
            out = dict(d)
            if boss:
                out["session_title"] = f"Sitzung {d['sid'][:4]}"
            if own:
                later = [e for e in job.events if e["t"] > since]
                prompt = next((e for e in reversed(later) if e.get("kind") == "prompt"), None)
                last = later[-1] if later else {}
                out.update(title="", task=short(prompt.get("text", ""), 200) if prompt else "", current="", doing=last.get("plain", ""),
                           targets=list(last.get("targets") or []), comps=[])
                out["name"] = "Claude" if job.kind == "session" else "Agent"
                out["label"] = f"Sitzung {d['sid'][:4]}" if job.kind == "session" else "Agent"
                if out.get("parent_name") not in (None, "", "Claude"):
                    out["parent_name"] = "Helfer"
                if "brief" in out:
                    now = time.time()
                    out["brief"] = ""
                    out["pending_list"] = [p for p in out.get("pending_list", []) if now - p["since"] > since]
        return out

    # ------------------------------------------------------------ die Raum-API, fuer Gastgeber und Gaeste
    def api(self, person, op, d):
        """-> (dict) oder (bytes, Inhaltstyp). Wirft RoomError oder CanvasError."""
        if person.host and self.auto and self.starts_something(op, d) and self.conf.termine.clock() >= self.until > 0:
            self.auto = None                        # nach dem Termin noch etwas angefangen: jetzt ist es seine Sitzung, sie bleibt offen
        if op == "poll":
            return self.poll(person, d)
        if op == "op":
            return self.op(person, d)
        if op == "windows":
            self.room.require_member(person)
            listed = self.windows()
            out = {"windows": [{k: v for k, v in w.items() if k != "claude"} for w in listed if person.host or not w["hidden"]]}
            if person.host:                  # verborgen, aber gerade nicht offen: damit man es wieder zeigen kann
                open_ids, open_slots = {w["id"] for w in listed}, {w["slot"] for w in listed if w["slot"] is not None}
                with self.room.cond:
                    out["closed"] = [dict(e, id=wid) for wid, e in self.room.hidden.items() if wid not in open_ids and e["slot"] not in open_slots]
            self.room.require_member(person)
            return out
        if op == "screen":
            return self.screen(person, d)
        if op == "frames":
            return self.frames(person, d)
        if op == "web":
            return self.browse(person, d)
        if op == "route":
            return self.route(person, d)
        if op == "calendar":
            return self.week(person, d)
        if op == "cal_ics":
            self.room.shows_calendar(person)
            confirmed = self.room.cal["confirmed"]
            if not confirmed:
                raise RoomError("noch kein Termin bestätigt", 404)
            return self.conf.ics(self.conf.termine.get(confirmed["id"]))
        raise RoomError("unbekannt", 404)

    def week(self, person, d):
        """Die Wochenansicht: Konferenz-Termine mit Titel, sonst nur belegte Zeiten (lk/termine.py)."""
        self.room.shows_calendar(person)
        begin, end, now = number(d.get("from"), 0, 1e11), number(d.get("to"), 0, 1e11), time.time()
        begin, end = max(begin, now - 8 * 86400), min(end, now + 63 * 86400, begin + 10 * 86400)
        out = self.conf.termine.week(begin, end)
        kal = self.conf.kalender
        out.update(set=kal.configured(), stale=bool(kal.error), read_at=kal.read_at)
        self.room.shows_calendar(person)
        return out

    def poll(self, person, d):
        rev = d.get("rev", 0)
        wait = d.get("wait", 0)
        if type(rev) is not int or type(wait) not in (int, float):
            raise bad()
        self.room.require_member_or_paused(person)
        ws = clean_workspace(d.get("ws")) if person.host else None
        before = workspace_note(self.room.host_ws)
        self.room.present_yourself(person, d.get("pos"), d.get("pointer"), d.get("at"), ws, d.get("page"), d.get("front"), d.get("follow"))
        after = workspace_note(self.room.host_ws)
        if person.host and after != before:          # nur Wechsel, ohne Eingaben: fuers Nachsehen, wenn Gaeste eine Verfolgung nicht sehen
            print(f"laborkarte: Konferenz: Gastgeber {after} (Seite {str(d.get('page') or '?')[:10]!r})", flush=True)
        self.room.wait(person, rev, max(0.0, min(2.0, float(wait))) if wait == wait else 0)
        if not person.host:
            self._take_turn(person)                         # je Gast nur eine Antwort gleichzeitig: ein voller Stand ist gross
        state = self.web.state()
        workspace = self.workspace_for(person)
        out = self.room.snapshot(person, rev, packed=True)  # zuletzt: hier entscheidet sich, ob pausiert ist
        hold = out["paused"] and not person.host
        out["web"] = {"url": "" if hold else state["url"], "open": not hold and state["open"]}
        out["host_ws"] = None if hold else workspace
        due = self.conf.termine.due()                           # steht so auch in der Einladung: auch waehrend einer Pause
        out["termin"] = due and dict(due, weapons=self.conf.settings["countdown_weapons"])
        blob = out.pop("blob", None)
        if blob is None:
            return out
        head = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8", "replace")
        return b"".join((b"{", blob, b",", head[1:])), "application/json; charset=utf-8"

    def _take_turn(self, person):
        with self.lock:
            turn = self.turns.setdefault(person.id, threading.Lock())
        if not turn.acquire(timeout=POLL_WAIT_S):
            raise RoomError("zu viele Abfragen auf einmal", 429)
        self.held.turn = turn

    def release(self):
        """Nach dem Senden der Antwort (lk/guest.py)."""
        turn, self.held.turn = getattr(self.held, "turn", None), None
        if turn:
            turn.release()

    @staticmethod
    def starts_something(op, d):
        """Etwas Neues anfangen: zeichnen, eine Seite oeffnen, eine Fuehrung (nicht: hinsetzen, umschalten, reden, beenden)."""
        if op == "web":
            return d.get("action") in ("open", "nav")
        return op == "op" and (d.get("op") in ("add", "clear") or d.get("op") == "tour" and d.get("on") is True)

    def op(self, person, d):
        op, room = d.get("op"), self.room
        extra = {}
        room.require_member_or_paused(person)
        if op == "seat" and d.get("seat") == "any":
            extra["seat"] = room.sit_any(person)
        elif op == "seat":
            room.sit(person, d.get("seat"))
        elif op == "stand":
            room.stand(person)
        elif op == "add":
            extra["id"] = room.add(person, d.get("item"))
        elif op == "update":
            room.update(person, d.get("id"), d.get("patch"))
        elif op == "del":
            room.delete(person, d.get("id"))
        elif op == "clear":
            room.clear(person, d.get("page"))
        elif op == "view":
            room.set_view(person, d.get("view"))
        elif op == "chat":
            room.say(person, d.get("text"))
        elif op == "tour":
            room.guide(person, d.get("on"))
        elif op == "cal_week":
            room.cal_week(person, d.get("week"))
        elif op == "cal_propose":
            room.cal_propose(person, d.get("start"), d.get("minutes"))
        elif op == "cal_confirm":
            room.require_host(person)
            proposal = room.cal["proposal"]
            if not proposal:
                raise RoomError("es gibt keinen Vorschlag", 409)
            if any(k in d and d[k] != proposal[k] for k in ("start", "minutes")):          # inzwischen hat jemand anders vorgeschlagen
                raise RoomError("der Vorschlag hat sich gerade geändert, bitte noch einmal ansehen", 409)
            title = d.get("title") or "Folgetermin"
            room.cal_confirmed(self.conf.termine.add(title, proposal["start"], proposal["minutes"], self.code, room.host.name))
        elif op == "shooter":
            room.arm(person, d.get("on"))
        elif op == "shot":
            extra["hit"] = room.shoot(person, d)
        elif op == "lock":
            room.lock(person, d.get("on"))
        elif op == "pause":
            room.pause(person, d.get("on"))
        elif op == "admit":
            room.require_host(person)
            room.admit(d.get("pid"), d.get("ok"))
        elif op == "kick":
            room.require_host(person)
            room.kick(d.get("pid"))
            if self.server:
                self.server.cut_person(d.get("pid"))
        elif op == "hide":
            room.require_host(person)
            info = next((w for w in self.windows() if w["id"] == d.get("window")), None)
            room.hide(person, d.get("window"), d.get("hidden"), info)
        else:
            raise bad()
        return dict(extra, ok=True, rev=room.rev)

    def _visible(self, person, window):
        if not person.host and self.is_hidden(window):
            raise RoomError("verborgen", 404)

    def screen(self, person, d):
        sid, seen, wait = d.get("id"), d.get("seq"), d.get("wait")
        self.room.require_member(person)
        if not isinstance(sid, str):
            raise bad()
        self._visible(person, sid)
        shells = self.app.shells
        session = None
        if shells:
            with shells.lock:
                session = shells.open_sessions.get(sid)
        if session is None:
            raise RoomError("dieses Fenster gibt es nicht mehr", 404)
        wait = max(0.0, min(10.0, float(wait))) if type(wait) in (int, float) and wait == wait else 0
        out = session.view(seen if type(seen) is int else 0, wait, 0, touch=False)      # ohne Zurueckblaettern
        self.room.require_member(person)
        self._visible(person, sid)
        return out

    def frames(self, person, d):
        want, wait = d.get("want") or {}, d.get("wait", 1)
        if not isinstance(want, dict) or len(want) > 16 or not all(len(k) <= 40 and type(v) is int for k, v in want.items()) \
                or type(wait) not in (int, float):
            raise bad()
        end = time.monotonic() + (max(0.0, min(5.0, float(wait))) if wait == wait else 0)
        canvases = self.app.canvases

        def hidden(wid):
            return not person.host and wid != WEB_ID and self.is_hidden(wid)

        while True:
            self.room.require_member(person)
            frames, gone = [], []
            for wid, since in want.items():
                if wid == WEB_ID:
                    found = self.web.peek(since)
                else:
                    found = canvases.peek(wid, since) if canvases and not hidden(wid) else None
                if found is None:
                    gone.append(wid)
                elif found[1] is not None:
                    frames.append((wid, found[0], found[1]))
            if frames or gone or time.monotonic() >= end:
                break
            time.sleep(.05)
        info = {cid: {"url": url, "title": title[:200]} for cid, url, title in (canvases.listing() if canvases else []) if cid in want}
        if WEB_ID in want:
            state = self.web.state()
            info[WEB_ID] = {"url": state["url"], "title": state["title"]}
        self.room.require_member(person)
        frames = [f for f in frames if not hidden(f[0])]
        head = {"frames": [{"id": w, "seq": s, "len": len(b)} for w, s, b in frames], "gone": gone,
                "info": {w: v for w, v in info.items() if not hidden(w) and w not in gone}}
        head = json.dumps(head, ensure_ascii=False).encode("utf-8", "replace")
        return b"".join([struct.pack(">I", len(head)), head] + [f[2] for f in frames]), "application/octet-stream"

    def browse(self, person, d):
        self.room.require_actor(person)
        action, out = d.get("action"), {}
        if action == "open":
            self.web.open(d.get("url"))
        elif action == "nav":
            self.web.nav(d.get("nav"), d.get("url"))
        elif action == "input":
            out = self.web.input(d.get("events"))
        elif action == "close":
            self.web.close()
        else:
            raise bad()
        return dict(out, ok=True, rev=self.room.rev)

    def route(self, person, d):
        self.room.require_member(person)
        text = d.get("text")
        if not isinstance(text, str) or len(text) > 4000:
            raise bad()
        targets = self.app.topo.hosts_in_command(text)
        return {"targets": targets, "comps": self.app.topo.components_in_command(text, targets)}

    def upload(self, person, ctype, data):
        iid = self.room.upload(person, ctype, data)
        return {"id": iid}


class Conference:
    def __init__(self, app, card_port, conf_settings):
        self.app, self.card_port, self.settings = app, card_port, conf_settings
        self.token = secrets.token_urlsafe(32)
        self.session = None
        self.last = None
        self.lock = threading.RLock()
        self.kalender = kalender_mod.Kalender(app.cfg.get("_kalender"))
        self.termine = termine_mod.Termine(app.cfg.get("_termine"), kalender=self.kalender)
        self.gone = threading.Event()

    # ------------------------------------------------------------ zum Termin selbst oeffnen
    def watch(self, every=5):
        """Nur der laufende Dienst: zu selbst angelegten Terminen die Konferenz rechtzeitig oeffnen, auch nach einem Neustart. Reingelassen
        wird trotzdem niemand, das bleibt beim Gastgeber."""
        def run():
            said = None
            while not self.gone.wait(every):
                try:
                    if self.kalender.due():
                        self.read_calendar()
                    self.open_due()
                    self.close_due()
                    said = None
                except Exception as e:                      # z. B. der Gast-Port ist belegt: einmal melden, weiter versuchen
                    if str(e) != said:
                        said = str(e)
                        print(f"laborkarte: Konferenz: für den Termin noch nicht geöffnet: {e}", flush=True)

        threading.Thread(target=run, name="konferenz-termine", daemon=True).start()

    def read_calendar(self):
        """Neu lesen; im Protokoll steht nur, ob es ging, nie der Link oder etwas aus dem Kalender."""
        before = self.kalender.error
        self.kalender.refresh()
        if self.kalender.error != before:
            print(f"laborkarte: Konferenz: Kalender {'nicht lesbar: ' + self.kalender.error if self.kalender.error else 'wieder lesbar'}", flush=True)

    def set_calendar(self, d):
        name = d.get("name")
        self.kalender.set(d.get("source") or "", clean_name(name) if name else "")
        with self.lock:
            if self.session and self.kalender.configured():
                self.termine.set_code(self.session.code)
        self.read_calendar()
        return self.info()

    def open_due(self):
        with self.lock:
            due = not self.session and not self.gone.is_set() and self.termine.to_open()
            if not due:
                return False
            title, name = due
            self.start(name)
            self.session.auto, self.session.until = title, self.termine.around()[1]
        print("laborkarte: Konferenz: für einen Termin selbst geöffnet", flush=True)
        return True

    def close_due(self):
        """Eine selbst geoeffnete Konferenz nach dem Termin schliessen, sobald kein Gast mehr da ist (auch keiner, der anklopft). Laeuft oder
        folgt gleich ein weiterer Termin, bleibt sie offen. Von Hand geoeffnete bleiben, wie sie sind."""
        with self.lock:
            session = self.session
            if not session or not session.auto:
                return False
            live, end = self.termine.around()
            session.until = max(session.until, end)
            if live or self.termine.clock() < session.until:
                return False
            room = session.room
            with room.cond:
                room.tidy()                          # wer sich nicht mehr meldet, gilt nach kurzer Zeit als weg
                if any(not p.host and (p.state == "waiting" or room.present(p)) for p in room.people.values()):
                    return False
            self.stop()
        print("laborkarte: Konferenz: nach dem Termin selbst geschlossen", flush=True)
        return True

    def start(self, name):
        from . import guest
        name = clean_name(name) if name else "Gastgeber"
        with self.lock:
            if self.session:
                return self.info()
            if self.last and self.last.server:
                self.last.server.close_after(0)          # der alte Lauscher gibt den Port sofort frei
                self.last = None
            session = Session(self, name, self.termine.link_code())     # ein anstehender Termin behaelt seinen Link
            try:
                session.server = guest.serve(self.app, session, self.settings["bind"], self.settings["port"])
            except OSError as e:
                raise RoomError(f"Port {self.settings['port']} für Gäste lässt sich nicht öffnen ({e.strerror or e})", 409)
            if self.settings["relay"]:
                agent = expand(self.app.cfg.get("ssh_agent") or "") or None
                session.learn_address(self.settings["relay"], agent)
                session.relay = relay.Relay(self.settings["relay"], session.server.server_address[1], agent)
            self.session = session
            print(f"laborkarte: Konferenz gestartet, Gäste über Port {session.server.server_address[1]}", flush=True)
            return self.info()

    def stop(self, wait=1.5):
        with self.lock:
            session, self.session = self.session, None
            if session:
                self.last = session
                session.close(wait)
                print("laborkarte: Konferenz beendet", flush=True)
        return self.info()

    def new_link(self):
        """Neuer Einladungscode: der alte Link gilt nicht mehr, Sperren sind weg, Zugelassene bleiben."""
        with self.lock:
            if not self.session:
                raise RoomError("keine Konferenz", 409)
            self.session.code = secrets.token_urlsafe(24)
            self.session.auto = None                    # wer den Link wechselt, hat die Sitzung uebernommen
            self.session.room.forgive()
            self.termine.set_code(self.session.code)
        return self.info()

    def end_by_hand(self):
        """"Sitzung beenden": fuer den Termin, zu dem sie gehoerte, macht die Karte sie nicht wieder auf."""
        with self.lock:
            if self.session:
                self.termine.ended_by_hand(self.session.opened)
            return self.stop()

    def shutdown(self):
        self.gone.set()
        self.stop(0)
        with self.lock:
            if self.last and self.last.server:
                self.last.server.close_after(0)

    def info(self):
        s = self.session
        links = {"lan": None, "public": None}
        port = self.settings["port"]
        if s:
            port = s.server.server_address[1]
            links["lan"] = f"http://{lan_address(self.settings['bind'])}:{port}/#{s.code}"
            if self.settings["public_url"]:
                links["public"] = f"{self.settings['public_url']}/#{s.code}"
        return {"available": True, "active": bool(s), "token": self.token, "links": links, "auto": s.auto if s else None,
                "relay": s.relay.status() if s and s.relay else {"state": "off", "error": ""}, "port": port,
                "termine": self.termine.list(), "soon": self.termine.soon(), **self.calendar_info()}

    def calendar_info(self):
        """Nur fuer den Gastgeber: Stand des Kalenders (ohne den Abo-Link) und, mit Kalender, der dauerhafte Einladungslink."""
        link = None
        if self.termine.permanent():
            try:
                link = self.invite_link()
            except RoomError:
                pass
        return {"kalender": self.kalender.status(self.termine.link_code()), "link": link}

    # ------------------------------------------------------------ Termine (lk/termine.py)
    def add_termin(self, d):
        with self.lock:
            name = d.get("name")
            self.termine.add(d.get("title"), d.get("start"), d.get("minutes"), self.session.code if self.session else None,
                             clean_name(name) if name else "")
        return self.info()

    def calendar(self, d):
        """Die Kalenderdatei zu einem Termin."""
        return self.ics(self.termine.get(d.get("id")))

    def invite_link(self):
        """Der Link fuer Einladungen: durch die Tuer von aussen ("public_url"), ohne sie ins Heimnetz."""
        with self.lock:
            code = self.session.code if self.session else self.termine.link_code()
            port = self.session.server.server_address[1] if self.session else self.settings["port"]
            base = self.settings["public_url"] or (port and f"http://{lan_address(self.settings['bind'])}:{port}")
        if not base or not code:
            raise RoomError("für den Link erst die Konferenz starten", 409)
        return f"{base}/#{code}"

    def ics(self, termin):
        return termine_mod.ics(termin, self.invite_link()), "text/calendar; charset=utf-8"

    # ------------------------------------------------------------ Wege auf der Karte (Gastgeber)
    def refusal(self, h, get=False):
        """None, wenn die Anfrage von der Karte selbst kommt: 127.0.0.1, derselbe Benutzer, eigene Herkunft, eigener Kopf."""
        try:
            if not ipaddress.ip_address(h.client_address[0].split("%")[0]).is_loopback:
                return "client"
        except ValueError:
            return "client"
        hosts = h.headers.get_all("Host") or []
        if len(hosts) != 1 or hosts[0].strip() != f"127.0.0.1:{self.card_port}":
            return "host"
        origins = h.headers.get_all("Origin") or []
        if len(origins) > 1 or (not origins and not get) or (origins and origins[0].strip() != f"http://127.0.0.1:{self.card_port}"):
            return "origin"
        if h.headers.get("Sec-Fetch-Site") not in (None, "same-origin"):
            return "origin"
        if any(h.headers.get(n) is not None for n in ("Forwarded", "X-Forwarded-For", "X-Real-IP", "Cf-Connecting-Ip", "Transfer-Encoding")):
            return "proxy"
        if h.headers.get("X-LK-Page") != "1":
            return "page"
        if canvas.other_user(h):
            return "user"
        return None

    def _given_token(self, h):
        return secrets.compare_digest((h.headers.get("X-LK-Conf") or "").encode("latin-1", "replace"), self.token.encode())

    def handle_get(self, h, path, headers_out):
        """GET /api/conf/room/image/<id>"""
        def refuse(code, message):
            h.close_connection = True
            send(h, code, {"error": message}, headers_out)

        if not path.startswith("/api/conf/room/image/"):
            return refuse(404, "unbekannt")
        if self.refusal(h, get=True):
            return refuse(403, "nur von der Karte auf diesem Rechner, geöffnet über 127.0.0.1")
        if not self._given_token(h):
            return refuse(401, "Sitzung abgelaufen")
        session = self.session
        if not session:
            return refuse(409, "keine Konferenz")
        try:
            ctype, data = session.room.image(session.room.host, path[len("/api/conf/room/image/"):])
        except RoomError as e:
            return refuse(e.code, str(e))
        send_image(h, ctype, data, headers_out)

    def handle(self, h, path, headers_out):
        """POST /api/conf/*"""
        def refuse(code, message):
            h.close_connection = True
            n = h.headers.get("Content-Length") or ""      # ungelesen wegwerfen, damit die Meldung auch ankommt
            if n.isascii() and n.isdigit() and len(n) <= 9 and h.headers.get("Transfer-Encoding") is None:
                drain(h, int(n))
            send(h, code, {"error": message}, headers_out)

        if self.refusal(h):
            return refuse(403, "nur von der Karte auf diesem Rechner, geöffnet über 127.0.0.1")
        op = path[len("/api/conf/"):]
        if op != "session" and not self._given_token(h):
            return refuse(401, "Sitzung abgelaufen")
        upload = op == "room/upload"
        ctype = (h.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if not upload and ctype != "application/json":
            return refuse(403, "Anfrage ungueltig")
        n = h.headers.get("Content-Length") or "0"
        if not (n.isascii() and n.isdigit()) or int(n) > (MAX_IMAGE if upload else MAX_BODY):
            return refuse(413 if upload else 400, "das Bild ist größer als 5 MB" if upload else "Anfrage ungueltig")
        raw = h.rfile.read(int(n))

        def run():
            session = self.session
            if upload or op.startswith("room/"):
                if not session:
                    raise RoomError("keine Konferenz", 409)
                if upload:
                    return session.upload(session.room.host, ctype, raw)
                return session.api(session.room.host, op[len("room/"):], parse(raw))
            d = parse(raw)
            if op == "session":
                return self.info()
            if op == "start":
                with self.lock:
                    if self.session:
                        self.session.auto = None        # von Hand "gestartet", obwohl sie schon offen war: uebernommen
                return self.start(d.get("name"))
            if op == "stop":
                return self.end_by_hand()
            if op == "newlink":
                return self.new_link()
            if op == "termin":
                return self.add_termin(d)
            if op == "termin-del":
                self.termine.remove(d.get("id"))
                return self.info()
            if op == "ics":
                return self.calendar(d)
            if op == "planen":
                return termine_mod.compose_urls(self.termine.get(d.get("id")), self.invite_link())
            if op == "kalender":
                return self.set_calendar(d)
            if op == "kalender-lesen":
                self.read_calendar()
                return self.info()
            raise RoomError("unbekannt", 404)

        answer(h, run, headers_out)


def parse(raw):
    try:
        d = json.loads(raw or b"{}")
    except (ValueError, RecursionError):
        raise bad()
    if not isinstance(d, dict):
        raise bad()
    return d


def send(h, code, body, headers_out, ctype="application/json; charset=utf-8", extra=None):
    if isinstance(body, (dict, list)):
        body = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
    if isinstance(body, str):
        body = body.encode("utf-8", "replace")
    h.send_response(code)
    h.send_header("Content-Type", ctype)
    h.send_header("Content-Length", str(len(body)))
    h.send_header("Cache-Control", "no-store")
    for k, v in {**headers_out, **(extra or {})}.items():
        h.send_header(k, v)
    if h.close_connection:
        h.send_header("Connection", "close")
    h.end_headers()
    h.wfile.write(body)


def drain(h, n):
    """Ein abgelehntes, nicht riesiges Bild noch wegwerfen: sonst sieht der Browser nur eine abgerissene Verbindung statt der Meldung."""
    if n <= 3 * MAX_IMAGE:
        while n > 0:
            chunk = h.rfile.read(min(65536, n))
            if not chunk:
                return
            n -= len(chunk)


def send_image(h, ctype, data, headers_out):
    send(h, 200, data, headers_out, ctype, {"Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": "attachment"})


def answer(h, run, headers_out):
    """Fuehrt run() aus und schickt das Ergebnis oder den Fehler als Antwort."""
    try:
        out = run()
    except (RoomError, CanvasError) as e:
        code = getattr(e, "code", 409)
        body = {"error": str(e)}
        if code == 423:
            body["paused"] = True
        if code == 410:
            body["state"] = "ended"
        return send(h, code, body, headers_out)
    except (TypeError, ValueError, KeyError, AttributeError, OverflowError):
        return send(h, 400, {"error": "Anfrage ungueltig"}, headers_out)
    if isinstance(out, tuple):
        return send(h, 200, out[0], headers_out, out[1])
    return send(h, 200, out, headers_out)


def make(app, card_port):
    s = settings(app.cfg, card_port)
    return None if s is None else Conference(app, card_port, s)
