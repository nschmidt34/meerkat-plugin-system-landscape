"""Der Lauscher der Gaeste: ein eigener Server mit eigener Liste erlaubter Wege, nur waehrend einer Sitzung.

Die Gaeste kommen aus dem Heimnetz oder ueber die Weiterleitung aus dem Internet (dann von 127.0.0.1): hier wird Loopback nie getraut.
Es gibt keinen Weg zu Shell, Leinwaenden, Bruecke oder sonst etwas, das das Labor aendert. Was hier nicht steht, gibt es nicht."""
import json
import mimetypes
import os
import queue
import secrets
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler
from urllib.parse import unquote, urlsplit

from . import conf
from .canvas import CanvasError
from .room import MAX_IMAGE, RoomError
from .server import PAGE, SECURITY_HEADERS, WEB, Server

COOKIE = "lk_guest"
OPEN_FILES = {"/guest.js": "guest.js", "/guest.css": "guest.css"}      # schon vor dem Beitritt
MAX_CONNECTIONS = 512
MAX_UNKNOWN = 24            # Verbindungen ohne zugelassenen Teilnehmer je Adresse ...
MAX_UNKNOWN_RELAY = 160     # ... ueber die Weiterleitung kommen alle von 127.0.0.1
MAX_PER_PERSON = 160        # so viele Verbindungen darf ein Gast zugleich haben. Ein Proxy davor oeffnet beim Laden der Seite fuer jede
                            # Datei eine eigene (um die 120); zu knapp bemessen fehlen dem Gast zufaellig Skripte, Stile oder Bilder
MAX_STRANGER_BUSY = 8       # gleichzeitige Anfragen ohne Zulassung je Anschluss
HEADER_S = 20               # Frist fuer die Kopfzeilen einer Anfrage (absolut, nicht je Stueck)
IDLE_S = 75                 # ... bei Zugelassenen samt Leerlauf davor
BODY_S = 20                 # Frist fuer den Rumpf
UPLOAD_S = 60
ANSWER_S = 45               # Frist fuer Antwort samt Warten
DRAIN_STRANGER = 64 * 1024  # so viel wird von Unbekannten noch weggelesen, damit die Absage ankommt
MAX_STREAMS = 3             # Live-Stroeme je Gast
MAX_PARALLEL = 12           # gleichzeitige Anfragen an /api/ je Gast
MAX_JOIN = 1024
JOIN_PER_SOURCE, JOIN_ALL = (10, 60.0), (60, 60.0)


class Rate:
    """Eimer mit Nachfuellung: hoechstens `burst` auf einmal, `count` je `seconds` im Mittel."""

    def __init__(self, count, seconds, burst=None):
        self.fill, self.burst = count / seconds, burst or count
        self.lock = threading.Lock()
        self.buckets = {}

    def take(self, key):
        now = time.monotonic()
        with self.lock:
            if len(self.buckets) > 2000:
                self.buckets = {k: v for k, v in self.buckets.items() if now - v[1] < 600}
            left, at = self.buckets.get(key, (self.burst, now))
            left = min(self.burst, left + (now - at) * self.fill)
            self.buckets[key] = (left - 1 if left >= 1 else left, now)
            return left >= 1


class Conn:
    def __init__(self, ip):
        self.ip, self.owner = ip, None                 # owner: Teilnehmer der letzten Anfrage, None bei Unbekannten
        self.deadline = time.monotonic() + HEADER_S


class GuestServer(Server):
    request_queue_size = 128

    def __init__(self, address, handler):
        self.conns = {}                 # Verbindung -> Conn
        self.clock = threading.Lock()
        self.done = threading.Event()
        self.closing = False
        super().__init__(address, handler)

    def start(self):
        threading.Thread(target=self.serve_forever, args=(.2,), name="konferenz-gaeste", daemon=True).start()
        threading.Thread(target=self._reap, name="konferenz-fristen", daemon=True).start()

    def deadline(self, sock, seconds):
        with self.clock:
            if sock in self.conns:
                self.conns[sock].deadline = None if seconds is None else time.monotonic() + seconds

    def owner(self, sock, pid):
        """Wem die Verbindung gehoert. -> Zahl der Verbindungen dieses Teilnehmers."""
        with self.clock:
            if sock in self.conns:
                self.conns[sock].owner = pid
            return sum(c.owner == pid for c in self.conns.values()) if pid else 0

    def cut_person(self, pid):
        with self.clock:
            socks = [s for s, c in self.conns.items() if pid and c.owner == pid]
        for s in socks:
            cut(s)

    def _reap(self):
        while not self.done.wait(.5):
            now = time.monotonic()
            with self.clock:
                late = [s for s, c in self.conns.items() if c.deadline is not None and c.deadline < now]
            for s in late:
                cut(s)

    def full(self, ip):
        """Zu viele Verbindungen, insgesamt oder Unbekannte von dieser Adresse? (nur unter self.clock)"""
        limit = MAX_UNKNOWN_RELAY if ip.startswith("127.") else MAX_UNKNOWN
        return (self.closing or len(self.conns) >= MAX_CONNECTIONS
                or sum(c.owner is None and c.ip == ip for c in self.conns.values()) >= limit)

    def process_request(self, request, client_address):
        with self.clock:
            full = self.full(client_address[0])
            if not full:
                self.conns[request] = Conn(client_address[0])
        if full:
            return self.shutdown_request(request)
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            with self.clock:
                self.conns.pop(request, None)

    def close_after(self, seconds):
        """Lauscher schliessen und alle offenen Verbindungen trennen; davor koennen die Gaeste noch erfahren, dass Schluss ist."""
        def close():
            if seconds:
                self.done.wait(seconds)
            with self.clock:
                if self.closing:
                    return
                self.closing = True
            self.shutdown()
            self.server_close()
            self.done.set()
            with self.clock:
                socks = list(self.conns)
            for s in socks:
                cut(s)

        if seconds:
            threading.Thread(target=close, daemon=True).start()
        else:
            close()
            self.done.wait(3)


def cut(sock):
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass


def make_handler(app, session):
    room = session.room
    source_rate, all_rate = Rate(*JOIN_PER_SOURCE), Rate(*JOIN_ALL)
    person_rate = Rate(60, 1.0, burst=240)
    busy, strangers, streams, count_lock = {}, {}, {}, threading.Lock()

    def enter(table, key, limit):
        with count_lock:
            if table.get(key, 0) >= limit:
                return False
            table[key] = table.get(key, 0) + 1
            return True

    def leave(table, key):
        with count_lock:
            table[key] -= 1
            if not table[key]:
                del table[key]

    class G(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "laborkarte"
        sys_version = ""
        timeout = 30

        def log_message(self, *a):
            pass

        def handle_one_request(self):
            self.read = False                           # ist der Rumpf dieser Anfrage schon gelesen?
            self.server.deadline(self.connection, IDLE_S if getattr(self, "member", None) else HEADER_S)
            self.member = None                          # ueber dieselbe Verbindung (Proxy davor) kann als naechstes ein anderer kommen
            super().handle_one_request()

        def _plain(self):
            """Kopfzeilen, die ein Proxy davor vielleicht anders liest als wir (Schmuggel einer zweiten Anfrage)?"""
            return not self.headers.defects and all(k and not any(ch.isspace() for ch in k) for k in self.headers.keys())

        def _admit(self):
            """Nach den Kopfzeilen: wer ist es, und darf er noch eine Anfrage offen haben? -> (Person|None, Zaehler|None) oder None."""
            self.server.deadline(self.connection, BODY_S)
            person = room.by_token(self._cookie())
            if person is not None and person.state == "admitted" and not room.closed:
                self.member = person
                if self.server.owner(self.connection, person.id) > MAX_PER_PERSON:
                    return self._overflow()
                if self.path.startswith("/api/") and not self.path.startswith("/api/stream"):
                    if not enter(busy, person.id, MAX_PARALLEL):
                        return self._overflow()
                    return person, (busy, person.id)
                return person, None
            self.server.owner(self.connection, None)
            self.close_connection = True                # Unbekannte halten keine Verbindung offen
            key = self._source() or self.client_address[0]
            if not enter(strangers, key, MAX_STRANGER_BUSY):
                return self._overflow()
            return person, (strangers, key)

        def _overflow(self):
            """Zu viel auf einmal: Absage, ohne vom Rumpf etwas zu lesen."""
            self.close_connection = True
            self._send(429, {"error": "zu viele Verbindungen"})
            return None

        def send_error(self, code, message=None, explain=None):
            self.close_connection = True
            self._send(code, {"error": "Anfrage ungueltig"})

        def _send(self, code, body, ctype="application/json; charset=utf-8", extra=None):
            conf.send(self, code, body, SECURITY_HEADERS, ctype, extra)

        def _refuse(self, code, message, **more):
            self.close_connection = True
            # den noch ungelesenen Rumpf wegwerfen, sonst reisst die Verbindung ab, bevor der Browser die Meldung hat.
            # Unbekannten nur ein kleines Stueck (der Rest der Frist aus _admit gilt), sonst halten sie Verbindungen fest.
            n = self.headers.get("Content-Length") or ""
            if self.command == "POST" and not self.read and self.headers.get("Transfer-Encoding") is None and n.isascii() and n.isdigit() and len(n) <= 9 \
                    and (self.member is not None or int(n) <= DRAIN_STRANGER):
                conf.drain(self, int(n))
            self._send(code, dict(more, error=message))

        def _text(self, code, text):
            self._send(code, text, "text/plain; charset=utf-8")

        def _cookie(self):
            # von Hand: auf einem oeffentlichen Namen liegen auch fremde Cookies, an denen SimpleCookie scheitern kann
            for header in self.headers.get_all("Cookie") or []:
                for part in header.split(";"):
                    name, _, value = part.strip().partition("=")
                    if name == COOKIE:
                        return value
            return None

        def _source(self):
            """Von welchem Anschluss die Anfrage kommt; ueber die Weiterleitung sagt das der Proxy davor. None, wenn er es nicht sagt."""
            ip = self.client_address[0]
            if ip.startswith("127."):
                forwarded = (self.headers.get("X-Forwarded-For") or "").split(",")[-1].strip()
                return forwarded[:45] or None
            return ip

        # ---------------------------------------------------- lesen
        def do_GET(self):
            held = None
            try:
                if not self._plain() or self.headers.get("Transfer-Encoding") is not None \
                        or any(v.strip() != "0" for v in self.headers.get_all("Content-Length") or []):
                    self.close_connection = True        # ein Rumpf wuerde als naechste Anfrage gelesen
                    return self._send(400, {"error": "Anfrage ungueltig"})
                path = unquote(urlsplit(self.path).path)
                found = self._admit()
                if found is None:
                    return
                person, held = found
                self.server.deadline(self.connection, ANSWER_S)
                if path == "/api/me":
                    return self._me(person)
                if path in OPEN_FILES:
                    return self._file(OPEN_FILES[path])
                member = person is not None and person.state == "admitted" and not room.closed
                if path == "/" and not member:
                    return self._file("guest.html")
                if not member:
                    if path.startswith("/api/"):
                        return self._refuse(410 if room.closed else 403, "nicht zugelassen")
                    return self._text(404, "nicht gefunden")
                if not person_rate.take(person.id):
                    return self._refuse(429, "zu viele Anfragen")
                room.touch(person)
                if path == "/api/stream":
                    return self._stream(person)
                if path.startswith("/api/"):
                    return self._read_api(person, path)
                return self._file("index.html" if path == "/" else path[1:])
            except (BrokenPipeError, ConnectionResetError, socket.timeout):
                self.close_connection = True
            except ValueError:                          # unlesbare Adresse in der Anfragezeile
                self._refuse(400, "Anfrage ungueltig")
            finally:
                if held:
                    leave(*held)

        def _me(self, person):
            if person:
                if not room.closed:
                    room.touch(person)
                return self._send(200, {"state": "ended" if room.closed else person.state, "pid": person.id, "name": person.name})
            if self._cookie():
                return self._send(200, {"state": "ended"})
            return self._send(401, {"state": "none", "error": "nicht beigetreten"})

        def _file(self, rel):
            parts = rel.split("/")
            if "\0" in rel or "\\" in rel or ":" in rel or any(not p or p.startswith(".") or p[-1] in ". " for p in parts):
                return self._text(404, "nicht gefunden")
            root = os.path.realpath(WEB)
            try:
                path = os.path.realpath(os.path.join(root, *parts))
            except OSError:                              # z. B. ein endlos langer Name
                path = ""
            if not path.startswith(root + os.sep) or not os.path.isfile(path):
                return self._text(404, "nicht gefunden")
            ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
                ctype += "; charset=utf-8"
            with open(path, "rb") as f:
                data = f.read()
            if os.path.normcase(path) == os.path.normcase(os.path.join(root, "index.html")):
                # als Gast erkennbar ohne Skript in der Seite (die CSP verbietet es)
                mark, at = b'<meta name="lk-guest" content="1">', data.lower().find(b"<head>")
                data = data[:at + 6] + b"\n" + mark + data[at + 6:] if at >= 0 else mark + data
            self._send(200, data, ctype)

        def _topology(self):
            """Wie auf der Karte, ohne die Adressen der Rechner in Meerkat (die braucht nur der Gastgeber fuer seine Knoepfe)."""
            topo = app.topo.public()
            return dict(topo, nodes=[{k: v for k, v in n.items() if k != "meerkat"} for n in topo["nodes"]])

        def _tick(self):
            tick = app.tick()
            return dict(tick, jobs=session.guest_jobs(tick["jobs"]))

        def _read_api(self, person, path):
            # die Topologie (Aufbau der Karte, nichts Laufendes) gibt es auch waehrend einer Pause, sonst laedt die Seite nicht
            member = room.require_member_or_paused if path == "/api/topology" else room.require_member

            def run():
                member(person)
                if path.startswith("/api/room/image/"):
                    return room.image(person, path[len("/api/room/image/"):])
                if path == "/api/topology":
                    return self._topology()
                if path == "/api/state":
                    return self._tick()
                if path == "/api/ticker":
                    return session.guest_events(list(app.bus.recent))
                if path.startswith("/api/job/"):
                    d = app.claude.detail(path[len("/api/job/"):])
                    if d and not session.session_filter()(d["sid"]):
                        return dict(session.guest_job(d), events=session.guest_events(d["events"]))
                elif path.startswith("/api/node/"):
                    d = app.node_detail(path[len("/api/node/"):])
                    if d:
                        return dict(d, jobs=session.guest_jobs(d["jobs"]))
                raise RoomError("unbekannt", 404)

            def checked():
                out = run()
                member(person)                       # erst holen, dann pruefen
                return out

            if path.startswith("/api/room/image/"):
                try:
                    ctype, data = checked()
                except RoomError as e:
                    return self._send(e.code, {"error": str(e)})
                return conf.send_image(self, ctype, data, SECURITY_HEADERS)
            conf.answer(self, checked, SECURITY_HEADERS)

        # ---------------------------------------------------- Live-Strom wie auf der Karte
        def _stream(self, person):
            if not enter(streams, person.id, MAX_STREAMS):
                return self._refuse(429, "zu viele Verbindungen")
            events = None
            try:
                self.close_connection = True
                self.server.deadline(self.connection, None)     # der Strom eines Zugelassenen ist die einzige Verbindung ohne Frist
                self.send_response(200)
                for k, v in {"Content-Type": "text/event-stream", "Cache-Control": "no-store", "Connection": "close",
                             "X-Accel-Buffering": "no", **SECURITY_HEADERS}.items():
                    self.send_header(k, v)
                self.end_headers()
                events = app.bus.subscribe()
                greeted, last = False, 0.0

                def allowed():
                    return not room.closed and person.state == "admitted" and not room.paused

                def put(obj):
                    data = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8", "replace")
                    if allowed():                       # erst holen, dann pruefen
                        self.wfile.write(b"data: " + data + b"\n\n")
                        self.wfile.flush()
                        return True
                    return False

                while not room.closed and person.state == "admitted":
                    if room.paused:
                        while not events.empty():
                            events.get_nowait()
                        if time.time() - last >= 3:
                            last = time.time()
                            self.wfile.write(b": pause\n\n")
                            self.wfile.flush()
                        with room.cond:
                            room.cond.wait(.5)
                        continue
                    if not greeted:
                        greeted = put({"type": "hello", "topology": self._topology(), "state": self._tick(),
                                       "recent": session.guest_events(list(app.bus.recent)[-150:]), "version": PAGE})
                        last = time.time()
                        continue
                    try:
                        evt = events.get(timeout=.5)
                        for shown in session.guest_events([evt]):
                            put(shown)
                    except queue.Empty:
                        pass
                    if time.time() - last >= 3:
                        last = time.time()
                        if put(self._tick()):
                            room.touch(person)
            except (BrokenPipeError, ConnectionResetError, socket.timeout, OSError, ValueError):
                pass
            finally:
                if events is not None:
                    app.bus.unsubscribe(events)
                leave(streams, person.id)

        # ---------------------------------------------------- schreiben
        def do_POST(self):
            held = None
            try:
                if not self._plain():
                    self.close_connection = True
                    return self._send(400, {"error": "Anfrage ungueltig"})
                path = urlsplit(self.path).path
                found = self._admit()                       # vor jedem Lesen des Rumpfs: wer ist es, wie viele hat er offen?
                if found is None:
                    return
                person, held = found
                lengths = self.headers.get_all("Content-Length") or []
                n = lengths[0].strip() if len(lengths) == 1 else ""
                if self.headers.get("Transfer-Encoding") is not None or not (n.isascii() and n.isdigit() and len(n) <= 9):
                    self.close_connection = True
                    return self._send(400, {"error": "Anfrage ungueltig"})
                if self.headers.get("X-LK-Page") != "1" or self.headers.get("Sec-Fetch-Site") not in (None, "same-origin"):
                    return self._refuse(403, "Anfrage ungueltig")
                ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if path == "/api/join":
                    return self._join(int(n), ctype)
                if not path.startswith("/api/room/"):
                    return self._refuse(404, "nicht gefunden")
                op = path[len("/api/room/"):]
                if room.closed:
                    return self._refuse(410, "Sitzung beendet", state="ended")
                if self.member is None:
                    return self._refuse(403, "nicht zugelassen", state=person.state if person else "ended" if self._cookie() else "none")
                if not person_rate.take(person.id):
                    return self._refuse(429, "zu viele Anfragen")
                return self._room(person, op, int(n), ctype)
            except (BrokenPipeError, ConnectionResetError, socket.timeout):
                self.close_connection = True
            except ValueError:
                self._refuse(400, "Anfrage ungueltig")
            finally:
                if held:
                    leave(*held)

        def _body(self, n, seconds):
            """Den Rumpf in der Frist lesen; None, wenn er nicht vollstaendig ankam."""
            self.server.deadline(self.connection, seconds)
            data = self.rfile.read(n)
            self.read = True
            self.server.deadline(self.connection, ANSWER_S)
            if len(data) != n:
                self.close_connection = True
                return None
            return data

        def _room(self, person, op, n, ctype):
            room.touch(person)
            if op == "upload":
                try:
                    room.require_actor(person)          # vor dem Lesen: wer nicht darf, laedt nichts hoch
                except RoomError as e:
                    return self._refuse(e.code, str(e))
                if n > MAX_IMAGE:
                    return self._refuse(413, "das Bild ist größer als 5 MB")
                data = self._body(n, UPLOAD_S)
                if data is None:
                    return
                return conf.answer(self, lambda: session.upload(person, ctype, data), SECURITY_HEADERS)
            if ctype != "application/json" or n > conf.MAX_BODY:
                return self._refuse(400, "Anfrage ungueltig")
            raw = self._body(n, BODY_S)
            if raw is None:
                return
            try:
                conf.answer(self, lambda: session.api(person, op, conf.parse(raw)), SECURITY_HEADERS)
            finally:
                session.release()

        def _join(self, n, ctype):
            if ctype != "application/json" or n > MAX_JOIN:
                return self._refuse(400, "Anfrage ungueltig")
            source = self._source()
            if not source_rate.take(source or self.client_address[0]):
                return self._refuse(429, "zu viele Versuche, bitte in einer Minute noch einmal")
            raw = self._body(n, BODY_S)
            if raw is None:
                return
            headers = {}

            def run():
                d = conf.parse(raw)
                code = d.get("code")
                if room.closed:
                    raise RoomError("Sitzung beendet", 410)
                if not isinstance(code, str) or not secrets.compare_digest(code.encode("utf-8", "replace"), session.code.encode()):
                    # die gemeinsame Bremse zaehlt nur Fehlversuche: Fremde koennen so keinen Eingeladenen aussperren
                    if not all_rate.take(""):
                        raise RoomError("zu viele Versuche, bitte in einer Minute noch einmal", 429)
                    raise RoomError("Einladung ungültig oder abgelaufen", 403)
                person = room.by_token(self._cookie())
                if person is None or person.state not in ("waiting", "admitted"):
                    token, person = room.join(d.get("name"), source, self._cookie())
                    secure = "; Secure" if (self.headers.get("X-Forwarded-Proto") or "").split(",")[-1].strip().lower() == "https" else ""
                    headers["Set-Cookie"] = f"{COOKIE}={token}; HttpOnly; SameSite=Strict; Path=/{secure}"
                return {"pid": person.id, "state": person.state}

            try:
                out = run()
            except (RoomError, CanvasError) as e:
                return self._send(e.code, {"error": str(e)})
            self._send(200, out, extra=headers)

    return G


def serve(app, session, bind, port):
    srv = GuestServer((bind, port), make_handler(app, session))
    srv.start()
    return srv
