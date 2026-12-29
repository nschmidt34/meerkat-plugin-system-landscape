"""Leinwaende: wer den Fernbrowser ansprechen darf und was er annimmt. Ohne echten Browser."""
from unittest import mock
import json
import os
import socket
import struct
import sys
import tempfile
import threading
import unittest
from http.client import HTTPConnection

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from lk import canvas
from lk import stream
from lk import stream_win
from lk.bus import Bus
from lk.claude import ClaudeWatcher
from lk.server import App, Server, make_handler
from lk.state import State
from lk.topology import Topology


class FakeCanvases(canvas.Canvases):
    def __init__(self, port):
        super().__init__({}, port)
        self.exe = "fake"
        self.opened = []

    def open(self, url):
        canvas.check_url(url, self.own_port)
        self.opened.append(url)
        return "c1"


class Headers:
    def __init__(self, pairs):
        self.pairs = pairs

    def get_all(self, k):
        return [v for a, v in self.pairs if a.lower() == k.lower()]

    def get(self, k, default=None):
        return (self.get_all(k) or [default])[0]


GOOD = [("Host", "127.0.0.1:8790"), ("Origin", "http://127.0.0.1:8790"), ("Content-Type", "application/json")]


class KeepLoginTests(unittest.TestCase):
    class Fake:
        def __init__(self, cookies=()):
            self.cookies, self.set = list(cookies), []

        def call(self, method, params=None, session=None, timeout=15):
            if method == "Storage.getCookies":
                return {"cookies": self.cookies}
            if params["cookies"][0]["name"] == "kaputt":
                raise canvas.CanvasError("nein")
            self.set += params["cookies"]
            return {}

    def test_only_session_cookies_are_kept_and_set_again(self):
        jar = [{"name": "sitzung", "value": "a", "domain": "x.example", "path": "/", "session": True, "expires": -1, "size": 9},
               {"name": "kaputt", "value": "b", "domain": "x.example", "path": "/", "session": True},
               {"name": "dauer", "value": "c", "domain": "x.example", "path": "/", "session": False, "expires": 2e9}]
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "k.json")
            first = canvas.save_logins(self.Fake(jar), path)
            if os.name == "posix":
                self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
            later = self.Fake()
            self.assertEqual(canvas.restore_logins(later, path), 1)
            self.assertEqual([c["name"] for c in later.set], ["sitzung"])
            self.assertNotIn("expires", later.set[0])
            os.remove(path)
            self.assertEqual(canvas.save_logins(self.Fake(jar), path, first), first)
            self.assertFalse(os.path.exists(path))
            self.assertEqual(canvas.restore_logins(later, path), 0)


class GateTests(unittest.TestCase):
    def reason(self, ip="127.0.0.1", drop=None, **change):
        change = {k.replace("_", "-"): v for k, v in change.items()}
        pairs = [(k, change.pop(k, v)) for k, v in GOOD if k != drop]
        return canvas.refuse_reason(ip, Headers(pairs + list(change.items())), 8790)

    def test_own_page_on_this_computer(self):
        self.assertIsNone(self.reason())
        self.assertIsNone(self.reason(ip="::1"))
        self.assertIsNone(self.reason(ip="::ffff:127.0.0.1"))
        self.assertIsNone(self.reason(Host="localhost:8790", Origin="http://localhost:8790"))
        self.assertIsNone(self.reason(Sec_Fetch_Site="same-origin"))

    def test_lan_clients_never(self):
        for ip in ("192.168.1.20", "10.0.0.5", "::ffff:192.168.1.2", "fe80::1", "fe80::1%eth0", "2001:db8::1", "quatsch"):
            self.assertEqual(self.reason(ip=ip), "client", ip)

    def test_dns_rebinding(self):
        for host in ("evil.example:8790", "evil.example", "127.0.0.1.evil.example:8790", "127.0.0.1:9999", "127.0.0.1", "lab.internal:8790"):
            self.assertEqual(self.reason(Host=host, Origin="http://" + host), "host", host)
        self.assertEqual(self.reason(drop="Host"), "host")

    def test_foreign_origin(self):
        for o in ("http://evil.example", "null", "https://127.0.0.1:8790", "http://127.0.0.1:3000", "http://localhost:8790", ""):
            self.assertEqual(self.reason(Origin=o), "origin", o)
        self.assertEqual(self.reason(drop="Origin"), "origin")
        for s in ("cross-site", "same-site", "none"):
            self.assertEqual(self.reason(Sec_Fetch_Site=s), "origin", s)

    def test_proxies_and_form_posts(self):
        self.assertEqual(self.reason(X_Forwarded_For="203.0.113.9"), "proxy")
        self.assertEqual(self.reason(Cf_Connecting_Ip="203.0.113.9"), "proxy")
        for t in ("text/plain", "application/x-www-form-urlencoded", "multipart/form-data"):
            self.assertEqual(self.reason(Content_Type=t), "type", t)


class UrlTests(unittest.TestCase):
    def test_web_addresses(self):
        for u in ("https://example.org/a?b=1", "http://192.168.1.1/", "http://nas.local:8780/", "http://127.0.0.1:3000/"):
            self.assertEqual(canvas.check_url(u, 8790), u)

    def test_everything_else(self):
        for u in ("file:///etc/passwd", "FILE:///C:/", "chrome://settings", "edge://settings", "javascript:alert(1)", "data:text/html,x", "about:blank",
                  "view-source:https://a.b/", "ftp://a.b/", "https://", "//a.b/", "", None, 7, "https://user:pw@a.b/", "https://a.b/\nx", "https://a.b\\@c/", "http://a.b:99999/"):
            with self.assertRaises(canvas.CanvasError, msg=repr(u)):
                canvas.check_url(u, 8790)

    def test_not_the_map_itself(self):
        for h in ("127.0.0.1", "localhost", "localhost.", "[::1]", "127.0.0.2", "0.0.0.0", "127.1", "2130706433"):
            with self.assertRaises(canvas.CanvasError, msg=h):
                canvas.check_url(f"http://{h}:8790/", 8790)


class InputTests(unittest.TestCase):
    def test_only_input_methods(self):
        self.assertEqual(canvas.cdp_input({"t": "down", "x": 5, "y": 9})[1]["type"], "mousePressed")
        self.assertEqual(canvas.cdp_input({"t": "move", "x": 99999, "y": -4})[1]["x"], canvas.W - 1)
        self.assertEqual(canvas.cdp_input({"t": "key", "down": True, "key": "a", "code": "KeyA", "kc": 65})[1]["text"], "a")
        self.assertEqual(canvas.cdp_input({"t": "key", "down": True, "key": "Enter", "code": "Enter", "kc": 13})[1]["text"], "\r")
        self.assertEqual(canvas.cdp_input({"t": "text", "text": "hallo"}), ("Input.insertText", {"text": "hallo"}))
        for bad in ({"t": "eval"}, {"t": []}, {"method": "Runtime.evaluate"}, {"t": "down", "x": "1"}, {"t": "key", "key": 5}, "x", None, {"t": "text", "text": 4}):
            with self.assertRaises(canvas.CanvasError, msg=repr(bad)):
                canvas.cdp_input(bad)


class HttpTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        topo, bus = Topology(os.path.join(ROOT, "config", "topology.json")), Bus()
        self.app = App(topo, State(topo, bus), bus, ClaudeWatcher(topo, bus, {"claude_projects": tmp.name}), {})
        self.srv = Server(("127.0.0.1", 0), make_handler(self.app))
        self.port = self.srv.server_address[1]
        self.app.canvases = FakeCanvases(self.port)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)

    def post(self, op, body, token=None, **change):
        h = {"Host": f"127.0.0.1:{self.port}", "Origin": f"http://127.0.0.1:{self.port}", "Content-Type": "application/json"}
        h.update(change)
        if token:
            h["X-LK-Canvas"] = token
        c = HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("POST", "/api/canvas/" + op, body=json.dumps(body), headers=h)
        r = c.getresponse()
        return r.status, json.loads(r.read())

    def test_session_then_open(self):
        code, d = self.post("session", {})
        self.assertEqual(code, 200)
        self.assertTrue(d["available"])
        self.assertEqual(self.post("open", {"url": "https://example.org/"}, token=d["token"]), (200, {"id": "c1"}))

    def test_without_or_with_wrong_token(self):
        for op in ("open", "frames", "input", "nav", "close"):
            for tok in (None, "falsch"):
                self.assertEqual(self.post(op, {}, token=tok)[0], 401, (op, tok))
        self.assertEqual(self.app.canvases.opened, [])

    def test_foreign_page_gets_no_token(self):
        for change in ({"Origin": "http://evil.example"}, {"Host": "evil.example", "Origin": "http://evil.example"}):
            code, d = self.post("session", {}, **change)
            self.assertEqual(code, 403)
            self.assertNotIn("token", d)

    def test_lan_key_does_not_open_the_door(self):
        self.app.key = "lan-schluessel"
        code, d = self.post("session", {}, Cookie="lk_key=lan-schluessel", Host=f"192.168.1.50:{self.port}", Origin=f"http://192.168.1.50:{self.port}")
        self.assertEqual(code, 403)

    def test_bad_scheme(self):
        tok = self.app.canvases.token
        self.assertEqual(self.post("open", {"url": "file:///etc/passwd"}, token=tok)[0], 409)

    def test_no_browser(self):
        self.app.canvases.exe = None
        self.assertEqual(self.post("session", {}), (200, {"available": False}))


class UserGateTests(unittest.TestCase):
    """Die Leinwaende am echten Server: nur eine Verbindung desselben Benutzers bekommt den Sitzungsschluessel und die Bilder."""

    def setUp(self):
        class Stub:
            exe, token = "browser", "t-test"

        class App:
            key, cfg, canvases, bridge = "lan-key", {}, Stub(), None
        self.srv = Server(("127.0.0.1", 0), make_handler(App))
        self.port = Stub.own_port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)

    def connect(self, host="127.0.0.1"):
        c = HTTPConnection(host, self.port, timeout=5)
        self.addCleanup(c.close)
        return c

    def post(self, conn, op, token=None):
        own = f"127.0.0.1:{self.port}"
        headers = {"Host": own, "Origin": "http://" + own, "Content-Type": "application/json"}
        if token:
            headers["X-LK-Canvas"] = token
        conn.request("POST", "/api/canvas/" + op, b"{}", headers)
        r = conn.getresponse()
        return r.status, r.read()

    def test_the_page_of_the_same_user_gets_its_canvases(self):
        # ein Browser (IPv4) und unter Linux auch ein Programm mit IPv6-Sockel
        for host in ["127.0.0.1"] + (["::ffff:127.0.0.1"] if sys.platform.startswith("linux") else []):
            conn = self.connect(host)
            status, body = self.post(conn, "session")
            self.assertEqual((status, json.loads(body)["token"]), (200, "t-test"), host)

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux: /proc/net/tcp")
    def test_another_user_gets_nothing(self):
        with mock.patch.object(canvas, "same_user", return_value=False):
            for op, token in (("session", None), ("open", "t-test"), ("frames", "t-test"), ("input", "t-test")):
                status, body = self.post(self.connect(), op, token if op != "stream" else "t-test")
                self.assertEqual(status, 403, op)
                self.assertNotIn(b"t-test", body)

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux: /proc/net/tcp")
    def test_looked_up_once_per_connection(self):
        conn = self.connect()
        with mock.patch.object(canvas, "same_user", wraps=canvas.same_user) as looked:
            for _ in range(3):
                self.assertEqual(self.post(conn, "session")[0], 200)
        self.assertEqual(looked.call_count, 1)


class StreamPictureTests(unittest.TestCase):
    """Das Bild des Streams (/api/canvas/stream) bekommt nur die Seite mit dem Schluessel der Leinwaende, und nur solange ein Stream laeuft."""

    def setUp(self):
        class Canvases:
            exe, token = "browser", "t-test"

        class Bridge:
            screen = {"state": "none"}

            def alive(self):
                return True

        class App:
            key, cfg, canvases, bridge = "lan-key", {}, Canvases(), Bridge()
        self.app = App
        self.srv = Server(("127.0.0.1", 0), make_handler(App))
        self.port = App.canvases.own_port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)

    def post(self, token):
        own = f"127.0.0.1:{self.port}"
        c = HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(c.close)
        c.request("POST", "/api/canvas/stream", b"{}", {"Host": own, "Origin": "http://" + own, "Content-Type": "application/json", "X-LK-Canvas": token})
        r = c.getresponse()
        return r.status, r.read()

    def test_only_with_the_token_and_a_live_stream(self):
        with mock.patch.object(stream, "_other_user", return_value=False), mock.patch.object(stream.GRABBER, "grab", return_value=(1, 1, b"rgba")) as grab:
            self.assertEqual(self.post("wrong")[0], 401)
            self.assertEqual(self.post("t-test"), (204, b""))
            grab.assert_not_called()                                     # ohne laufenden Stream wird kein Fenster gelesen
            self.app.bridge.screen = {"state": "live"}
            self.assertEqual(self.post("t-test"), (200, b"\0\0\0\1\0\0\0\1rgba"))

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux: /proc/net/tcp")
    def test_another_user_gets_nothing(self):
        with mock.patch.object(canvas, "same_user", return_value=False):
            self.assertEqual(self.post("t-test")[0], 403)


class WindowsStreamTests(unittest.TestCase):
    """Die Auswahl des Fensters und der Gegenstelle unter Windows (lk/stream_win.py), ohne Windows pruefbar."""

    def test_only_the_picture_of_moonlight_of_the_same_user(self):
        exe = "C:\\Program Files\\Moonlight Game Streaming\\Moonlight.exe"
        good = (7, "TOWER - Moonlight", exe, True, 1280, 720)
        for bad in ((1, "TOWER - Moonlight", "C:\\x\\notepad.exe", True, 1920, 1080),      # nur der Titel genuegt nicht
                    (2, "TOWER - Moonlight", exe, False, 1920, 1080),                          # anderer oder unbekannter Benutzer
                    (3, "Moonlight", exe, True, 1920, 1080),                                   # das Menue, nicht das Bild
                    (4, "TOWER - Moonlight", "", True, 1920, 1080),
                    (5, "TOWER - Moonlight", exe, True, 32, 32)):
            self.assertIsNone(stream_win.pick([bad], stream.TITLE_END), bad)
        self.assertEqual(stream_win.pick([good, (8, "PI - Moonlight", exe, True, 640, 360)], stream.TITLE_END), 7)

    def test_the_peer_in_the_tables_of_windows(self):
        def addr(ip, port):
            return socket.inet_aton(ip), struct.pack(">H", port) + b"\0\0"
        (a, p), (b, q) = addr("127.0.0.1", 50000), addr("127.0.0.1", 8790)
        raw = struct.pack("<I", 1) + struct.pack("<I4s4s4s4sI", 5, a, p, b, q, 4321)
        mapped = b"\0" * 10 + b"\xff\xff"
        raw6 = struct.pack("<I", 1) + struct.pack("<16sI4s16sI4sII", mapped + a, 0, p, mapped + b, 0, q, 5, 4321)
        for rows in (stream_win.parse_tcp4(raw), stream_win.parse_tcp6(raw6)):
            self.assertEqual(stream_win.peer_pid(rows, ("127.0.0.1", 50000), ("127.0.0.1", 8790)), 4321)
            self.assertIsNone(stream_win.peer_pid(rows, ("127.0.0.1", 50001), ("127.0.0.1", 8790)))

    def test_colours(self):
        self.assertEqual(stream_win.rgba(b"\1\2\3\0\4\5\6\0", 2, 1), b"\3\2\1\xff\6\5\4\xff")


if __name__ == "__main__":
    unittest.main()
