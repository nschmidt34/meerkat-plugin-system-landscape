"""Bruecke zu Meerkat: Schluessel, Zugang, nur Angebotenes, Weg eines Befehls. Erfundene Rechner, nichts wird ausgefuehrt."""
import json
import os
import socket
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from email.message import Message
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk import bridge, demo, paths, server, stream

NODES = {
    "desk": {"label": "Desk", "probe": {"type": "local"}},
    "gpu": {"label": "gpu", "probe": {"type": "ssh", "alias": "gpubox", "addr": "192.0.2.20"}},
    "vm": {"label": "cloud-vm", "probe": {"type": "ping", "addr": "192.0.2.30"}},
}
MACHINE = {"id": "m1", "name": "gpubox", "address": "192.0.2.20",
           "actions": [{"key": "wol/wake", "title": "Wake", "chooser": False}], "terminal": True, "menu": [{"i": 0, "title": "games"}]}
RECT = {"x": 1, "y": 0, "w": 16, "h": 9, "vw": 32, "vh": 18}
LINUX = sys.platform.startswith("linux")


def headers(*pairs):
    m = Message()
    for name, value in pairs:
        m[name] = value
    return m


class MatchTest(unittest.TestCase):
    def test_by_alias_address_and_local(self):
        self.assertEqual(bridge.match_node({"name": "gpubox", "address": "x"}, NODES), "gpu")
        self.assertEqual(bridge.match_node({"name": "a", "address": "192.0.2.30"}, NODES), "vm")
        self.assertEqual(bridge.match_node({"name": "anything", "address": "127.0.0.1"}, NODES), "desk")
        self.assertIsNone(bridge.match_node({"name": "", "address": ""}, NODES))

    def test_explicit_field_wins_and_replaces_the_guess(self):
        nodes = {"a": {"label": "a", "probe": {"addr": "192.0.2.1"}}, "b": {"label": "b", "meerkat": "192.0.2.1"}}
        self.assertEqual(bridge.match_node({"name": "z", "address": "192.0.2.1"}, nodes), "b")
        self.assertIsNone(bridge.match_node({"name": "b", "address": "x"}, nodes))


class ReadyTest(unittest.TestCase):
    def codes(self, *codes, step=1.0):
        left, clock, pauses = list(codes), [0.0], []

        def run(argv, **kw):
            clock[0] += step
            return mock.Mock(returncode=left.pop(0) if len(left) > 1 else left[0])

        bridge.wait_ready(["x"], run=run, sleep=pauses.append, now=lambda: clock[0])
        return len(pauses)

    def test_waits_only_while_told_not_yet(self):
        self.assertEqual(self.codes(0), 0)
        self.assertEqual(self.codes(255), 0)                     # nicht erreichbar haelt nichts auf
        self.assertEqual(self.codes(3, 3, 0), 2)

    def test_gives_up_after_the_limit(self):
        self.assertLess(self.codes(3, step=10.0), 8)

    def test_a_missing_program_does_not_block(self):
        bridge.wait_ready(["/nicht/da"])


class VortrittTest(unittest.TestCase):
    def setUp(self):
        self.t, self.calls = 0.0, []
        self.v = stream.Vortritt(front=lambda: self.calls.append(self.t), now=lambda: self.t)

    def watch(self, seconds, window=7, toplevel=True, step=0.5):
        for _ in range(int(seconds / step)):
            self.t += step
            self.v.note(window, toplevel)

    def test_once_per_window_after_a_while(self):
        self.watch(2.5)
        self.assertEqual(self.calls, [])
        self.watch(5)
        self.assertEqual(len(self.calls), 1)
        self.watch(5, window=8)
        self.assertEqual(len(self.calls), 2)

    def test_an_embedded_window_is_left_alone(self):
        self.watch(10, toplevel=False)
        self.assertEqual(self.calls, [])

    def test_a_pause_in_watching_starts_over(self):
        self.watch(2)
        self.t += 30
        self.watch(2)
        self.assertEqual(self.calls, [])


class KeyTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = os.path.join(self.dir.name, "sub", "bridge.key")

    def make(self):
        return bridge.Bridge(NODES, dict, self.path, 8790).key

    def test_created_once_and_private(self):
        key = self.make()
        self.assertEqual(self.make(), key)
        self.assertEqual(os.listdir(os.path.dirname(self.path)), ["bridge.key"])
        if os.name != "nt":
            self.assertEqual(os.stat(self.path).st_mode & 0o777, 0o600)
            os.chmod(self.path, 0o644)
            self.assertEqual(self.make(), key)
            self.assertEqual(os.stat(self.path).st_mode & 0o777, 0o600)

    def test_unusable_key_is_replaced(self):
        os.makedirs(os.path.dirname(self.path))
        for bad in (b"", b"  \n", b"with space\n", b"\xc3\xa4\n", b"x" * 1500):
            with open(self.path, "wb") as f:
                f.write(bad)
            key = self.make()
            self.assertTrue(bridge._usable(key) and len(key) > 30, bad)

    def test_where_the_plugin_looks_for_it(self):
        self.assertEqual(paths.bridge_key("linux", {}, "/home/someone"), "/home/someone/.config/laborkarte/bridge.key")
        self.assertEqual(paths.bridge_key("win32", {"APPDATA": r"C:\elsewhere"}, r"C:\Users\someone"), r"C:\Users\someone\.config\laborkarte\bridge.key")


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.b = bridge.Bridge(NODES, lambda: {"gpu": True}, os.path.join(self.dir.name, "bridge.key"), 8790)
        patch = mock.patch.object(bridge, "HOLD_S", 0.02)
        patch.start()
        self.addCleanup(patch.stop)

    def poll(self, machines=None, **kw):
        return self.b.poll({"v": 1, "machines": [MACHINE] if machines is None else machines, **kw})

    def command(self):
        for _ in range(200):
            commands = self.poll()["commands"]
            if commands:
                return commands[0]
        self.fail("kein Befehl")

    def call_in_thread(self, body):
        out = {}
        t = threading.Thread(target=lambda: out.update(self.b.call(body, timeout=5)))
        t.start()
        return t, out

    def test_without_plugin_nothing_is_offered(self):
        self.assertEqual(self.b.state(), {"available": False})
        with self.assertRaises(bridge.BridgeError):
            self.b.call({"op": "run", "node": "gpu", "action": "wol/wake"})

    def test_plugin_gone_nothing_is_offered(self):
        self.poll()
        self.b.seen -= bridge.ALIVE_S + 1
        self.assertEqual(self.b.state(), {"available": False})

    def test_state_and_online(self):
        self.assertEqual(self.poll(screen={"state": "live", "title": "Desktop", "text": None})["online"], {"m1": True})
        st = self.b.state()
        self.assertEqual(st["nodes"]["gpu"]["actions"][0]["key"], "wol/wake")
        self.assertEqual(st["screen"], {"state": "live", "title": "Desktop", "text": ""})
        self.assertEqual(list(st["nodes"]), ["gpu"])

    def test_call_round_trip(self):
        self.poll()
        t, out = self.call_in_thread({"op": "run", "node": "gpu", "action": "wol/wake"})
        cmd = self.command()
        self.assertEqual((cmd["op"], cmd["machine"], cmd["action"], cmd["choice"]), ("run", "m1", "wol/wake", None))
        self.poll(results=[{"id": cmd["id"], "ok": True, "message": "gesendet"}])
        t.join(5)
        self.assertEqual(out, {"ok": True, "message": "gesendet"})

    def test_choice_and_menu_pass_unchanged(self):
        self.poll()
        long = "x" * 500
        t, _ = self.call_in_thread({"op": "confirm", "node": "gpu", "action": "wol/wake", "choice": {"id": long, "title": long, "more": 1}})
        cmd = self.command()
        self.assertEqual(cmd["choice"], {"id": long, "title": long})
        self.poll(results=[{"id": cmd["id"], "ok": True}])
        t.join(5)
        t, _ = self.call_in_thread({"op": "menu", "node": "gpu", "i": 0})
        cmd = self.command()
        self.assertEqual((cmd["op"], cmd["machine"], cmd["i"]), ("menu", "m1", 0))
        self.poll(results=[{"id": cmd["id"], "ok": True}])
        t.join(5)

    def test_timeout_withdraws_the_command(self):
        self.poll()
        with self.assertRaises(bridge.BridgeError):
            self.b.call({"op": "run", "node": "gpu", "action": "wol/wake"}, timeout=0.05)
        self.assertEqual(self.poll()["commands"], [])
        self.assertEqual(self.b.waiting, {})

    def test_only_offered_things_pass(self):
        self.poll()
        for body in ({"op": "run", "node": "gpu", "action": "wol/shutdown"}, {"op": "run", "node": "vm", "action": "wol/wake"},
                     {"op": "run", "node": ["gpu"], "action": "wol/wake"}, {"op": "run", "node": "gpu", "action": ["wol/wake"]},
                     {"op": "menu", "node": "gpu", "i": 7}, {"op": "menu", "node": "gpu", "i": False}, {"op": "menu", "node": "gpu", "i": "0"},
                     {"op": "terminal", "node": "desk"}, {"op": "exec", "node": "gpu"}, {"op": ["run"]},
                     {"op": "run", "node": "gpu", "action": "wol/wake", "choice": "x"}):
            with self.assertRaises(bridge.BridgeError, msg=body):
                self.b.call(body, timeout=0.05)
        self.assertEqual(self.poll()["commands"], [])

    def test_only_the_newest_screen_waits(self):
        self.poll()
        for x in (1, 2):
            self.b.call({"op": "screen", "rect": {**RECT, "x": x}, "visible": True, "watch": True})
        commands = self.poll()["commands"]
        self.assertEqual([(c["rect"]["x"], c["visible"]) for c in commands], [(2, True)])
        self.assertTrue(commands[0]["watch"])

    def test_the_queue_is_bounded(self):
        self.poll()
        self.b.queue = [{"op": "run", "id": n} for n in range(bridge.MAX_QUEUE)]
        with self.assertRaises(bridge.BridgeError):
            self.b.call({"op": "stream-stop"}, timeout=0.05)

    def test_what_the_plugin_sends_is_checked(self):
        for machines in ("x", [1], [{"name": "no id"}], [MACHINE] * (bridge.MAX_MACHINES + 1)):
            with self.assertRaises(bridge.BridgeError, msg=str(machines)[:60]):
                self.poll(machines)
        self.poll([{"id": "m1", "name": "gpubox", "actions": "x", "menu": [1, {"title": "no number"}]}])
        self.assertEqual(self.b.state()["nodes"]["gpu"], {"machine": "m1", "online": True, "actions": [], "terminal": False, "server": False, "menu": []})


class AccessTest(unittest.TestCase):
    def test_plugin(self):
        ok = [("Host", "127.0.0.1:8790"), ("X-LK-Bridge", "k-test")]
        self.assertIsNone(bridge.plugin_refusal("127.0.0.1", headers(*ok), 8790, "k-test"))
        for ip, sent, why in (("192.0.2.5", ok, "client"), ("127.0.0.1", ok + [("Origin", "http://127.0.0.1:8790")], "origin"),
                              ("127.0.0.1", ok[:1], "key"), ("127.0.0.1", [ok[0], ("X-LK-Bridge", "wrong")], "key"),
                              ("127.0.0.1", [("Host", "other.example:8790"), ok[1]], "host"), ("127.0.0.1", ok + [ok[0]], "host"),
                              ("127.0.0.1", ok + [("X-Forwarded-For", "192.0.2.9")], "proxy")):
            self.assertEqual(bridge.plugin_refusal(ip, headers(*sent), 8790, "k-test"), why, sent)

    @unittest.skipUnless(LINUX, "Linux: /proc/net/tcp")
    def test_page_of_another_user_is_refused(self):
        listener = socket.create_server(("127.0.0.1", 0))
        client = socket.create_connection(listener.getsockname())
        conn, peer = listener.accept()
        self.addCleanup(lambda: [s.close() for s in (listener, client, conn)])
        self.assertTrue(bridge.same_user(peer, conn.getsockname()))
        with mock.patch.object(bridge.os, "getuid", return_value=os.getuid() + 1):
            self.assertFalse(bridge.same_user(peer, conn.getsockname()))
        self.assertFalse(bridge.same_user(peer, conn.getsockname(), tables=("/nonexistent",)))

    def test_ipv6_socket_of_a_browser_is_found(self):
        with tempfile.TemporaryDirectory() as tmp:
            table = os.path.join(tmp, "tcp6")
            v4 = "0000000000000000FFFF00000100007F"
            with open(table, "w") as f:
                f.write(f"  sl  local rem st tx tr retr uid\n   0: {v4}:C350 {v4}:2256 01 0:0 00:0 0 1234 0 1\n")
            with mock.patch.object(bridge.os, "getuid", return_value=1234, create=True):
                self.assertTrue(bridge.same_user(("127.0.0.1", 50000), ("127.0.0.1", 8790), tables=(table,)))


class HttpTest(unittest.TestCase):
    """Die Zugriffsregeln am echten Server."""

    def setUp(self):
        dir_ = tempfile.TemporaryDirectory()
        self.addCleanup(dir_.cleanup)

        class App:
            key, cfg, canvases = "lan-key", {}, None
        srv = server.Server(("127.0.0.1", 0), server.make_handler(App))
        port = srv.server_address[1]
        App.bridge = self.b = bridge.Bridge(NODES, dict, os.path.join(dir_.name, "k"), port)
        self.base = f"http://127.0.0.1:{port}"
        patch = mock.patch.object(bridge, "HOLD_S", 0.02)
        patch.start()
        self.addCleanup(patch.stop)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)

    def post(self, op, sent, body=None, raw=None):
        req = urllib.request.Request(f"{self.base}/api/bridge/{op}", json.dumps(body or {}).encode() if raw is None else raw,
                                     {"Content-Type": "application/json", **sent})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            return e.code, json.load(e)

    def test_a_refusal_waits_for_the_body(self):
        """Sonst schliesst der Dienst mit Ungelesenem, und unter Windows kommt statt der Meldung ein Verbindungsabbruch an."""
        port = int(self.base.rsplit(":", 1)[1])
        for path, want in (("bridge/state", b" 403 "), ("nirgends", b" 404 ")):
            with socket.create_connection(("127.0.0.1", port), timeout=5) as s:
                s.sendall(f"POST /api/{path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 2\r\n\r\n".encode())
                s.settimeout(.3)
                with self.assertRaises(socket.timeout, msg=path):          # noch keine Antwort: der Rumpf fehlt
                    s.recv(1)
                s.settimeout(5)
                s.sendall(b"{}")
                self.assertIn(want, s.recv(200))

    def test_rules(self):
        page = {"Origin": self.base, "X-LK-Page": "1"}
        plugin = {"X-LK-Bridge": self.b.key}
        self.assertEqual(self.post("poll", {}, {"machines": []})[0], 403)
        self.assertEqual(self.post("poll", {**plugin, "Origin": self.base}, {"machines": []})[0], 403)
        self.assertEqual(self.post("state", {"X-LK-Page": "1"})[0], 403)                          # ohne Origin
        self.assertEqual(self.post("state", {"Origin": "http://other.example", "X-LK-Page": "1"})[0], 403)
        self.assertEqual(self.post("state", {"Origin": self.base})[0], 403)                       # ohne Seitenkopf
        self.assertEqual(self.post("state", {**page, "Content-Type": "text/plain"})[0], 403)      # ein Formular einer fremden Seite
        self.assertEqual(self.post("state", page), (200, {"available": False}))
        self.assertEqual(self.post("poll", plugin, {"machines": [MACHINE]})[0], 200)
        code, st = self.post("state", page)
        self.assertEqual((code, st["available"]), (200, True))
        self.assertNotIn(self.b.key, json.dumps(st))
        self.assertEqual(self.post("call", page, {"op": "stream-stop"})[0], 401)                  # ohne Sitzung
        session = {**page, "X-LK-Token": st["token"]}
        self.assertEqual(self.post("call", session, {"op": "other"})[0], 400)
        self.assertEqual(self.post("call", session, {"op": "screen", "rect": {"x": "1"}})[0], 400)
        self.assertEqual(self.post("call", session, {"op": "screen", "rect": RECT, "visible": True}), (200, {"ok": True}))
        self.assertEqual(self.post("poll", plugin, raw=b"[1]")[0], 400)
        self.assertEqual(self.post("poll", plugin, raw=b"[" * 100000)[0], 400)
        self.assertEqual(self.post("other", page)[0], 404)

    @unittest.skipUnless(LINUX, "Linux: /proc/net/tcp")
    def test_another_user_gets_no_token(self):
        self.post("poll", {"X-LK-Bridge": self.b.key}, {"machines": [MACHINE]})
        with mock.patch.object(bridge, "same_user", return_value=False):
            self.assertEqual(self.post("state", {"Origin": self.base, "X-LK-Page": "1"})[0], 403)


class ServeTest(unittest.TestCase):
    """serve() legt die Bruecke an, die Demo und "bridge": false nicht."""

    def serve(self, cfg):
        with tempfile.TemporaryDirectory() as home:
            app = demo.build()
            app.cfg = cfg
            with mock.patch.dict(os.environ, {"HOME": home, "USERPROFILE": home}), mock.patch.object(server.Server, "serve_forever", lambda s: s.server_close()):
                server.serve(app, "127.0.0.1", 0)
            return app.bridge, os.path.exists(os.path.join(home, ".config", "laborkarte", "bridge.key"))

    def test_on_by_default(self):
        made, key = self.serve({})
        self.assertIsNotNone(made)
        self.assertTrue(key)

    def test_off_in_the_demo_and_by_setting(self):
        self.assertEqual(demo.build().cfg, {"bridge": False})
        self.assertEqual(self.serve({"bridge": False}), (None, False))

    def test_a_key_that_cannot_be_written_only_switches_the_buttons_off(self):
        with mock.patch.object(bridge.Bridge, "_load_key", side_effect=OSError("read-only")), mock.patch("builtins.print"):
            self.assertEqual(self.serve({}), (None, False))


if __name__ == "__main__":
    unittest.main()
