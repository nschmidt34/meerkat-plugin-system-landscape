"""Shell in der Szene und 3D-Arbeitsplatz: je Fenster ein PTY, ausgegeben als Raster (lk/vt.py). Beides ist unter Linux ab Werk an ("shell" bzw.
"workspace" in config.json). Sind beide false, wird dieses Modul nicht geladen und es gibt keinen Endpunkt unter /api/shell/.

Gestartet wird nichts, bevor die Sicherheitsabfrage der Karte einmal bestaetigt wurde (web/consent.js, gemerkt in einer Datei nur fuer den
Benutzer). Die Abfrage klaert auf, sie ist keine Sperre: ein Programm, das schon als derselbe Benutzer laeuft, kann sie selbst beantworten.

Wer hier tippt, hat die Rechte des Benutzers, unter dem der Dienst laeuft. Deshalb bedient der Dienst nur
  eine Verbindung ueber Loopback, deren Gegenstelle demselben Benutzer gehoert (canvas.same_user: /proc/net, unter Windows lk/winuser.py),
  mit dem Host-Kopf 127.0.0.1:PORT und passender Herkunft (gegen fremde Webseiten und DNS-Rebinding) und ohne Proxy-Koepfe,
  mit dem eigenen Kopf der Seite und (ausser bei der ersten Anfrage) dem Sitzungsschluessel dieses Dienststarts.
"localhost" gilt hier bewusst nicht: der Name kann im Browser bei ::1 landen, wo ein anderer Benutzer lauschen kann (der Dienst hoert nur IPv4).
Linux und Windows, nie als root oder Administrator: das entscheidet server.make_shells. Das Terminal selbst: lk/tty_posix.py, lk/tty_windows.py.
Gewaehlt wird nur ein Knoten der Karte oder Claude Code, nie ein Befehl; geweckt wird niemand (ssh ohne ProxyCommand)."""
import codecs
import itertools
import json
import os
import secrets
import shutil
import sys
import threading
import time
import uuid

from . import canvas, geteilt, vt
from .canvas import same_user
from .paths import config_dir

WINDOWS = sys.platform == "win32"
if WINDOWS:
    from . import tty_windows as tty
else:
    from . import tty_posix as tty

COLS, ROWS = 80, 24
MAX_OPEN = 3                # Shells in der Szene
IDLE_S = 90                 # so lange ohne Abholen (Seite zu), dann endet die Shell
MAX_BODY = 64 * 1024
WRITE_S = 5                 # so lange wartet eine Eingabe, wenn das Programm nicht liest
# 3D-Arbeitsplatz (web/workspace.js): feste Plaetze im Rundkreis, groessere Fenster, sie ueberleben eine Weile ohne Seite
WS_COLS, WS_ROWS = 118, 34
WS_SLOTS = 12
WS_CLAUDE = 6               # die Plaetze 0..5 sind die Claude-Reihe
WS_IDLE_S = 15 * 60
CONSENT = "zugestimmt-1"    # erstes Wort der Datei; neue Zahl, wenn die Abfrage noch einmal gestellt werden muss


def claude_path():
    """Claude Code auf diesem Rechner, oder None (dann bietet der Arbeitsplatz nur Kommandozeilen und Browser)."""
    if WINDOWS:
        local = os.path.expanduser("~\\.local\\bin\\claude.exe")
        return tty.program("claude") or (local if os.path.isfile(local) else None)
    local = os.path.expanduser("~/.local/bin/claude")
    return shutil.which("claude") or (local if os.access(local, os.X_OK) else None)


class ShellError(Exception):
    def __init__(self, message, code=409):
        super().__init__(message)
        self.code = code


def local_shell():
    """Die Kommandozeile dieses Rechners."""
    if not WINDOWS:
        return [os.environ.get("SHELL") or "/bin/bash", "-i"]
    windows = os.environ.get("SystemRoot") or "C:\\Windows"
    return [tty.program("pwsh") or os.path.join(windows, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo"]


def commands(nodes, cfg):
    """Knoten -> Aufruf. Nur Rechner, die die Karte selbst per ssh abfragt oder in der Topologie dafuer nennt ("shell"), und dieser hier."""
    out = {}
    for n in nodes:
        probe = n.get("probe") or {}
        alias = n.get("shell") or (probe.get("alias") if probe.get("type") == "ssh" else None)     # "shell": nur fuer Konsolen, gemessen wird anders
        if alias and not str(alias).startswith("-"):
            argv = ["ssh", "-tt", "-oConnectTimeout=5"]
            if not probe.get("proxy"):                  # wie bei den Messungen: ein ProxyCommand kann einen schlafenden Rechner wecken
                argv.append("-oProxyCommand=none")
            agent = os.path.expanduser(str(cfg.get("ssh_agent") or ""))
            if agent and os.path.exists(agent):
                argv.append(f"-oIdentityAgent={agent}")
            out[n["id"]] = argv + [str(alias)]
        elif probe.get("type") == "local":
            out[n["id"]] = local_shell()
    return out


class Session:
    def __init__(self, argv, cols=None, rows=None, extra_env=None, idle=IDLE_S):
        cols, rows = cols or COLS, rows or ROWS
        self.cols, self.rows, self.idle = cols, rows, idle
        self.meta = {}
        env = dict(os.environ, TERM="xterm-256color", COLUMNS=str(cols), LINES=str(rows))
        for name in ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"):      # eine neue Sitzung, keine Unter-Sitzung
            env.pop(name, None)
        env.update(extra_env or {})
        self.term = tty.Terminal(argv, cols, rows, env, os.path.expanduser("~"))
        self.proc = self.term.proc
        self.screen = vt.Screen(cols, rows)
        self.cv = threading.Condition()
        self.seq, self.alive, self.closed = 1, True, False
        self.used = time.monotonic()
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    @property
    def fd(self):
        """-1, sobald das Terminal freigegeben ist."""
        return self.term.fd

    def _read(self):
        """Allein dieser Faden liest das Terminal und gibt es frei."""
        decode = codecs.getincrementaldecoder("utf-8")("replace").decode
        try:
            while not self.closed:
                data = self.term.read(.25)
                if data is None:
                    continue
                if not data:
                    break
                with self.cv:
                    self.screen.feed(decode(data))
                    replies, self.screen.replies = self.screen.replies, []
                    self.seq += 1
                    self.cv.notify_all()
                for r in replies:
                    self.write(r)
        finally:
            self.term.release()
            with self.cv:
                self.alive = False
                self.seq += 1
                self.cv.notify_all()

    def write(self, text):
        data = text.encode("utf-8", "replace")
        end = time.monotonic() + WRITE_S
        while data and not self.closed and time.monotonic() < end:
            try:
                n = self.term.write(data)
            except OSError:
                return
            data = data[n:]
            if not n:
                time.sleep(.02)

    def view(self, seen, wait, back=0, touch=True):
        if touch:                               # Zuschauer der Konferenz (lk/conf.py) halten keine Shell am Leben
            self.used = time.monotonic()
        with self.cv:
            self.cv.wait_for(lambda: self.seq != seen or not self.alive, timeout=wait)
            if self.seq == seen:
                return {"seq": seen, "alive": self.alive}
            s = self.screen
            back = max(0, min(back, len(s.history)))
            return {"seq": self.seq, "alive": self.alive, "rows": s.snapshot(back), "back": back,
                    "cursor": [s.x, s.y] if s.cursor and not back else None}

    def close(self):
        if self.closed:
            return
        self.term.end()
        self.closed = True
        self.reader.join(2)


class Shells:
    def __init__(self, topo, cfg, own_port, scene=False, workspace=False):
        nodes = list(topo.nodes.values())
        self.topo, self.cfg, self.own_port = topo, cfg, own_port
        self.scene, self.workspace = scene, workspace
        self.argv = commands(nodes, cfg)
        self.local = next((n["id"] for n in nodes if (n.get("probe") or {}).get("type") == "local"), None)
        self.claude = claude_path() if workspace else None
        self.token = secrets.token_urlsafe(24)
        self.open_sessions = {}
        self.lock = threading.Lock()
        self.ids = itertools.count(1)
        self.keeper = None
        self.consent_file = cfg.get("_consent") or os.path.join(config_dir(), "shell-consent")

    def consented(self):
        """Bei jeder Anfrage neu gelesen: wer die Datei loescht, wird wieder gefragt."""
        try:
            with open(self.consent_file, encoding="utf-8") as f:
                return f.read(100).split()[:1] == [CONSENT]
        except (OSError, UnicodeError):
            return False

    def consent(self):
        with self.lock:
            os.makedirs(os.path.dirname(self.consent_file), mode=0o700, exist_ok=True)
            new = self.consent_file + ".neu"
            fd = os.open(new, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0), 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                if hasattr(os, "fchmod"):          # unter Windows schuetzt der Ordner des Benutzers
                    os.fchmod(fd, 0o600)
                f.write(f"{CONSENT} {time.strftime('%Y-%m-%d %H:%M:%S')}\n")
            os.replace(new, self.consent_file)
        return {"ok": True}

    def state(self):
        self._tidy()
        with self.lock:
            places = [dict(s.meta, id=sid, cols=s.cols, rows=s.rows) for sid, s in self.open_sessions.items() if "slot" in s.meta and s.alive]
        return {"available": True, "token": self.token, "cols": COLS, "rows": ROWS, "consent": self.consented(),
                "nodes": sorted(self.argv) if self.scene else [],
                "workspace": self.workspace, "local": self.local if self.workspace else None,
                "claude": bool(self.claude and self.local), "places": places}

    def listing(self):
        """Alle laufenden Terminals: (Kennung, Angaben, Spalten, Zeilen), fuer die Konferenz."""
        with self.lock:
            return [(sid, dict(s.meta), s.cols, s.rows) for sid, s in self.open_sessions.items() if s.alive and "screen" not in s.meta]

    def open(self, node, kind=None, slot=None):
        if slot is None and not self.scene:
            raise ShellError("die Shell in der Szene ist ausgeschaltet", 403)
        if slot is not None and not self.workspace:
            raise ShellError("der 3D-Arbeitsplatz ist ausgeschaltet", 403)
        if not self.consented():                        # vorher startet weder eine Shell noch Claude Code
            raise ShellError("bitte zuerst die Sicherheitsabfrage bestätigen", 428)
        if slot is not None:
            return self._open_place(node, kind, slot)
        argv = self.argv.get(node) if isinstance(node, str) else None
        if not argv:
            raise ShellError("für diesen Knoten gibt es keine Shell", 400)
        self._tidy()
        with self.lock:
            if sum("slot" not in s.meta for s in self.open_sessions.values()) >= MAX_OPEN:
                raise ShellError("zu viele offene Shells")
            session = Session(argv)
            session.meta = {"node": node}            # ohne "slot": kein Platz im Arbeitsplatz
            sid = self._add(session)
        return {"id": sid}

    def _add(self, session):
        sid = f"s{next(self.ids)}"
        self.open_sessions[sid] = session
        if self.keeper is None:
            self.keeper = threading.Thread(target=self._keep, daemon=True)
            self.keeper.start()
        return sid

    def _open_place(self, node, kind, slot):
        """Ein Platz im 3D-Arbeitsplatz: Claude Code oder eine Kommandozeile, beides auf diesem Rechner. Gewaehlt wird nie ein Befehl."""
        if type(slot) is not int or not 0 <= slot < WS_SLOTS or kind not in ("claude", "shell"):
            raise ShellError("Anfrage ungueltig", 400)
        if not self.local:
            raise ShellError("die Karte kennt keinen Knoten für diesen Rechner", 400)
        meta, env = {"slot": slot, "kind": kind, "node": self.local}, {}
        if kind == "claude":
            if not self.claude:
                raise ShellError("Claude Code ist auf diesem Rechner nicht zu finden", 400)
            meta["claude_session"] = str(uuid.uuid4())
            argv = [self.claude, "--session-id", meta["claude_session"]]
            own = os.path.join(config_dir(), "claude-settings.json")     # nur fuer die Fenster der Karte, z. B. ohne Statuszeile
            if os.path.isfile(own):
                argv += ["--settings", own]
            env["PATH"] = os.path.dirname(self.claude) + os.pathsep + os.environ.get("PATH", os.defpath)
            agent = os.path.expanduser(str(self.cfg.get("ssh_agent") or ""))
            if agent and os.path.exists(agent) and not os.environ.get("SSH_AUTH_SOCK"):
                env["SSH_AUTH_SOCK"] = agent
        else:
            if node != self.local:                  # auf andere Rechner geht man in der Szene
                raise ShellError("am Arbeitsplatz gibt es nur Kommandozeilen dieses Rechners", 400)
            argv = self.argv[self.local]
        self._tidy()
        dead = None
        with self.lock:
            for sid, s in list(self.open_sessions.items()):
                if s.meta.get("slot") == slot:
                    if s.alive:
                        return dict(s.meta, id=sid, cols=s.cols, rows=s.rows)
                    dead = self.open_sessions.pop(sid)
            session = Session(argv, WS_COLS, WS_ROWS, env, WS_IDLE_S)
            session.meta = meta
            sid = self._add(session)
        if dead:
            dead.close()
        return dict(meta, id=sid, cols=WS_COLS, rows=WS_ROWS)

    def join(self):
        """Claude-Sitzungen aus Konsolenfenstern (lk/geteilt.py) auf freie Claude-Plaetze einhaengen, in der Groesse, die sie dort haben."""
        if not self.workspace or not self.local or WINDOWS:
            return {"places": []}
        if not self.consented():
            raise ShellError("bitte zuerst die Sicherheitsabfrage bestätigen", 428)
        self._tidy()
        fertig, weg = [], []
        screen = shutil.which("screen")
        laufend = geteilt.sitzungen() if screen else []
        with self.lock:
            namen = {g["screen"] for g in laufend}
            for sid, sitzung in list(self.open_sessions.items()):
                if "screen" in sitzung.meta and (sitzung.meta["screen"] not in namen or not sitzung.alive):
                    weg.append(self.open_sessions.pop(sid))
            for g in laufend:
                sid, sitzung = next(((i, q) for i, q in self.open_sessions.items() if q.meta.get("screen") == g["screen"]), (None, None))
                if sitzung and (sitzung.cols, sitzung.rows) != (g["cols"], g["rows"]):      # Konsole hat eine andere Groesse bekommen
                    weg.append(self.open_sessions.pop(sid))
                    slot, sitzung = sitzung.meta["slot"], None
                else:
                    belegt = {q.meta.get("slot") for q in self.open_sessions.values()}
                    slot = sitzung.meta["slot"] if sitzung else next((n for n in range(WS_CLAUDE) if n not in belegt), None)
                if slot is None:
                    continue
                if not sitzung:
                    sitzung = Session([screen, "-U", "-x", g["screen"]], g["cols"], g["rows"], None, WS_IDLE_S)
                    sitzung.meta = {"slot": slot, "kind": "claude", "node": self.local, "screen": g["screen"]}
                    sid = self._add(sitzung)
                sitzung.meta.update(claude_session=g["claude_session"], titel=g["titel"])
                sitzung.used = time.monotonic()
                fertig.append(dict(sitzung.meta, id=sid, cols=sitzung.cols, rows=sitzung.rows))
        for sitzung in weg:
            sitzung.close()
        return {"places": fertig}

    def release(self):
        """Beim Aussteigen: nur abhaengen. Die Sitzungen laufen in ihren Konsolen weiter."""
        with self.lock:
            joined = [self.open_sessions.pop(sid) for sid, s in list(self.open_sessions.items()) if "screen" in s.meta]
        for sitzung in joined:
            sitzung.close()
        return {"ok": True}

    def route(self, text):
        """Welche Rechner und Bauteile ein Befehl anspricht (fuer die Verfolgung auf der Karte)."""
        targets = self.topo.hosts_in_command(text)
        return {"targets": targets, "comps": self.topo.components_in_command(text, targets)}

    def get(self, sid):
        with self.lock:
            s = self.open_sessions.get(sid) if isinstance(sid, str) else None
        if s is None:
            raise ShellError("diese Shell gibt es nicht mehr", 404)
        return s

    def close(self, sid):
        with self.lock:
            s = self.open_sessions.pop(sid, None) if isinstance(sid, str) else None
        if s:
            s.close()
        return {"ok": True}

    def _tidy(self):
        now = time.monotonic()
        with self.lock:
            old = [self.open_sessions.pop(sid) for sid, s in list(self.open_sessions.items()) if now - s.used > s.idle]
        for s in old:
            s.close()

    def _keep(self):
        while True:
            time.sleep(10)
            self._tidy()
            with self.lock:
                if not self.open_sessions:
                    self.keeper = None
                    return

    def shutdown(self):
        with self.lock:
            sessions, self.open_sessions = list(self.open_sessions.values()), {}
        for s in sessions:
            s.close()

    def handle(self, h, path, headers_out):
        return handle(self, h, path, headers_out)


def refusal(client, server, headers, own_port):
    """None, wenn die Anfrage von der Karte selbst kommt, ueber 127.0.0.1, im Browser desselben Benutzers; sonst der Grund."""
    why = canvas.refuse_reason(client[0], headers, own_port)       # Loopback, genau ein Host- und Origin-Kopf, keine Proxy-Koepfe, JSON
    if why:
        return why
    if headers.get_all("Host")[0].strip() != f"127.0.0.1:{own_port}":
        return "host"
    if headers.get("X-LK-Page") != "1":
        return "page"
    if headers.get("Transfer-Encoding") is not None:
        return "encoding"
    if not same_user(client, server):
        return "user"
    return None


def handle(shells, h, path, headers_out):
    """Bedient POST /api/shell/*. `h` ist der BaseHTTPRequestHandler."""
    def send(code, body):
        data = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8", "replace")
        h.send_response(code)
        h.send_header("Content-Type", "application/json; charset=utf-8")
        h.send_header("Content-Length", str(len(data)))
        h.send_header("Cache-Control", "no-store")
        for k, v in headers_out.items():
            h.send_header(k, v)
        if h.close_connection:
            h.send_header("Connection", "close")
        h.end_headers()
        h.wfile.write(data)

    def refuse(code, message):
        canvas.discard_body(h)
        return send(code, {"error": message})

    op = path[len("/api/shell/"):]
    if refusal(h.client_address, h.connection.getsockname(), h.headers, shells.own_port):
        return refuse(403, "nur von der Karte auf diesem Rechner, geöffnet über 127.0.0.1")
    if op != "session":
        given = (h.headers.get("X-LK-Shell") or "").encode("latin-1", "replace")
        if not secrets.compare_digest(given, shells.token.encode()):
            return refuse(401, "Sitzung abgelaufen")
    try:
        n = int(h.headers.get("Content-Length") or 0)
    except ValueError:
        n = -1
    if not 0 <= n <= MAX_BODY:
        return refuse(400, "Anfrage ungueltig")
    try:
        d = json.loads(h.rfile.read(n) or b"{}")
        if not isinstance(d, dict):
            raise ValueError
    except (ValueError, RecursionError):
        return send(400, {"error": "Anfrage ungueltig"})
    try:
        if op == "session":
            return send(200, shells.state())
        if op == "consent":
            if d.get("accept") is not True:
                return send(400, {"error": "Anfrage ungueltig"})
            try:
                return send(200, shells.consent())
            except OSError as e:
                return send(409, {"error": f"die Zustimmung ließ sich nicht speichern ({e.strerror or e})"})
        if op == "open":
            return send(200, shells.open(d.get("node"), d.get("kind"), d.get("slot")))
        if op == "join":
            return send(200, shells.join())
        if op == "release":
            return send(200, shells.release())
        if op == "route" and shells.workspace:
            text = d.get("text")
            if not isinstance(text, str) or len(text) > 4000:
                return send(400, {"error": "Anfrage ungueltig"})
            return send(200, shells.route(text))
        if op == "input":
            text = d.get("data")
            if not isinstance(text, str):
                return send(400, {"error": "Anfrage ungueltig"})
            shells.get(d.get("id")).write(text)
            return send(200, {"ok": True})
        if op == "screen":
            seen, wait, back = d.get("seq"), d.get("wait"), d.get("back")
            return send(200, shells.get(d.get("id")).view(seen if type(seen) is int else 0,
                                                           min(10.0, max(0.0, float(wait))) if type(wait) in (int, float) else 0,
                                                           back if type(back) is int else 0))
        if op == "close":
            return send(200, shells.close(d.get("id")))
        return send(404, {"error": "unbekannt"})
    except ShellError as e:
        return send(e.code, {"error": str(e)})
    except OSError as e:
        return send(409, {"error": f"die Shell ließ sich nicht starten ({e.strerror or e})"})
