import unittest
from unittest import mock

from lk import comp, demo


class CompTest(unittest.TestCase):
    def test_only_safe_names_reach_a_script(self):
        for t in ("docker", "systemd", "process"):
            self.assertIsNone(comp.script({"type": t, "name": "x; rm -rf /"}))
            self.assertIsNone(comp.script({"type": t, "name": "-x"}))
        self.assertIn("docker inspect", comp.script({"type": "docker", "name": "apt-cache"}))
        self.assertIsNone(comp.script({"type": "none"}))

    def test_the_demo_asks_no_machine(self):
        app = demo.build()
        with mock.patch.object(comp.HostMonitor, "_run", side_effect=AssertionError("die Demo fragt nichts")):
            for n in app.topo.nodes.values():
                for c in n.get("components", []):
                    self.assertIsNotNone(app.components.detail(c["id"]), c["id"])

    def test_rows(self):
        got = dict(comp.rows("docker", "I|img:1|running|2026-12-24T10:00:00.1Z|0|always\nS|0.5%|12MiB / 1GiB\n"))
        self.assertEqual(got["Abbild"], "img:1")
        self.assertEqual(got["Gestartet"], "2026-12-24 10:00 UTC")
        self.assertEqual(dict(comp.rows("process", "1.0 1024 3600 a\n2.0 1024 60 a\n"))["Prozesse"], "2")
        self.assertEqual(dict(comp.rows("systemd", "MemoryCurrent=[not set]\nActiveState=active\nSubState=running\n")), {"Zustand": "active (running)"})
