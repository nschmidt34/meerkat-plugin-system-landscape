"""Einrichtung durch Fremde: Pruefaufruf, Port-Hilfe und die kopierbaren Beispiele im README."""
import contextlib
import io
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "deploy"))
import portcheck
from lk import paths
from lk.topology import Topology


def home_env(home):
    """Heimordner und Ordner fuer Programmdaten so setzen, dass die Karte unter Linux wie unter Windows nur dort liest."""
    return {"HOME": home, "USERPROFILE": home, "APPDATA": os.path.join(home, "AppData", "Roaming"),
            "LOCALAPPDATA": os.path.join(home, "AppData", "Local")}


def check(*args, home):
    return subprocess.run([sys.executable, "-B", os.path.join(ROOT, "laborkarte.py"), "--check", *args],
                          capture_output=True, text=True, timeout=30, env={**os.environ, **home_env(home)})


class CheckTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.conf = paths.config_dir(environ=home_env(self.tmp.name), home=self.tmp.name)
        os.makedirs(self.conf)

    def write(self, name, text):
        with open(os.path.join(self.conf, name), "w", encoding="utf-8") as f:
            f.write(text)

    def test_defaults(self):
        r = check(home=self.tmp.name)
        self.assertEqual((r.returncode, r.stdout.splitlines()[-1]), (0, "listen=127.0.0.1 8790 0"), r.stderr)

    def test_own_port(self):
        self.write("config.json", '{"port": 9001}')
        self.assertEqual(check(home=self.tmp.name).stdout.splitlines()[-1], "listen=127.0.0.1 9001 0")

    def test_errors_name_the_file(self):
        for name, text in (("config.json", "{"), ("config.json", '{"port": "x"}'), ("topology.json", "{nein"),
                           ("topology.json", '{"nodes": ["x"], "edges": [], "zones": [], "world": [1, 1]}')):
            self.write(name, text)
            r = check(home=self.tmp.name)
            self.assertEqual(r.returncode, 1, (name, text))
            self.assertIn(name, r.stderr)
            self.assertNotIn("Traceback", r.stderr)
            os.remove(os.path.join(self.conf, name))


class PortTests(unittest.TestCase):
    def test_listener_is_noticed(self):
        s = socket.socket()
        self.addCleanup(s.close)
        s.bind(("127.0.0.1", 0))
        s.listen()
        port = s.getsockname()[1]
        self.assertEqual(portcheck.main([str(port), "0"]), 1)
        self.assertEqual(portcheck.main([str(port), str(os.getpid())]), 0)
        s.close()
        self.assertEqual(portcheck.main([str(port), "0"]), 0)


class ReadmeExamples(unittest.TestCase):
    def test_json_blocks_load(self):
        with open(os.path.join(ROOT, "README.md"), encoding="utf-8") as f:
            blocks = [json.loads(b) for b in re.findall(r"```json\n(.*?)```", f.read(), re.S)]
        full, nodes, comps = blocks[0], blocks[1:3], blocks[3]
        full["nodes"] += nodes
        full["edges"] += [{"a": "nb", "b": n["id"]} for n in nodes]
        next(n for n in full["nodes"] if n["id"] == "vm")["components"] += comps
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "topology.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump(full, f)
            topo = Topology(path)
        self.assertEqual(topo.hosts_in_command("ssh server uptime"), ["vm"])


if __name__ == "__main__":
    unittest.main()
