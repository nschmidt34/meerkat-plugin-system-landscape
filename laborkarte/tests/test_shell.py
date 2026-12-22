"""Terminal (lk/vt.py), Shell in der Szene und 3D-Arbeitsplatz (lk/shell.py): Schalter, Sicherheitsabfrage, Zugang, echte Shells ueber HTTP."""
import email.message
import http.client
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from contextlib import redirect_stdout
from unittest import mock

from lk import main, server, vt
from lk.topology import Topology

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LINUX = sys.platform.startswith("linux") and os.path.exists("/proc/net/tcp")
WINDOWS = sys.platform == "win32"
if LINUX or WINDOWS:
    from lk import shell
BOTH = unittest.skipUnless(LINUX or WINDOWS, "Shells gibt es nur unter Linux und Windows")


class VtTest(unittest.TestCase):
    def test_text_wraps_and_scrolls(self):
        s = vt.Screen(5, 3)
        s.feed("abcdefg\r\nx\r\ny\r\nz")
        self.assertEqual(s.text(), "x\ny\nz")
        s = vt.Screen(5, 3)
        s.feed("abcde")
        self.assertEqual((s.text(), s.x, s.y), ("abcde\n\n", 4, 0))
        s.feed("f")
        self.assertEqual(s.text(), "abcde\nf\n")

    def test_cursor_erase_and_insert(self):
        s = vt.Screen(10, 3)
        s.feed("hallo\x1b[1;3H\x1b[K")
        self.assertEqual(s.text().split("\n")[0], "ha")
        s.feed("llo\r\x1b[2@")
        self.assertEqual(s.text().split("\n")[0], "  hallo")
        s.feed("\x1b[2P\x1b[3;1Hunten\x1b[2J")
        self.assertEqual(s.text().strip(), "")

    def test_colors_titles_and_unknown(self):
        s = vt.Screen(20, 2)
        s.feed("\x1b]0;Titel\x07\x1b[1;32mok\x1b[0m \x1b[38;5;196mrot\x1b[0m\x1b[?2004h\x1b(B")
        self.assertEqual(s.text().split("\n")[0], "ok rot")
        runs = s.snapshot()[0]
        self.assertEqual(runs[0], ["ok", vt.BASE[10], None, True])
        self.assertEqual(runs[2][:2], ["rot", "#ff0000"])

    def test_second_screen_and_region(self):
        s = vt.Screen(8, 4)
        s.feed("shell\x1b[?1049hless\x1b[?1049l")
        self.assertEqual(s.text().split("\n")[0], "shell")
        s.feed("\x1b[2J\x1b[H1\r\n2\r\n3\r\n4\x1b[2;3r\x1b[3;1H\n")
        self.assertEqual(s.text(), "1\n3\n\n4")

    def test_answers_position_request(self):
        s = vt.Screen(8, 4)
        s.feed("ab\x1b[6n")
        self.assertEqual(s.replies, ["\x1b[1;3R"])

    def test_odd_digits_do_not_break_it(self):
        s = vt.Screen(8, 2)
        s.feed("\x1b[\u00b2mok")
        self.assertEqual(s.text().split("\n")[0], "ok")

    def test_history_can_be_scrolled_back(self):
        v = vt.Screen(5, 2)
        v.feed("a\r\nb\r\nc\r\nd")
        self.assertEqual([r[0][0] for r in v.snapshot()], ["c", "d"])
        self.assertEqual([r[0][0] for r in v.snapshot(2)], ["a", "b"])


NODES = [{"id": "here", "probe": {"type": "local"}}, {"id": "srv", "probe": {"type": "ssh", "alias": "srv"}}]


class Topo:
    def __init__(self, nodes=NODES):
        self.nodes = {n["id"]: n for n in nodes}

    def hosts_in_command(self, text):
        return ["srv"] if "srv" in text else []

    def components_in_command(self, text, targets):
        return []


class App:
    """Nur was der Handler fuer /api/shell braucht."""

    def __init__(self, cfg):
        self.cfg, self.key, self.topo = dict(cfg, bind="127.0.0.1"), None, Topo()
        self.bridge = self.canvases = self.shells = None


class SwitchesTest(unittest.TestCase):
    def test_on_from_the_start(self):
        for cfg in (main.DEFAULTS, main.load_cfg(os.path.join(ROOT, "config", "config.example.json"))):
            self.assertIs(cfg["shell"], True)
            self.assertIs(cfg["workspace"], True)

    def test_consent_lives_next_to_the_config(self):
        self.assertEqual(main.consent_path("/x/y/config.json"), os.path.abspath("/x/y/shell-consent"))

    def test_only_true_switches_on(self):
        for cfg in ({}, {"shell": False, "workspace": False}, {"shell": "false"}, {"workspace": "true"}, {"shell": 1}, {"workspace": None}):
            self.assertIsNone(server.make_shells(App(cfg), 8790), cfg)

    def test_off_means_no_endpoint(self):
        app = App({})
        srv = server.Server(("127.0.0.1", 0), server.make_handler(app))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        port = srv.server_address[1]
        for op in ("session", "consent", "open", "input", "screen", "close", "route"):
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
            c.request("POST", "/api/shell/" + op, "{}", {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}", "X-LK-Page": "1"})
            r = c.getresponse()
            self.assertEqual((r.status, r.read().decode()), (404, "nicht gefunden"))
            c.close()

    def test_off_does_not_even_load_the_module(self):
        code = ("import sys; sys.path.insert(0, sys.argv[1]); from lk import server, main\n"
                "class A: cfg = dict(main.DEFAULTS, shell=False, workspace=False)\n"
                "assert server.make_shells(A(), 1) is None; print('lk.shell' in sys.modules)")
        out = subprocess.run([sys.executable, "-I", "-c", code, ROOT], capture_output=True, text=True, check=True).stdout
        self.assertEqual(out.strip(), "False")

    def test_not_offered_on_macos(self):
        said = io.StringIO()
        with mock.patch.object(server.sys, "platform", "darwin"), redirect_stdout(said):
            self.assertIsNone(server.make_shells(App({"shell": True, "workspace": True}), 8790))
        self.assertIn("nur unter Linux und Windows", said.getvalue())

    def test_the_page_never_learns_the_ssh_name(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "t.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"world": [10, 10], "zones": [{"id": "z"}], "edges": [],
                           "nodes": [{"id": "nb", "kind": "host", "label": "x", "zone": "z", "pos": [1, 1], "shell": "geheim-name"}]}, f)
            self.assertNotIn("geheim-name", json.dumps(Topology(path).public()))


@unittest.skipUnless(LINUX, "braucht Linux mit /proc")
class SwitchedOnTest(unittest.TestCase):
    def test_says_clearly_that_it_is_on(self):
        said = io.StringIO()
        with redirect_stdout(said), mock.patch.object(server.os, "getuid", return_value=1000):
            made = server.make_shells(App({"shell": True}), 8790)
        self.assertIsNotNone(made)
        self.assertIn("ACHTUNG", said.getvalue())
        self.assertIn("mit deinen Rechten", said.getvalue())
        self.assertEqual((made.scene, made.workspace), (True, False))

    def test_never_as_root(self):
        said = io.StringIO()
        with redirect_stdout(said), mock.patch.object(server.os, "getuid", return_value=0):
            self.assertIsNone(server.make_shells(App({"shell": True, "workspace": True}), 8790))
        self.assertIn("root", said.getvalue())


@BOTH
class CommandsTest(unittest.TestCase):
    def test_shell_alias_without_ssh_probe(self):
        cmd = shell.commands([{"id": "pi", "shell": "my-pi", "probe": {"type": "ping", "addr": "192.0.2.1"}},
                              {"id": "bad", "shell": "-oProxyCommand=x", "probe": {"type": "ping"}},
                              {"id": "none", "probe": {"type": "ping"}}], {})
        self.assertEqual(list(cmd), ["pi"])
        self.assertEqual(cmd["pi"][-1], "my-pi")
        self.assertIn("-oProxyCommand=none", cmd["pi"])

    def test_only_ssh_and_local_nodes(self):
        nodes = [{"id": "a", "probe": {"type": "ssh", "alias": "host-a"}}, {"id": "b", "probe": {"type": "http"}},
                 {"id": "c", "probe": {"type": "local"}}, {"id": "d", "probe": {"type": "ssh", "alias": "-oProxyCommand=boese"}},
                 {"id": "e", "probe": {"type": "ssh", "alias": "jump", "proxy": True}}]
        cmd = shell.commands(nodes, {})
        self.assertEqual(sorted(cmd), ["a", "c", "e"])
        self.assertIn("-oProxyCommand=none", cmd["a"])
        self.assertNotIn("-oProxyCommand=none", cmd["e"])
        self.assertEqual(cmd["a"][-1], "host-a")

    @unittest.skipUnless(LINUX, "liest /proc-Tabellen")
    def test_other_user_is_recognised(self):
        with tempfile.NamedTemporaryFile("w") as f:
            f.write("  sl  local rem st tx rx tr uid\n   0: 0100007F:C350 0100007F:2256 01 0 0 0 %d\n" % (os.getuid() + 1))
            f.flush()
            self.assertFalse(shell.same_user(("127.0.0.1", 50000), ("127.0.0.1", 8790), (f.name,)))
            self.assertFalse(shell.same_user(("127.0.0.1", 50001), ("127.0.0.1", 8790), (f.name,)))


@BOTH
class RefusalTest(unittest.TestCase):
    def check(self, client="127.0.0.1", user=True, **change):
        headers = {"Host": "127.0.0.1:8790", "Origin": "http://127.0.0.1:8790", "Content-Type": "application/json", "X-LK-Page": "1"}
        headers.update({k.replace("_", "-"): v for k, v in change.items()})
        m = email.message.Message()
        for k, v in headers.items():
            for one in (v if isinstance(v, list) else [v]):
                if one is not None:
                    m[k] = one
        with mock.patch.object(shell, "same_user", return_value=user):
            return shell.refusal((client, 50000), ("127.0.0.1", 8790), m, 8790)

    def test_the_card_itself(self):
        self.assertIsNone(self.check())

    def test_loopback_only(self):
        for ip in ("192.168.1.20", "10.0.0.5", "::ffff:192.168.1.20", "198.51.100.7", "kaputt"):
            self.assertEqual(self.check(client=ip), "client", ip)

    def test_other_user(self):
        self.assertEqual(self.check(user=False), "user")

    def test_host_names(self):
        for host in ("boese.example:8790", "localhost:8790", "[::1]:8790", "127.0.0.1:8791", "127.0.0.1", "192.168.1.20:8790",
                     ["127.0.0.1:8790", "boese.example"], None):
            origin = "http://" + host if isinstance(host, str) else "http://127.0.0.1:8790"      # DNS-Rebinding: Herkunft passt zum Host
            self.assertEqual(self.check(Host=host, Origin=origin), "host", host)

    def test_foreign_pages(self):
        for origin in ("http://boese.example", "null", "https://127.0.0.1:8790", "http://127.0.0.1:8791", None):
            self.assertEqual(self.check(Origin=origin), "origin", origin)
        for site in ("cross-site", "same-site", "none"):
            self.assertEqual(self.check(Sec_Fetch_Site=site), "origin", site)
        self.assertEqual(self.check(Content_Type="text/plain"), "type")
        self.assertEqual(self.check(X_LK_Page=None), "page")

    def test_proxies_and_chunks(self):
        for name in ("Forwarded", "X_Forwarded_For", "X_Real_IP", "Cf_Connecting_Ip"):
            self.assertEqual(self.check(**{name: "203.0.113.9"}), "proxy", name)
        self.assertEqual(self.check(Transfer_Encoding="chunked"), "encoding")


class Served(unittest.TestCase):
    SCENE, WORKSPACE, AGREED = True, False, True

    def make(self, scene, workspace):
        return shell.Shells(Topo(), {"_consent": self.consent_file}, self.port, scene, workspace)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.consent_file = os.path.join(folder.name, "setup", "shell-consent")          # nie die echte Einrichtung anfassen
        self.app = App({})
        self.srv = server.Server(("127.0.0.1", 0), server.make_handler(self.app))
        self.port = self.srv.server_address[1]
        self.app.shells = self.make(self.SCENE, self.WORKSPACE)
        if self.AGREED:
            self.app.shells.consent()
        self.app.shells.argv["here"] = ["cmd.exe", "/q", "/d"] if WINDOWS else ["/bin/sh", "-i"]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        self.addCleanup(self.app.shells.shutdown)

    def post(self, op, body=None, token=None, raw=None, **change):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        headers = {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{self.port}", "X-LK-Page": "1"}
        if token:
            headers["X-LK-Shell"] = token
        headers.update({k.replace("_", "-"): v for k, v in change.items()})
        c.request("POST", "/api/shell/" + op, raw if raw is not None else json.dumps(body or {}),
                  {k: v for k, v in headers.items() if v is not None})
        r = c.getresponse()
        data = json.loads(r.read())
        cors = r.getheader("Access-Control-Allow-Origin")
        c.close()
        self.assertIsNone(cors)
        return r.status, data

    def until(self, sid, token, *words):
        seq, text, end = 0, "", time.time() + 15
        while time.time() < end and not all(w in text for w in words):
            view = self.post("screen", {"id": sid, "seq": seq, "wait": 1}, token)[1]
            seq = view["seq"]
            if "rows" in view:
                text = "\n".join("".join(r[0] for r in row) for row in view["rows"])
        for w in words:
            self.assertIn(w, text)
        return seq


@BOTH
class ConsentTest(Served):
    SCENE, WORKSPACE, AGREED = True, True, False
    ASKS = (({"node": "here"}, "Szene"), ({"node": "here", "kind": "shell", "slot": 6}, "Kommandozeile"), ({"node": "here", "kind": "claude", "slot": 0}, "Claude"))

    def assert_nothing_starts(self, token):
        with mock.patch.object(shell, "Session") as started:
            for body, what in self.ASKS:
                self.assertEqual(self.post("open", body, token)[0], 428, what)
        started.assert_not_called()
        self.assertEqual(self.app.shells.open_sessions, {})

    def test_nothing_starts_before_the_yes(self):
        state = self.post("session")[1]
        self.assertIs(state["consent"], False)
        self.assert_nothing_starts(state["token"])
        self.assertFalse(os.path.exists(self.consent_file))

    def test_only_the_card_can_say_yes(self):
        token = self.post("session")[1]["token"]
        self.assertEqual(self.post("consent", {"accept": True})[0], 401)
        self.assertEqual(self.post("consent", {"accept": True}, token, Origin="http://boese.example")[0], 403)
        self.assertEqual(self.post("consent", {"accept": True}, token, X_LK_Page=None)[0], 403)
        with mock.patch.object(shell, "same_user", return_value=False):
            self.assertEqual(self.post("consent", {"accept": True}, token)[0], 403)
        for body in ({}, {"accept": "true"}, {"accept": 1}, {"accept": False}):
            self.assertEqual(self.post("consent", body, token)[0], 400, body)
        self.assertFalse(os.path.exists(self.consent_file))

    def test_the_yes_is_remembered_for_this_user_only(self):
        token = self.post("session")[1]["token"]
        self.assertEqual(self.post("consent", {"accept": True}, token), (200, {"ok": True}))
        if LINUX:
            self.assertEqual(os.stat(self.consent_file).st_mode & 0o777, 0o600)
        self.assertIs(self.post("session")[1]["consent"], True)
        self.assertEqual(self.post("open", {"node": "here"}, token)[0], 200)
        self.assertTrue(self.make(True, True).consented())                      # auch nach einem Neustart des Dienstes

    def test_taken_back_or_damaged(self):
        token = self.post("session")[1]["token"]
        self.post("consent", {"accept": True}, token)
        os.remove(self.consent_file)
        self.assert_nothing_starts(token)
        for content in (b"", b"nein", b"zugestimmt-0 alt", b"\xff\xfe"):
            with open(self.consent_file, "wb") as f:
                f.write(content)
            self.assert_nothing_starts(token)

    def test_a_yes_that_cannot_be_saved(self):
        token = self.post("session")[1]["token"]
        with mock.patch.object(shell.os, "replace", side_effect=PermissionError(13, "nicht erlaubt")):
            code, data = self.post("consent", {"accept": True}, token)
        self.assertEqual(code, 409)
        self.assertIn("Zustimmung", data["error"])
        self.assert_nothing_starts(token)


@BOTH
class SceneTest(Served):
    def test_refusals_over_http(self):
        token = self.post("session")[1]["token"]
        rebound = f"boese.example:{self.port}"
        for change in ({"X_LK_Page": None}, {"Origin": "http://boese.example"}, {"Host": rebound, "Origin": "http://" + rebound},
                       {"Host": f"localhost:{self.port}", "Origin": f"http://localhost:{self.port}"}, {"X_Forwarded_For": "203.0.113.9"},
                       {"Content_Type": "text/plain"}):
            for op in ("session", "open", "input"):
                code, data = self.post(op, {"node": "here"}, token, **change)
                self.assertEqual((code, sorted(data)), (403, ["error"]), (change, op))
        with mock.patch.object(shell, "same_user", return_value=False):
            self.assertEqual(self.post("session")[0], 403)
            self.assertEqual(self.post("open", {"node": "here"}, token)[0], 403)
        self.assertEqual(self.app.shells.open_sessions, {})

    def test_token_and_nodes(self):
        self.assertEqual(self.post("open", {"node": "here"})[0], 401)
        self.assertEqual(self.post("open", {"node": "here"}, "falsch")[0], 401)
        token = self.post("session")[1]["token"]
        self.assertEqual(self.post("open", {"node": "anderswo"}, token)[0], 400)
        self.assertEqual(self.post("open", {"node": ["here"]}, token)[0], 400)
        self.assertEqual(self.post("open", token=token, raw="[1]")[0], 400)
        self.assertEqual(self.post("open", token=token, raw="[" * 20000 + "]" * 20000)[0], 400)

    def test_workspace_stays_closed(self):
        code, state = self.post("session")
        self.assertEqual((code, state["workspace"], state["claude"], state["local"]), (200, False, False, None))
        token = state["token"]
        for kind in ("shell", "claude"):
            self.assertEqual(self.post("open", {"node": "here", "kind": kind, "slot": 6}, token)[0], 403)
        self.assertEqual(self.post("route", {"text": "ssh srv"}, token)[0], 404)

    def test_a_shell_runs_and_ends(self):
        code, state = self.post("session")
        self.assertEqual((code, state["nodes"]), (200, ["here", "srv"]))
        token = state["token"]
        sid = self.post("open", {"node": "here"}, token)[1]["id"]
        self.assertEqual(self.post("input", {"id": sid, "data": ("set /a 6*7*1000\r" if WINDOWS else "tty >/dev/null && echo ja-$((6*7)); stty size\r")}, token)[0], 200)
        seq = self.until(sid, token, "42000") if WINDOWS else self.until(sid, token, "ja-42", "24 80")
        self.assertEqual(self.post("input", {"id": sid, "data": "\ud800"}, token)[0], 200)
        self.post("input", {"id": sid, "data": ("\rexit\r" if WINDOWS else "\x15exit\r")}, token)
        alive, end = True, time.time() + 10
        while alive and time.time() < end:
            view = self.post("screen", {"id": sid, "seq": seq, "wait": 1}, token)[1]
            seq, alive = view["seq"], view["alive"]
        self.assertFalse(alive)
        session = self.app.shells.get(sid)
        session.reader.join(5)
        self.assertEqual(session.fd, -1)
        self.assertEqual(self.post("input", {"id": sid, "data": "x"}, token)[0], 200)      # ins Leere, ohne Fehler
        self.assertEqual(self.post("close", {"id": sid}, token)[0], 200)
        self.assertEqual(self.post("screen", {"id": sid}, token)[0], 404)

    def test_not_more_than_three(self):
        token = self.post("session")[1]["token"]
        ids = [self.post("open", {"node": "here"}, token)[1]["id"] for _ in range(shell.MAX_OPEN)]
        self.assertEqual(self.post("open", {"node": "here"}, token)[0], 409)
        session = self.app.shells.get(ids[0])
        self.post("close", {"id": ids[0]}, token)
        self.assertIsNotNone(session.proc.poll())
        self.assertEqual(session.fd, -1)
        self.assertEqual(self.post("open", {"node": "here"}, token)[0], 200)


@BOTH
class WorkspaceTest(Served):
    SCENE, WORKSPACE = False, True

    def test_scene_shells_stay_closed(self):
        state = self.post("session")[1]
        self.assertEqual((state["nodes"], state["workspace"], state["local"]), ([], True, "here"))
        self.assertEqual(self.post("open", {"node": "srv"}, state["token"])[0], 403)

    def test_one_session_per_place_on_this_computer_only(self):
        token = self.post("session")[1]["token"]
        a = self.post("open", {"node": "here", "kind": "shell", "slot": 6}, token)[1]
        self.assertEqual((a["cols"], a["rows"], a["slot"], a["node"]), (shell.WS_COLS, shell.WS_ROWS, 6, "here"))
        self.assertEqual(self.post("open", {"node": "here", "kind": "shell", "slot": 6}, token)[1]["id"], a["id"])
        self.assertEqual([w["id"] for w in self.post("session")[1]["places"]], [a["id"]])
        for node, kind, slot in (("here", "bash -c x", 0), ("here", "shell", 99), ("here", "shell", "1"), ("here", "shell", True), ("srv", "shell", 7), ("x", "shell", 7)):
            self.assertEqual(self.post("open", {"node": node, "kind": kind, "slot": slot}, token)[0], 400, (node, kind, slot))
        self.post("input", {"id": a["id"], "data": "mode con\r" if WINDOWS else "stty size\r"}, token)
        self.until(a["id"], token, *(("34", "118") if WINDOWS else ("34 118",)))

    def test_without_claude_code(self):
        with mock.patch.object(shell, "claude_path", return_value=None):
            self.app.shells = self.make(False, True)
        state = self.post("session")[1]
        self.assertEqual((state["workspace"], state["claude"]), (True, False))
        code, data = self.post("open", {"node": "here", "kind": "claude", "slot": 0}, state["token"])
        self.assertEqual(code, 400)
        self.assertIn("Claude Code", data["error"])

    def test_claude_gets_a_session_of_its_own(self):
        with mock.patch.object(shell, "claude_path", return_value=shutil.which("where") if WINDOWS else "/bin/echo"):
            self.app.shells = self.make(False, True)
        token = self.post("session")[1]["token"]
        a = self.post("open", {"node": "egal", "kind": "claude", "slot": 0}, token)[1]
        self.assertEqual((a["node"], a["kind"]), ("here", "claude"))
        # where.exe nimmt die Angaben nicht an und nennt sie in seiner Meldung bzw. Hilfe; unter Linux schreibt echo sie hin
        if not WINDOWS:
            self.until(a["id"], token, "--session-id " + a["claude_session"])

    def test_where_a_command_goes(self):
        token = self.post("session")[1]["token"]
        self.assertEqual(self.post("route", {"text": "ssh srv df -h"}, token), (200, {"targets": ["srv"], "comps": []}))
        self.assertEqual(self.post("route", {"text": 5}, token)[0], 400)
        self.assertEqual(self.post("route", {"text": "ssh srv"})[0], 401)


@unittest.skipUnless(WINDOWS, "fragt Windows selbst")
class WindowsUserTest(unittest.TestCase):
    def test_own_connection_is_recognised_others_are_not(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            with socket.create_connection(listener.getsockname()) as client:
                accepted, _ = listener.accept()
                with accepted:
                    near, far = client.getsockname(), accepted.getsockname()
                    self.assertTrue(shell.same_user(near, far))
                    self.assertFalse(shell.same_user(("127.0.0.1", 1), far))      # keine solche Verbindung: fremd
                    from lk import winuser
                    with mock.patch.object(winuser, "user_sid", side_effect=lambda pid: b"ich" if pid == os.getpid() else None):
                        with mock.patch.object(winuser, "owner", return_value=4):      # Token nicht lesbar: fremd
                            self.assertFalse(shell.same_user(near, far))


if __name__ == "__main__":
    unittest.main()
