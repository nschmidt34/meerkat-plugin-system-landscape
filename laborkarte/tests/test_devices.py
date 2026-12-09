import os
import sys
import tempfile
import unittest
from unittest import mock

from lk.probes import ProbeRunner, node_devices, parse_devices

TEXT = "DEV a|group-a|standard|1000\nDEV b2|group-b||10\nDEV b1|group-b||10\nmuell\nDEV kaputt|x\n"


class Devices(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(sorted(parse_devices(TEXT)), ["a", "b1", "b2"])

    def test_states_on_local_host(self):
        node = {"vdevices": [{"id": "a", "name": "A"}], "probe": {"type": "ssh"}}
        d = parse_devices(TEXT)
        self.assertEqual(node_devices(node, d, "on", 1100)[0]["state"], "up")
        self.assertEqual(node_devices(node, d, "on", 5000)[0]["state"], "silent")
        self.assertEqual(node_devices(node, d, "off", 1100)[0]["state"], "off")
        self.assertEqual(node_devices(node, None, "on", 1100)[0]["state"], "unknown")

    def test_second_site(self):
        rows = node_devices({"vdev_group": "group-b", "probe": {"type": "devices"}}, parse_devices(TEXT), None, 5000)
        self.assertEqual([(r["name"], r["state"]) for r in rows], [("Testgerät 1", "off"), ("Testgerät 2", "off")])


class OwnCommands(unittest.TestCase):
    def test_disk_source(self):
        state = mock.Mock()
        argv = [sys.executable, "-c", "print('Filesystem 1048576-blocks Used'); print('box 1000 950 50 95% /')"]
        runner = ProbeRunner(mock.Mock(), state, {"sources": {"backup": argv}})
        runner.node_disk("b", {"label": "Speicher"}, {"type": "disk", "source": "backup"})
        state.merge_metrics.assert_called_with("b", {"disk_used": 950, "disk_total": 1000})
        self.assertEqual(state.set_alert.call_args[0][0], "full:b")
        runner.node_disk("b", {"label": "Speicher"}, {"type": "disk", "source": "fehlt"})
        state.set_state.assert_called_with("b", "unknown", "keine Quelle eingerichtet")

    def test_printer_status_file(self):
        state = mock.Mock()
        state.nodes = {"p": {"metrics": {}}}
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "drucker.txt")
            with open(path, "w", encoding="utf-8") as f:
                f.write("an|RUNNING|48|1|2|30|220|220|60|60|teil.3mf|0")
            ProbeRunner(mock.Mock(), state, {"printer_status_file": path}).node_printer("p", {})
        state.set_state.assert_called_with("p", "on", "druckt 48 %")
        ProbeRunner(mock.Mock(), state, {}).node_printer("p", {})
        state.set_state.assert_called_with("p", "unknown", "keine Druckerdaten")


if __name__ == "__main__":
    unittest.main()
