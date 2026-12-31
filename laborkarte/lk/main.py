"""Einstieg: python3 -m lk [--port 8790] [--lan] [--topology datei] [--demo]"""
import argparse
import json
import os
import secrets
import signal
import sys

from . import __version__
from .bus import Bus
from .claude import ClaudeWatcher
from .hosts import HostMonitor
from .paths import default_config, default_key, expand, log_file, user_topology
from .probes import ProbeRunner
from .server import App, serve
from .state import State
from .topology import Topology

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


DEFAULTS = {"port": 8790, "bind": "127.0.0.1", "claude_projects": "~/.claude/projects", "allowed_hosts": [],
            "ssh_agent": "", "sources": {}, "printer_status_file": "", "bridge": True,
            "conference": {},                             # Konferenz-Modus (lk/conf.py), false schaltet ihn aus
            "shell": True, "workspace": True}            # Linux und Windows; vor dem ersten Start fragt die Karte nach (lk/shell.py)


def load_cfg(path):
    cfg = dict(DEFAULTS)
    p = expand(path)
    if os.path.exists(p):
        with open(p, encoding="utf-8-sig") as f:         # -sig: der Windows-Editor schreibt manchmal eine Bytefolge am Anfang
            cfg.update(json.load(f))
    return cfg


def topology_path(explicit):
    """Eigene Datei, sonst topology.json im Einrichtungsordner (siehe paths.py), sonst die mitgelieferte Grundausstattung."""
    if explicit:
        return expand(explicit)
    own = user_topology()
    return own if os.path.exists(own) else os.path.join(HERE, "config", "topology.json")


def consent_path(config):
    """Die Zustimmung zur Sicherheitsabfrage der Shells liegt neben der Konfiguration."""
    return os.path.join(os.path.dirname(os.path.abspath(expand(config))), "shell-consent")


def ensure_key(path):
    p = expand(path)
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return f.read().strip()
    os.makedirs(os.path.dirname(p), exist_ok=True)
    k = secrets.token_urlsafe(24)
    fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(k + "\n")
    return k


def check(a):
    """Meldet, was beim Start gelesen wuerde. Die letzte Zeile "listen=ADRESSE PORT EIGENE_TOPOLOGIE" liest install.sh."""
    what = a.config
    try:
        cfg = load_cfg(a.config)
        if not isinstance(cfg, dict):
            raise ValueError(f"{a.config}: kein JSON-Objekt")
        port, bind = int(a.port or cfg["port"]), str(cfg["bind"])
        if not 0 < port < 65536 or not bind or any(c.isspace() for c in bind):
            raise ValueError(f'{a.config}: "port" oder "bind" ist unzulaessig')
        what = path = topology_path(a.topology or cfg.get("topology"))
        topo = Topology(path)
    except json.JSONDecodeError as e:
        sys.exit(f"Fehler in {what}: ungueltiges JSON in Zeile {e.lineno}, Spalte {e.colno} ({e.msg})")
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as e:
        sys.exit(f"Fehler in {what}: {type(e).__name__}: {e}")
    print(f"ok: {path}: {len(topo.nodes)} Knoten, {len(topo.edges)} Verbindungen")
    print(f"listen={bind} {port} {1 if cfg.get('topology') else 0}")


def log_without_console():
    """Ohne Konsole (pythonw unter Windows) gibt es weder stdout noch stderr: Meldungen und Fehler kommen in eine Datei."""
    path = log_file()
    if path and (sys.stdout is None or sys.stderr is None):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        sys.stdout = sys.stderr = open(path, "w", buffering=1, encoding="utf-8", errors="replace")


def main():
    log_without_console()
    ap = argparse.ArgumentParser(prog="laborkarte")
    ap.add_argument("--config", default=default_config())
    ap.add_argument("--topology", default=None)
    ap.add_argument("--port", type=int)
    ap.add_argument("--lan", action="store_true", help="im LAN erreichbar (0.0.0.0, Zugriff nur mit Schluessel)")
    ap.add_argument("--demo", action="store_true", help="erfundene Rechner und Agenten; kein SSH, keine Netzpruefungen (Port 8799, nur lokal)")
    ap.add_argument("--check", action="store_true", help="Konfiguration und Topologie pruefen, nichts starten")
    ap.add_argument("--version", action="store_true")
    a = ap.parse_args()
    if a.version:
        print(__version__)
        return
    if a.check:
        return check(a)
    if a.demo:
        from .demo import run as run_demo
        return run_demo(a.port or 8799, a.topology)
    cfg = load_cfg(a.config)
    if a.port:
        cfg["port"] = a.port
    if a.lan:
        cfg["bind"] = "0.0.0.0"
    try:
        topo = Topology(topology_path(a.topology or cfg.get("topology")))
    except (OSError, ValueError, KeyError) as e:
        sys.exit(f"laborkarte: Topologie kann nicht geladen werden: {type(e).__name__}: {e}")
    cfg["_consent"] = consent_path(a.config)
    cfg["_termine"] = os.path.join(os.path.dirname(cfg["_consent"]), "termine.json")     # Termine der Konferenz samt Einladungscode
    cfg["_kalender"] = os.path.join(os.path.dirname(cfg["_consent"]), "kalender.json")   # Link zum Kalender des Gastgebers (geheim)
    bus = Bus()
    state = State(topo, bus)
    claude = ClaudeWatcher(topo, bus, cfg)
    cfg["_key"] = ensure_key(cfg.get("key_file") or default_key()) if cfg["bind"] not in ("127.0.0.1", "localhost") else None
    for nid, n in topo.nodes.items():
        if n.get("probe", {}).get("type") in ("local", "ssh"):
            HostMonitor(nid, n, state, cfg, [t for t in topo.transfers if t.get("on") == nid]).start()
    ProbeRunner(topo, state, cfg).start()
    claude.start()
    app = App(topo, state, bus, claude, cfg)
    print(f"laborkarte {__version__}: http://{cfg['bind']}:{cfg['port']}/" + (f"  (Schluessel: siehe {cfg.get('key_file') or default_key()})" if cfg["_key"] else ""), flush=True)
    for name in ("SIGTERM", "SIGBREAK"):          # SIGBREAK nur unter Windows
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), lambda *_: sys.exit(0))
    serve(app, cfg["bind"], cfg["port"])


if __name__ == "__main__":
    main()
