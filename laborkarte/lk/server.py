"""HTTP-Server (nur Standardbibliothek): statische Oberflaeche, JSON-API, Live-Strom (SSE)."""
import hashlib
import json
import mimetypes
import os
import queue
import secrets
import socket
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import CookieError, SimpleCookie
from urllib.parse import urlparse, parse_qs, unquote

from . import __version__, comp
from . import oberflaeche
from . import bridge
from . import pad
from . import canvas
from . import stream
from .paths import bridge_key

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
def page_stamp(folder=WEB):
    """Stand der Oberflaeche: offene Seiten laden neu, sobald sich eine ihrer Dateien geaendert hat (nicht erst bei neuer Versionsnummer)."""
    h = hashlib.sha1()
    for root, dirs, files in os.walk(folder):
        dirs.sort()
        for name in sorted(files):
            fp = os.path.join(root, name)
            h.update(os.path.relpath(fp, folder).encode() + b"\0")
            with open(fp, "rb") as f:
                h.update(f.read())
    return __version__ + "+" + h.hexdigest()[:10]


PAGE = page_stamp()
MEERKAT_SEEN = 8            # so lange gilt die Meldung "im Meerkat-Reiter zu sehen" ohne Erneuerung
LOOPBACK_NAMES = {"127.0.0.1", "localhost", "::1"}
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                               "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
}


def host_name(header):
    """Rechnername aus dem Host-Kopf, ohne Port und eckige Klammern."""
    h = (header or "").strip().lower()
    if h.startswith("["):
        return h[1:].split("]")[0]
    return h.split(":")[0] if h.count(":") == 1 else h


class App:
    """Haelt alle Teile zusammen, damit der Handler nichts global braucht."""

    def __init__(self, topo, state, bus, claude, cfg):
        self.components = comp.Components(topo, state, cfg)
        self.topo, self.state, self.bus, self.claude, self.cfg = topo, state, bus, claude, cfg
        self.started = time.time()
        self.meerkat_at = None                     # zuletzt gemeldet: die Karte im Meerkat-Reiter ist zu sehen
        self.key = cfg.get("_key")
        self.canvases = None                       # setzt serve(), sobald der Port feststeht
        self.bridge = None                         # ebenso
        self.shells = None                         # bleibt None, solange Shell und 3D-Arbeitsplatz ausgeschaltet sind
        self.conf = None                           # Konferenz (lk/conf.py), None wenn ausgeschaltet

    def nodes_now(self):
        nodes = self.state.snapshot_nodes()
        jobs = self.claude.summaries()
        run = [j for j in jobs if j["state"] == "run"]
        sess = [j for j in jobs if j["kind"] == "session"]
        nodes["claude"] = {"state": "on" if sess else "off", "since": self.started, "msg": f"{len(sess)} Sitzung(en), {len([j for j in jobs if j['kind'] == 'agent' and j['state'] != 'done'])} Agent(en)",
                           "metrics": {"sessions": len(sess), "agents": len([j for j in jobs if j["kind"] == "agent"]), "running": len(run),
                                       "tok_out": sum(j["tok_out"] for j in jobs)}, "detail": {}, "comp": {}}
        home = self.topo.home
        if home in nodes and any(c["id"] == f"{home}.claude" for c in self.topo.nodes[home].get("components", [])):
            nodes[home]["comp"][f"{home}.claude"] = "up" if sess else "down"
        for nid, n in nodes.items():       # Erreichbarkeitspruefung einzelner Dienste mit dem Containerstatus verrechnen
            pc = (n.get("detail") or {}).get("probe_comp") or {}
            for cid, r in pc.items():
                cur = n["comp"].get(cid)
                if not r.get("good"):
                    n["comp"][cid] = "down"
                elif cur is None:
                    n["comp"][cid] = "up"
        return nodes, jobs

    def viewer(self, visible):
        """Die Karte im Meerkat-Reiter ist zu sehen (oder nicht mehr): andere Seiten ohne Fokus zeichnen solange nicht."""
        was = self.meerkat_visible()
        self.meerkat_at = time.monotonic() if visible else None
        if was != bool(visible):
            self.bus.send({"type": "viewer", "meerkat": bool(visible)})

    def meerkat_visible(self):
        return self.meerkat_at is not None and time.monotonic() - self.meerkat_at < MEERKAT_SEEN

    def tick(self):
        nodes, jobs = self.nodes_now()
        return {"type": "tick", "t": time.time(), "nodes": nodes, "jobs": jobs, "alerts": self.state.alert_list(), "meerkat": self.meerkat_visible()}

    def summary(self):
        nodes, jobs = self.nodes_now()
        hosts = [(nid, n) for nid, n in self.topo.nodes.items() if n.get("kind") in ("host", "device") and not n.get("virtual")]
        on = [nid for nid, _ in hosts if nodes[nid]["state"] in ("on", "warn")]
        return {"t": time.time(), "version": __version__, "hosts_online": len(on), "hosts_total": len(hosts),
                "jobs": {"run": sum(1 for j in jobs if j["state"] == "run"), "wait": sum(1 for j in jobs if j["state"] == "wait"),
                         "done": sum(1 for j in jobs if j["state"] == "done"),
                         "sessions": sum(1 for j in jobs if j["kind"] == "session"), "agents": sum(1 for j in jobs if j["kind"] == "agent")},
                "alerts": self.state.alert_list(),
                "nodes": [{"id": nid, "label": self.topo.nodes[nid]["label"], "kind": self.topo.nodes[nid]["kind"], "zone": self.topo.nodes[nid]["zone"],
                           "pos": self.topo.nodes[nid]["pos"], "color": self.topo.nodes[nid].get("color"), "state": n["state"], "msg": n["msg"],
                           "cpu": n["metrics"].get("cpu"), "ram_used": n["metrics"].get("ram_used"), "ram_total": n["metrics"].get("ram_total"),
                           "gpu": n["metrics"].get("gpu")} for nid, n in nodes.items() if nid in self.topo.nodes],
                "active": [{"id": j["id"], "name": j["name"], "label": j["label"], "kind": j["kind"], "state": j["state"], "targets": j["targets"],
                            "current": j["current"], "age": j["age"], "comps": j["comps"], "mark": j["mark"], "parent": j["parent"],
                            "parent_name": j["parent_name"]} for j in jobs if j["state"] != "done" or (j["age"] or 999) < 180]}

    def node_detail(self, nid):
        if nid not in self.topo.nodes:
            return None
        n = self.state.snapshot_nodes()[nid]
        hist = list(self.state.history[nid])
        if len(hist) > 320:
            step = len(hist) / 320.0
            hist = [hist[int(i * step)] for i in range(320)]
        return {"id": nid, "node": n, "history": hist, "jobs": [j for j in self.claude.summaries() if nid in j["targets"]]}


def make_handler(app):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "laborkarte/" + __version__

        def log_message(self, *a):
            pass

        timeout = 30            # haengende Verbindungen nicht ewig halten

        # --- Zugriff: gueltiger Schluessel (?key= oder Cookie), sonst nur Loopback UND ein Loopback-Host-Kopf.
        # Der Host-Kopf verhindert, dass eine fremde Webseite ihren eigenen Namen auf 127.0.0.1 zeigen laesst
        # (DNS-Rebinding) und so die Karte aus dem Browser heraus liest.
        def _authorized(self, q):
            """(Statuscode, Set-Cookie): 200 = erlaubt, 401 = Schluessel fehlt, 403 = Host-Kopf nicht erlaubt."""
            if app.key:
                want = app.key.encode()
                k = (q.get("key") or [""])[0]
                if k and secrets.compare_digest(k.encode(), want):
                    return 200, f"lk_key={app.key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000"
                try:
                    c = SimpleCookie(self.headers.get("Cookie", ""))
                except CookieError:
                    c = {}
                if "lk_key" in c and secrets.compare_digest(c["lk_key"].value.encode(), want):
                    return 200, None
            if not self.client_address[0].startswith(("127.", "::1", "::ffff:127.")):
                return 401, None
            extra_hosts = {str(h).lower() for h in app.cfg.get("allowed_hosts") or []}
            return (200 if host_name(self.headers.get("Host")) in LOOPBACK_NAMES | extra_hosts else 403), None

        def _send(self, code, body, ctype="application/json; charset=utf-8", extra=None):
            if isinstance(body, (dict, list)):
                body = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
            if isinstance(body, str):
                body = body.encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for k, v in {**SECURITY_HEADERS, **(extra or {})}.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            u = urlparse(self.path)
            q = parse_qs(u.query)
            code, cookie = self._authorized(q)
            if code != 200:
                why = "Zugriff nur mit Schluessel (?key=...)." if code == 401 else \
                    "Unbekannter Host-Name. Bitte http://127.0.0.1 verwenden oder den Namen in \"allowed_hosts\" eintragen."
                return self._send(code, f"<h1>Laborkarte</h1><p>{why}</p>", "text/html; charset=utf-8")
            extra = {"Set-Cookie": cookie} if cookie else None
            path = unquote(u.path)
            try:
                if path == "/api/topology":
                    return self._send(200, app.topo.public(), extra=extra)
                if path == "/api/ui" and app.bridge is not None:       # Einstellungen der Oberflaeche (lk/oberflaeche.py)
                    return oberflaeche.handle(self, app.bridge.own_port, SECURITY_HEADERS)
                if path == "/api/state":
                    return self._send(200, app.tick(), extra=extra)
                if path == "/api/summary":
                    return self._send(200, app.summary(), extra=extra)
                if path == "/api/ticker":
                    return self._send(200, list(app.bus.recent), extra=extra)
                if path.startswith("/api/job/"):
                    d = app.claude.detail(path[len("/api/job/"):])
                    return self._send(200 if d else 404, d or {"error": "unbekannt"}, extra=extra)
                if path.startswith("/api/comp/"):
                    d = app.components.detail(path[len("/api/comp/"):])
                    return self._send(200 if d else 404, d or {"error": "unbekannt"}, extra=extra)
                if path.startswith("/api/node/"):
                    d = app.node_detail(path[len("/api/node/"):])
                    return self._send(200 if d else 404, d or {"error": "unbekannt"}, extra=extra)
                if path == "/healthz":
                    return self._send(200, {"ok": True, "version": __version__, "uptime": int(time.time() - app.started)})
                if path == "/api/stream":
                    return self._stream(extra)
                if getattr(app, "conf", None) is not None and path.startswith("/api/conf/"):
                    return app.conf.handle_get(self, path, SECURITY_HEADERS)
                return self._static(path, extra)
            except (BrokenPipeError, ConnectionResetError):
                return

        # Leinwaende (Fernbrowser der 3D-Stadt): eigener, strengerer Zugang, siehe lk/canvas.py. Der LAN-Schluessel gilt hier nicht.
        def do_POST(self):
            path = urlparse(self.path).path
            try:
                # Shell und 3D-Arbeitsplatz (lk/shell.py): nur wenn eingeschaltet, sonst gibt es den Pfad nicht (404 unten)
                if getattr(app, "shells", None) is not None and path.startswith("/api/shell/"):
                    return app.shells.handle(self, path, SECURITY_HEADERS)
                # Konferenz, Seite des Gastgebers (lk/conf.py); die Gaeste haben ihren eigenen Lauscher (lk/guest.py)
                if getattr(app, "conf", None) is not None and path.startswith("/api/conf/"):
                    return app.conf.handle(self, path, SECURITY_HEADERS)
                if app.bridge is not None and path.startswith("/api/bridge/"):
                    return bridge.handle(self, app.bridge, path, SECURITY_HEADERS)
                if path == "/api/pad" and app.bridge is not None:      # Einmessung des Gamepads (lk/pad.py)
                    return pad.handle(self, app.bridge.own_port, SECURITY_HEADERS)
                if path == "/api/ui" and app.bridge is not None:
                    return oberflaeche.handle(self, app.bridge.own_port, SECURITY_HEADERS)
                if path == "/api/viewer":
                    return self._viewer()
                if path == "/api/canvas/stream":
                    return stream.handle(self, app, SECURITY_HEADERS)
                if app.canvases is None or not path.startswith("/api/canvas/"):
                    canvas.discard_body(self)
                    return self._send(404, "nicht gefunden", "text/plain; charset=utf-8", {"Connection": "close"})
                return canvas.handle(self, app.canvases, path, SECURITY_HEADERS)
            except (BrokenPipeError, ConnectionResetError):
                return

        def _viewer(self):
            own = self.server.server_address[1]
            if bridge.page_refusal(self.client_address, self.connection.getsockname(), self.headers, own):
                canvas.discard_body(self)
                return self._send(403, {"error": "nur von der Karte auf diesem Rechner"})
            try:
                n = int(self.headers.get("Content-Length") or 0)
                if not 0 < n <= 200:
                    raise ValueError
                visible = json.loads(self.rfile.read(n))["visible"] is True
            except (ValueError, KeyError, TypeError):
                self.close_connection = True
                return self._send(400, {"error": "Anfrage ungueltig"})
            app.viewer(visible)
            return self._send(200, {"ok": True})

        def _static(self, path, extra):
            if path in ("", "/"):
                path = "/index.html"
            fp = os.path.normpath(os.path.join(WEB, path.lstrip("/")))
            if not fp.startswith(WEB + os.sep) or not os.path.isfile(fp):
                return self._send(404, "nicht gefunden", "text/plain; charset=utf-8")
            ctype = mimetypes.guess_type(fp)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
                ctype += "; charset=utf-8"
            with open(fp, "rb") as f:
                self._send(200, f.read(), ctype, extra)

        def _stream(self, extra):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            for k, v in {**SECURITY_HEADERS, **(extra or {})}.items():
                self.send_header(k, v)
            self.end_headers()
            q = app.bus.subscribe()
            try:
                hello = {"type": "hello", "topology": app.topo.public(), "state": app.tick(), "recent": list(app.bus.recent)[-150:], "version": PAGE}
                self._sse(hello)
                last = time.time()
                while True:
                    try:
                        evt = q.get(timeout=1.0)
                        self._sse(evt)
                    except queue.Empty:
                        pass
                    if time.time() - last >= 3.0:
                        last = time.time()
                        self._sse(app.tick())
            except (BrokenPipeError, ConnectionResetError, socket.timeout, OSError):
                pass
            finally:
                app.bus.unsubscribe(q)

        def _sse(self, obj):
            self.wfile.write(b"data: " + json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode() + b"\n\n")
            self.wfile.flush()

    return H


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # Unter Windows erlaubt SO_REUSEADDR, einen Port zu teilen, an dem schon ein anderes Programm lauscht.
    allow_reuse_address = os.name != "nt"
    address_family = socket.AF_INET

    def handle_error(self, request, client_address):
        # Ein Browser, der mitten in der Antwort schliesst, ist kein Fehler des Dienstes (unter Windows meldet das ConnectionResetError).
        if not isinstance(sys.exc_info()[1], (ConnectionError, socket.timeout)):
            super().handle_error(request, client_address)


def make_shells(app, port):
    """Shell in der Szene ("shell") und 3D-Arbeitsplatz ("workspace") gibt es nur, solange die Konfiguration true sagt (ab Werk, lk/main.py).
    Sonst wird lk/shell.py nicht einmal geladen. Nur unter Linux und Windows, nie als root oder Administrator; vor dem ersten Terminal fragt
    die Karte nach."""
    scene, workspace = app.cfg.get("shell") is True, app.cfg.get("workspace") is True
    if not (scene or workspace):
        return None
    what = " und ".join(name for name, on in (("die Shell in der Szene", scene), ("der 3D-Arbeitsplatz", workspace)) if on)
    if sys.platform == "win32":
        from . import winuser
        if winuser.privileged():
            print(f"laborkarte: {what}: das gibt es nicht, wenn der Dienst als Administrator laeuft, es bleibt aus.", flush=True)
            return None
    elif not sys.platform.startswith("linux") or not os.path.exists("/proc/net/tcp"):
        print(f"laborkarte: {what}: das gibt es nur unter Linux und Windows, es bleibt aus.", flush=True)
        return None
    elif os.getuid() == 0:
        print(f"laborkarte: {what}: das gibt es nicht, wenn der Dienst als root laeuft, es bleibt aus.", flush=True)
        return None
    from . import shell                        # laedt die Terminal-Schicht des Systems
    shells = shell.Shells(app.topo, app.cfg, port, scene, workspace)
    print(f"laborkarte: ACHTUNG, {what} {'sind' if scene and workspace else 'ist'} eingeschaltet: Wer die Karte auf diesem Rechner unter deinem "
          f"Benutzer erreicht, kann Befehle mit deinen Rechten ausfuehren. Nur ueber http://127.0.0.1:{port}/, vor dem ersten Terminal fragt die "
          f"Karte nach. Abschalten: \"shell\": false, \"workspace\": false in config.json.", flush=True)
    return shells


def serve(app, bind, port):
    srv = Server((bind, port), make_handler(app))
    app.canvases = canvas.Canvases(app.cfg, srv.server_address[1])
    app.shells = make_shells(app, srv.server_address[1])
    from . import conf                                # erst hier: lk/guest.py baut auf diesem Modul auf
    app.conf = conf.make(app, srv.server_address[1])
    if app.conf:
        app.conf.watch()
    if app.cfg.get("bridge", True):
        try:
            app.bridge = bridge.Bridge(app.topo.nodes, lambda: {nid: n["state"] in ("on", "warn") for nid, n in app.state.snapshot_nodes().items()},
                                       bridge_key(), srv.server_address[1], app.cfg.get("stream_ready"))
        except OSError as e:              # ohne Schluesseldatei laeuft die Karte weiter, nur ohne Knoepfe
            print(f"laborkarte: Bruecke zu Meerkat ist aus, der Schluessel laesst sich nicht anlegen: {e}", flush=True)
    try:
        srv.serve_forever()
    finally:
        if app.conf:
            app.conf.shutdown()
        if app.shells:
            app.shells.shutdown()
