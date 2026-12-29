"""Browser: Liegt der 3D-Arbeitsplatz ueber der Stadt, gehoeren die Tasten allein ihm (nicht der Shell, die dahinter noch tippte).

Braucht Linux, playwright und ein Chromium, sonst wird uebersprungen (LK_CHROME nennt notfalls den Browser).
Der Dienst laeuft mit eigenem HOME, ohne ssh und Netzpruefungen, mit einem Ersatz fuer Claude Code."""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


@unittest.skipUnless(sync_playwright and sys.platform.startswith("linux"), "braucht Linux und playwright")
class WorkspaceInputTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        os.makedirs(f"{self.dir}/.local/bin")
        os.makedirs(f"{self.dir}/projects")
        claude = f"{self.dir}/.local/bin/claude"
        with open(claude, "w", encoding="utf-8") as f:
            f.write("#!/bin/sh\nexec cat\n")
        os.chmod(claude, 0o755)
        with open(os.path.join(ROOT, "config", "topology.json"), encoding="utf-8") as f:
            topo = json.load(f)
        for n in topo["nodes"]:                       # nichts messen ausser diesem Rechner
            if n.get("probe", {}).get("type") != "local":
                n.pop("probe", None)
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        for name, data in (("topology.json", topo), ("config.json", {"port": self.port, "bind": "127.0.0.1", "claude_projects": f"{self.dir}/projects"})):
            with open(f"{self.dir}/{name}", "w", encoding="utf-8") as f:
                json.dump(data, f)
        with open(f"{self.dir}/shell-consent", "w", encoding="utf-8") as f:      # Sicherheitsabfrage schon bestaetigt (lk/shell.py)
            f.write("zugestimmt-1\n")
        service = subprocess.Popen([sys.executable, os.path.join(ROOT, "laborkarte.py"), "--config", f"{self.dir}/config.json", "--topology", f"{self.dir}/topology.json"],
                                   env=dict(os.environ, HOME=self.dir, SHELL="/bin/bash", PATH="/usr/bin:/bin"),
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(service.wait, 10)
        self.addCleanup(service.terminate)
        for _ in range(100):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{self.port}/healthz", timeout=1).close()
                break
            except OSError:
                time.sleep(.1)

    def until(self, check, timeout=30):
        end = time.time() + timeout
        while time.time() < end:
            if check():
                return True
            self.page.wait_for_timeout(200)
        return False

    def js(self, script, timeout=30):
        return self.until(lambda: self.page.evaluate(script), timeout)

    def typed_into(self, name):
        """Tippt einen Befehl, der die Breite seines Terminals in eine Datei schreibt, und liefert sie: 80 = Szene, 118 = Arbeitsplatz."""
        path = f"{self.dir}/{name}"
        self.page.keyboard.type(f"echo $COLUMNS > {path}", delay=15)
        self.page.keyboard.press("Enter")

        def content():
            if not os.path.exists(path):
                return ""
            with open(path, encoding="utf-8") as f:
                return f.read().strip()

        self.until(content, 12)
        return content()

    def test_keys_belong_to_the_workspace_while_it_is_open(self):
        with sync_playwright() as pw:
            try:
                browser = pw.chromium.launch(executable_path=os.environ.get("LK_CHROME") or None, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            except Exception as e:                    # kein Browser zu dieser playwright-Fassung
                self.skipTest(f"kein Chromium: {str(e)[:80]}")
            try:
                self.page = page = browser.new_page(viewport={"width": 1600, "height": 950})
                page.goto(f"http://127.0.0.1:{self.port}/?view=3d")
                self.assertTrue(self.js("() => !!(window.lk3d && window.lk3d.city && window.lk3d.holo)", 90))
                self.assertTrue(self.js("() => !!document.querySelector('#wsbtn') && !document.querySelector('#wsbtn').hidden"))
                shell = "() => { window.lk3d.holo.openShell('nb', 'hier'); }"
                self.assertTrue(self.js("() => window.lk3d.holo.hasShell('nb')"))
                page.evaluate(shell)
                self.assertTrue(self.js("() => !!document.querySelector('.c3term.ready')"))
                self.assertEqual(self.typed_into("vorher"), "80")

                page.evaluate("() => document.querySelector('#wsbtn').click()")
                self.assertTrue(self.js("() => !!document.querySelector('#ws.in')"))
                self.assertTrue(self.js("() => !document.querySelector('.c3term.typing')", 8), "die Leinwand der Stadt tippt weiter")
                page.wait_for_timeout(1000)
                pixels = "() => document.querySelector('.c3term canvas').toDataURL()"
                before = page.evaluate(pixels)
                page.evaluate(shell)                  # auch wenn danach etwas die Leinwand wieder zum Tippen bringt
                page.keyboard.press("s")              # Reihe mit den Kommandozeilen
                page.wait_for_timeout(500)
                page.keyboard.press("Enter")
                page.wait_for_timeout(1500)
                self.assertEqual(self.typed_into("im_arbeitsplatz"), "118")
                page.wait_for_timeout(500)
                self.assertEqual(page.evaluate(pixels), before, "in der verdeckten Shell ist etwas angekommen")

                for _ in range(2):                    # zurueck in den Rundkreis, dann aussteigen
                    page.mouse.click(800, 940, button="right")
                    page.wait_for_timeout(500)
                self.assertTrue(self.js("() => !document.querySelector('#ws.in')", 8))
                page.evaluate(shell)                  # danach tippt die Stadt-Shell wieder
                page.wait_for_timeout(500)
                self.assertEqual(self.typed_into("nachher"), "80")
            finally:
                browser.close()


if __name__ == "__main__":
    unittest.main()
