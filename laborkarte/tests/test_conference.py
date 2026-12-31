"""Konferenz-Modus: Wege des Gastgebers und der Gaeste ueber echtes HTTP, Raumregeln, Pause, Verbergen und Versuche, das zu umgehen."""
import json
import os
import socket
import struct
import sys
import tempfile
import threading
import time
import unittest
from contextlib import redirect_stdout
from http.client import HTTPConnection
from io import StringIO
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk import conf, demo, guest, relay, room
from lk.claude import Job
from lk.server import Server, make_handler

LINUX = sys.platform.startswith("linux") and os.path.exists("/proc/net/tcp")
if LINUX:
    from lk import shell


def png(w=1, h=1, pad=20):
    return b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + struct.pack(">II", w, h) + b"\x08\x02\x00\x00\x00" + b"x" * pad


def request(port, method, path, body=None, headers=None, timeout=30):
    c = HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        c.request(method, path, body, headers or {})
        r = c.getresponse()
        return r.status, r, r.read()
    finally:
        c.close()


class Guest:
    def __init__(self, case, name="Gast", cookie=None):
        self.case, self.name, self.cookie = case, name, cookie

    def headers(self, ctype="application/json", **more):
        h = {"Content-Type": ctype, "X-LK-Page": "1"}
        if self.cookie:
            h["Cookie"] = self.cookie
        h.update(more)
        return {k: v for k, v in h.items() if v is not None}

    def join(self, code=None, **more):
        status, r, data = request(self.case.gport, "POST", "/api/join", {"code": code or self.case.code, "name": self.name}, self.headers(**more))
        if r.getheader("Set-Cookie"):
            self.set_cookie = r.getheader("Set-Cookie")
            self.cookie = self.set_cookie.split(";")[0]
        d = json.loads(data)
        self.pid = d.get("pid")
        return status, d

    def post(self, name, body, **more):
        status, _, data = request(self.case.gport, "POST", "/api/room/" + name, body, self.headers(**more))
        return status, data if name == "frames" and status == 200 else json.loads(data)

    def op(self, op, **d):
        return self.post("op", dict(d, op=op))

    def get(self, path):
        status, r, data = request(self.case.gport, "GET", path, headers=self.headers(ctype=None))
        return status, data

    def poll(self, rev=0, wait=0, **d):
        status, out = self.post("poll", dict(d, rev=rev, wait=wait))
        assert status == 200, (status, out)
        return out


class Base(unittest.TestCase):
    """Die Demo-Karte mit eingeschalteter Konferenz (Gast-Port frei gewaehlt, nur Loopback) und einer eigenen Mini-Oberflaeche."""

    FILES = {"index.html": "<!doctype html><html><head><title>Karte</title></head><body></body></html>", "app.js": "// app",
             "guest.html": "<!doctype html><title>Beitreten</title>", "guest.js": "// guest", "guest.css": "/* guest */",
             "vendor/x.js": "// x", ".geheim": "versteckt"}

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.web = os.path.join(self.tmp.name, "web")
        os.makedirs(os.path.join(self.web, "vendor"))
        for name, text in self.FILES.items():
            with open(os.path.join(self.web, name), "w", encoding="utf-8") as f:
                f.write(text)
        with open(os.path.join(self.tmp.name, "draussen.txt"), "w", encoding="utf-8") as f:
            f.write("GEHEIMNIS")
        patch = mock.patch.object(guest, "WEB", self.web)
        patch.start()
        self.addCleanup(patch.stop)

        self.app = demo.build()
        self.srv = Server(("127.0.0.1", 0), make_handler(self.app))
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, args=(.05,), daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        self.app.cfg["conference"] = {"port": 0, "bind": "127.0.0.1"}
        self.app.conf = conf.make(self.app, self.port)
        said = mock.patch("builtins.print")
        said.start()
        self.addCleanup(said.stop)
        self.addCleanup(self.app.conf.shutdown)
        self.token = self.host_raw("session", {}, token=None)[1]["token"]

    def host_headers(self, ctype="application/json", token=True, **change):
        h = {"Content-Type": ctype, "Origin": f"http://127.0.0.1:{self.port}", "X-LK-Page": "1"}
        if token:
            h["X-LK-Conf"] = self.token if token is True else token
        h.update(change)
        return {k: v for k, v in h.items() if v is not None}

    def host_raw(self, path, body, token=True, **change):
        status, _, data = request(self.port, "POST", "/api/conf/" + path, body, self.host_headers(token=token, **change))
        return status, json.loads(data) if not path.endswith("frames") or status != 200 else data

    def host(self, name, body=None):
        status, out = self.host_raw("room/" + name, body or {})
        self.assertEqual(status, 200, out)
        return out

    def hop(self, op, **d):
        return self.host("op", dict(d, op=op))

    def start(self):
        status, info = self.host_raw("start", {"name": "Niko"})
        self.assertEqual(status, 200, info)
        self.gport, self.code = info["port"], info["links"]["lan"].split("#")[1]
        self.session = self.app.conf.session
        return info

    def member(self, name="Gast", seat=None):
        g = Guest(self, name)
        self.assertEqual(g.join()[0], 200)
        self.hop("admit", pid=g.pid, ok=True)
        if seat is not None:
            self.assertEqual(g.op("seat", seat=seat)[0], 200)
        return g


class HostRoutes(Base):
    def test_session_and_start(self):
        status, info = self.host_raw("session", {}, token=None)
        self.assertEqual((status, info["available"], info["active"], info["links"]), (200, True, False, {"lan": None, "public": None}))
        info = self.start()
        self.assertTrue(info["active"])
        self.assertRegex(info["links"]["lan"], r"^http://127\.0\.0\.1:\d+/#[A-Za-z0-9_\-]{32}$")
        self.assertEqual(self.start()["links"], info["links"])              # zweites "start" aendert nichts
        self.assertEqual(self.host_raw("stop", {})[1]["active"], False)
        self.assertNotEqual(self.start()["links"]["lan"].split("#")[1], info["links"]["lan"].split("#")[1])

    def test_only_the_card_itself(self):
        self.start()
        for change in ({"X-LK-Page": None}, {"Origin": None}, {"Origin": "http://evil.example"}, {"Origin": f"http://localhost:{self.port}"},
                       {"Host": f"localhost:{self.port}", "Origin": f"http://localhost:{self.port}"}, {"Host": "evil.example"},
                       {"Sec-Fetch-Site": "cross-site"}, {"X-Forwarded-For": "1.2.3.4"}, {"Content-Type": "text/plain"}):
            for path in ("session", "start", "stop", "room/poll", "room/op"):
                status, out = self.host_raw(path, {"rev": 0, "wait": 0}, **change)
                self.assertIn(status, (403,), (path, change))
                self.assertNotIn("token", out)
        self.assertIsNotNone(self.app.conf.session)

    def test_token_needed_and_lan_key_does_not_help(self):
        self.start()
        self.app.key = "k-test"
        self.addCleanup(setattr, self.app, "key", None)
        for token in (None, "falsch", self.token + "x"):
            for path in ("start", "stop", "room/poll", "room/windows"):
                self.assertEqual(self.host_raw(path, {}, token=token, Cookie="lk_key=k-test")[0], 401, (path, token))
        self.assertIsNotNone(self.app.conf.session)

    def test_images_need_the_headers_too(self):
        self.start()
        status, out = self.host_raw("room/upload", png(), **{"Content-Type": "image/png"})
        self.assertEqual(status, 200, out)
        path = "/api/conf/room/image/" + out["id"]
        good = {"X-LK-Page": "1", "X-LK-Conf": self.token}
        status, r, data = request(self.port, "GET", path, headers=good)
        self.assertEqual((status, data, r.getheader("Content-Type")), (200, png(), "image/png"))
        self.assertIn("sandbox", r.getheader("Content-Security-Policy"))
        for headers in ({}, {"X-LK-Page": "1"}, {"X-LK-Conf": self.token}, dict(good, Origin="http://evil.example"),
                        dict(good, Host=f"localhost:{self.port}")):
            self.assertIn(request(self.port, "GET", path, headers=headers)[0], (401, 403), headers)

    def test_remote_addresses_are_refused(self):
        class H:
            client_address = ("192.168.1.20", 5)

        self.assertEqual(self.app.conf.refusal(H()), "client")

    def test_switched_off(self):
        self.assertIsNone(conf.make(mock.Mock(cfg={"conference": False}), self.port))
        self.app.conf = None
        self.assertEqual(request(self.port, "POST", "/api/conf/session", b"{}", self.host_headers())[0], 404)

    def test_settings_are_checked(self):
        with redirect_stdout(StringIO()):
            s = conf.settings({"conference": {"public_url": "javascript:alert(1)", "relay": {"ssh": "-oProxyCommand=x", "remote": "1:2"}}}, 8790)
            self.assertEqual((s["public_url"], s["relay"], s["port"], s["bind"]), ("", None, 8795, "0.0.0.0"))
            self.assertIsNone(conf.settings({"conference": {"port": 8790}}, 8790))
            self.assertIsNone(conf.settings({"conference": {"block": ["kein netz"]}}, 8790))
        s = conf.settings({"conference": {"public_url": "https://konf.example.org/lk/"}}, 8790)
        self.assertEqual(s["public_url"], "https://konf.example.org/lk")

    def test_port_taken(self):
        with socket.socket() as other:
            other.bind(("127.0.0.1", 0))
            other.listen(1)
            self.app.conf.settings["port"] = other.getsockname()[1]
            status, out = self.host_raw("start", {})
            if os.name != "nt":
                self.assertEqual(status, 409, out)


class Joining(Base):
    def setUp(self):
        super().setUp()
        self.start()

    def test_waiting_room(self):
        g = Guest(self)
        self.assertEqual(g.join(), (200, {"pid": "p2", "state": "waiting"}))
        for part in ("HttpOnly", "SameSite=Strict", "Path=/"):
            self.assertIn(part, g.set_cookie)
        self.assertNotIn("Secure", g.set_cookie)
        self.assertEqual(json.loads(g.get("/api/me")[1])["state"], "waiting")
        for name in ("poll", "op", "windows", "screen", "frames", "web", "route", "upload"):
            self.assertEqual(g.post(name, {})[0], 403, name)
        for path in ("/api/topology", "/api/state", "/api/stream", "/api/ticker", "/api/job/s:aaaa1111", "/api/node/nas", "/api/room/image/x"):
            self.assertEqual(g.get(path)[0], 403, path)
        self.assertEqual(g.get("/app.js")[0], 404)
        self.assertEqual(g.get("/")[1], self.FILES["guest.html"].encode())
        self.assertEqual([p["id"] for p in self.host("poll", {"rev": 0})["lobby"]], ["p2"])
        self.assertEqual(g.join()[1]["pid"], "p2")                           # mit Cookie kein zweiter Eintrag
        self.hop("admit", pid="p2", ok=True)
        self.assertEqual(json.loads(g.get("/api/me")[1])["state"], "admitted")
        self.assertIn(b'<head>\n<meta name="lk-guest" content="1">', g.get("/")[1])
        self.assertEqual(g.get("/index.html")[1], g.get("/")[1])
        self.assertEqual(g.get("/app.js")[0], 200)
        self.assertEqual(g.get("/api/state")[0], 200)
        self.app.topo.raw["nodes"][0]["meerkat"] = "rechner.intern"
        self.addCleanup(self.app.topo.raw["nodes"][0].pop, "meerkat")
        self.assertNotIn(b"rechner.intern", g.get("/api/topology")[1])

    def test_denied_and_kicked(self):
        a, b = Guest(self, "A"), Guest(self, "B")
        a.join(), b.join()
        self.hop("admit", pid=a.pid, ok=False)
        self.hop("admit", pid=b.pid, ok=True)
        self.hop("kick", pid=b.pid)
        for g in (a, b):
            self.assertEqual(json.loads(g.get("/api/me")[1])["state"], "denied")
            self.assertEqual(g.post("poll", {"rev": 0})[0], 403)
            self.assertEqual(g.get("/api/state")[0], 403)
        self.assertEqual(self.host_raw("room/op", {"op": "kick", "pid": "p1"})[0], 404)     # den Gastgeber wirft niemand hinaus

    def test_secure_cookie_behind_tls(self):
        g = Guest(self)
        g.join(**{"X-Forwarded-Proto": "https"})
        self.assertIn("; Secure", g.set_cookie)

    def test_wrong_requests(self):
        g = Guest(self)
        self.assertEqual(g.join("falsch")[0], 403)
        self.assertEqual(g.join(**{"X-LK-Page": None})[0], 403)
        self.assertEqual(g.join(**{"Sec-Fetch-Site": "cross-site"})[0], 403)
        self.assertEqual(g.join(**{"Content-Type": "text/plain"})[0], 400)
        self.assertEqual(request(self.gport, "POST", "/api/join", b"[1]", g.headers())[0], 400)
        self.assertEqual(request(self.gport, "POST", "/api/join", b"x" * 5000, g.headers())[0], 400)
        for name in ("", "   ", "x" * 25, "a\nb", "a\u202eb", None, 7):
            g.name = name
            self.assertEqual(g.join()[0], 400, repr(name))
        self.assertIsNone(g.cookie)

    def test_join_is_slowed_down(self):
        g = Guest(self)
        states = [g.join("falsch")[0] for _ in range(14)]
        self.assertEqual(states[:10], [403] * 10)
        self.assertIn(429, states)
        other = Guest(self)                                                   # eine andere Herkunft (laut Proxy davor) darf noch
        self.assertEqual(other.join(**{"X-Forwarded-For": "203.0.113.9"})[0], 200)

    def test_strangers_cannot_lock_out_the_invited(self):
        stranger = Guest(self)
        states = [stranger.join("falsch", **{"X-Forwarded-For": f"198.51.100.{i // 5}"})[0] for i in range(80)]
        self.assertIn(429, states)
        self.assertEqual(Guest(self).join(**{"X-Forwarded-For": "203.0.113.9"})[0], 200)

    def test_room_is_full(self):
        states = []
        for i in range(room.MAX_GUESTS + 1):
            states.append(Guest(self, f"G{i}").join(**{"X-Forwarded-For": f"198.51.100.{i}"})[0])
        self.assertEqual(states, [200] * room.MAX_GUESTS + [429])

    def test_cookie_of_no_or_an_old_session(self):
        self.assertEqual(Guest(self).get("/api/me")[0], 401)
        forged = Guest(self, cookie="lk_guest=erfunden")
        self.assertEqual(json.loads(forged.get("/api/me")[1]), {"state": "ended"})
        self.assertEqual(forged.post("poll", {"rev": 0})[0], 403)
        self.assertEqual(forged.get("/api/state")[0], 403)
        old = self.member()
        self.host_raw("stop", {})
        self.start()
        old.case = self
        self.assertEqual(json.loads(old.get("/api/me")[1]), {"state": "ended"})
        self.assertEqual(old.post("poll", {"rev": 0})[0], 403)

    def test_foreign_cookies_do_not_hide_ours(self):
        g = self.member()
        g.cookie = 'a="{kaputt; b=ü; ' + g.cookie
        self.assertEqual(g.post("poll", {"rev": 0})[0], 200)

    def test_stop_ends_everything(self):
        g = self.member(seat=1)
        result = {}
        rev = g.poll()["rev"]
        t = threading.Thread(target=lambda: result.update(zip(("status", "data"), g.post("poll", {"rev": rev, "wait": 2}))))
        t.start()
        time.sleep(.3)
        self.host_raw("stop", {})
        t.join(5)
        self.assertEqual((result["status"], result["data"]["state"]), (410, "ended"))
        self.assertEqual(json.loads(g.get("/api/me")[1]), {"state": "ended"})
        self.assertEqual(g.post("op", {"op": "stand"})[0], 410)
        time.sleep(2.5)
        with self.assertRaises(OSError):
            g.get("/api/me")


class GuestPort(Base):
    """Was es auf dem Gast-Port nicht gibt."""

    def setUp(self):
        super().setUp()
        self.start()

    def test_no_route_of_the_card(self):
        g = self.member(seat=0)
        stranger = Guest(self)
        paths = ["/api/shell/session", "/api/shell/open", "/api/shell/input", "/api/shell/consent", "/api/shell/screen", "/api/canvas/session",
                 "/api/canvas/open", "/api/canvas/input", "/api/canvas/stream", "/api/bridge/session", "/api/bridge/do", "/api/conf/session",
                 "/api/conf/start", "/api/conf/room/op", "/api/summary", "/healthz", "/api/room/input", "/api/room/open", "/api/room/consent",
                 "/api/room/../shell/input", "/api/room/%2e%2e/shell/input", "/api/room//poll", "/api/room/poll/", "/API/room/poll"]
        for who in (g, stranger):
            for path in paths:
                extra = {"X-LK-Shell": "x", "X-LK-Conf": self.token, "Origin": f"http://127.0.0.1:{self.gport}"}
                status, _, data = request(self.gport, "POST", path, {"op": "stop", "rev": 0}, who.headers(**extra))
                self.assertIn(status, (403, 404), path)
                self.assertNotIn(b"token", data, path)
                self.assertEqual(request(self.gport, "GET", path, headers=who.headers(ctype=None))[0] in (403, 404), True, path)
        self.assertIsNotNone(self.app.conf.session)

    def test_only_get_and_post_and_no_cors(self):
        g = self.member()
        for method in ("PUT", "DELETE", "HEAD", "OPTIONS", "PATCH", "TRACE", "CONNECT"):
            status, r, data = request(self.gport, method, "/api/state", headers=g.headers())
            self.assertEqual(status, 501, method)
        for path in ("/", "/api/state", "/api/me", "/nichts"):
            _, r, _ = request(self.gport, "GET", path, headers=dict(g.headers(), Origin="http://evil.example"))
            self.assertFalse([k for k, _ in r.getheaders() if k.lower().startswith("access-control")], path)
            self.assertEqual(r.getheader("X-Frame-Options"), "DENY", path)
            self.assertIn("frame-ancestors 'none'", r.getheader("Content-Security-Policy"))

    def test_no_files_outside_web(self):
        link = os.path.join(self.web, "link.txt")
        try:
            os.symlink(os.path.join(self.tmp.name, "draussen.txt"), link)
            os.symlink(self.tmp.name, os.path.join(self.web, "hoch"))
        except (OSError, NotImplementedError):
            pass                                        # Windows ohne das Recht dazu
        g = self.member()
        self.assertEqual(g.get("/vendor/x.js")[0], 200)
        for path in ("/../draussen.txt", "/%2e%2e/draussen.txt", "/..%2fdraussen.txt", "/..%5cdraussen.txt", "/vendor/../../draussen.txt",
                     "/vendor/%2e%2e%2f%2e%2e%2fdraussen.txt", "//etc/passwd", "/%2fetc%2fpasswd", "/c:/windows/win.ini", "/app.js%00.png",
                     "/.geheim", "/%2egeheim", "/link.txt", "/hoch/draussen.txt", "/vendor", "/vendor/", "/guest.js/../../draussen.txt",
                     "/guest.html::$DATA", "/app.js.", "/../lk/conf.py", "http://x/../draussen.txt"):
            status, _, data = request(self.gport, "GET", path, headers=g.headers(ctype=None))
            self.assertEqual(status, 404, path)
            self.assertNotIn(b"GEHEIMNIS", data)
        stranger = Guest(self)
        for path in ("/index.html", "/app.js", "/vendor/x.js", "/GUEST.JS", "/guest.js/", "/./guest.js", "/guest.html/../app.js"):
            self.assertIn(stranger.get(path)[0], (403, 404), path)
        self.assertEqual((stranger.get("/guest.js")[0], stranger.get("/guest.css")[0]), (200, 200))

    def raw(self, data):
        with socket.create_connection(("127.0.0.1", self.gport), timeout=10) as s:
            s.sendall(data)
            out = b""
            try:
                while True:
                    chunk = s.recv(65536)
                    if not chunk:
                        break
                    out += chunk
            except OSError:
                pass
        return out

    def test_no_second_request_in_a_body(self):
        g = self.member(seat=0)
        inner = b"GET /api/me HTTP/1.1\r\nHost: x\r\n\r\n"
        head = f"Host: x\r\nCookie: {g.cookie}\r\nX-LK-Page: 1\r\nContent-Type: application/json\r\n".encode()
        for start, extra in ((b"GET /api/state HTTP/1.1\r\n", f"Content-Length: {len(inner)}\r\n".encode()),
                             (b"POST /api/room/poll HTTP/1.1\r\n", b"Transfer-Encoding: chunked\r\n"),
                             (b"POST /api/room/poll HTTP/1.1\r\n", f"Content-Length: 2\r\nContent-Length: {len(inner)}\r\n".encode()),
                             (b"POST /api/shell/input HTTP/1.1\r\n", f"Content-Length: {len(inner)}\r\n".encode())):
            out = self.raw(start + head + extra + b"\r\n" + inner)
            if os.name == "nt":                          # Windows reisst beim Schliessen mit ungelesenem Rest auch die Antwort weg
                self.assertLessEqual(out.count(b"HTTP/1.1 "), 1, (start, extra, out[:300]))
            else:
                self.assertEqual(out.count(b"HTTP/1.1 "), 1, (start, extra, out[:300]))
        twice = f"Content-Length: 0\r\nContent-Length: {len(inner)}\r\n".encode()
        self.assertLessEqual(self.raw(b"GET /api/state HTTP/1.1\r\n" + head + twice + b"\r\n" + inner).count(b"HTTP/1.1 "), 1)
        for target in (b"http://[", b"/" + b"a" * 5000, b"/%ff%fe", b"*"):
            out = self.raw(b"GET " + target + b" HTTP/1.1\r\n" + head + b"Connection: close\r\n\r\n")
            self.assertRegex(out[:20], rb"HTTP/1.1 (400|404)", target[:20])
        for bad in (b"Content-Length: -1\r\n", b"Content-Length: 1e9\r\n", b"Content-Length: 999999999999\r\n", b""):
            self.assertIn(b" 400 ", self.raw(b"POST /api/room/poll HTTP/1.1\r\n" + head + bad + b"\r\n"), bad)
        self.assertNotIn(b"200", self.raw(b"kaputt\r\n\r\n"))

    def test_body_limits(self):
        g = self.member(seat=0)
        self.assertEqual(g.post("op", b"x" * (conf.MAX_BODY + 1))[0], 400)
        self.assertEqual(g.post("op", b"[[[[" * 20000)[0], 400)
        self.assertEqual(g.post("op", {"op": "add", "item": {"type": "stroke", "page": 0, "pts": [[1, 1]] * (room.MAX_PTS + 1)}})[0], 400)

    def test_silent_connections_are_closed(self):
        with mock.patch.object(guest, "HEADER_S", 1):
            with socket.create_connection(("127.0.0.1", self.gport), timeout=10) as s:
                s.sendall(b"GET / HTTP/1.1\r\nX-Langsam: ")
                start = time.monotonic()
                try:
                    got = s.recv(100)
                except ConnectionError:
                    got = b""
                self.assertEqual(got, b"")
                self.assertLess(time.monotonic() - start, 6)

    def test_page_load_through_a_proxy(self):
        """Ueber die Weiterleitung laeuft jede Datei der Seite ueber eine eigene Verbindung, die offen bleibt: nichts davon darf abgewiesen werden."""
        g = self.member("Proxy")
        socks, states = [], []
        try:
            for _ in range(120):
                s = socket.create_connection(("127.0.0.1", self.gport), timeout=5)
                socks.append(s)
                s.sendall(f"GET /app.js HTTP/1.1\r\nHost: x\r\nCookie: {g.cookie}\r\n\r\n".encode())
                states.append(s.recv(64)[9:12])
        finally:
            for s in socks:
                s.close()
        self.assertEqual(states, [b"200"] * 120)

    def test_too_many_connections(self):
        with mock.patch.object(guest, "MAX_CONNECTIONS", 5):
            socks = [socket.create_connection(("127.0.0.1", self.gport), timeout=5) for _ in range(5)]
            try:
                time.sleep(.3)
                with self.assertRaises((OSError, Exception)):
                    request(self.gport, "GET", "/api/me", timeout=5)
            finally:
                for s in socks:
                    s.close()


class RoomApi(Base):
    def setUp(self):
        super().setUp()
        self.start()

    def test_seats_and_drawing(self):
        a, b = self.member("A"), self.member("B")
        item = {"type": "rect", "page": 1, "a": [0, 0], "b": [10, 10], "color": "#ff0000", "width": 3, "boese": "<script>", "by": "p1", "id": "i99"}
        self.assertEqual(a.op("add", item=item)[0], 403)                      # ohne Platz
        self.assertEqual(a.op("seat", seat=3)[0], 200)
        self.assertEqual(b.op("seat", seat=3)[0], 409)
        for seat in (-1, 10, "1", 1.5, True, None):
            self.assertEqual(b.op("seat", seat=seat)[0], 400, seat)
        rev = self.host("poll", {"rev": 0})["rev"]
        status, out = a.op("add", item=item)
        self.assertEqual((status, out["id"]), (200, "i1"))
        d = self.host("poll", {"rev": rev})
        self.assertFalse(d["full"])
        added = d["events"][0]["item"]
        self.assertEqual((added["id"], added["by"]), ("i1", a.pid))
        self.assertNotIn("boese", added)
        self.assertEqual(a.op("update", id="i1", patch={"b": [20, 30], "page": 3, "type": "image", "by": "p1"})[0], 200)
        stored = self.host("poll", {"rev": 0})["items"][0]
        self.assertEqual((stored["b"], stored["page"], stored["type"], stored["by"]), ([20, 30], 1, "rect", a.pid))
        for bad in ({"type": "html", "page": 0}, {"type": "rect", "page": 4, "a": [0, 0], "b": [1, 1]},
                    {"type": "rect", "page": 0, "a": [0, 0], "b": [1, float("nan")]}, {"type": "rect", "page": 0, "a": [0, 0], "b": [1, 10 ** 400]},
                    {"type": "line", "page": 0, "a": [0, 0], "b": [1, 1], "color": "url(http://x)"}, {"type": "text", "page": 0, "x": 1, "y": 1, "text": ""},
                    {"type": "text", "page": 0, "x": 1, "y": 1, "text": "x" * 501}, {"type": "image", "page": 0, "x": 1, "y": 1, "w": 5, "h": 5, "image": "fremd"}):
            self.assertEqual(a.op("add", item=bad)[0], 400, bad)
        self.assertEqual(a.op("del", id="i1")[0], 200)
        self.assertEqual(a.op("del", id="i1")[0], 404)
        note = {"type": "note", "page": 0, "x": 5, "y": 6, "w": 300, "h": 220, "text": "Zettel\nzwei", "color": "#fde68a", "width": 6}
        iid = a.op("add", item=note)[1]["id"]
        stored = self.host("poll", {"rev": 0})["items"][-1]
        self.assertEqual(stored, dict(note, id=iid, by=a.pid))
        self.assertEqual(a.op("clear", page=1)[0], 200)
        self.assertEqual(a.op("stand")[0], 200)
        self.assertEqual(a.op("clear", page=1)[0], 403)

    def test_only_the_host(self):
        g = self.member(seat=0)
        other = self.member("B")
        for op, d in (("lock", {"on": True}), ("pause", {"on": True}), ("admit", {"pid": other.pid, "ok": True}), ("kick", {"pid": other.pid}),
                      ("hide", {"window": "s1", "hidden": False})):
            self.assertEqual(g.op(op, **d)[0], 403, op)
        self.assertNotIn("lobby", g.poll())
        d = g.poll(ws={"open": True, "slot": 1, "typing": True, "windows": {}, "trace": None})
        self.assertIsNone(d["host_ws"])                                       # "ws" gilt nur vom Gastgeber

    def test_lock(self):
        g = self.member(seat=0)
        self.hop("lock", on=True)
        line = {"type": "line", "page": 0, "a": [0, 0], "b": [1, 1]}
        for op, d in (("add", {"item": line}), ("clear", {"page": 0}), ("view", {"view": {"surface": "web", "page": 0, "window": None}})):
            self.assertEqual(g.op(op, **d)[0], 403, op)
        self.assertEqual(g.post("web", {"action": "open", "url": "https://example.org/"})[0], 403)
        self.assertEqual(g.post("upload", png(), **{"Content-Type": "image/png"})[0], 403)
        self.assertEqual(g.op("chat", text="darf ich?")[0], 200)
        self.assertEqual(self.hop("add", item=line)["ok"], True)
        self.hop("lock", on=False)
        self.assertEqual(g.op("add", item=line)[0], 200)

    def test_web_needs_a_seat_and_only_web_addresses(self):
        g = self.member()
        self.assertEqual(g.post("web", {"action": "open", "url": "https://example.org/"})[0], 403)
        g.op("seat", seat=0)
        for url in ("file:///etc/passwd", "chrome://settings", "javascript:alert(1)", f"http://127.0.0.1:{self.port}/", None, "http://a b/"):
            self.assertEqual(g.post("web", {"action": "open", "url": url})[0], 409, url)
        self.assertFalse(self.session.web.state()["open"])

    def test_upload_checks(self):
        g = self.member(seat=0)
        send = lambda data, ctype: g.post("upload", data, **{"Content-Type": ctype})
        svg = b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'
        for data, ctype in ((svg, "image/svg+xml"), (svg, "image/png"), (png(), "image/jpeg"), (png(), "text/html"), (b"GIF89a", "image/gif"),
                            (b"<html>" + png(), "image/png")):
            self.assertEqual(send(data, ctype)[0], 415, (data[:8], ctype))
        self.assertEqual(send(png(20000, 10), "image/png")[0], 413)
        self.assertEqual(send(png(8000, 8000), "image/png")[0], 413)
        self.assertEqual(send(png(pad=room.MAX_IMAGE), "image/png")[0], 413)
        gif = b"GIF89a" + struct.pack("<HHBBB", 3, 4, 0, 0, 0) + b"\x2c" + struct.pack("<HHHHB", 0, 0, 3, 4, 0) + b"\x02\x02\x44\x01\x00\x3b"
        jpeg = b"\xff\xd8\xff\xe0\x00\x04ab\xff\xc0\x00\x11\x08" + struct.pack(">HH", 5, 6) + b"\0" * 16
        webp = b"RIFF\x14\0\0\0WEBPVP8L\x08\0\0\0\x2f\x05\x80\x01\0\0\0\0"
        self.assertEqual(room.image_size(jpeg), ("image/jpeg", 6, 5))
        self.assertEqual(room.image_size(webp), ("image/webp", 6, 7))
        status, out = send(gif, "image/gif")
        self.assertEqual(status, 200, out)
        self.assertEqual(g.op("add", item={"type": "image", "page": 0, "x": 0, "y": 0, "w": 3, "h": 4, "image": out["id"]})[0], 200)
        status, data = g.get("/api/room/image/" + out["id"])
        self.assertEqual((status, data), (200, gif))
        self.assertEqual(g.get("/api/room/image/nichts")[0], 404)
        with mock.patch.object(room, "MAX_IMAGES_TOTAL", self.session.room.image_bytes + 10):
            self.assertEqual(send(gif, "image/gif")[0], 413)

    def test_events_do_not_grow_without_end(self):
        g = self.member(seat=0)
        first = g.poll()["rev"]
        with mock.patch.object(room, "KEEP_EVENT_BYTES", 2500):
            iid = g.op("add", item={"type": "stroke", "page": 0, "pts": [[1, 1]] * 200})[1]["id"]
            for _ in range(5):
                g.op("update", id=iid, patch={"pts": [[2, 2]] * 200})
            self.assertLessEqual(self.session.room.event_bytes, 2500)
        d = g.poll(rev=first)
        self.assertTrue(d["full"])
        self.assertEqual(len(d["items"][0]["pts"]), 200)

    def test_presence_and_away(self):
        clock = [1000.0]
        self.session.room.clock = lambda: clock[0]
        g = self.member(seat=4)
        g.poll(pos=[1, 2, 3, 4, 5], pointer=[10, 20], at="workspace")
        me = next(p for p in self.host("poll", {"rev": 0})["people"] if p["id"] == g.pid)
        self.assertEqual((me["pos"], me["pointer"], me["at"], me["seat"]), ([1, 2, 3, 4, 5], [10, 20], "workspace", 4))
        self.assertEqual(g.post("poll", {"rev": 0, "pos": [1, 2]})[0], 400)
        clock[0] += room.AWAY_AFTER + 1
        self.assertEqual([p["id"] for p in self.host("poll", {"rev": 0})["people"]], ["p1"])
        self.assertEqual(g.poll()["me"]["seat"], None)                        # wieder da, aber der Platz ist frei
        self.assertEqual(len(self.host("poll", {"rev": 0})["people"]), 2)

    def test_long_poll_wakes_up(self):
        g = self.member(seat=0)
        rev = g.poll()["rev"]
        start = time.monotonic()
        self.assertEqual(g.poll(rev=rev, wait=1)["events"], [])
        self.assertGreaterEqual(time.monotonic() - start, .9)
        rev = g.poll()["rev"]
        threading.Timer(.3, lambda: self.hop("chat", text="hallo")).start()
        start = time.monotonic()
        d = g.poll(rev=rev, wait=2)
        self.assertLess(time.monotonic() - start, 1.5)
        self.assertEqual(d["events"][0]["msg"]["text"], "hallo")

    def test_host_workspace_is_checked(self):
        for ws in ({"slot": 18}, {"windows": {"x": "s1"}}, {"windows": {"01": "s1"}}, {"windows": {"1": "x" * 41}},
                   {"trace": {"kind": "boese"}}, {"trace": {"kind": "shell", "n": 1, "slot": 99}}, "offen"):
            self.assertEqual(self.host_raw("room/poll", {"rev": 0, "wait": 0, "ws": ws})[0], 400, ws)

    def test_route(self):
        g = self.member()
        status, out = g.post("route", {"text": "ssh nas ls"})
        self.assertEqual((status, out["targets"]), (200, ["nas"]))
        self.assertEqual(g.post("route", {"text": "x" * 4001})[0], 400)


class Pause(Base):
    def setUp(self):
        super().setUp()
        self.start()

    def test_guests_get_nothing(self):
        g = self.member(seat=0)
        status, out = g.post("upload", png(), **{"Content-Type": "image/png"})
        g.op("add", item={"type": "text", "page": 0, "x": 1, "y": 1, "text": "vorher"})
        self.hop("pause", on=True)
        d = g.poll(pos=[1, 1, 1, 1, 1])
        self.assertEqual((d["paused"], d["rev"], d["events"], "items" in d, "chat" in d, d["host_ws"], d["web"]),
                         (True, 0, [], False, False, None, {"url": "", "open": False}))
        self.assertTrue(all(p["pos"] is None for p in d["people"]))
        for name, body in (("windows", {}), ("screen", {"id": "s1"}), ("frames", {"want": {"conf-web": 0}}), ("route", {"text": "ssh nas"}),
                           ("web", {"action": "open", "url": "https://example.org/"}), ("op", {"op": "clear", "page": 0}),
                           ("op", {"op": "chat", "text": "x"})):
            self.assertEqual(g.post(name, body)[0], 423, (name, body))
        self.assertEqual(g.post("upload", png(), **{"Content-Type": "image/png"})[0], 423)
        for path in ("/api/state", "/api/ticker", "/api/job/s:aaaa1111", "/api/node/nas", "/api/room/image/" + out["id"]):
            self.assertEqual(g.get(path)[0], 423, path)
        self.assertEqual(g.get("/api/topology")[0], 200)
        self.assertEqual(self.host("poll", {"rev": 0})["items"][0]["text"], "vorher")        # der Gastgeber sieht weiter alles
        now = time.time()
        self.app.bus.recent.append({"type": "evt", "kind": "tool", "t": now, "job": "s:aaaa1111", "text": "in der Pause", "id": "x"})
        self.hop("pause", on=False)
        d = g.poll(rev=d["rev"])
        self.assertTrue(d["full"])
        self.assertEqual(d["items"][0]["text"], "vorher")
        self.assertNotIn(b"in der Pause", g.get("/api/ticker")[1])                            # auch nachtraeglich nicht

    def stream(self, g):
        s = socket.create_connection(("127.0.0.1", self.gport), timeout=10)
        self.addCleanup(s.close)
        s.sendall(f"GET /api/stream HTTP/1.1\r\nHost: x\r\nCookie: {g.cookie}\r\n\r\n".encode())
        got = bytearray()

        def read():
            try:
                while True:
                    chunk = s.recv(65536)
                    if not chunk:
                        break
                    got.extend(chunk)
            except OSError:
                pass
            got.extend(b"<ENDE>")

        threading.Thread(target=read, daemon=True).start()
        return got

    def wait_for(self, got, text, seconds=8):
        end = time.monotonic() + seconds
        while text not in got and time.monotonic() < end:
            time.sleep(.05)
        self.assertIn(text, bytes(got))

    def test_stream(self):
        g = self.member()
        got = self.stream(g)
        self.wait_for(got, b'"type":"hello"')
        self.app.bus.publish({"type": "evt", "kind": "tool", "t": time.time(), "job": "s:aaaa1111", "text": "sichtbar-1"})
        self.wait_for(got, b"sichtbar-1")
        self.hop("pause", on=True)
        time.sleep(.3)
        mark = len(got)
        self.app.bus.publish({"type": "evt", "kind": "tool", "t": time.time(), "job": "s:aaaa1111", "text": "geheim-2"})
        time.sleep(4)
        self.assertNotIn(b"data:", bytes(got[mark:]))
        self.hop("pause", on=False)
        self.wait_for(got, b'"type":"tick"')
        self.app.bus.publish({"type": "evt", "kind": "tool", "t": time.time() + 2, "job": "s:aaaa1111", "text": "sichtbar-3"})
        self.wait_for(got, b"sichtbar-3")
        self.assertNotIn(b"geheim-2", bytes(got))
        self.hop("kick", pid=g.pid)
        self.wait_for(got, b"<ENDE>")

    def test_stream_limit(self):
        g = self.member()
        for _ in range(guest.MAX_STREAMS):
            self.wait_for(self.stream(g), b'"type":"hello"')
        self.assertEqual(g.get("/api/stream")[0], 429)


class FakeCanvases:
    """Zwei Leinwaende des Gastgebers; merkt sich, ob jemand mehr als gelesen hat."""

    def __init__(self):
        self.calls = []

    def listing(self):
        return [("leinwand-a", "https://a.example/pfad", "Seite A"), ("leinwand-b", "https://b.example/?geheim=1", "Titel B")]

    def peek(self, cid, since):
        self.calls.append(cid)
        return (7, b"JPEG-" + cid.encode()) if cid in ("leinwand-a", "leinwand-b") else None


def split_frames(data):
    n = struct.unpack(">I", data[:4])[0]
    return json.loads(data[4:4 + n]), data[4 + n:]


@unittest.skipUnless(LINUX, "braucht Linux mit /proc")
class Windows(Base):
    """Echte Terminals des Gastgebers, von Gaesten nur gelesen."""

    def setUp(self):
        super().setUp()
        fake = os.path.join(self.tmp.name, "claude")
        with open(fake, "w", encoding="utf-8") as f:
            f.write("#!/bin/sh\necho CLAUDE-FENSTER-INHALT\nexec sleep 60\n")
        os.chmod(fake, 0o755)
        consent = os.path.join(self.tmp.name, "shell-consent")
        self.app.shells = shell.Shells(self.app.topo, {"_consent": consent}, self.port, True, True)
        self.app.shells.claude = fake
        self.app.shells.argv = {n: ["/bin/sh", "-i"] for n in self.app.shells.argv}
        self.app.shells.consent()
        self.addCleanup(self.app.shells.shutdown)
        self.app.canvases = FakeCanvases()
        self.cmd = self.app.shells.open(self.app.shells.local, "shell", 6)["id"]
        claude = self.app.shells.open(self.app.shells.local, "claude", 1)
        self.cl, self.sid = claude["id"], claude["claude_session"]
        self.city = self.app.shells.open(self.app.shells.local)["id"]
        self.start()

    def text(self, out):
        return "".join(run[0] for row in out.get("rows") or [] for run in row)

    def type(self, sid, text, expect):
        s = self.app.shells.get(sid)
        s.write(text)
        end = time.monotonic() + 8
        while expect not in s.screen.text() and time.monotonic() < end:
            time.sleep(.05)
        self.assertIn(expect, s.screen.text())

    def test_list_and_read(self):
        g = self.member()
        self.type(self.cmd, "echo sicht$((40+2))\n", "sicht42")
        status, out = g.post("windows", {})
        self.assertEqual(status, 200)
        by_id = {w["id"]: w for w in out["windows"]}
        self.assertEqual((by_id[self.cmd]["kind"], by_id[self.cmd]["title"], by_id[self.cmd]["slot"]), ("shell", "Kommandozeile 1", 6))
        self.assertEqual((by_id[self.cl]["kind"], by_id[self.cl]["title"]), ("claude", "Claude 2"))
        self.assertEqual((by_id[self.city]["slot"], by_id[self.city]["kind"]), (None, "shell"))
        self.assertEqual(by_id["leinwand-a"]["kind"], "web")
        self.assertNotIn(self.sid, json.dumps(out))
        session = self.app.shells.get(self.cmd)
        session.used = before = time.monotonic() - 100
        status, screen = g.post("screen", {"id": self.cmd, "seq": 0, "wait": 0, "back": 50})
        self.assertIn("sicht42", self.text(screen))
        self.assertEqual(screen["back"], 0)
        self.assertEqual(session.used, before)                                 # Zuschauen haelt nichts am Leben
        self.assertEqual(g.post("screen", {"id": "s999"})[0], 404)
        self.assertEqual(g.post("screen", {"id": 1})[0], 400)

    def test_guests_never_type(self):
        g = self.member(seat=0)
        for name, body in (("screen", {"id": self.cmd, "data": "echo TIPP$((1+1))\n"}), ("input", {"id": self.cmd, "data": "echo TIPP$((1+1))\n"}),
                           ("op", {"op": "input", "id": self.cmd, "data": "echo TIPP$((1+1))\n"}), ("web", {"action": "input", "id": self.cmd,
                            "events": [{"t": "text", "text": "echo TIPP$((1+1))\n"}]}), ("frames", {"want": {self.cmd: 0}, "input": "echo TIPP2\n"})):
            g.post(name, body)
        for path in ("/api/shell/input", "/api/shell/open"):
            request(self.gport, "POST", path, {"id": self.cmd, "data": "echo TIPP$((1+1))\n"},
                    g.headers(**{"X-LK-Shell": self.app.shells.token, "Origin": f"http://127.0.0.1:{self.port}"}))
        self.type(self.cmd, "echo ende\n", "ende")
        self.assertNotIn("TIPP", self.app.shells.get(self.cmd).screen.text())
        self.assertEqual(len(self.app.shells.listing()), 3)

    def test_hidden_window(self):
        g = self.member()
        self.type(self.cmd, "echo VERBORGENER-TEXT\n", "VERBORGENER-TEXT")
        for wid in (self.cmd, self.cl, "leinwand-b"):
            self.hop("hide", window=wid, hidden=True)
        ws = {"open": True, "slot": 6, "typing": True, "windows": {"6": self.cmd, "1": self.cl, "12": "leinwand-a", "13": "leinwand-b"},
              "trace": {"n": 1, "kind": "shell", "text": "cat geheimnis", "session": None, "t": 1, "slot": 6, "local": "nb", "follow": True}}
        mine = self.host("poll", {"rev": 0, "ws": ws})["host_ws"]
        self.assertEqual(mine["windows"], ws["windows"])
        self.assertEqual(mine["trace"]["text"], "cat geheimnis")
        theirs = g.poll()["host_ws"]
        self.assertEqual(theirs, {"open": True, "slot": 6, "typing": False, "windows": {"12": "leinwand-a"}, "hidden": [1, 6, 13], "trace": None})
        ids = [w["id"] for w in g.post("windows", {})[1]["windows"]]
        self.assertEqual(sorted(ids), sorted([self.city, "leinwand-a"]))
        for wid in (self.cmd, self.cl):
            self.assertEqual(g.post("screen", {"id": wid, "seq": 0})[0], 404)
        self.app.canvases.calls.clear()
        status, data = g.post("frames", {"want": {"leinwand-b": 0, "leinwand-a": 0}, "wait": 0})
        head, blobs = split_frames(data)
        self.assertEqual((head["gone"], [f["id"] for f in head["frames"]], list(head["info"])), (["leinwand-b"], ["leinwand-a"], ["leinwand-a"]))
        self.assertEqual(blobs, b"JPEG-leinwand-a")
        self.assertNotIn(b"geheim", data)
        self.assertNotIn("leinwand-b", self.app.canvases.calls)
        self.assertEqual(len(self.host("windows")["windows"]), 5)               # der Gastgeber sieht alle
        head, _ = split_frames(self.host_raw("room/frames", {"want": {"leinwand-b": 0}, "wait": 0})[1])
        self.assertEqual([f["id"] for f in head["frames"]], ["leinwand-b"])
        # eine Verfolgung in einem sichtbaren Fenster geht durch, die Claude-Sitzung eines verborgenen nie
        ws["trace"] = {"n": 2, "kind": "claude", "text": "x", "session": self.sid, "t": 1, "slot": 12, "local": "nb", "follow": True}
        self.host("poll", {"rev": 0, "ws": ws})
        self.assertIsNone(g.poll()["host_ws"]["trace"])
        self.hop("hide", window=self.cmd, hidden=False)
        self.assertEqual(g.post("screen", {"id": self.cmd, "seq": 0})[0], 200)

    def test_hidden_claude_session_leaves_the_map(self):
        g = self.member()
        job = Job("s:" + self.sid, "session", self.sid, "nirgends")
        job.title, job.last_ts, job.file_mtime, job.started = "GEHEIMER-TITEL", time.time(), time.time(), time.time()
        with self.app.claude.lock:
            self.app.claude.jobs[job.id] = job
            self.app.claude.publish(job, {"kind": "say", "t": time.time(), "text": "GEHEIMER-TEXT"})
        paths = ("/api/state", "/api/ticker", "/api/job/" + job.id, "/api/node/" + self.app.topo.home)
        self.assertIn(b"GEHEIMER-TEXT", g.get("/api/ticker")[1])
        self.assertIn(b"GEHEIMER-TITEL", g.get("/api/state")[1])
        self.hop("hide", window=self.cl, hidden=True)
        for path in paths:
            data = g.get(path)[1]
            self.assertNotIn(b"GEHEIMER", data, path)
        self.assertEqual(g.get("/api/job/" + job.id)[0], 404)
        self.app.shells.close(self.cl)                                          # auch nach dem Schliessen des Fensters
        for path in paths:
            self.assertNotIn(b"GEHEIMER", g.get(path)[1], path)

    def test_pause_while_waiting_for_a_screen(self):
        g = self.member()
        seq = g.post("screen", {"id": self.cmd, "seq": 0, "wait": 1})[1]["seq"]
        time.sleep(.5)
        seq = g.post("screen", {"id": self.cmd, "seq": 0})[1]["seq"]
        got = []
        t = threading.Thread(target=lambda: got.append(g.post("screen", {"id": self.cmd, "seq": seq, "wait": 8})))
        t.start()
        time.sleep(.5)
        self.hop("pause", on=True)
        self.type(self.cmd, "echo PASSWORT-IN-DER-PAUSE\n", "PASSWORT-IN-DER-PAUSE")
        t.join(10)
        self.assertEqual(got[0][0], 423, got)
        self.assertNotIn("PASSWORT", json.dumps(got[0][1]))

    def test_hide_while_waiting_for_a_screen(self):
        g = self.member()
        time.sleep(.5)
        seq = g.post("screen", {"id": self.cmd, "seq": 0})[1]["seq"]
        got = []
        t = threading.Thread(target=lambda: got.append(g.post("screen", {"id": self.cmd, "seq": seq, "wait": 8})))
        t.start()
        time.sleep(.5)
        self.hop("hide", window=self.cmd, hidden=True)
        self.type(self.cmd, "echo NACH-DEM-VERBERGEN\n", "NACH-DEM-VERBERGEN")
        t.join(10)
        self.assertEqual(got[0][0], 404, got)


class Relay(unittest.TestCase):
    def test_command(self):
        settings = {"ssh": "vm", "remote": "127.0.0.1:18795"}
        argv = relay.command(settings, 8795)
        self.assertEqual(argv[-4:], ["-R", "127.0.0.1:18795:127.0.0.1:8795", "--", "vm"])
        for part in ("-N", "BatchMode=yes", "ExitOnForwardFailure=yes", "ServerAliveInterval=30"):
            self.assertIn(part, argv)
        self.assertIn("IdentityAgent=/tmp/a", relay.command(settings, 1, "/tmp/a"))
        self.assertTrue(relay.valid({"ssh": "user@host.example", "remote": "18795"}))
        self.assertTrue(relay.valid({"ssh": "vm", "remote": "[::1]:18795"}))
        for bad in (None, {}, {"ssh": "-oProxyCommand=sh", "remote": "1:2"}, {"ssh": "a b", "remote": "1:2"}, {"ssh": "vm", "remote": "x"},
                    {"ssh": "vm", "remote": "1:2 -L 3"}, {"ssh": "vm;id", "remote": "1:2"}):
            self.assertFalse(relay.valid(bad), bad)

    def wait_state(self, r, state):
        end = time.monotonic() + 10
        while r.state != state and time.monotonic() < end:
            time.sleep(.05)
        self.assertEqual(r.state, state, r.error)

    def test_runs_and_ends_with_the_session(self):
        fake = "import sys,time; print('debug1: remote forward success for: listen 1', file=sys.stderr, flush=True); time.sleep(60)"
        r = relay.Relay({}, 1, argv=[sys.executable, "-c", fake])
        self.addCleanup(r.stop)
        self.wait_state(r, "up")
        proc = r.proc
        r.stop()
        self.assertEqual(r.state, "off")
        self.assertIsNotNone(proc.poll())

    def test_failure_is_reported(self):
        fake = "import sys; print('Error: remote port forwarding failed for listen port 1', file=sys.stderr); sys.exit(255)"
        r = relay.Relay({}, 1, argv=[sys.executable, "-c", fake])
        self.addCleanup(r.stop)
        self.wait_state(r, "error")
        self.assertIn("port forwarding failed", r.status()["error"])


class HostPagesTest(unittest.TestCase):
    """Die Karte zweimal offen beim Gastgeber: die Position darf nicht hin- und herspringen."""

    def test_one_page_speaks(self):
        now = [100.0]
        r = room.Room("Gastgeber", clock=lambda: now[0])
        say = lambda pos, page, front=False: r.present_yourself(r.host, pos, None, "map", None, page, front)
        say([1, 2, 3, 0, 0], "a")
        say(None, "b")
        self.assertEqual(r.host.pos, [1, 2, 3, 0, 0])
        say(None, "b", True)                     # die Seite mit dem Fokus uebernimmt
        self.assertIsNone(r.host.pos)
        say([1, 2, 3, 0, 0], "a")
        self.assertIsNone(r.host.pos)
        now[0] += 6                              # "b" schweigt: "a" spricht wieder
        say([4, 5, 6, 0, 0], "a")
        self.assertEqual(r.host.pos, [4, 5, 6, 0, 0])


if __name__ == "__main__":
    unittest.main()
