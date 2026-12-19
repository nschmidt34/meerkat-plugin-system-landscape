"""Bruecke zu Meerkat: Die Seite wuenscht, das Plugin System Landscape fuehrt mit den Funktionen der anderen
Plugins aus. Dieser Teil vermittelt nur und startet selbst nichts. Schnittstelle: docs/BRIDGE.md.

Zwei Gegenstellen, zwei Pruefungen, beide nur ueber Loopback und mit Loopback-Host-Kopf:
  Plugin  POST /api/bridge/poll   Schluessel aus der Datei, die nur der Benutzer lesen kann; kein Origin-Kopf
  Seite   POST /api/bridge/state  eigene Herkunft, eigener Kopf und (Linux) eine Verbindung desselben Benutzers;
          POST /api/bridge/call   dazu der Sitzungsschluessel aus state"""
import itertools
import json
import os
import secrets
import socket
import sys
import tempfile
import threading
import time

from . import canvas

ALIVE_S = 10.0       # so lange nach dem letzten Abholen gilt das Plugin als da
HOLD_S = 1.0         # so lange haelt ein Abholen ohne Befehle
CALL_S = 60.0        # so lange wartet die Seite auf ein Ergebnis (das Plugin meldet sich bei langen Laeufen nach 45 s)
MAX_BODY = 262144
MAX_MACHINES = 64
MAX_QUEUE = 32
OPS = {"choices", "confirm", "run", "terminal", "menu", "screen", "stream-stop"}
NO_RESULT = {"screen"}
LOCAL = {"127.0.0.1", "localhost", "::1"}
CLIENTS = ("127.0.0.1", "::1", "::ffff:127.0.0.1")
PROXY_HEADERS = ("Forwarded", "X-Forwarded-For", "X-Real-IP", "Cf-Connecting-Ip")
SOCKET_TABLES = ("/proc/net/tcp", "/proc/net/tcp6")


class BridgeError(Exception):
    def __init__(self, message, code=409):
        super().__init__(message)
        self.code = code


def match_node(machine, nodes):
    """Kennung des Karten-Knotens zu einer Meerkat-Maschine, sonst None. `meerkat` im Knoten hat Vorrang."""
    name, address = str(machine.get("name") or "").lower(), str(machine.get("address") or "").lower()
    for nid, n in nodes.items():
        want = str(n.get("meerkat") or "").lower()
        if want and want in (name, address):
            return nid
    for nid, n in nodes.items():
        if n.get("meerkat") is not None:
            continue
        probe = n.get("probe") or {}
        known = {str(probe.get(k) or "").lower() for k in ("alias", "addr", "ping")} | {str(n.get("label") or "").lower()}
        if probe.get("type") == "local":
            known |= LOCAL
        known.discard("")
        if name in known or address in known:
            return nid
    return None


def _machine(m):
    """Eine Maschine, wie das Plugin sie schickt, auf das gebracht, was hier gebraucht wird."""
    if not isinstance(m, dict) or not isinstance(m.get("id"), str):
        raise BridgeError("Anfrage ungueltig", 400)
    actions, menu = m.get("actions"), m.get("menu")
    return {"id": m["id"], "name": str(m.get("name") or ""), "address": str(m.get("address") or ""), "terminal": bool(m.get("terminal")),
            "actions": [a for a in actions if isinstance(a, dict) and isinstance(a.get("key"), str)] if isinstance(actions, list) else [],
            "menu": [e for e in menu if isinstance(e, dict) and isinstance(e.get("i"), int)] if isinstance(menu, list) else []}


def _usable(key):
    """Das Plugin schickt den Schluessel in einem Kopf und nimmt nur sichtbares ASCII."""
    return 0 < len(key) <= 1000 and all("!" <= c <= "~" for c in key)


class Bridge:
    def __init__(self, nodes, online, key_path, own_port):
        """nodes: Knoten der Topologie; online(): {Knoten: bool}."""
        self.nodes, self.online, self.own_port = nodes, online, own_port
        self.key = self._load_key(key_path)
        self.token = secrets.token_urlsafe(24)
        self.cv = threading.Condition()
        self.seen = float("-inf")
        self.machines = []
        self.screen = {"state": "none", "title": "", "text": ""}
        self.queue = []
        self.waiting = {}           # id -> None oder Ergebnis
        self.ids = itertools.count(1)

    @staticmethod
    def _load_key(path):
        """Den vorhandenen Schluessel weiterverwenden, sonst einen neuen anlegen (0600)."""
        try:
            with open(path, encoding="ascii") as f:
                key = f.read(2000).strip()
        except (FileNotFoundError, UnicodeDecodeError):
            key = ""
        if _usable(key):
            os.chmod(path, 0o600)                    # unter Windows ohne Wirkung: dort schuetzt das Benutzerprofil
            return key
        folder = os.path.dirname(path)
        os.makedirs(folder, mode=0o700, exist_ok=True)
        key = secrets.token_urlsafe(32)
        fd, new = tempfile.mkstemp(prefix=".bridge-", dir=folder)      # 0600, und kein halb geschriebener Schluessel
        with os.fdopen(fd, "w", encoding="ascii") as f:
            f.write(key + "\n")
        os.replace(new, path)
        return key

    def alive(self):
        return time.monotonic() - self.seen < ALIVE_S

    def _by_node(self):
        out = {}
        for m in self.machines:
            nid = match_node(m, self.nodes)
            if nid and nid not in out:
                out[nid] = m
        return out

    # --- Plugin -----------------------------------------------------------------------------------------------
    def poll(self, body):
        machines, results, screen = body.get("machines"), body.get("results"), body.get("screen")
        if not isinstance(machines, list) or len(machines) > MAX_MACHINES:
            raise BridgeError("Anfrage ungueltig", 400)
        machines = [_machine(m) for m in machines]
        with self.cv:
            self.seen = time.monotonic()
            self.machines = machines
            if isinstance(screen, dict):
                self.screen = {k: str(screen.get(k) or "")[:500] for k in ("state", "title", "text")}
            for r in results if isinstance(results, list) else []:
                if isinstance(r, dict) and isinstance(r.get("id"), int) and r["id"] in self.waiting:
                    self.waiting[r["id"]] = {k: v for k, v in r.items() if k != "id"}
            self.cv.notify_all()
            self.cv.wait_for(lambda: self.queue, timeout=HOLD_S)
            commands, self.queue = self.queue, []
            by_node = self._by_node()
        state = self.online()
        return {"commands": commands, "online": {m["id"]: bool(state.get(nid)) for nid, m in by_node.items()}}

    # --- Seite ------------------------------------------------------------------------------------------------
    def state(self):
        with self.cv:
            if not self.alive():
                return {"available": False}
            by_node, screen = self._by_node(), dict(self.screen)
        online = self.online()
        return {"available": True, "token": self.token, "screen": screen, "nodes": {
            nid: {"machine": m["id"], "online": bool(online.get(nid)), "actions": m["actions"], "terminal": m["terminal"], "menu": m["menu"]}
            for nid, m in by_node.items()}}

    def _command(self, op, body):
        command = {"op": op}
        if op == "screen":
            rect = body.get("rect")
            if not isinstance(rect, dict):
                raise BridgeError("Anfrage ungueltig", 400)
            command["rect"] = {k: canvas._num(rect.get(k, 0), -20000, 20000) for k in ("x", "y", "w", "h", "vw", "vh")}
            command["visible"] = bool(body.get("visible"))
            return command
        if op == "stream-stop":
            return command
        node = body.get("node")
        machine = self._by_node().get(node) if isinstance(node, str) else None
        if machine is None:
            raise BridgeError("diese Maschine kennt Meerkat nicht")
        command["machine"] = machine["id"]
        if op in ("choices", "confirm", "run"):
            # Nur was das Plugin gerade selbst anbietet, geht weiter.
            if body.get("action") not in [a["key"] for a in machine["actions"]]:
                raise BridgeError("das wird gerade nicht angeboten")
            command["action"] = body["action"]
            command["choice"] = self._choice(body.get("choice"))
        if op == "menu":
            if type(body.get("i")) is not int or body["i"] not in [e["i"] for e in machine["menu"]]:
                raise BridgeError("diesen Eintrag gibt es nicht")
            command["i"] = body["i"]
        return command

    def call(self, body, timeout=CALL_S):
        op = body.get("op")
        if not isinstance(op, str) or op not in OPS:
            raise BridgeError("unbekannter Befehl", 400)
        with self.cv:
            if not self.alive():
                raise BridgeError("Meerkat antwortet nicht")
            command = self._command(op, body)
            if op == "screen":
                self.queue = [c for c in self.queue if c["op"] != "screen"]      # nur das neueste zaehlt
            if len(self.queue) >= MAX_QUEUE:
                raise BridgeError("zu viele offene Befehle")
            cid = command["id"] = next(self.ids)
            self.queue.append(command)
            if op not in NO_RESULT:
                self.waiting[cid] = None
            self.cv.notify_all()
            if op in NO_RESULT:
                return {"ok": True}
            try:
                if not self.cv.wait_for(lambda: self.waiting[cid] is not None, timeout=timeout):
                    # Noch nicht abgeholt: zuruecknehmen, damit nichts spaeter ueberraschend passiert.
                    self.queue = [c for c in self.queue if c["id"] != cid]
                    raise BridgeError("keine Antwort von Meerkat")
                return self.waiting[cid]
            finally:
                self.waiting.pop(cid, None)

    @staticmethod
    def _choice(c):
        if c is None:
            return None
        if not isinstance(c, dict) or not isinstance(c.get("id"), str) or not isinstance(c.get("title"), str):
            raise BridgeError("Anfrage ungueltig", 400)
        # Nicht kuerzen: das Plugin nimmt nur eine Auswahl, die genau so angeboten wurde.
        return {"id": c["id"], "title": c["title"]}


# --- Zugang ---------------------------------------------------------------------------------------------------

def same_user(client, server, tables=SOCKET_TABLES):
    """Gehoert die Gegenstelle dieser Verbindung (client und server je (ip, port), IPv4) dem Benutzer des Dienstes?
    Loopback allein trennt die Benutzer eines Rechners nicht."""
    def hexed(addr, mapped):
        return ("0000000000000000FFFF0000" if mapped else "") + socket.inet_aton(addr[0])[::-1].hex().upper() + ":%04X" % addr[1]
    for table in tables:
        mapped = table.endswith("6")             # ein Browser mit IPv6-Sockel steht mit ::ffff:127.0.0.1 in der zweiten Liste
        try:
            local, remote = hexed(client, mapped), hexed(server, mapped)
            with open(table, encoding="ascii") as f:
                for line in f:
                    p = line.split()
                    if len(p) > 7 and p[1] == local and p[2] == remote:
                        return int(p[7]) == os.getuid()
        except (OSError, ValueError):
            continue
    return False


def plugin_refusal(client_ip, headers, own_port, key):
    """None, wenn die Anfrage vom Plugin auf diesem Rechner kommt. Browser schicken bei POST immer Origin."""
    if client_ip not in CLIENTS:
        return "client"
    hosts = headers.get_all("Host") or []
    if len(hosts) != 1 or hosts[0].strip().lower() not in {f"127.0.0.1:{own_port}", f"localhost:{own_port}", f"[::1]:{own_port}"}:
        return "host"
    if headers.get("Origin") is not None:
        return "origin"
    if any(headers.get(h) is not None for h in PROXY_HEADERS):
        return "proxy"
    given = (headers.get("X-LK-Bridge") or "").encode("latin-1", "replace")
    if not secrets.compare_digest(given, key.encode()):
        return "key"
    return None


def page_refusal(client, server, headers, own_port):
    """None, wenn die Anfrage von der Karte selbst kommt, im Browser desselben Benutzers. Unter Windows laesst sich
    der Benutzer der Gegenstelle so nicht feststellen; dort gelten nur die uebrigen Pruefungen."""
    why = canvas.refuse_reason(client[0], headers, own_port)
    if why:
        return why
    if headers.get("X-LK-Page") != "1":
        return "page"
    if sys.platform.startswith("linux") and not same_user(client, server):
        return "user"
    return None


def handle(h, bridge, path, headers_out):
    """Bedient POST /api/bridge/*. `h` ist der BaseHTTPRequestHandler."""
    def send(code, body):
        data = json.dumps(body, ensure_ascii=False).encode()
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
        h.close_connection = True                  # der Rumpf wird nicht gelesen
        return send(code, {"error": message})

    op = path[len("/api/bridge/"):]
    if op not in ("poll", "state", "call"):
        return refuse(404, "unbekannt")
    if op == "poll":
        if plugin_refusal(h.client_address[0], h.headers, bridge.own_port, bridge.key):
            return refuse(403, "nur vom Plugin auf diesem Rechner")
    elif page_refusal(h.client_address, h.connection.getsockname(), h.headers, bridge.own_port):
        return refuse(403, "nur von der Karte auf diesem Rechner")
    if op == "call":
        given = (h.headers.get("X-LK-Token") or "").encode("latin-1", "replace")
        if not secrets.compare_digest(given, bridge.token.encode()):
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
        if op == "poll":
            return send(200, bridge.poll(d))
        if op == "state":
            return send(200, bridge.state())
        return send(200, bridge.call(d))
    except BridgeError as e:
        return send(e.code, {"error": str(e)})
    except canvas.CanvasError as e:
        return send(400, {"error": str(e)})
