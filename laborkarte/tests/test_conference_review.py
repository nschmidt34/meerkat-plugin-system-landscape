"""Konferenz-Modus: was eine Durchsicht der Sicherheit gefunden hatte. Jeder Test schlaegt ohne seine Behebung fehl."""
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import unittest
from http.client import HTTPConnection
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
from lk import conf, confweb, guest, proxy, relay, room
from lk.canvas import CanvasError
from lk.claude import Job
from test_conference import LINUX, Base, FakeCanvases, Guest, png, request

if LINUX:
    from lk import shell


def closed_after(sock, seconds, feed=b""):
    """Schliesst die Gegenseite die Verbindung innerhalb dieser Zeit? feed wird dabei alle 0,3 s nachgeschoben."""
    end = time.monotonic() + seconds
    sock.settimeout(.3)
    while time.monotonic() < end:
        try:
            if not sock.recv(4096):
                return True
        except socket.timeout:
            pass
        except OSError:
            return True
        if feed:
            try:
                sock.sendall(feed)
            except OSError:
                return True
    return False


class Flood(Base):
    """1: der Gast-Port laesst sich nicht verstopfen."""

    def setUp(self):
        super().setUp()
        self.start()

    def connect(self):
        s = socket.create_connection(("127.0.0.1", self.gport), timeout=10)
        self.addCleanup(s.close)
        return s

    def head(self, g, length, path="/api/room/op", extra=""):
        cookie = f"Cookie: {g.cookie}\r\n" if g and g.cookie else ""
        return (f"POST {path} HTTP/1.1\r\nHost: x\r\n{cookie}X-LK-Page: 1\r\nContent-Type: application/json\r\n"
                f"Content-Length: {length}\r\n{extra}\r\n").encode()

    def test_strangers_get_no_body_read(self):
        kicked, waiting = self.member("Raus"), Guest(self, "Wartet")
        waiting.join()
        self.hop("kick", pid=kicked.pid)
        for g in (None, waiting, kicked):
            s = self.connect()
            s.sendall(self.head(g, 1_000_000) + b"x")
            s.settimeout(5)
            self.assertIn(b" 403 ", s.recv(200))                   # die Absage kommt, ohne auf den Rumpf zu warten
            self.assertTrue(closed_after(s, 5))

    def test_members_bodies_have_an_absolute_deadline(self):
        g = self.member(seat=0)
        with mock.patch.object(guest, "BODY_S", 1, create=True):
            s = self.connect()
            s.sendall(self.head(g, 100, "/api/room/poll"))
            self.assertTrue(closed_after(s, 5, feed=b" "))

    def test_unknown_connections_per_source_are_limited(self):
        g = self.member()
        keep = HTTPConnection("127.0.0.1", self.gport, timeout=10)
        self.addCleanup(keep.close)
        keep.request("GET", "/api/topology", headers=g.headers(ctype=None))
        keep.getresponse().read()
        with mock.patch.object(guest, "MAX_UNKNOWN_RELAY", 5, create=True):
            socks = [self.connect() for _ in range(5)]
            for s in socks:
                s.sendall(b"GET / HTTP/1.1\r\nX-Halb: ")
            time.sleep(.3)
            self.assertTrue(closed_after(self.connect(), 3))       # die sechste wird gar nicht erst angenommen
            keep.request("GET", "/api/topology", headers=g.headers(ctype=None))
            self.assertEqual(keep.getresponse().status, 200)       # Zugelassene mit offener Verbindung merken nichts

    def test_limits_per_source_address(self):
        server = self.session.server
        ips = [guest.Conn("192.168.1.9") for _ in range(guest.MAX_UNKNOWN)]
        with server.clock:
            server.conns.update({object(): c for c in ips})
            self.assertTrue(server.full("192.168.1.9"))
            self.assertFalse(server.full("192.168.1.10"))
            server.conns.clear()
        self.assertGreaterEqual(server.request_queue_size, 64)

    def test_kick_cuts_the_connections(self):
        g = self.member()
        s = self.connect()
        s.sendall(f"GET /api/topology HTTP/1.1\r\nHost: x\r\nCookie: {g.cookie}\r\n\r\n".encode())
        s.settimeout(5)
        self.assertIn(b" 200 ", s.recv(100))
        time.sleep(.3)
        while True:                                                # den Rest der Antwort abholen
            s.settimeout(.3)
            try:
                if not s.recv(65536):
                    break
            except socket.timeout:
                break
        self.hop("kick", pid=g.pid)
        self.assertTrue(closed_after(s, 3))

    def test_parallel_requests_of_one_guest(self):
        g = self.member(seat=0)
        with mock.patch.object(guest, "MAX_PARALLEL", 2):
            def hang():
                s = self.connect()
                s.sendall(self.head(g, 100, "/api/room/poll"))     # Rumpf kommt nie

            hang()
            hang()
            # zaehlt auch fuer GET, schon vor dem Rumpf. Unter Last kann der Dienst beim Eintreffen der zwei noch den Platz
            # der vorigen Anfrage ("seat") belegt haben: dann wird eine abgewiesen und nur eine haengt. Und wann er sie
            # gezaehlt hat, ist von aussen nicht zu sehen. Also nachfragen und nachlegen (Frist < BODY_S).
            end = time.monotonic() + 10
            while True:
                time.sleep(.2)
                status = g.get("/api/state")[0]
                if status == 429 or time.monotonic() > end:
                    break
                hang()
            self.assertEqual(status, 429)


class Banned(Base):
    """2: wer entfernt oder abgelehnt wurde, bleibt draussen."""

    def setUp(self):
        super().setUp()
        self.start()

    def knock(self, name, ip, cookie=None):
        g = Guest(self, name, cookie)
        status, out = g.join(**{"X-Forwarded-For": ip})
        return g, status, out

    def test_kicked_and_denied_stay_out_until_a_new_link(self):
        stays, _, _ = self.knock("Bleibt", "203.0.113.1")
        self.hop("admit", pid=stays.pid, ok=True)
        kicked, _, _ = self.knock("Raus", "203.0.113.2")
        self.hop("admit", pid=kicked.pid, ok=True)
        self.hop("kick", pid=kicked.pid)
        denied, _, _ = self.knock("Nein", "203.0.113.3")
        self.hop("admit", pid=denied.pid, ok=False)
        waiting, _, _ = self.knock("Wartet", "203.0.113.4")
        for name, ip, cookie in (("Raus", "203.0.113.2", kicked.cookie), ("Neu1", "203.0.113.2", None), ("Neu2", "203.0.113.99", kicked.cookie),
                                 ("Neu3", "203.0.113.3", None), ("Neu4", "203.0.113.99", denied.cookie)):
            self.assertEqual(self.knock(name, ip, cookie)[1], 403, (name, ip))
        self.assertEqual(self.knock("Anderer", "203.0.113.50")[1], 200)
        old = self.code
        status, info = self.host_raw("newlink", {})
        self.assertEqual(status, 200, info)
        self.code = info["links"]["lan"].split("#")[1]
        self.assertNotEqual(self.code, old)
        self.assertEqual(Guest(self, "Alt").join(old)[0], 403)
        self.assertEqual(self.knock("Raus", "203.0.113.2", kicked.cookie)[1], 200)            # Sperren sind weg
        self.assertEqual(stays.get("/api/state")[0], 200)                                     # Zugelassene bleiben
        self.assertEqual(json.loads(waiting.get("/api/me")[1])["state"], "ended")             # Wartende vom alten Link nicht
        self.assertEqual(self.host_raw("newlink", {}, token="falsch")[0], 401)

    def test_waiting_per_source_is_limited(self):
        for i in range(room.MAX_WAITING_SOURCE):
            self.assertEqual(self.knock(f"W{i}", "198.51.100.7")[1], 200)
        self.assertEqual(self.knock("W9", "198.51.100.7")[1], 429)
        self.assertEqual(self.knock("W9", "198.51.100.8")[1], 200)

    def test_names_are_not_taken_twice(self):
        self.assertEqual(self.knock("Anna", "198.51.100.1")[1], 200)
        for name in ("Niko", " niko ", "\uff2e\uff49\uff4b\uff4f", "Gastgeber", "anna", "ANNA "):
            self.assertEqual(self.knock(name, "198.51.100.2")[1], 409, name)
        self.assertEqual(self.knock("Anne", "198.51.100.2")[1], 200)


def gif(width=4, height=4, frames=((0, 0, 4, 4),), tail=b"\x3b"):
    out = b"GIF89a" + struct.pack("<HHBBB", width, height, 0x80, 0, 0) + b"\0\0\0\xff\xff\xff"
    for left, top, w, h in frames:
        out += b"\x21\xf9\x04\x00\x00\x00\x00\x00" + b"\x2c" + struct.pack("<HHHHB", left, top, w, h, 0) + b"\x02\x02\x44\x01\x00"
    return out + tail


def webp(*chunks):
    body = b"WEBP" + b"".join(tag + struct.pack("<I", len(data)) + data + b"\0" * (len(data) & 1) for tag, data in chunks)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def vp8x(w, h):
    return b"VP8X", b"\0\0\0\0" + (w - 1).to_bytes(3, "little") + (h - 1).to_bytes(3, "little")


def vp8l(w, h):
    return b"VP8L", b"\x2f" + struct.pack("<I", (w - 1) | (h - 1) << 14) + b"\0\0"


def anmf(x, y, w, h, inner):
    head = b"".join(v.to_bytes(3, "little") for v in (x // 2, y // 2, w - 1, h - 1, 100)) + b"\0"
    tag, data = inner
    return b"ANMF", head + tag + struct.pack("<I", len(data)) + data + b"\0" * (len(data) & 1)


class Pictures(unittest.TestCase):
    """4: nicht nur der Bildkopf zaehlt."""

    def test_gif(self):
        self.assertEqual(room.image_size(gif()), ("image/gif", 4, 4))
        self.assertEqual(room.image_size(gif(8, 8, ((0, 0, 8, 8), (4, 4, 4, 4)))), ("image/gif", 8, 8))
        for bad in (gif(1, 1, ((0, 0, 20000, 20000),)), gif(4, 4, ((0, 0, 4, 4), (2, 2, 4, 4))), gif(tail=b""), gif(frames=()),
                    gif(frames=((0, 0, 4, 4),) * (room.MAX_GIF_FRAMES + 1)), gif(8000, 4000, ((0, 0, 1, 1),) * 7), gif()[:-4], gif(tail=b"\x99")):
            self.assertIsNone(room.image_size(bad), bad[:40])

    def test_webp(self):
        self.assertEqual(room.image_size(webp(vp8l(5, 6))), ("image/webp", 5, 6))
        self.assertEqual(room.image_size(webp(vp8x(6, 7), vp8l(6, 7))), ("image/webp", 6, 7))
        self.assertEqual(room.image_size(webp(vp8x(8, 8), anmf(0, 0, 8, 8, vp8l(8, 8)), anmf(4, 4, 4, 4, vp8l(4, 4)))), ("image/webp", 8, 8))
        for bad in (webp(vp8x(1, 1), vp8l(16000, 16000)), webp(vp8x(1, 1), anmf(0, 0, 16000, 16000, vp8l(16000, 16000))),
                    webp(vp8x(8, 8), anmf(0, 0, 4, 4, vp8l(16000, 16000))), webp(vp8x(8, 8)), webp(vp8l(2, 2), vp8x(2, 2)),
                    webp(vp8x(8, 8), anmf(6, 6, 4, 4, vp8l(4, 4)))):
            self.assertIsNone(room.image_size(bad), bad[:40])


class Board(Base):
    """6: die Tafel und ihre Antworten bleiben klein."""

    def setUp(self):
        super().setUp()
        self.start()

    def test_board_is_capped_by_size(self):
        g = self.member(seat=0)
        stroke = {"type": "stroke", "page": 0, "pts": [[-3999.25, 3999.75]] * room.MAX_PTS}
        statuses = []
        for i in range(60):
            statuses.append(g.op("add", item=dict(stroke, page=i % 4))[0])
            if statuses[-1] != 200:
                break
        self.assertEqual(statuses[-1], 409, len(statuses))
        status, _, data = request(self.gport, "POST", "/api/room/poll", {"rev": 0, "wait": 0}, g.headers())
        self.assertEqual(status, 200)
        self.assertLess(len(data), 2.2 * 1024 * 1024)
        self.assertEqual(len(json.loads(data)["items"]), len(statuses) - 1)
        self.assertEqual(g.op("clear", page=0)[0], 200)
        self.assertEqual(g.op("add", item=stroke)[0], 200)

    def test_one_answer_per_guest_at_a_time(self):
        g = self.member(seat=0)
        real, now, most = self.session.room.snapshot, [0], [0]

        def slow(*a, **k):
            now[0] += 1
            most[0] = max(most[0], now[0])
            time.sleep(.3)
            try:
                return real(*a, **k)
            finally:
                now[0] -= 1

        with mock.patch.object(self.session.room, "snapshot", slow):
            got = []
            threads = [threading.Thread(target=lambda: got.append(g.post("poll", {"rev": 0, "wait": 0})[0])) for _ in range(4)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(20)
        self.assertEqual((got, most[0]), ([200] * 4, 1))


@unittest.skipUnless(LINUX, "braucht Linux mit /proc")
class Hidden(Base):
    """5: Verbergen und Pause halten auch, was danach kommt."""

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
        first = self.app.shells.open(self.app.shells.local, "claude", 1)
        other = self.app.shells.open(self.app.shells.local, "claude", 2)
        self.cl, self.sid, self.open_sid = first["id"], first["claude_session"], other["claude_session"]
        self.start()

    def job(self, sid, mark, t=None):
        t = t or time.time()
        with self.app.claude.lock:
            j = self.app.claude.jobs.get("s:" + sid)
            if j is None:
                j = self.app.claude.jobs["s:" + sid] = Job("s:" + sid, "session", sid, "nirgends")
                j.started = t
            j.title, j.task, j.current, j.doing = f"TITEL-{mark}", f"AUFGABE-{mark}", f"GERADE-{mark}", f"TUT-{mark}"
            j.last_ts, j.file_mtime = t, t
            self.app.claude.publish(j, {"kind": "say", "t": t, "text": f"TEXT-{mark}"})
        return j.id

    def seen(self, g, jid):
        return b"".join(g.get(p)[1] for p in ("/api/state", "/api/ticker", "/api/job/" + jid, "/api/node/" + self.app.topo.home))

    def test_new_session_in_a_hidden_window(self):
        g = self.member()
        jid = self.job(self.open_sid, "OFFEN")
        self.hop("hide", window=self.cl, hidden=True)
        new = self.job("33333333-neue-sitzung", "NEU")                        # /clear, /resume, claude in einer Kommandozeile
        data = self.seen(g, new)
        self.assertNotIn(b"-NEU", data)
        self.assertIn(b"TITEL-OFFEN", self.seen(g, jid))                      # nachweislich in einem sichtbaren Fenster
        self.assertNotIn(b"-NEU", self.seen(g, new))
        self.hop("hide", window=self.cl, hidden=False)
        self.assertIn(b"TITEL-NEU", self.seen(g, new))

    def test_a_hidden_place_stays_hidden(self):
        g = self.member()
        self.hop("hide", window=self.cmd, hidden=True)
        self.app.shells.close(self.cmd)
        closed = self.host("windows")["closed"]
        self.assertEqual([(c["id"], c["slot"]) for c in closed], [(self.cmd, 6)])
        again = self.app.shells.open(self.app.shells.local, "shell", 6)["id"]
        self.assertNotIn(again, [w["id"] for w in g.post("windows", {})[1]["windows"]])
        self.assertEqual(g.post("screen", {"id": again, "seq": 0})[0], 404)
        ws = {"open": True, "slot": 6, "typing": True, "windows": {"6": again}, "trace": None}
        self.host("poll", {"rev": 0, "ws": ws})
        theirs = g.poll()["host_ws"]
        self.assertEqual((theirs["windows"], theirs["typing"], theirs["hidden"]), ({}, False, [6]))
        self.hop("hide", window=again, hidden=False)                          # zeigt den Platz wieder
        self.assertEqual(g.post("screen", {"id": again, "seq": 0})[0], 200)
        self.assertEqual(self.host("windows")["closed"], [])

    def test_a_hidden_browser_place(self):
        g = self.member()
        self.host("poll", {"rev": 0, "ws": {"open": True, "windows": {"12": "leinwand-a", "13": "leinwand-b"}}})
        self.hop("hide", window="leinwand-b", hidden=True)
        self.app.canvases.listing = lambda: [("leinwand-a", "https://a.example/", "A"), ("leinwand-c", "https://c.example/neu", "Neu")]
        ids = [w["id"] for w in g.post("windows", {})[1]["windows"]]           # neu und noch keinem Platz zugeordnet
        self.assertIn("leinwand-a", ids)
        self.assertNotIn("leinwand-c", ids)
        status, data = g.post("frames", {"want": {"leinwand-c": 0}, "wait": 0})
        self.assertNotIn(b"c.example", data)

    def test_summaries_after_a_pause(self):
        g = self.member()
        before = self.job(self.sid, "VORHER", time.time() - 100)
        untouched = self.job(self.open_sid, "RUHIG", time.time() - 100)
        self.hop("pause", on=True)
        time.sleep(1.2)
        self.job(self.sid, "IN-DER-PAUSE")
        self.hop("pause", on=False)
        data = self.seen(g, before)
        self.assertNotIn(b"-IN-DER-PAUSE", data)
        self.assertIn(b"TITEL-RUHIG", data)
        self.assertIn(b"AUFGABE-RUHIG", self.seen(g, untouched))
        with self.app.claude.lock:                                            # danach wieder Neues
            j = self.app.claude.jobs[before]
            self.app.claude.publish(j, {"kind": "prompt", "t": time.time() + 2, "text": "FRISCH-GEFRAGT"})
        self.assertIn(b"FRISCH-GEFRAGT", g.get("/api/job/" + before)[1])

    def test_result_of_a_command_that_ran_into_the_pause(self):
        g = self.member()
        jid = self.job(self.sid, "X")
        start = time.time() - 2
        self.hop("pause", on=True)
        time.sleep(.2)
        self.hop("pause", on=False)
        self.app.bus.recent.append({"type": "result", "t": time.time() + 30, "dur": 31.0, "job": jid, "id": "e", "result": "AUSGABE-AUS-DER-PAUSE"})
        self.assertNotIn(b"AUSGABE-AUS-DER-PAUSE", g.get("/api/ticker")[1])


class Keys(unittest.TestCase):
    """8: nur Tippen, Bearbeiten, Bewegen."""

    def key(self, key, mods=0, kc=0):
        return confweb.safe_key({"t": "key", "key": key, "mods": mods, "kc": kc, "down": True, "code": "F12"})

    def test_browser_shortcuts_are_dropped(self):
        for key, mods in (("F12", 0), ("F5", 0), ("F11", 0), ("w", 2), ("t", 2), ("n", 2), ("W", 10), ("i", 10), ("j", 10), ("Delete", 10), ("Tab", 2),
                          ("PageDown", 2), ("ArrowLeft", 1), ("Escape", 8), ("Escape", 2), ("v", 2), ("c", 2), ("x", 4), ("ArrowLeft", 4), ("y", 4),
                          ("a", 10), ("F4", 1), ("f", 4), ("l", 2), ("+", 2), ("0", 2), ("Meta", 4), ("ContextMenu", 0), ("BrowserBack", 0)):
            self.assertIsNone(self.key(key, mods), (key, mods))

    def test_typing_goes_through_with_our_key_codes(self):
        for key, mods, kc in (("a", 0, 65), ("Z", 8, 90), ("7", 0, 55), (" ", 0, 32), ("ä", 0, 0), ("Enter", 0, 13), ("Tab", 8, 9), ("ArrowLeft", 2, 37),
                              ("Backspace", 2, 8), ("a", 2, 65), ("z", 10, 90), ("y", 2, 89), ("a", 4, 65)):
            got = self.key(key, mods, kc=123)                                   # 123 waere F12
            self.assertEqual((got["kc"], got["mods"]), (kc, mods), (key, mods))
            self.assertNotEqual(got["code"], "F12")


class WebElsewhere(unittest.TestCase):
    """3: wo sich externe Verweise nicht abfangen lassen, ist der Browser aus."""

    def test_off_by_default_on_windows_and_mac(self):
        for platform, cfg, allowed in (("win32", {}, False), ("darwin", {"conference": {}}, False), ("win32", {"conference": {"web": True}}, True),
                                       ("linux", {}, True), ("linux", {"conference": {"web": False}}, False)):
            with mock.patch.object(confweb.sys, "platform", platform):
                web = confweb.ConfWeb(dict(cfg, canvas_browser="/bin/true"), 8790)
                web.gone = False
                self.assertEqual(web.allowed, allowed, (platform, cfg))
                if not allowed:
                    with self.assertRaises(CanvasError):
                        web.open("https://example.org/")

    @unittest.skipIf(os.name == "nt", "Attrappen nur unter Linux und macOS")
    def test_openers_are_shims(self):
        with tempfile.TemporaryDirectory(prefix="lk ' probe ") as tmp:
            env = confweb.browser_env(tmp)
            for name in ("xdg-open", "xdg-email", "gio", "open"):
                subprocess.run([name, "mailto:x@example.org"], env=env, check=True, timeout=10)
                self.assertTrue(env["PATH"].startswith(os.path.join(tmp, "bin") + os.pathsep))
            with open(os.path.join(tmp, "extern.log"), encoding="utf-8") as f:
                self.assertEqual(len(f.read().split()), 4)


class Network(Base):
    """Aus dem Durchlesen: eigene Adresse, alle Routen, Kopfzeilen, Weiterleitung, Angaben."""

    def test_headers_a_proxy_might_read_differently(self):
        self.start()
        g = self.member()
        cookie = f"Host: x\r\nCookie: {g.cookie}\r\n"
        inner = "GET /api/me HTTP/1.1\r\nHost: x\r\n\r\n"
        for extra, body in ((f"Content-Length : {len(inner)}\r\n", inner), (f"Content-Length: {len(inner)}\r\n", inner),
                            ("X Leer: 1\r\n", ""), ("kaputt ohne Doppelpunkt\r\n", "")):
            with socket.create_connection(("127.0.0.1", self.gport), timeout=10) as s:
                s.sendall(f"GET /api/state HTTP/1.1\r\n{cookie}{extra}\r\n{body}".encode())
                out = b""
                try:
                    while True:
                        chunk = s.recv(65536)
                        if not chunk:
                            break
                        out += chunk
                except OSError:
                    pass
            self.assertTrue(out.startswith(b"HTTP/1.1 400") or os.name == "nt" and not out, (extra, out[:100]))
            self.assertLessEqual(out.count(b"HTTP/1.1 "), 1, extra)

    def test_own_public_address_from_the_relay(self):
        fake = lambda text: [sys.executable, "-c", f"print({text!r})"]
        self.assertEqual(relay.client_address({}, argv=fake("93.184.216.34 51000 22")), "93.184.216.34")
        for nothing in ("192.168.1.5 1 22", "", "unfug", "::1 1 22"):
            self.assertIsNone(relay.client_address({}, argv=fake(nothing)), nothing)
        self.app.cfg["conference"] = {"port": 0, "bind": "127.0.0.1", "relay": {"ssh": "vm", "remote": "127.0.0.1:18795"}}
        self.app.conf = conf.make(self.app, self.port)
        self.addCleanup(self.app.conf.shutdown)
        self.token = self.host_raw("session", {}, token=None)[1]["token"]
        with mock.patch.object(relay, "Relay"), mock.patch.object(relay, "client_address", return_value="93.184.216.34"):
            self.app.conf.start("Niko")
            session = self.app.conf.session
            self.assertTrue(session.ready.wait(5))
        with self.assertRaises(proxy.Refused):
            proxy.Guard(session.web.guard.blocked, resolve=lambda h, p: ["93.184.216.34"], own=lambda a: False).addresses("x.test", 80)
        session.web.guard.resolve, session.web.guard.own = lambda h, p: ["93.184.216.34"], lambda a: False
        with self.assertRaises(proxy.Refused):
            session.web.guard.addresses("x.test", 80)

    @unittest.skipUnless(LINUX, "braucht Linux mit /proc")
    def test_routes_of_all_tables(self):
        listing = (b"default via 192.168.1.1 dev eth0\n93.184.216.0/24 dev wg0 table 51820 scope link\nlocal 127.0.0.1 dev lo table local\n"
                   b"unreachable 203.0.0.0/16 table 7\n0.0.0.0/1 dev tun0\n")
        self.assertEqual([str(n) for n in proxy.listed_networks(listing.decode())], ["93.184.216.0/24", "127.0.0.1/32", "203.0.0.0/16"])
        proxy._routes[0] = 0
        self.addCleanup(proxy._routes.__setitem__, 0, 0.0)
        with mock.patch.object(proxy.shutil, "which", return_value="/usr/bin/ip"), \
                mock.patch.object(proxy.subprocess, "run", return_value=mock.Mock(stdout=listing)), \
                mock.patch.object(proxy.socket, "socket") as sock:
            sock.return_value.__enter__.return_value.getsockname.return_value = ("192.168.1.20", 1)
            self.assertTrue(proxy.is_own("93.184.216.34"))
            self.assertFalse(proxy.is_own("9.9.9.9"))

    @unittest.skipIf(os.name == "nt", "prueft mit Unix-Signalen")
    def test_ssh_does_not_outlive_a_killed_service(self):
        pidfile = os.path.join(self.tmp.name, "ssh.pid")
        sleeper = f"import os,time; open({pidfile!r},'w').write(str(os.getpid())); time.sleep(60)"
        service = textwrap.dedent(f"""
            import sys, time
            sys.path.insert(0, {os.path.dirname(HERE)!r})
            from lk import relay
            relay.Relay({{}}, 1, argv=[sys.executable, "-c", {sleeper!r}])
            time.sleep(60)""")
        p = subprocess.Popen([sys.executable, "-c", service])
        self.addCleanup(p.kill)
        end = time.monotonic() + 15
        while time.monotonic() < end and not (os.path.exists(pidfile) and os.path.getsize(pidfile)):
            time.sleep(.05)
        with open(pidfile, encoding="utf-8") as f:
            pid = int(f.read())
        p.kill()
        p.wait(5)

        def alive():
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                return False
            try:
                with open(f"/proc/{pid}/stat", encoding="ascii") as f:
                    return f.read().rsplit(")", 1)[1].split()[0] != "Z"
            except OSError:
                return True

        end = time.monotonic() + 8
        while alive() and time.monotonic() < end:
            time.sleep(.1)
        left = alive()
        if left:
            os.kill(pid, 9)
        self.assertFalse(left, "ssh laeuft ohne den Dienst weiter")

    def test_no_open_door_by_configuration(self):
        def settings(**d):
            with mock.patch("builtins.print"):
                return conf.settings({"conference": d}, 8790)

        self.assertEqual(settings(public_url="http://konf.example.org")["public_url"], "")
        self.assertEqual(settings(public_url="https://konf.example.org")["public_url"], "https://konf.example.org")
        for remote, fine in (("127.0.0.1:1", True), ("18795", True), ("localhost:1", True), ("[::1]:1", True), ("172.17.0.1:1", True),
                             ("10.0.0.2:1", True), ("0.0.0.0:1", False), ("*:1", False), ("[::]:1", False), ("93.184.216.34:1", False),
                             ("server.example.org:1", False)):
            self.assertEqual(settings(relay={"ssh": "vm", "remote": remote})["relay"] is not None, fine, remote)


if __name__ == "__main__":
    unittest.main()
