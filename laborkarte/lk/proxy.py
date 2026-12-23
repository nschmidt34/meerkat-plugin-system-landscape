"""Filternder HTTP-Proxy fuer den Konferenz-Browser (lk/confweb.py). Er ist dessen einziger Weg ins Netz.

Diesen Browser steuern Gaeste aus dem Internet, er laeuft aber auf dem Rechner des Gastgebers. Die Karte auf 127.0.0.1 traut Programmen desselben
Benutzers: kaeme eine Seite dorthin, gaebe es eine Shell. Deshalb gilt:
  Verbunden wird nur mit oeffentlichen IPv4-Adressen. Alle Adressen eines Namens muessen oeffentlich sein, sonst gar keine.
  Verbunden wird mit genau der geprueften Adresse (kein zweites Nachschlagen, also kein DNS-Rebinding).
  IPv6 wird nie verbunden: im Heimnetz haben die Geraete oeffentliche IPv6-Adressen, die sich von Internet-Zielen nicht sicher trennen lassen.
  Eigene Adressen und Netze, die dieser Rechner direkt oder ueber eigene Routen erreicht, zaehlen nicht als oeffentlich."""
import ipaddress
import os
import select
import shutil
import socket
import socketserver
import struct
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit

from .util import no_window

MAX_HEAD = 32 * 1024
MAX_UPLOAD = 25 * 1024 * 1024
MAX_CONNECTIONS = 192
HEAD_TIMEOUT = 20
IDLE_TUNNEL = 15 * 60
IDLE_REPLY = 120
ROUTES = "/proc/net/route"

# Ausdruecklich aufgezaehlt: was is_global je nach Python-Fassung anders sieht, soll nicht von der Fassung abhaengen.
BLOCKED4 = [ipaddress.ip_network(n) for n in (
    "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
    "192.31.196.0/24", "192.52.193.0/24", "192.88.99.0/24", "192.168.0.0/16", "192.175.48.0/24", "198.18.0.0/15", "198.51.100.0/24",
    "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4", "168.63.129.16/32")]
GLOBAL6 = ipaddress.ip_network("2000::/3")
BLOCKED6 = [ipaddress.ip_network(n) for n in ("2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20")]


class Refused(Exception):
    pass


def is_public(address, blocked=()):
    """Gehoert diese Adresse (Text) ins oeffentliche Internet? Im Zweifel nein."""
    if "%" in address:
        return False
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if any(ip.version == n.version and ip in n for n in blocked):
        return False
    if ip.version == 4:
        return ip.is_global and not any(ip in n for n in BLOCKED4)
    # IPv6: nur gewoehnliche oeffentliche Adressen; IPv4-abgebildete, NAT64 und oertliche liegen ausserhalb von 2000::/3, 6to4 und Teredo sind genannt.
    return ip in GLOBAL6 and ip.is_global and not any(ip in n for n in BLOCKED6)


def routed_networks(text):
    """Netze aus /proc/net/route, die eine eigene Route haben (mindestens /8): Heimnetz, VPN, Docker, auch mit oeffentlichen Adressen."""
    nets = []
    for line in text.splitlines()[1:]:
        p = line.split()
        if len(p) < 8:
            continue
        try:
            dest = socket.inet_ntoa(struct.pack("=I", int(p[1], 16)))
            mask = socket.inet_ntoa(struct.pack("=I", int(p[7], 16)))
            net = ipaddress.ip_network(f"{dest}/{mask}", strict=False)
        except (ValueError, OSError, struct.error):
            continue
        if net.prefixlen >= 8:
            nets.append(net)
    return nets


def listed_networks(text):
    """Netze aus "ip -4 route show table all" (mindestens /8): auch die der Regel-Tabellen (WireGuard, Tailscale), die /proc/net/route nicht zeigt."""
    nets = []
    for line in text.splitlines():
        p = line.split()
        if p and p[0] in ("local", "broadcast", "unicast", "multicast", "anycast", "blackhole", "unreachable", "prohibit", "throw", "nat"):
            p = p[1:]
        if not p or p[0] == "default":
            continue
        try:
            net = ipaddress.ip_network(p[0], strict=False)
        except ValueError:
            continue
        if net.version == 4 and net.prefixlen >= 8:
            nets.append(net)
    return nets


_routes = [0.0, None]                   # gemerkt: (bis wann, Netze)


def own_routes():
    """Alle Netze mit eigener Route, oder None, wenn sich das nicht feststellen laesst."""
    now = time.monotonic()
    if now < _routes[0]:
        return _routes[1]
    nets = None
    try:
        with open(ROUTES, encoding="ascii") as f:
            nets = routed_networks(f.read())
    except OSError:
        pass
    tool = shutil.which("ip") or next((p for p in ("/usr/sbin/ip", "/sbin/ip") if os.path.exists(p)), None)
    if nets is not None and tool:
        try:
            r = subprocess.run([tool, "-4", "route", "show", "table", "all"], capture_output=True, timeout=5, check=True, **no_window())
            nets = nets + listed_networks(r.stdout.decode("ascii", "replace"))
        except (OSError, subprocess.SubprocessError):
            nets = None
    _routes[0], _routes[1] = now + 10, nets
    return nets


def is_own(address):
    """Eine Adresse dieses Rechners (auf irgendeiner Schnittstelle) oder ein Netz mit eigener Route."""
    ip = ipaddress.ip_address(address)
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:       # verschickt nichts, waehlt nur die Absenderadresse
            s.connect((address, 9))
            if s.getsockname()[0] == address:
                return True
    except OSError:
        return True                                                        # nicht erreichbar oder Rundruf: dann auch nicht verbinden
    if sys.platform.startswith("linux"):
        nets = own_routes()
        return nets is None or any(ip in n for n in nets)
    return False


def resolve(host, port):
    return [info[4][0] for info in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)]


class Guard:
    """Entscheidet, wohin verbunden werden darf. resolve, own und connect lassen sich fuer Tests ersetzen."""

    def __init__(self, blocked=(), resolve=resolve, own=is_own, connect=None):
        self.blocked = [ipaddress.ip_network(b, strict=False) for b in blocked]
        self.resolve, self.own = resolve, own
        self.connect = connect or (lambda address, port: socket.create_connection((address, port), timeout=10))

    def block(self, address):
        """Ein weiteres Ziel sperren (Adresse oder Netz), auch waehrend der Proxy laeuft."""
        self.blocked = self.blocked + [ipaddress.ip_network(address, strict=False)]

    def addresses(self, host, port):
        """Die IPv4-Adressen eines Ziels, wenn ALLE seine Adressen oeffentlich sind; sonst Refused."""
        if not host or len(host) > 253 or "%" in host or not 0 < port < 65536:
            raise Refused("Adresse ungueltig")
        try:
            found = list(dict.fromkeys(self.resolve(host, port)))
        except (OSError, UnicodeError, ValueError):
            raise Refused("der Name ist unbekannt")
        if not found or not all(is_public(a, self.blocked) for a in found):
            raise Refused("nur Ziele im öffentlichen Internet")
        four = [a for a in found if ":" not in a]
        if not four:
            raise Refused("Ziele nur mit IPv6 sind hier nicht erreichbar")
        if any(self.own(a) for a in four):
            raise Refused("nur Ziele im öffentlichen Internet")
        return four

    def open(self, host, port):
        error = None
        for address in self.addresses(host, port)[:4]:
            try:
                return self.connect(address, port)
            except OSError as e:
                error = e
        raise error or OSError("nicht erreichbar")


def split_target(method, target):
    """(Rechner, Port, Pfad, Netzteil) der Anfragezeile; Pfad None bei CONNECT."""
    if any(ord(c) <= 0x20 or ord(c) >= 0x7F for c in target) or "\\" in target or "#" in target:
        raise Refused("Adresse ungueltig")
    try:
        if method == "CONNECT":
            u = urlsplit("//" + target)
            if u.netloc != target or u.username is not None or u.port is None:
                raise Refused("Adresse ungueltig")
            return u.hostname, u.port, None, u.netloc
        u = urlsplit(target)
        if u.scheme.lower() != "http" or u.username is not None or u.password is not None or not u.hostname:
            raise Refused("nur http und https")
        path = (u.path or "/") + ("?" + u.query if u.query else "")
        return u.hostname, u.port or 80, path, u.netloc
    except ValueError:
        raise Refused("Adresse ungueltig")


class _Handler(socketserver.BaseRequestHandler):
    def handle(self):
        srv = self.server
        client = self.request
        upstream = None
        try:
            client.settimeout(HEAD_TIMEOUT)
            head, rest = self._read_head(client)
            if head is None:
                return
            lines = head.decode("latin-1").split("\r\n")
            parts = lines[0].split(" ")
            if len(parts) != 3 or not parts[2].startswith("HTTP/1.") or not parts[0].isalpha():
                return self._answer(client, 400, "Anfrage ungueltig")
            method = parts[0].upper()
            try:
                host, port, path, netloc = split_target(method, parts[1])
                srv.note(host, port)
                page = srv.pages.get(host)
                if page is not None and method == "GET" and port == 80:     # die Seiten der Selbstpruefung kommen von hier
                    return self._answer(client, 200, page)
                upstream = srv.guard.open(host, port)
            except Refused as e:
                return self._answer(client, 403, str(e))
            except (OSError, UnicodeError):
                return self._answer(client, 502, "nicht erreichbar")
            srv.track(upstream)
            client.settimeout(IDLE_TUNNEL)
            upstream.settimeout(IDLE_TUNNEL)
            if method == "CONNECT":
                client.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
                if rest:
                    upstream.sendall(rest)
                self._pipe(client, upstream, True, IDLE_TUNNEL)
            else:
                self._http(client, upstream, method, path, netloc, lines[1:], rest)
        except (OSError, ValueError):
            pass
        finally:
            if upstream is not None:
                srv.untrack(upstream)
                upstream.close()

    def _read_head(self, sock):
        buf = bytearray()
        end = time.monotonic() + HEAD_TIMEOUT
        while b"\r\n\r\n" not in buf:
            if len(buf) > MAX_HEAD or time.monotonic() > end:
                return None, None
            chunk = sock.recv(8192)
            if not chunk:
                return None, None
            buf += chunk
        head, rest = bytes(buf).split(b"\r\n\r\n", 1)
        return (head, rest) if len(head) <= MAX_HEAD else (None, None)

    def _answer(self, sock, code, text):
        if code == 200:
            body = text.encode()
        else:
            body = f"<!doctype html><meta charset=utf-8><title>Laborkarte</title><h1>Laborkarte</h1><p>{text}</p>".encode()
        sock.sendall(f"HTTP/1.1 {code} {'OK' if code == 200 else 'Abgelehnt'}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {len(body)}\r\n"
                     f"Connection: close\r\n\r\n".encode() + body)

    def _http(self, client, upstream, method, path, netloc, header_lines, rest):
        """Genau eine Anfrage je Verbindung: nichts, was danach vom Browser kommt, geht noch weiter (kein zweites Ziel ueber denselben Weg)."""
        headers, length = [], None
        for line in header_lines:
            name, sep, value = line.partition(":")
            if not sep or not name or name != name.strip() or "\n" in line or "\r" in line:
                return self._answer(client, 400, "Anfrage ungueltig")
            key = name.lower()
            if key == "transfer-encoding" or key == "upgrade":
                return self._answer(client, 501, "Anfrageart nicht unterstützt")
            if key == "content-length":
                if length is not None or not value.strip().isdigit():
                    return self._answer(client, 400, "Anfrage ungueltig")
                length = int(value)
            if key not in ("host", "connection", "proxy-connection", "keep-alive", "proxy-authorization", "te", "trailer"):
                headers.append(line)
        length = length or 0
        if length > MAX_UPLOAD:
            return self._answer(client, 413, "Anfrage zu groß")
        upstream.sendall("\r\n".join([f"{method} {path} HTTP/1.1", f"Host: {netloc}", *headers, "Connection: close", "", ""]).encode("latin-1"))
        body = rest[:length]
        if body:
            upstream.sendall(body)
        left = length - len(body)
        while left > 0:
            chunk = client.recv(min(65536, left))
            if not chunk:
                return
            upstream.sendall(chunk)
            left -= len(chunk)
        head, more = self._read_head(upstream)
        if head is None:
            return self._answer(client, 502, "nicht erreichbar")
        lines = head.decode("latin-1").split("\r\n")
        keep = [l for l in lines[1:] if l.partition(":")[0].strip().lower() not in ("connection", "keep-alive", "proxy-connection", "upgrade")]
        client.sendall("\r\n".join([lines[0], *keep, "Connection: close", "", ""]).encode("latin-1"))
        # Ist die Laenge bekannt, ist nach dem Rumpf Schluss, auch wenn der Server die Verbindung offen halten will
        fields = {l.partition(":")[0].strip().lower(): l.partition(":")[2].strip() for l in keep}
        status = lines[0].split(" ")[1:2]
        left = None
        if method == "HEAD" or status in (["204"], ["304"]):
            left = 0
        elif "transfer-encoding" not in fields and fields.get("content-length", "").isdigit():
            left = int(fields["content-length"])
        if left is not None:
            more = more[:left]
            left -= len(more)
        client.sendall(more)
        self._pipe(client, upstream, False, IDLE_REPLY, left)

    def _pipe(self, client, upstream, both, idle, left=None):
        socks = [client, upstream]
        while left is None or left > 0:
            ready = select.select(socks, [], [], idle)[0]
            if not ready:
                return
            for s in ready:
                data = s.recv(65536)
                if not data:
                    return
                if s is upstream:
                    if left is not None:
                        data = data[:left]
                        left -= len(data)
                    client.sendall(data)
                elif both:
                    upstream.sendall(data)
                else:
                    return                          # nach der einen Anfrage kommt vom Browser nichts mehr weiter


class _Server(socketserver.ThreadingTCPServer):
    request_queue_size = 128            # eine Seite oeffnet viele Verbindungen zugleich; mit 5 gehen unter Windows Anfragen verloren
    daemon_threads = True
    block_on_close = False

    def __init__(self, guard):
        super().__init__(("127.0.0.1", 0), _Handler)
        self.guard = guard
        self.slots = threading.BoundedSemaphore(MAX_CONNECTIONS)
        self.open = set()
        self.olock = threading.Lock()
        self.seen = []                  # zuletzt angefragte Ziele (nur fuer die Selbstpruefung des Browsers, lk/confweb.py)
        self.pages = {}                 # deren Seiten: erfundener Name -> HTML

    def note(self, host, port):
        with self.olock:
            self.seen.append((host, port))
            del self.seen[:-200]

    def track(self, sock):
        with self.olock:
            self.open.add(sock)

    def untrack(self, sock):
        with self.olock:
            self.open.discard(sock)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            return self.shutdown_request(request)
        self.track(request)
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.untrack(request)
            self.slots.release()

    def handle_error(self, request, client_address):
        pass


class Proxy:
    def __init__(self, guard=None):
        self.server = _Server(guard or Guard())
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, args=(.2,), name="konferenz-proxy", daemon=True).start()

    def saw(self, host, port=None):
        with self.server.olock:
            return any(h == host and (port is None or p == port) for h, p in self.server.seen)

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        with self.server.olock:
            socks = list(self.server.open)
        for s in socks:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
