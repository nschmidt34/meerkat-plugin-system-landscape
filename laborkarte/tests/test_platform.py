"""Linux und Windows aus einer Codebasis: Orte, Ping, Messung unter Windows. Die Teile, die nur Zeichenketten umformen, laufen
auf jedem System (Windows-Angaben sind erfunden); was Windows selbst befragt, laeuft nur dort (WindowsOnly)."""
import contextlib
import ctypes
import io
import os
import struct
import subprocess
import sys
import time
import tempfile
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "deploy"))
import portcheck
from lk import paths, probes, winstats
from lk.hosts import HostMonitor
from lk.main import load_cfg
from lk.server import Server

WindowsOnly = unittest.skipUnless(sys.platform == "win32", "fragt Windows selbst")

WIN_ENV = {"APPDATA": "C:\\Users\\Demo\\AppData\\Roaming", "LOCALAPPDATA": "C:\\Users\\Demo\\AppData\\Local"}
WIN_HOME = "C:\\Users\\Demo"


class PathTests(unittest.TestCase):
    def test_windows(self):
        kw = {"platform": "win32", "environ": WIN_ENV, "home": WIN_HOME}
        self.assertEqual(paths.config_dir(**kw), "C:\\Users\\Demo\\AppData\\Roaming\\laborkarte")
        self.assertEqual(paths.default_config(**kw), "C:\\Users\\Demo\\AppData\\Roaming\\laborkarte\\config.json")
        self.assertEqual(paths.user_topology(**kw), "C:\\Users\\Demo\\AppData\\Roaming\\laborkarte\\topology.json")
        self.assertEqual(paths.default_key(**kw), "C:\\Users\\Demo\\AppData\\Roaming\\laborkarte\\key")
        self.assertEqual(paths.install_dir(**kw), "C:\\Users\\Demo\\AppData\\Local\\laborkarte")
        self.assertEqual(paths.log_file(**kw), "C:\\Users\\Demo\\AppData\\Local\\laborkarte-log\\laborkarte.log")

    def test_windows_without_the_variables(self):
        kw = {"platform": "win32", "environ": {}, "home": WIN_HOME}
        self.assertEqual(paths.config_dir(**kw), "C:\\Users\\Demo\\AppData\\Roaming\\laborkarte")
        self.assertEqual(paths.install_dir(**kw), "C:\\Users\\Demo\\AppData\\Local\\laborkarte")

    def test_linux_is_as_before(self):
        kw = {"platform": "linux", "environ": WIN_ENV, "home": "/home/demo"}
        self.assertEqual(paths.default_config(**kw), "/home/demo/.config/laborkarte/config.json")
        self.assertEqual(paths.user_topology(**kw), "/home/demo/.config/laborkarte/topology.json")
        self.assertEqual(paths.default_key(**kw), "/home/demo/.config/laborkarte/key")
        self.assertEqual(paths.install_dir(**kw), "/home/demo/.local/opt/laborkarte")
        self.assertIsNone(paths.log_file(**kw))

    def test_expand_makes_a_path_of_the_tilde(self):
        self.assertEqual(paths.expand("~/x", platform="linux"), os.path.expanduser("~/x"))
        self.assertEqual(paths.expand("", platform="win32"), "")

    @WindowsOnly
    def test_expand_variables_on_windows(self):
        with mock.patch.dict(os.environ, {"LK_DEMO": "C:\\demo"}):
            self.assertEqual(paths.expand("%LK_DEMO%/x"), "C:\\demo\\x")

    def test_configuration_with_a_byte_order_mark_is_read(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "config.json")
            with open(path, "wb") as f:
                f.write(b"\xef\xbb\xbf" + '{"port": 9123}'.encode())
            self.assertEqual(load_cfg(path)["port"], 9123)


class PingTests(unittest.TestCase):
    def test_arguments_per_system(self):
        self.assertEqual(probes.ping_argv("192.0.2.1", "win32"), ["ping", "-n", "1", "-w", "1000", "192.0.2.1"])
        self.assertEqual(probes.ping_argv("192.0.2.1", "linux"), ["ping", "-c1", "-W1", "192.0.2.1"])

    def test_answers(self):
        cases = [
            ("linux", 0, "64 bytes from 192.0.2.1: icmp_seq=1 ttl=57 time=12.3 ms", 12.3),
            ("linux", 1, "", None),
            ("linux", 0, "reply without a time", 0.0),
            ("win32", 0, "Reply from 192.0.2.1: bytes=32 time=3ms TTL=117", 3.0),
            ("win32", 0, "Antwort von 192.0.2.1: Bytes=32 Zeit=18ms TTL=117", 18.0),
            ("win32", 0, "Antwort von 192.0.2.1: Bytes=32 Zeit<1ms TTL=64", 0.5),
            ("win32", 0, "Reply from 192.0.2.254: Destination host unreachable.", None),     # Windows meldet das mit Rueckgabewert 0
            ("win32", 1, "Request timed out.", None),
        ]
        for system, code, text, want in cases:
            self.assertEqual(probes.parse_ping(code, text, system), want, (system, text))

    def test_ping_ms_runs_the_command_of_the_system(self):
        for system, text, want in (("win32", b"Reply from 192.0.2.1: bytes=32 time=4ms TTL=60", 4.0), ("linux", b"time=0.5 ms", 0.5)):
            done = subprocess.CompletedProcess([], 0, stdout=text, stderr=b"")
            with mock.patch.object(sys, "platform", system), mock.patch.object(probes, "no_window", return_value={}), \
                    mock.patch.object(probes.subprocess, "run", return_value=done) as run:
                self.assertEqual(probes.ping_ms("192.0.2.1"), want)
            self.assertEqual(run.call_args[0][0], probes.ping_argv("192.0.2.1", system))

    @WindowsOnly
    def test_real_ping_of_this_computer(self):
        self.assertIsNotNone(probes.ping_ms("127.0.0.1"))


def interface_table(rows):
    """Eine MIB_IFTABLE mit erfundenen Zeilen (Index, Art, Eingang, Ausgang), Aufbau wie in iphlpapi.h."""
    out = struct.pack("<I", len(rows))
    for index, kind, rx, tx in rows:
        row = bytearray(winstats.IF_ROW_SIZE)
        struct.pack_into("<II", row, 512, index, kind)
        struct.pack_into("<I", row, 552, rx)
        struct.pack_into("<I", row, 576, tx)
        out += bytes(row)
    return out


class WindowsMeasurementTests(unittest.TestCase):
    def monitor(self):
        return HostMonitor("nb", {"probe": {"type": "local"}}, mock.Mock(), {})

    def test_structures_have_the_size_windows_expects(self):
        self.assertEqual(ctypes.sizeof(winstats.MemoryStatus), 64)
        self.assertEqual(ctypes.sizeof(winstats.FileTime), 8)

    def test_interface_table_and_counter(self):
        first = winstats.parse_if_table(interface_table([(1, 24, 999, 999), (7, 6, 100, 50), (9, 71, 4_294_967_000, 10)]))
        self.assertEqual([r[0] for r in first], [1, 7, 9])
        counter = winstats.NetCounter()
        self.assertEqual(counter.update(first), (0, 0))                                  # der erste Stand ist nur der Anfang
        second = winstats.parse_if_table(interface_table([(1, 24, 5000, 5000), (7, 6, 600, 80), (9, 71, 296, 15)]))
        self.assertEqual(counter.update(second), (500 + 592, 30 + 5))                    # Loopback zaehlt nicht, Ueberlauf der 32 Bit schon
        self.assertEqual(winstats.parse_if_table(b"\x01\x00"), [])

    def test_text_is_read_by_the_same_parser_as_the_linux_script(self):
        m = self.monitor()
        one = "\n".join([winstats.cpu_line(1000, 1500, 500), *winstats.memory_lines(8 * 2**30, 3 * 2**30), "UP 3600", "NET 1000 2000", "DISK 524288 1048576"])
        two = "\n".join([winstats.cpu_line(1400, 2200, 800), *winstats.memory_lines(8 * 2**30, 3 * 2**30), "UP 3603", "NET 4000 2500", "DISK 524288 1048576"])
        m.parse(one + "\n")
        with mock.patch("lk.hosts.time.time", return_value=m.prev_net[0] + 3):
            metrics = m.parse(two + "\n")[0]
        # Linux-Form user nice system idle: user 800, system 700 - 400, idle 400 -> belegt 600 von 1000
        self.assertEqual(metrics["cpu"], 60.0)
        self.assertEqual((metrics["ram_total"], metrics["ram_used"]), (8192, 5120))
        self.assertEqual((metrics["uptime"], metrics["disk_used"], metrics["disk_total"]), (3603, 512, 1024))
        self.assertEqual((metrics["rx"], metrics["tx"]), (1000, 166))
        for missing in ("load", "gpu", "temp", "swap_total", "users"):
            self.assertNotIn(missing, metrics)

    def test_process_checks(self):
        comps = [{"id": "nb.a", "check": {"type": "process", "name": "claude"}}, {"id": "nb.b", "check": {"type": "process", "name": "nope|Code"}},
                 {"id": "nb.c", "check": {"type": "process", "name": "gone"}}, {"id": "nb.d", "check": {"type": "systemd", "name": "x.service"}},
                 {"id": "nb.e", "check": {"type": "process", "name": "x; reboot"}}]
        running = winstats.parse_tasklist('"System Idle Process","0","Services","0","8 K"\r\n"claude.exe","4242","Console","1","90.000 K"\r\n"Code.exe","7","Console","1","1 K"\r\n')
        self.assertEqual(winstats.process_checks(comps, running), ["CHK nb.a active", "CHK nb.b active", "CHK nb.c inactive"])
        self.assertTrue(winstats.wants_extra(comps))
        self.assertFalse(winstats.wants_extra([comps[3]]))

    def test_self_check_is_up_on_the_local_node_only(self):
        comps = [{"id": "nb.self", "check": {"type": "self"}}]
        local = HostMonitor("nb", {"probe": {"type": "local"}, "components": comps}, mock.Mock(), {})
        remote = HostMonitor("vm", {"probe": {"type": "ssh", "alias": "demo"}, "components": comps}, mock.Mock(), {})
        self.assertEqual(local.comp_states({}, {}, {}, True)[0], {"nb.self": "up"})
        self.assertEqual(remote.comp_states({}, {}, {}, True)[0], {})
        self.assertTrue(winstats.wants_extra(comps))

    def test_start_topology_uses_no_check_that_only_one_system_has_for_the_card_itself(self):
        import json
        for name in ("topology.json", "topology.example.json"):
            with open(os.path.join(ROOT, "config", name), encoding="utf-8") as f:
                topo = json.load(f)
            own = [c for n in topo["nodes"] for c in n.get("components", []) if c["id"] == "nb.laborkarte"]
            self.assertEqual([c["check"] for c in own], [{"type": "self"}], name)

    def test_on_windows_the_local_node_uses_the_windows_measurement_and_ssh_shares_no_connection(self):
        with mock.patch.object(sys, "platform", "win32"):
            local = self.monitor()
            ssh = HostMonitor("vm", {"probe": {"type": "ssh", "alias": "demo"}}, mock.Mock(), {})
            opts = ssh._ssh_opts()
        self.assertIsNotNone(local.win)
        self.assertEqual(local.extra, "")
        self.assertFalse([o for o in opts if "Control" in o or "IdentityAgent" in o], opts)
        self.assertIn("-oBatchMode=yes", opts)
        with mock.patch.object(sys, "platform", "linux"):
            self.assertIsNone(self.monitor().win)

    def test_on_linux_ssh_keeps_sharing_the_connection(self):
        with mock.patch.object(sys, "platform", "linux"):
            opts = HostMonitor("vm", {"probe": {"type": "ssh", "alias": "demo"}}, mock.Mock(), {})._ssh_opts()
        self.assertIn("-oControlMaster=auto", opts)

    @WindowsOnly
    def test_real_measurement(self):
        card = winstats.WindowsLocal()
        comps = [{"id": "nb.py", "check": {"type": "process", "name": "python"}}, {"id": "nb.no", "check": {"type": "process", "name": "kein-solches-programm"}}]
        m = HostMonitor("nb", {"probe": {"type": "local"}, "components": comps}, mock.Mock(), {})
        m.parse(card.collect())
        # GetSystemTimes zaehlt nur etwa alle 16 ms weiter: ohne Abstand gaebe es keinen CPU-Wert (im Betrieb liegen Sekunden dazwischen).
        time.sleep(0.5)
        metrics, checks = m.parse(card.collect(comps))[:2]
        self.assertGreater(metrics["ram_total"], 0)
        self.assertTrue(0 <= metrics["cpu"] <= 100)
        self.assertGreater(metrics["uptime"], 0)
        self.assertGreater(metrics["disk_total"], 0)
        self.assertIn("rx", metrics)
        self.assertEqual((checks["nb.py"], checks["nb.no"]), ("active", "inactive"))


NETSTAT = """
Aktive Verbindungen

  Proto  Lokale Adresse         Remoteadresse          Status           PID
  TCP    0.0.0.0:135            0.0.0.0:0              ABHÖREN         1100
  TCP    127.0.0.1:8790         0.0.0.0:0              ABHÖREN         4242
  TCP    127.0.0.1:8790         127.0.0.1:50000        HERGESTELLT     4242
  TCP    [::]:9000              [::]:0                 LISTENING       777
  TCP    127.0.0.1:18790        0.0.0.0:0              LISTENING       999
  UDP    0.0.0.0:8790           *:*                                    555
"""


class ScriptFileTests(unittest.TestCase):
    def test_powershell_scripts_start_with_a_byte_order_mark(self):
        # Windows PowerShell 5.1 reads a script without one as ANSI and garbles the umlauts of the messages.
        folder = os.path.join(ROOT, "deploy")
        scripts = [n for n in os.listdir(folder) if n.endswith(".ps1")]
        self.assertTrue({"install.ps1", "uninstall.ps1", "common.ps1", "laborkarte-kiosk.ps1"} <= set(scripts))
        for name in scripts:
            with open(os.path.join(folder, name), "rb") as f:
                self.assertEqual(f.read(3), b"\xef\xbb\xbf", name)
            with open(os.path.join(folder, name), encoding="utf-8-sig") as f:
                text = f.read()
            # PowerShell 5.1 takes typographic quotes for quotes of its own: they end a string in the middle.
            self.assertEqual([c for c in text if c in "\u201e\u201c\u201d\u2018\u2019\u201a"], [], name)


class PortTests(unittest.TestCase):
    def test_listeners_are_read_from_netstat_in_any_language(self):
        self.assertEqual(portcheck.netstat_listeners(NETSTAT, 8790), {"4242"})
        self.assertEqual(portcheck.netstat_listeners(NETSTAT, 9000), {"777"})
        self.assertEqual(portcheck.netstat_listeners(NETSTAT, 8791), set())

    def test_on_windows_a_port_of_our_own_process_is_free_for_the_installer(self):
        with mock.patch.object(sys, "platform", "win32"), \
                mock.patch.object(portcheck.subprocess, "CREATE_NO_WINDOW", 0, create=True), \
                mock.patch.object(portcheck.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout=NETSTAT.encode())):
            self.assertEqual(portcheck.main(["8790", "4242"]), 0)
            self.assertEqual(portcheck.main(["8790", "1"]), 1)
            self.assertEqual(portcheck.main(["8790", "0"]), 1)
            self.assertEqual(portcheck.main(["8791", "0"]), 0)


class ServerTests(unittest.TestCase):
    def test_windows_gets_no_shared_port(self):
        self.assertEqual(Server.allow_reuse_address, os.name != "nt")

    @WindowsOnly
    def test_second_server_cannot_take_a_port_that_is_in_use(self):
        first = Server(("127.0.0.1", 0), mock.Mock())
        self.addCleanup(first.server_close)
        with self.assertRaises(OSError):
            Server(first.server_address, mock.Mock())


if __name__ == "__main__":
    unittest.main()
