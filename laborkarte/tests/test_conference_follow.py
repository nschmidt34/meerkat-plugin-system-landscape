"""Gaeste fliegen die Verfolgung des Gastgebers mit: die echte web/conf.js in einem echten Browser, alles drum herum als Attrappe.

Braucht Chrome, Chromium oder Edge (sonst uebersprungen; LK_TEST_BROWSER nennt einen anderen)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from lk import canvas, conf

BROWSER = os.environ.get("LK_TEST_BROWSER") or canvas.find_browser({})

STUBS = {
    "wstrace.js": "let on = false; export const running = () => on;\n"
                  "export function showTrail(h, input) { on = true; window.flown.push(input.text); }\n"
                  "export function hideTrail() { on = false; }\n",
    "confboard.js": "export const createBoard = () => ({ pointer: () => null });\n",
    "confhud.js": "export const createHud = () => ({ isOpen: () => false, close() {}, render() {} });\n",
}

PAGE = """<!doctype html><meta charset="utf-8"><meta name="lk-guest"><body class="v3d"><script type="module">
window.flown = [];
const trace = { n: 7, kind: 'shell', text: 'uptime', session: null, t: 0, slot: 6, local: 'a', follow: true };
const there = { open: false, slot: 6, typing: false, windows: {}, trace }, gone = { ...there, trace: null };
// nacheinander: Verfolgung da, noch einmal dieselbe, weg, wieder da, noch einmal
const script = [there, there, gone, there, there];
let polls = 0;
window.fetch = async url => {
  if (!String(url).endsWith('/poll')) return new Response('{"windows": []}');
  const i = polls++;
  if (i < script.length) return new Response(JSON.stringify({ rev: i + 1, events: [], host_ws: script[i], people: [], lobby: [] }));
  await new Promise(r => setTimeout(r, 300));          // die letzte Antwort ist ausgewertet, das Mitfliegen ist fertig
  navigator.sendBeacon('/result', JSON.stringify(window.flown));
  return new Promise(() => {});
};
const conf = await import('./conf.js');
let open = false;
const ws = { isOpen: () => open, enter: () => { open = true; }, leave: () => { open = false; }, state: () => null, guestSync() {},
  guestDesk: () => ({}), fetchScreen: async () => {} };
conf.attach({ ws, trace: {}, cam() {}, pose: () => [0, 0, 0, 0, 0], label: id => id, holoTyping: () => false });
</script>"""


class Site(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        name = self.path.split("?")[0].lstrip("/")
        if not name:
            body, kind = PAGE.encode(), "text/html; charset=utf-8"
        elif name in STUBS:
            body, kind = STUBS[name].encode(), "text/javascript"
        elif name in ("conf.js", "conftour.js", "conftermin.js"):
            with open(os.path.join(ROOT, "web", name), "rb") as f:
                body, kind = f.read(), "text/javascript"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.server.result = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.send_response(204)
        self.end_headers()
        self.server.done.set()


class Note(unittest.TestCase):
    def test_the_log_names_the_state_and_never_the_text(self):
        self.assertEqual(conf.workspace_note(None), "nicht im Arbeitsplatz, keine Verfolgung")
        note = conf.workspace_note({"open": True, "trace": {"n": 7, "kind": "shell", "text": "geheim"}})
        self.assertEqual(note, "im Arbeitsplatz, Verfolgung 7 (shell)")


@unittest.skipUnless(BROWSER, "kein Chrome, Chromium oder Edge")
class GuestFollows(unittest.TestCase):
    def test_a_trace_that_comes_back_is_flown_again(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Site)
        server.daemon_threads, server.done, server.result = True, threading.Event(), None
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        profile = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, profile, True)
        args = [BROWSER, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
                "--disable-background-networking", "--user-data-dir=" + profile, f"http://127.0.0.1:{server.server_address[1]}/"]
        browser = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        self.addCleanup(self.end, browser)
        self.assertTrue(server.done.wait(60), "die Seite hat sich nicht gemeldet")
        self.assertEqual(server.result, ["uptime", "uptime"])          # einmal je Auftauchen, nicht je Antwort

    @staticmethod
    def end(browser):
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(browser.pid)], capture_output=True)
        else:
            import signal
            try:
                os.killpg(browser.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        browser.wait(30)
