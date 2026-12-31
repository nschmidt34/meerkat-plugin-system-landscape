"""Laufende Uebertragungen (Sicherungen): am Prozess erkannt, ohne sich selbst zu finden."""
import os
import subprocess
import sys
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk.hosts import build_transfers


@unittest.skipUnless(sys.platform.startswith("linux"), "Shell-Zeilen fuer Linux")
class Erkennen(unittest.TestCase):
    def lauf(self, skript):
        return subprocess.run(["bash", "-c", skript], capture_output=True, text=True, timeout=20).stdout

    def test_found_only_while_it_runs(self):
        skript = build_transfers([{"id": "t1", "match": "lkprobe-sicherung (create|prune)"}])
        self.assertEqual(self.lauf(skript), "")                      # auch nicht sich selbst
        p = subprocess.Popen(["bash", "-c", "exec -a 'lkprobe-sicherung create' sleep 20"])
        try:
            time.sleep(.4)
            self.assertEqual(self.lauf(skript), "XFER t1\n")
        finally:
            p.kill()
            p.wait()

    def test_unsafe_entries_are_left_out(self):
        self.assertEqual(build_transfers([{"id": "a b", "match": "x"}, {"id": "ok", "match": ""}, {"id": "ok", "match": "(x)"}]), "")
        self.assertIn("'[x]; rm -rf /'", build_transfers([{"id": "ok", "match": "x; rm -rf /"}]))


if __name__ == "__main__":
    unittest.main()
