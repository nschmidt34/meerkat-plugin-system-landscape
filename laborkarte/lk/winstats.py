"""Lokale Messung unter Windows, nur mit der Standardbibliothek (ctypes, shutil, tasklist, docker).

Das Ergebnis hat dasselbe Zeilenformat wie die Ausgabe des Linux-Skripts in hosts.py ("cpu ...", "MemTotal: ...",
"UP ...", "NET ...", "DISK ...", "CHK ..."), damit HostMonitor.parse fuer beide dasselbe tut.

Was Windows nicht ohne Zusatzprogramme sagt, wird weggelassen statt erfunden: Last (loadavg), Auslagerung, GPU,
Temperatur, aktivste Prozesse, Anmeldungen. Das System-Landscape-Plugin und die Seite zeigen dann dort nichts."""
import csv
import ctypes
import io
import os
import re
import shutil
import struct
import subprocess

from .util import no_window

IF_ROW_SIZE = 860                 # MIB_IFROW (iphlpapi.h)
_IF_TYPE_LOOPBACK = 24
_NAME_OK = re.compile(r"^[A-Za-z0-9_.@:|][A-Za-z0-9_.@:|\-]*$")


class MemoryStatus(ctypes.Structure):          # MEMORYSTATUSEX
    _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32), ("total_phys", ctypes.c_uint64),
                ("avail_phys", ctypes.c_uint64), ("total_page", ctypes.c_uint64), ("avail_page", ctypes.c_uint64),
                ("total_virtual", ctypes.c_uint64), ("avail_virtual", ctypes.c_uint64), ("avail_ext", ctypes.c_uint64)]


class FileTime(ctypes.Structure):
    _fields_ = [("low", ctypes.c_uint32), ("high", ctypes.c_uint32)]

    @property
    def value(self):
        return (self.high << 32) | self.low


# ---------------------------------------------------------------- reine Teile (auf jedem System pruefbar)
def cpu_line(idle, kernel, user):
    """GetSystemTimes liefert Idle, Kernel (enthaelt Idle) und User in 100 ns; Linux-Form: user nice system idle ..."""
    return f"cpu {user} 0 {max(0, kernel - idle)} {idle} 0 0 0 0"


def memory_lines(total_phys, avail_phys):
    return [f"MemTotal: {total_phys // 1024} kB", f"MemAvailable: {avail_phys // 1024} kB"]


def parse_if_table(buf):
    """(Index, Art, Eingang, Ausgang) je Zeile einer MIB_IFTABLE (32-Bit-Zaehler)."""
    if len(buf) < 4:
        return []
    count = struct.unpack_from("<I", buf, 0)[0]
    rows = []
    for i in range(count):
        base = 4 + i * IF_ROW_SIZE
        if base + IF_ROW_SIZE > len(buf):
            break
        index, kind = struct.unpack_from("<II", buf, base + 512)
        rx = struct.unpack_from("<I", buf, base + 552)[0]
        tx = struct.unpack_from("<I", buf, base + 576)[0]
        rows.append((index, kind, rx, tx))
    return rows


class NetCounter:
    """Summiert die 32-Bit-Zaehler aller Netzwerkschnittstellen (ohne Loopback) zu fortlaufenden 64-Bit-Summen."""

    def __init__(self):
        self.last = {}
        self.rx = self.tx = 0

    def update(self, rows):
        seen = {}
        for index, kind, rx, tx in rows:
            if kind == _IF_TYPE_LOOPBACK:
                continue
            seen[index] = (rx, tx)
            if index in self.last:
                self.rx += (rx - self.last[index][0]) & 0xFFFFFFFF      # ein Ueberlauf der 32 Bit zaehlt richtig mit
                self.tx += (tx - self.last[index][1]) & 0xFFFFFFFF
        self.last = seen
        return self.rx, self.tx


def process_checks(components, running):
    """CHK-Zeilen fuer Komponenten vom Typ "process": running ist die Menge der Programmnamen in Kleinbuchstaben."""
    lines = []
    for c in components:
        ch = c.get("check") or {}
        cid = c["id"]
        if ch.get("type") != "process" or not _NAME_OK.match(ch.get("name", "")) or not _NAME_OK.match(cid) or "|" in cid:
            continue
        alive = any(n.lower() in running or n.lower() + ".exe" in running for n in ch["name"].split("|"))
        lines.append(f"CHK {cid} {'active' if alive else 'inactive'}")
    return lines


def parse_tasklist(text):
    """Programmnamen (Kleinbuchstaben) aus "tasklist /FO CSV /NH"."""
    return {row[0].lower() for row in csv.reader(io.StringIO(text)) if row}


def wants_extra(components):
    return any((c.get("check") or {}).get("type") in ("process", "docker", "self") for c in components)


# ---------------------------------------------------------------- Aufrufe von Windows
def _kernel32():
    k = ctypes.windll.kernel32
    k.GetTickCount64.restype = ctypes.c_uint64
    return k


def _if_table():
    iphlpapi = ctypes.windll.iphlpapi
    size = ctypes.c_uint32(0)
    iphlpapi.GetIfTable(None, ctypes.byref(size), 0)                 # erst nach der noetigen Groesse fragen
    for _ in range(3):
        buf = ctypes.create_string_buffer(max(size.value, 4))
        rc = iphlpapi.GetIfTable(buf, ctypes.byref(size), 0)
        if rc == 0:
            return parse_if_table(buf.raw[:size.value])
        if rc != 122:                                                # ERROR_INSUFFICIENT_BUFFER: Groesse hat sich geaendert
            break
    return []


def _run(argv, timeout):
    r = subprocess.run(argv, capture_output=True, timeout=timeout, stdin=subprocess.DEVNULL, **no_window())
    return r.stdout.decode("utf-8", "replace") if r.returncode == 0 else ""


class WindowsLocal:
    """Misst diesen Computer; hat Zustand fuer die Zaehler der Netzwerkschnittstellen."""

    def __init__(self):
        self.net = NetCounter()

    def collect(self, components=None):
        """Text im Format der Linux-Messung; components nur dann, wenn auch Dienstpruefungen gewuenscht sind."""
        k = _kernel32()
        lines = []
        idle, kernel, user = FileTime(), FileTime(), FileTime()
        if k.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
            lines.append(cpu_line(idle.value, kernel.value, user.value))
        mem = MemoryStatus()
        mem.length = ctypes.sizeof(MemoryStatus)
        if k.GlobalMemoryStatusEx(ctypes.byref(mem)):
            lines += memory_lines(mem.total_phys, mem.avail_phys)
        lines.append(f"UP {k.GetTickCount64() // 1000}")
        rx, tx = self.net.update(_if_table())
        lines.append(f"NET {rx} {tx}")
        try:
            du = shutil.disk_usage(os.environ.get("SystemDrive", "C:") + "\\")
            lines.append(f"DISK {du.used // 1024} {du.total // 1024}")
        except OSError:
            pass
        if components:
            lines += self.checks(components)
        return "\n".join(lines) + "\n"

    def checks(self, components):
        out = []
        if any((c.get("check") or {}).get("type") == "process" for c in components):
            try:
                out += process_checks(components, parse_tasklist(_run(["tasklist", "/FO", "CSV", "/NH"], 6)))
            except (OSError, subprocess.SubprocessError):
                pass
        if any((c.get("check") or {}).get("type") == "docker" for c in components):
            try:
                out += [l for l in _run(["docker", "ps", "--format", "DOCKER {{.Names}}|{{.Status}}"], 5).splitlines() if l.startswith("DOCKER ")]
            except (OSError, subprocess.SubprocessError):
                pass
        return out
