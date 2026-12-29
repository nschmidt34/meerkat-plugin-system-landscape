"""Zugriffsschutz und die Antworten, auf die sich andere (das System-Landscape-Plugin) verlassen."""
import json
import os
import sys
import threading
import unittest
from http.client import HTTPConnection

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk import demo
from lk.server import Server, make_handler


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = demo.build()
        cls.srv = Server(("127.0.0.1", 0), make_handler(cls.app))
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def get(self, path, host=None, headers=None):
        c = HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("GET", path, headers={"Host": host or f"127.0.0.1:{self.port}", **(headers or {})})
        r = c.getresponse()
        return r, r.read()

    def test_foreign_host_name_is_refused(self):
        for host in ("evil.example", "evil.example:8790", "127.0.0.1.evil.example"):
            for path in ("/api/state", "/api/stream", "/"):
                r, body = self.get(path, host)
                self.assertEqual(r.status, 403, (host, path))
                self.assertNotIn(b"jobs", body)

    def test_loopback_names_and_headers(self):
        for host in (f"127.0.0.1:{self.port}", "localhost", f"[::1]:{self.port}"):
            r, _ = self.get("/healthz", host)
            self.assertEqual(r.status, 200, host)
        self.assertEqual(r.getheader("X-Frame-Options"), "DENY")
        self.assertIsNone(r.getheader("Access-Control-Allow-Origin"))

    def test_allowed_hosts_and_key(self):
        self.app.cfg["allowed_hosts"] = ["lab.internal"]
        self.assertEqual(self.get("/healthz", "lab.internal")[0].status, 200)
        self.app.cfg["allowed_hosts"] = []
        self.app.key = "k-test"
        self.addCleanup(setattr, self.app, "key", None)
        self.assertEqual(self.get("/healthz", "lab.internal", {"Cookie": "lk_key=k-test"})[0].status, 200)
        self.assertEqual(self.get("/healthz?key=wrong%C3%A4", "lab.internal")[0].status, 403)

    def test_3d_files_are_served(self):
        for path, kind in (("/view3d.js", "javascript"), ("/city3d.js", "javascript"), ("/city3d.css", "css"), ("/vendor/three.module.min.js", "javascript")):
            resp, body = self.get(path)
            self.assertEqual(resp.status, 200, path)
            self.assertIn(kind, resp.getheader("Content-Type"), path)
            self.assertGreater(len(body), 100, path)
        self.assertIn(b"view3d.js", self.get("/")[1])

    def post(self, path, body, headers):
        c = HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("POST", path, body, headers)
        r = c.getresponse()
        return r.status, r.read()

    def test_meerkat_tab_is_announced_to_other_pages(self):
        own = {"X-LK-Page": "1", "Origin": f"http://127.0.0.1:{self.port}", "Content-Type": "application/json"}
        self.addCleanup(self.app.viewer, False)
        q = self.app.bus.subscribe()
        self.addCleanup(self.app.bus.unsubscribe, q)
        before = len(self.app.bus.recent)
        self.assertFalse(self.app.tick()["meerkat"])
        self.assertEqual(self.post("/api/viewer", '{"visible":true}', {"Content-Type": "application/json"})[0], 403)
        self.assertFalse(self.app.tick()["meerkat"])
        self.assertEqual(self.post("/api/viewer", '{"visible":true}', own)[0], 200)
        self.assertTrue(self.app.tick()["meerkat"])
        self.assertEqual(q.get(timeout=1), {"type": "viewer", "meerkat": True})
        self.assertEqual(len(self.app.bus.recent), before)          # nicht im Auftragsfluss
        self.app.meerkat_at -= 60                                    # Browser weg, ohne sich abzumelden
        self.assertFalse(self.app.tick()["meerkat"])
        self.assertEqual(self.post("/api/viewer", 'x', own)[0], 400)

    def test_no_files_outside_web(self):
        for path in ("/../lk/main.py", "/%2e%2e/lk/main.py", "/..%2fREADME.md"):
            self.assertEqual(self.get(path)[0].status, 404, path)

    def test_api_shape(self):
        s = json.loads(self.get("/api/summary")[1])
        self.assertTrue({"t", "version", "hosts_online", "hosts_total", "jobs", "alerts", "nodes", "active"} <= set(s))
        self.assertTrue({"id", "label", "kind", "zone", "pos", "color", "state", "msg", "cpu", "ram_used", "ram_total", "gpu"} <= set(s["nodes"][0]))
        self.assertTrue({"id", "name", "label", "kind", "state", "targets", "current", "age", "comps", "mark", "parent", "parent_name"} <= set(s["active"][0]))
        t = json.loads(self.get("/api/topology")[1])
        self.assertTrue({"title", "world", "sworld", "zones", "nodes", "edges", "home"} <= set(t))
        st = json.loads(self.get("/api/state")[1])
        self.assertTrue({"type", "t", "nodes", "jobs", "alerts"} <= set(st))
        self.assertIn("vdev", st["nodes"]["gpu"]["detail"])
        self.assertIsInstance(json.loads(self.get("/api/ticker")[1]), list)


if __name__ == "__main__":
    unittest.main()
