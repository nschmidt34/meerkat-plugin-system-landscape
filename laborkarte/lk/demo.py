"""Demo-Betrieb: erfundene Rechner, Auftraege und Agenten. Kein SSH, kein Ping, keine Netzpruefung, liest ~/.claude nicht.

  python3 laborkarte.py --demo            http://127.0.0.1:8799/
"""
import json
import os
import tempfile
import threading
import time

from .bus import Bus
from .claude import ClaudeWatcher
from .server import App, serve
from .state import State
from .topology import Topology

TOPO = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "topology.example.json")

SESSIONS = [  # id, Titel, Alter in s, Befehl
    ("aaaa1111", "Neue Version veröffentlichen", 900, "ssh nas 'git status'"),
    ("bbbb2222", "Vorschauvideo rendern", 600, "ls ~/videos"),
]
AGENTS = [  # id, Sitzung, Auftraggeber, Beschreibung, Befehl, wartet
    ("ada", 0, None, "Ada: Veröffentlichung vorbereiten", "ssh cloud-vm 'docker exec git-server git log -1'", False),
    ("ben", 0, None, "Ben: Versionsnummern prüfen", "ssh cloud-vm 'docker logs git-server'", False),
    ("cleo", 0, "ada", "Cleo: Änderungsliste schreiben", "ssh cloud-vm 'docker exec git-server git shortlog'", False),
    ("dana", 0, None, "Dana: Anleitung in die Freigabe legen", "ssh nas 'cp anleitung.pdf /srv/share/'", False),
    ("emil", 0, None, "Emil: Tests laufen lassen", "python3 -m unittest discover -s tests", False),
    ("theo", 1, None, "Theo: Filmskript einchecken", "ssh cloud-vm 'docker exec git-server git -C /repo log'", False),
    ("mara", 1, None, "Mara: Bilder rechnen", "ssh gpubox 'docker run --rm render'", False),
    ("paul", 1, "mara", "Paul: Einzelbilder prüfen", "ssh nas 'ssh gpubox ls /tmp/frames'", False),
    ("finn", 1, "paul", "Finn: Testlauf beobachten", "ssh buildbox 'journalctl -u gitlab-runner'", True),
]


def stamp(age):
    return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - age))


def write_log(path, age, prompt, command, waiting=False, title=None):
    key = os.path.basename(path)
    lines = [{"type": "user", "timestamp": stamp(age), "message": {"role": "user", "content": prompt}}]
    used = 200 if waiting else 4
    lines.append({"type": "assistant", "timestamp": stamp(used), "message": {"id": "m-" + key, "model": "claude-sonnet-5-5", "usage": {"output_tokens": 1200},
                  "content": [{"type": "tool_use", "id": "t-" + key, "name": "Bash", "input": {"command": command}}]}})
    if waiting:
        lines.append({"type": "user", "timestamp": stamp(used - 5), "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t-" + key, "content": "ok"}]}})
    if title:
        lines.insert(0, {"type": "ai-title", "aiTitle": title})
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write("".join(json.dumps(x) + "\n" for x in lines))


def demo_projects(root):
    """Erfundene Sitzungsprotokolle im Format von ~/.claude/projects (auch fuer die Tests)."""
    proj = os.path.join(root, "demo")
    for sid, title, age, cmd in SESSIONS:
        os.makedirs(os.path.join(proj, sid, "subagents"), exist_ok=True)
        write_log(os.path.join(proj, sid + ".jsonl"), age, title, cmd, title=title)
    depth = {}
    for n, (aid, si, up, desc, cmd, waiting) in enumerate(AGENTS):
        sub = os.path.join(proj, SESSIONS[si][0], "subagents")
        depth[aid] = depth[up] + 1 if up else 1
        meta = {"description": desc, "agentType": "general-purpose", "spawnDepth": depth[aid], "requestShape": "background"}
        if up:
            meta["parentAgentId"] = up
        write_log(os.path.join(sub, f"agent-{aid}.jsonl"), 500 - n * 20, desc, cmd, waiting)
        with open(os.path.join(sub, f"agent-{aid}.meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f)


def demo_state(topo, state):
    """Erfundene Messwerte; Knoten, die eine eigene Topologie nicht hat, werden uebersprungen."""
    now = int(time.time())
    off = ("board", "office1")
    for nid, n in topo.nodes.items():
        state.set_state(nid, "off" if nid in off else "on", "Ping ohne Antwort" if nid == "board" else "")
        state.nodes[nid]["comp"] = {c["id"]: "up" for c in n.get("components", [])}
    for nid, rows in (("gpu", [("Testgerät 1", "up"), ("Testgerät 2", "up")]), ("ci", [("Prüflauf-Gerät", "silent")]),
                      ("office1", [(f"Testgerät {i}", "off") for i in (1, 2, 3)])):
        if nid in topo.nodes:
            state.update(nid, detail={"vdev": [{"name": n, "state": s, "seen": now - (120 if s == "up" else 7 * 86400)} for n, s in rows], "seen": now - 7 * 86400})
    for nid, cpu, gpu in (("nb", 22, None), ("gpu", 71, 93), ("nas", 6, None), ("ci", 3, None), ("vm", 34, None)):
        if nid in topo.nodes:
            state.merge_metrics(nid, {"cpu": cpu, "gpu": gpu, "ram_used": 5200, "ram_total": 16000, "uptime": 86400 * 3})
    if "vm" in topo.nodes:
        state.nodes["vm"]["compinfo"] = {"vm.borg": {"last": now - 3 * 3600, "next": now + 21 * 3600, "res": "success"}}
    if "backup" in topo.nodes:
        state.merge_metrics("backup", {"disk_used": 412_000, "disk_total": 1_000_000})
    if "printer" in topo.nodes:
        state.update("printer", detail={"printer": {"gcode_state": "RUNNING", "percent": 48, "remaining_min": 134, "layer": 120, "layers": 251,
                                                    "file": "halter.3mf", "nozzle": 220, "nozzle_target": 220, "bed": 60, "bed_target": 60}})


def shift_times(watcher, delta):
    """Alle Zeitstempel der erfundenen Auftraege mitwandern lassen, damit die Demo nicht nach 30 Minuten leer ist."""
    with watcher.lock:
        for j in watcher.jobs.values():
            j.last_ts += delta
            j.file_mtime += delta
            j.targets_ts += delta
            j.started = j.started + delta if j.started else j.started
            for p in j.pending.values():
                p["t"] += delta


def build(topology=None):
    """App mit erfundenem Inhalt; startet keine Sammler."""
    topo, bus = Topology(topology or TOPO), Bus()
    state = State(topo, bus)
    demo_state(topo, state)
    with tempfile.TemporaryDirectory(prefix="lk-demo-") as tmp:
        demo_projects(tmp)
        watcher = ClaudeWatcher(topo, bus, {"claude_projects": tmp})
        watcher.discover()
        watcher.link_parents()
    events = [{"type": "evt", **e} for j in watcher.jobs.values() for e in j.events if e["kind"] == "tool"]
    bus.recent.extend(sorted(events, key=lambda e: e["t"]))
    app = App(topo, state, bus, watcher, {"bridge": False})          # die Demo steuert nichts und legt keine Schluesseldatei an
    app.components.ask_machines = False                             # und fragt auch fuer die Seite eines Bauteils keinen Rechner
    return app


def run(port=8799, topology=None):
    app = build(topology)

    def keep_alive():
        while True:
            time.sleep(20)
            shift_times(app.claude, 20)

    threading.Thread(target=keep_alive, daemon=True).start()
    print(f"laborkarte (Demo): http://127.0.0.1:{port}/", flush=True)
    serve(app, "127.0.0.1", port)
