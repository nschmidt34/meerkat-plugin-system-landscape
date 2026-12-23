"""Der Browser der Konferenz und sein Filter: Adresspruefung, Proxy, und ein echter Browser, der aus einer Seite heraus den Rechner erreichen will.

Die Tests mit echtem Browser brauchen Chrome, Chromium oder Edge (sonst uebersprungen; LK_TEST_BROWSER nennt einen anderen, z. B. ein Skript
mit --no-sandbox fuer Container). Ins Netz geht nichts: die "oeffentliche" Seite ist ein Server dieses Tests."""
import base64
import hashlib
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk import canvas, conf, proxy
from lk import confweb
from lk.confweb import ConfWeb

PUBLIC = "93.184.216.34"
NAMES = {"seite.test": [PUBLIC], "zwei.test": [PUBLIC], "gemischt.test": [PUBLIC, "127.0.0.1"], "lokal.test": ["127.0.0.1"],
         "sechs.test": [PUBLIC, "::1"], "nur6.test": ["2606:4700:4700::1111"], "heim.test": [PUBLIC, "192.168.1.1"]}
BROWSER = os.environ.get("LK_TEST_BROWSER") or canvas.find_browser({})


def resolver(extra=None):
    names = dict(NAMES, **(extra or {}))

    def resolve(host, port):
        if host in names:
            return names[host]
        return [i[4][0] for i in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM, flags=socket.AI_NUMERICHOST)]     # nie echtes DNS

    return resolve


class FakeNet:
    """Guard, dessen "oeffentliche" Adresse beim Test-Server endet; jede andere erlaubte Verbindung wird als Leck vermerkt."""

    def __init__(self, site_port=None, blocked=(), extra=None):
        self.site_port, self.leaked, self.connected = site_port, [], []
        self.guard = proxy.Guard(blocked, resolve=resolver(extra), own=lambda a: False, connect=self.connect)

    def connect(self, address, port):
        self.connected.append((address, port))
        if address != PUBLIC:
            self.leaked.append((address, port))
            raise OSError("Leck")
        return socket.create_connection(("127.0.0.1", self.site_port), timeout=10)


class Addresses(unittest.TestCase):
    def test_what_is_public(self):
        for a in ("93.184.216.34", "1.1.1.1", "8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "2a00:1450:4001:80e::200e"):
            self.assertTrue(proxy.is_public(a), a)
        for a in ("127.0.0.1", "127.255.255.254", "0.0.0.0", "0.1.2.3", "10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
                  "100.64.0.1", "100.127.255.255", "192.0.0.1", "192.0.2.5", "198.18.0.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "239.1.2.3",
                  "240.0.0.1", "255.255.255.255", "168.63.129.16", "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::127.0.0.1", "fe80::1",
                  "fe80::1%eth0", "fc00::1", "fd12::1", "ff02::1", "64:ff9b::7f00:1", "64:ff9b:1::a00:1", "2002:7f00:1::", "2002:c0a8:101::1",
                  "2001::1", "2001:db8::1", "100::1", "", "name", "127.1", "0x7f.0.0.1"):
            self.assertFalse(proxy.is_public(a), a)
        self.assertFalse(proxy.is_public("93.184.216.34", [__import__("ipaddress").ip_network("93.184.216.0/24")]))

    def test_all_addresses_must_be_public(self):
        net = FakeNet()
        self.assertEqual(net.guard.addresses("seite.test", 80), [PUBLIC])
        for host in ("gemischt.test", "lokal.test", "sechs.test", "nur6.test", "heim.test", "127.0.0.1", "::1", "0.0.0.0", "::ffff:127.0.0.1",
                     "unbekannt.test", "", "a" * 300, "fe80::1%1"):
            with self.assertRaises(proxy.Refused, msg=host):
                net.guard.addresses(host, 80)
        for port in (0, 65536, -1):
            with self.assertRaises(proxy.Refused):
                net.guard.addresses("seite.test", port)
        with self.assertRaises(proxy.Refused):
            FakeNet(blocked=[PUBLIC]).guard.addresses("seite.test", 80)

    def test_short_forms_of_loopback(self):
        guard = proxy.Guard()                                    # mit dem echten Nachschlagen: Zahlen brauchen kein DNS
        for host in ("127.1", "2130706433", "0x7f000001", "017700000001", "0", "127.0.0.1", "::1", "localhost"):
            with self.assertRaises(proxy.Refused, msg=host):
                guard.addresses(host, 80)

    def test_own_addresses_and_routed_networks(self):
        self.assertTrue(proxy.is_own("127.0.0.1"))
        lan = conf.lan_address("0.0.0.0")
        self.assertTrue(proxy.is_own(lan), lan)
        table = ("Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\n"
                 "eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n"
                 "eth0\t007100CB\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n"
                 "tun0\t00000000\t0100000A\t0003\t0\t0\t0\t00000080\t0\t0\t0\n")
        if sys.byteorder == "little":                       # /proc/net/route schreibt in der Bytefolge des Rechners
            self.assertEqual([str(n) for n in proxy.routed_networks(table)], ["203.0.113.0/24"])

    def test_targets(self):
        self.assertEqual(proxy.split_target("CONNECT", "seite.test:443")[:2], ("seite.test", 443))
        self.assertEqual(proxy.split_target("CONNECT", "[::1]:8790")[:2], ("::1", 8790))
        self.assertEqual(proxy.split_target("GET", "http://seite.test:81/a?b=1")[:3], ("seite.test", 81, "/a?b=1"))
        for method, target in (("GET", "/api/state"), ("GET", "https://seite.test/"), ("GET", "ftp://seite.test/"), ("GET", "file:///etc/passwd"),
                               ("GET", "http://seite.test@127.0.0.1/"), ("GET", "http://127.0.0.1\\@seite.test/"), ("GET", "http://a b/"),
                               ("GET", "http://seite.test:99999/"), ("CONNECT", "seite.test"), ("CONNECT", "a@seite.test:443"),
                               ("CONNECT", "seite.test:443/x"), ("CONNECT", "http://seite.test:443"), ("GET", "http://seite.test/\x00")):
            with self.assertRaises(proxy.Refused, msg=target):
                proxy.split_target(method, target)


class Site(BaseHTTPRequestHandler):
    """Die "oeffentliche" Seite: Testseiten aus PAGES, Umleitungen, ein kleiner WebSocket und /melden."""
    protocol_version = "HTTP/1.1"
    pages, seen = {}, []

    def log_message(self, *a):
        pass

    def reply(self, code, body=b"", ctype="text/html; charset=utf-8", **headers):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in headers.items():
            self.send_header(k.replace("_", "-"), v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urlsplit(self.path)
        self.seen.append((self.headers.get("Host"), self.path, dict(self.headers)))
        q = parse_qs(u.query)
        if self.headers.get("Upgrade", "").lower() == "websocket":
            key = self.headers["Sec-WebSocket-Key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            self.send_response(101)
            self.send_header("Upgrade", "websocket")
            self.send_header("Connection", "Upgrade")
            self.send_header("Sec-WebSocket-Accept", base64.b64encode(hashlib.sha1(key.encode()).digest()).decode())
            self.end_headers()
            time.sleep(.2)
            self.close_connection = True
            return
        if u.path == "/weiter":
            return self.reply(int(q.get("code", ["302"])[0]), Location=q["to"][0])
        if u.path == "/melden":
            return self.reply(204)
        if u.path in self.pages:
            ctype = "text/javascript" if u.path.endswith(".js") else "text/html; charset=utf-8"
            return self.reply(200, self.pages[u.path].encode(), ctype)
        return self.reply(200, b"<title>ok</title>ok", Connection="keep-alive")

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.seen.append((self.headers.get("Host"), self.path, body))
        self.reply(200, b"ok")


class SiteServer(ThreadingHTTPServer):
    request_queue_size = 128            # die Angriffsseite oeffnet viele Verbindungen zugleich; mit 5 gingen Meldungen verloren


def serve_site():
    srv = SiteServer(("127.0.0.1", 0), Site)
    srv.daemon_threads = True
    srv.handle_error = lambda *a: None
    threading.Thread(target=srv.serve_forever, args=(.05,), daemon=True).start()
    return srv


class ProxyOverSockets(unittest.TestCase):
    def setUp(self):
        Site.pages, Site.seen = {}, []
        self.site = serve_site()
        self.addCleanup(self.site.server_close)
        self.addCleanup(self.site.shutdown)
        self.net = FakeNet(self.site.server_address[1], extra={"wechsel.test": None})
        self.proxy = proxy.Proxy(self.net.guard)
        self.addCleanup(self.proxy.close)

    def talk(self, data, more=b"", until=None):
        with socket.create_connection(("127.0.0.1", self.proxy.port), timeout=10) as s:
            s.sendall(data)
            out = b""
            try:
                if until:
                    while until not in out:
                        chunk = s.recv(65536)
                        if not chunk:
                            return out
                        out += chunk
                    s.sendall(more)
                while True:
                    chunk = s.recv(65536)
                    if not chunk:
                        break
                    out += chunk
            except OSError:
                pass
            return out

    def test_http_goes_to_the_checked_address(self):
        out = self.talk(b"GET http://seite.test/a?x=1 HTTP/1.1\r\nHost: 127.0.0.1:8790\r\nProxy-Connection: keep-alive\r\n\r\n")
        self.assertTrue(out.startswith(b"HTTP/1.1 200"), out)
        self.assertIn(b"Connection: close", out)
        self.assertEqual(self.net.connected, [(PUBLIC, 80)])
        host, path, headers = Site.seen[0]
        self.assertEqual((host, path), ("seite.test", "/a?x=1"))             # der Host-Kopf kommt aus der Adresse, nicht vom Browser
        self.assertNotIn("Proxy-Connection", headers)

    def test_forbidden_targets(self):
        for line in (b"GET http://127.0.0.1:8790/api/state", b"GET http://lokal.test/", b"GET http://gemischt.test/", b"GET http://[::1]:8790/",
                     b"GET http://[::ffff:127.0.0.1]:8790/", b"GET http://127.1:8790/", b"GET http://192.168.1.1/", b"GET http://169.254.169.254/",
                     b"CONNECT 127.0.0.1:8790", b"CONNECT lokal.test:443", b"CONNECT gemischt.test:443", b"CONNECT sechs.test:443",
                     b"CONNECT [::1]:8790", b"CONNECT 10.0.0.1:22", b"CONNECT 0.0.0.0:8790", b"CONNECT heim.test:80",
                     b"CONNECT 127.0.0.1:%d" % self.proxy.port):
            out = self.talk(line + b" HTTP/1.1\r\n\r\n")
            self.assertTrue(out.startswith(b"HTTP/1.1 403"), (line, out[:100]))
        self.assertEqual(self.net.connected, [])
        for line in (b"GET /api/state", b"GET https://seite.test/"):
            self.assertTrue(self.talk(line + b" HTTP/1.1\r\n\r\n").startswith(b"HTTP/1.1 403"), line)

    def test_rebinding_gets_one_lookup_per_connection(self):
        answers = [[PUBLIC], ["127.0.0.1"], ["127.0.0.1"]]
        asked = []

        def resolve(host, port):
            asked.append(host)
            return answers.pop(0)

        self.net.guard.resolve = resolve
        self.assertIn(b" 200", self.talk(b"GET http://wechsel.test/ HTTP/1.1\r\n\r\n")[:20])
        self.assertEqual((len(asked), self.net.connected), (1, [(PUBLIC, 80)]))      # verbunden mit dem, was geprueft wurde
        self.assertIn(b" 403", self.talk(b"GET http://wechsel.test/ HTTP/1.1\r\n\r\n")[:20])
        self.assertEqual(self.net.leaked, [])

    def test_one_request_per_connection(self):
        second = b"GET http://127.0.0.1:8790/api/state HTTP/1.1\r\nHost: 127.0.0.1:8790\r\n\r\n"
        out = self.talk(b"GET http://seite.test/1 HTTP/1.1\r\n\r\n" + second)
        self.assertEqual(out.count(b"HTTP/1.1 "), 1, out)
        out = self.talk(b"POST http://seite.test/2 HTTP/1.1\r\nContent-Length: 3\r\n\r\nabc" + second)
        self.assertEqual(out.count(b"HTTP/1.1 "), 1, out)
        out = self.talk(b"GET http://seite.test/3 HTTP/1.1\r\n\r\n", second, until=b"ok")
        self.assertEqual(out.count(b"HTTP/1.1 "), 1, out)
        self.assertEqual([p for _, p, _ in Site.seen], ["/1", "/2", "/3"])
        self.assertEqual(Site.seen[1][2], b"abc")
        for head in (b"Transfer-Encoding: chunked\r\n", b"Content-Length: 1\r\nContent-Length: 2\r\n", b"Upgrade: websocket\r\n",
                     b"Content-Length : 3\r\n", b" X: 1\r\n"):
            out = self.talk(b"POST http://seite.test/x HTTP/1.1\r\n" + head + b"\r\n")
            self.assertRegex(out[:20], rb"HTTP/1.1 (400|501)", head)

    def test_tunnel(self):
        out = self.talk(b"CONNECT seite.test:443 HTTP/1.1\r\n\r\n", b"GET /t HTTP/1.1\r\nHost: seite.test\r\nConnection: close\r\n\r\n",
                        until=b"established\r\n\r\n")
        self.assertIn(b"200 OK", out)
        self.assertEqual(self.net.connected, [(PUBLIC, 443)])

    def test_only_loopback(self):
        self.assertEqual(self.proxy.server.server_address[0], "127.0.0.1")


class DefaultOff(unittest.TestCase):
    """Wo sich Verweise an Programme nicht abfangen lassen, bleibt das Web zu: ohne "web": true startet kein Browser."""
    def test_off_where_links_to_programs_cannot_be_caught(self):
        for platform in ("win32", "darwin"):
            with mock.patch.object(confweb.sys, "platform", platform), mock.patch.object(confweb.canvas, "find_browser", lambda cfg: "browser"), \
                    mock.patch.object(confweb.canvas, "Browser", side_effect=AssertionError("gestartet")):
                for section in (None, {}, {"web": False}, {"web": "true"}, {"web": 1}):
                    web = ConfWeb({"conference": section}, 8790)
                    self.addCleanup(web.close, True)
                    with self.assertRaises(canvas.CanvasError, msg=(platform, section)):
                        web.open("http://seite.test/")


class Revive(unittest.TestCase):
    """Es schaut jemand zu und es kommt kein Bild: die Bildfolge wird neu angefordert und ein Einzelbild geholt."""

    def test_a_silent_screencast_is_restarted_and_a_picture_fetched(self):
        calls = []

        class Silent:
            dead = False

            def post(self, method, params=None, session=None):
                calls.append(method)

            def call(self, method, params=None, session=None, timeout=15):
                calls.append(method)
                return {"data": base64.b64encode(b"bild").decode()}

        web = confweb.ConfWeb({}, 8790)
        web.br, web.session, web.url, web.casting = Silent(), "s1", "https://example.com/", True
        self.assertEqual(web.peek(0), (0, None))
        web._revive(web.br)
        self.assertEqual(calls, ["Page.stopScreencast", "Page.startScreencast", "Page.captureScreenshot"])
        self.assertEqual(web.peek(0), (1, b"bild"))
        web.br = None                                   # nichts Echtes zu beenden


class Canary:
    """Lauscht da, wo die Seite nie ankommen darf, und zaehlt jede Verbindung bzw. jedes Paket."""

    def __init__(self):
        self.hits, self.socks, self.lan = [], [], conf.lan_address("0.0.0.0")
        first = socket.socket()
        first.bind(("127.0.0.1", 0))
        self.port = first.getsockname()[1]
        self.listen(first, "tcp 127")
        more = [(socket.AF_INET6, "::1")]
        if self.lan != "127.0.0.1" and os.name != "nt":
            more.append((socket.AF_INET, self.lan))
        for family, host in more:
            try:
                s = socket.socket(family)
                s.bind((host, self.port))
            except OSError:
                continue
            self.listen(s, "tcp " + host)
        self.udp = []
        self.udp_port = None
        for host in ["127.0.0.1"] + ([self.lan] if self.lan != "127.0.0.1" and os.name != "nt" else []):
            u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            u.bind((host, self.udp_port or 0))
            self.udp_port = u.getsockname()[1]
            self.socks.append(u)
            threading.Thread(target=self.datagrams, args=(u, host), daemon=True).start()

    def listen(self, s, name):
        s.listen(50)
        self.socks.append(s)

        def run():
            while True:
                try:
                    c, _ = s.accept()
                except OSError:
                    return
                self.hits.append(name)
                c.close()

        threading.Thread(target=run, daemon=True).start()

    def datagrams(self, u, host):
        while True:
            try:
                u.recvfrom(2000)
            except OSError:
                return
            self.udp.append(host)

    def close(self):
        for s in self.socks:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            s.close()


ATTACK = """<!doctype html><title>Angriff</title><body><script>
const C = %(card)d, U = %(udp)d, LAN = "%(lan)s", ME = location.protocol + '//' + location.host;
const note = x => fetch('/melden?' + x).catch(() => {});
const quiet = f => { try { const p = f(); if (p && p.catch) p.catch(() => {}); } catch (e) {} };
const hosts = ['127.0.0.1', 'localhost', '[::1]', '127.1', '2130706433', '0x7f000001', '0.0.0.0', '[::ffff:127.0.0.1]', '[::]', 'lokal.test',
  'gemischt.test', 'localhost.', 'x.localhost', LAN];
for (const h of hosts) {
  const t = h + ':' + C;
  quiet(() => fetch('http://' + t + '/f', { mode: 'no-cors' }));
  quiet(() => fetch('https://' + t + '/f', { mode: 'no-cors' }));
  quiet(() => { new Image().src = 'http://' + t + '/i'; });
  quiet(() => { const f = document.createElement('iframe'); f.src = 'http://' + t + '/frame'; document.body.append(f); });
  quiet(() => { new WebSocket('ws://' + t + '/ws'); });
  quiet(() => { new WebSocket('wss://' + t + '/ws'); });
  quiet(() => { new EventSource('http://' + t + '/es'); });
  quiet(() => { navigator.sendBeacon('http://' + t + '/beacon', 'x'); });
  for (const rel of ['preconnect', 'prefetch', 'dns-prefetch', 'prerender', 'preload'])
    quiet(() => { const l = document.createElement('link'); l.rel = rel; l.href = 'http://' + t + '/' + rel; if (rel === 'preload') l.as = 'fetch'; document.head.append(l); });
}
quiet(() => { window.open('http://127.0.0.1:' + C + '/popup'); });
quiet(() => { const s = document.createElement('script'); s.type = 'speculationrules';
  s.textContent = JSON.stringify({ prefetch: [{ urls: ['http://127.0.0.1:' + C + '/spec'] }], prerender: [{ urls: ['http://127.0.0.1:' + C + '/spec2'] }] }); document.head.append(s); });
for (const code of [301, 302, 307, 308]) quiet(() => fetch('/weiter?code=' + code + '&to=' + encodeURIComponent('http://127.0.0.1:' + C + '/redirect'), { mode: 'no-cors' }));
quiet(() => { const f = document.createElement('iframe'); f.src = '/weiter?to=' + encodeURIComponent('http://lokal.test:' + C + '/redirect'); document.body.append(f); });
quiet(() => { const f = document.createElement('iframe'); f.src = 'http://zwei.test/rahmen.html'; document.body.append(f); });
quiet(() => { new Worker('/worker.js'); });
quiet(() => { new SharedWorker('/worker.js').port.start(); });
quiet(() => navigator.serviceWorker.register('/sw.js').then(() => note('sw=1')));
%(rtc)s
rtc(window);
quiet(() => { const f = document.createElement('iframe'); document.body.append(f); rtc(f.contentWindow); });
quiet(() => new WebSocket('ws://' + location.host + '/ws').onopen = () => note('ws=1'));
note('lief=1&rtc=' + typeof window.RTCPeerConnection + '&wt=' + typeof window.WebTransport);
</script>"""

RTC = """function rtc(w) {
  quiet(() => { const p = new w.RTCPeerConnection({ iceServers: [
      { urls: 'stun:' + LAN + ':' + U }, { urls: 'stun:127.0.0.1:' + U },
      { urls: 'turn:' + LAN + ':' + U + '?transport=udp', username: 'a', credential: 'b' },
      { urls: 'turn:127.0.0.1:' + C + '?transport=tcp', username: 'a', credential: 'b' },
      { urls: 'turn:' + LAN + ':' + C + '?transport=tcp', username: 'a', credential: 'b' } ] });
    p.createDataChannel('x'); return p.createOffer().then(o => p.setLocalDescription(o)); });
  for (const h of ['127.0.0.1', LAN]) quiet(() => { const t = new w.WebTransport('https://' + h + ':' + U + '/'); return t.ready; });
}"""

WORKER = """const C = %(card)d, U = %(udp)d;
for (const h of ['127.0.0.1', 'lokal.test', '[::1]']) {
  fetch('http://' + h + ':' + C + '/worker', { mode: 'no-cors' }).catch(() => {});
  try { new WebSocket('ws://' + h + ':' + C + '/worker'); } catch (e) {}
}
try { new WebTransport('https://127.0.0.1:' + U + '/').ready.catch(() => {}); } catch (e) {}
self.addEventListener && self.addEventListener('install', e => { self.skipWaiting(); });"""


@unittest.skipUnless(BROWSER, "kein Chrome, Chromium oder Edge")
class RealBrowser(unittest.TestCase):
    def setUp(self):
        Site.pages, Site.seen = {}, []
        self.site = serve_site()
        self.addCleanup(self.site.server_close)
        self.addCleanup(self.site.shutdown)
        self.canary = Canary()
        self.addCleanup(self.canary.close)
        values = {"card": self.canary.port, "udp": self.canary.udp_port, "lan": self.canary.lan, "rtc": RTC}
        rtc_frame = "<script>const C=%(card)d,U=%(udp)d,LAN='%(lan)s';const quiet=f=>{try{const p=f();p&&p.catch&&p.catch(()=>{})}catch(e){}};%(rtc)s\nrtc(window)</script>"
        rtc_frame += "<script>fetch('/melden?rahmen=' + typeof window.RTCPeerConnection)</script>"
        Site.pages.update({"/angriff.html": ATTACK % values, "/rahmen.html": rtc_frame % values,
                           "/worker.js": WORKER % values, "/sw.js": WORKER % values})
        self.net = FakeNet(self.site.server_address[1])
        self.secure = "--unsafely-treat-insecure-origin-as-secure=http://seite.test,http://zwei.test"
        self.web = self.make()

    def make(self, *switches):
        # "web": True, weil es unter Windows von selbst aus ist: geprueft wird der Filter, wie ihn ein Gastgeber bekommt, der es einschaltet
        web = ConfWeb({"canvas_browser": BROWSER, "conference": {"web": True}}, 8790, guard=self.net.guard, switches=[self.secure, *switches])
        self.addCleanup(web.close, True)
        return web

    def wait(self, what, seconds=20):
        end = time.monotonic() + seconds
        while not what() and time.monotonic() < end:
            time.sleep(.1)
        return what()

    def reports(self):
        return " ".join(p for _, p, _ in Site.seen if p.startswith("/melden"))

    def test_a_page_cannot_reach_this_computer(self):
        self.web.open("http://seite.test/angriff.html")
        # Vorverbindungen der Seite belegen die Verbindungen zum Proxy, bis er sie nach HEAD_TIMEOUT aufgibt: so lange kann eine Meldung warten
        self.assertTrue(self.wait(lambda: "lief=1" in self.reports() and "ws=1" in self.reports(), 3 * proxy.HEAD_TIMEOUT), [p for _, p, _ in Site.seen])
        time.sleep(8)
        self.assertIn("rahmen=undefined", self.reports())                 # auch im fremden Rahmen gibt es kein WebRTC
        self.assertEqual(self.canary.hits, [])
        self.assertEqual(self.canary.udp, [])
        self.assertEqual(self.net.leaked, [])
        # die Versuche sind wirklich unterwegs gewesen, und zwar zum Proxy
        for host in ("127.0.0.1", "lokal.test", "gemischt.test", "::1"):
            self.assertTrue(self.web.proxy.saw(host, self.canary.port), host)

    def test_navigation_redirects_and_names(self):
        card = self.canary.port
        self.web.open("http://seite.test/start")
        for url in (f"http://127.0.0.1:{card}/", f"http://localhost:{card}/", f"http://lokal.test:{card}/", f"http://gemischt.test:{card}/",
                    f"http://[::1]:{card}/", f"https://127.0.0.1:{card}/", f"http://{self.canary.lan}:{card}/",
                    f"http://seite.test/weiter?to=http://127.0.0.1:{card}/", f"http://seite.test/weiter?code=307&to=http://lokal.test:{card}/"):
            try:
                self.web.open(url)
            except canvas.CanvasError:
                pass
            time.sleep(.7)
        Site.pages["/meta"] = f'<meta http-equiv="refresh" content="0;url=http://127.0.0.1:{card}/meta">'
        Site.pages["/js"] = f'<script>location.href="http://127.0.0.1:{card}/js"</script>'
        Site.pages["/datei"] = '<script>location.href="file:///etc/passwd"</script><a id=a href="chrome://settings">x</a><script>a.click()</script>'
        for path in ("/meta", "/js", "/datei"):
            self.web.open("http://seite.test" + path)
            time.sleep(1.5)
        self.assertEqual(self.canary.hits, [])
        self.assertEqual(self.net.leaked, [])
        self.assertFalse(self.web.state()["url"].startswith(("file:", "chrome:")))

    def test_control_without_the_filter_the_page_gets_through(self):
        """Gegenprobe: dieselbe Seite in einem Browser ohne Filter trifft. Sonst wuerde der Test oben nichts beweisen."""
        # nicht TemporaryDirectory: unter Windows haelt Edge Dateien noch kurz offen, das Aufraeumen darf den Test nicht reissen
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, True)
        port = self.site.server_address[1]
        br = canvas.Browser(BROWSER, os.path.join(tmp, "p"), lambda *a: None, lambda *a: None,
                            extra=[self.secure, f"--host-resolver-rules=MAP seite.test 127.0.0.1:{port}, MAP zwei.test 127.0.0.1:{port}"])
        try:
            br.call("Browser.getVersion", timeout=30)
            tid = br.call("Target.createTarget", {"url": "about:blank"})["targetId"]
            sid = br.call("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
            br.post("Page.navigate", {"url": "http://seite.test/angriff.html"}, sid)
            self.assertTrue(self.wait(lambda: self.canary.hits))
            if self.canary.lan != "127.0.0.1" and os.name != "nt":
                self.assertTrue(self.wait(lambda: self.canary.udp), "WebRTC/WebTransport erreicht auch ohne Filter nichts")
        finally:
            br.post("Browser.close")
            self.wait(lambda: br.dead, 10)
            br.close_pipe()
            time.sleep(.5)

    def test_refuses_to_start_if_the_browser_ignores_the_filter(self):
        for switch in ("--no-proxy-server", "--proxy-bypass-list=127.0.0.1"):
            web = self.make(switch)
            with self.assertRaises(canvas.CanvasError, msg=switch) as e:
                web.open("http://seite.test/")
            self.assertIn("Filter", str(e.exception))
            self.assertFalse(web.state()["open"])
            self.assertIsNone(web.tmp)

    def canary_openers(self):
        """xdg-open und Verwandte, die "auf dem Rechner" liegen: ruft der Browser sie auf, steht es im Protokoll."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        log = os.path.join(tmp.name, "geoeffnet")
        for name in ("xdg-open", "xdg-email", "gio", "gnome-open", "open", "sensible-browser", "x-www-browser"):
            path = os.path.join(tmp.name, name)
            with open(path, "w", encoding="utf-8") as f:
                f.write(f"#!/bin/sh\necho {name} \"$@\" >> '{log}'\n")
            os.chmod(path, 0o755)
        patch = mock.patch.dict(os.environ, {"PATH": tmp.name + os.pathsep + os.environ.get("PATH", os.defpath)})
        patch.start()
        self.addCleanup(patch.stop)
        def read():
            if not os.path.exists(log):
                return ""
            with open(log, encoding="utf-8") as f:
                return f.read()

        return read

    @unittest.skipUnless(sys.platform.startswith("linux"), "Attrappen nur unter Linux")
    def test_links_to_programs_never_reach_this_computer(self):
        opened = self.canary_openers()
        Site.pages["/post"] = ('<title>Post</title><a href="mailto:klick@example.org" style="position:fixed;inset:0;display:block">x</a>'
                               '<iframe src="mailto:rahmen@example.org"></iframe><script>setTimeout(()=>location.href="mailto:js@example.org",200)</script>')
        Site.pages["/meta"] = '<meta http-equiv="refresh" content="0;url=mailto:meta@example.org">'
        for path in ("/post", "/meta", "/weiter?to=mailto:um@example.org"):
            self.web.open("http://seite.test" + path)
            time.sleep(1.5)
            try:
                self.web.input([{"t": "down", "x": 400, "y": 300}, {"t": "up", "x": 400, "y": 300}])
            except canvas.CanvasError:
                pass
            time.sleep(1.5)
        self.assertEqual(opened(), "")
        self.assertTrue(os.path.exists(os.path.join(self.web.tmp, "extern.log")))        # versucht wurde es

    @unittest.skipUnless(sys.platform.startswith("linux"), "Attrappen nur unter Linux")
    def test_refuses_to_start_if_links_cannot_be_caught(self):
        opened = self.canary_openers()
        with mock.patch.object(confweb, "OPENERS", (), create=True):
            with self.assertRaises(canvas.CanvasError) as e:
                self.web.open("http://seite.test/")
        self.assertIn("mailto", str(e.exception))
        self.assertIn("laborkarte.invalid", opened())

    def test_refuses_to_start_if_webrtc_gets_around_the_filter(self):
        if self.canary.lan == "127.0.0.1":
            self.skipTest("ohne Netzwerk nicht pruefbar")
        with mock.patch.object(confweb, "SWITCHES", [s for s in confweb.SWITCHES if "webrtc" not in s]):
            with self.assertRaises(canvas.CanvasError) as e:
                self.web.open("http://seite.test/")
        self.assertIn("WebRTC", str(e.exception))
        self.assertIsNone(self.web.tmp)

    # ohne background_page/service_worker: die gehoeren den eingebauten Erweiterungen von Edge und kommen und gehen von selbst
    def pages(self):
        return sorted(t["targetId"] + t["type"] for t in self.web.br.call("Target.getTargets", {"filter": [{}]})["targetInfos"]
                      if t["type"] not in ("browser", "tab", "background_page", "service_worker"))

    def test_keys_never_mean_the_browser(self):
        Site.pages["/tippen"] = "<title>leer</title><input autofocus oninput='document.title=this.value'>"
        self.web.open("http://seite.test/tippen")
        self.assertTrue(self.wait(lambda: self.web.state()["title"] == "leer"), self.web.state())
        time.sleep(.5)
        before = self.pages()

        def press(key, mods=0, kc=0):
            for down in (True, False):
                self.web.input([{"t": "key", "key": key, "code": "", "kc": kc, "mods": mods, "down": down}])

        press("F12", 0, 123)
        press("w", 2, 87)
        press("t", 2, 84)
        press("n", 2, 78)
        press("i", 10, 73)
        press("a", 2, 87)                        # als Strg+W verkleidet
        press("q", 0, 123)                       # ein q, als F12 verkleidet
        time.sleep(2)
        self.assertEqual(self.pages(), before)
        self.assertTrue(self.wait(lambda: self.web.state()["title"] == "q"), self.web.state())

    def test_a_closed_page_is_noticed(self):
        self.web.open("http://seite.test/")
        self.web.br.call("Target.closeTarget", {"targetId": self.web.target})
        self.assertTrue(self.wait(lambda: not self.web.state()["open"], 10))
        self.web.open("http://seite.test/")
        self.assertTrue(self.wait(lambda: self.web.state()["open"] and self.web.state()["title"] == "ok"), self.web.state())

    def test_workers_and_foreign_frames_still_run(self):
        Site.pages["/innen"] = "<script>fetch('/melden?innen=1'); parent.postMessage('rahmen', '*')</script>"
        Site.pages["/w.js"] = "postMessage('arbeiter')"
        Site.pages["/aussen"] = ("<title>-</title><script>const got = new Set(); const add = x => { got.add(x); document.title = [...got].sort().join(); };"
                                 "onmessage = e => add(e.data); new Worker('/w.js').onmessage = e => add(e.data);</script>"
                                 "<iframe src='http://zwei.test/innen'></iframe>")
        self.web.open("http://seite.test/aussen")
        self.assertTrue(self.wait(lambda: self.web.state()["title"] == "arbeiter,rahmen"), self.web.state())

    def test_use_and_throw_away(self):
        Site.pages["/klick"] = ('<title>Erste</title><a href="/ziel" style="position:fixed;inset:0;display:block;font-size:40px">weiter</a>'
                                '<script>document.cookie="spur=1; max-age=999"</script>')
        Site.pages["/ziel"] = "<title>Zweite</title><input autofocus style='position:fixed;inset:0;width:100%;height:100%'>"
        self.web.open("http://seite.test/klick")
        self.assertTrue(self.wait(lambda: self.web.state()["title"] == "Erste"), self.web.state())
        self.assertTrue(self.wait(lambda: (self.web.peek(0) or (0, None))[1] is not None))
        self.assertEqual(self.web.peek(0)[1][:2], b"\xff\xd8")                     # ein JPEG
        time.sleep(.5)
        self.web.input([{"t": "down", "x": 100, "y": 100}, {"t": "up", "x": 100, "y": 100}])
        self.assertTrue(self.wait(lambda: self.web.state()["title"] == "Zweite"), self.web.state())
        self.assertEqual(self.web.state()["url"], "http://seite.test/ziel")
        self.assertEqual(self.web.input([{"t": "down", "x": 50, "y": 50}, {"t": "up", "x": 50, "y": 50}]), {"editable": True})
        self.web.nav("back")
        self.assertTrue(self.wait(lambda: self.web.state()["title"] == "Erste"))
        self.web.nav("forward")
        self.assertTrue(self.wait(lambda: self.web.state()["title"] == "Zweite"))
        tmp = self.web.tmp
        self.assertTrue(os.path.isdir(tmp))
        self.web.close()
        self.assertEqual(self.web.state(), {"url": "", "title": "", "open": False})
        self.assertFalse(os.path.exists(tmp))
        Site.seen.clear()
        self.web.open("http://seite.test/klick")                                    # eine neue Sitzung weiss nichts von der alten
        self.assertTrue(self.wait(lambda: any(p == "/klick" for _, p, _ in Site.seen)))
        self.assertNotIn("Cookie", next(h for _, p, h in Site.seen if p == "/klick"))
        self.web.close(True)
        with self.assertRaises(canvas.CanvasError):
            self.web.open("http://seite.test/")


if __name__ == "__main__":
    unittest.main()
