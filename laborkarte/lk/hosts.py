"""Rechner-Sammler: CPU/RAM/GPU/Last/Netz/Platte/Temperatur/Prozesse + Dienstpruefungen.
Ist eine Ping-Adresse angegeben, wird erst gepingt. SSH laeuft ohne ProxyCommand/ProxyJump aus der SSH-Konfiguration
(damit z. B. ein Aufweck-Proxy keinen schlafenden Rechner startet), ausser der Knoten setzt "proxy": true.
Unter Windows misst der Knoten "local" ueber winstats (Standardbibliothek); entfernte Rechner bleiben Linux (ssh, bash)."""
import os
import re
import shlex
import subprocess
import sys
import threading
import time

from . import winstats
from .probes import ping_ms
from .util import clamp, no_window, runtime_dir

_NAME_OK = re.compile(r"^[A-Za-z0-9_.@:|][A-Za-z0-9_.@:|\-]*$")

BASE_SCRIPT = r"""
head -1 /proc/stat
grep -E "^(MemTotal|MemAvailable|SwapTotal|SwapFree):" /proc/meminfo
echo "LOAD $(cut -d' ' -f1-3 /proc/loadavg)"
echo "UP $(cut -d. -f1 /proc/uptime)"
awk 'NR>2 && $1!="lo:"{r+=$2;t+=$10}END{print "NET",r+0,t+0}' /proc/net/dev
df -P / | awk 'NR==2{print "DISK",$3,$2}'
for d in /sys/class/drm/card[0-9]*/device; do [ -r $d/gpu_busy_percent ] && echo "GPU $(cat $d/gpu_busy_percent) $(cat $d/mem_info_vram_used 2>/dev/null||echo 0) $(cat $d/mem_info_vram_total 2>/dev/null||echo 0) $(cat $d/hwmon/hwmon*/temp1_input 2>/dev/null|head -1)"; done
for h in /sys/class/hwmon/hwmon*; do n=$(cat $h/name 2>/dev/null); case $n in k10temp|coretemp|cpu_thermal|acpitz) t=$(cat $h/temp1_input 2>/dev/null); [ -n "$t" ] && echo "TEMP $n $t";; esac; done
ps -eo pcpu,pmem,comm --sort=-pcpu --no-headers | head -5 | sed 's/^/PS /'
"""


def build_extra(components):
    """Shell-Zeilen fuer die Dienstpruefungen der Komponenten (nur sichere Namen)."""
    lines = ['echo "WHO $(who 2>/dev/null | wc -l)"']
    dockers = False
    for c in components:
        ch = c.get("check") or {}
        t, name = ch.get("type"), ch.get("name", "")
        cid = c["id"]
        if not _NAME_OK.match(name) or not _NAME_OK.match(cid) or "|" in cid or ("|" in name and t != "process"):
            continue          # beides landet in einem Shell-Skript
        if t in ("systemd", "systemd-user"):
            # erst als Systemdienst, dann als Benutzerdienst pruefen (je nachdem, wo die Einheit liegt)
            lines.append(f'u=$(systemctl is-active {name} 2>/dev/null | head -1); [ "$u" = active ] || u2=$(XDG_RUNTIME_DIR=/run/user/$(id -u) systemctl --user is-active {name} 2>/dev/null | head -1); [ "$u2" = active ] && u=active; echo "CHK {cid} $u"; u2=')
        elif t == "process":
            alts = " || ".join(f"pgrep -xi '{n}' >/dev/null" for n in name.split("|"))
            lines.append(f'if {alts}; then echo "CHK {cid} active"; else echo "CHK {cid} inactive"; fi')
        elif t == "docker":
            dockers = True
        elif t == "timer":
            unit = name[:-6] if name.endswith(".timer") else name
            lines.append(
                f'a=$(systemctl is-active {unit}.timer 2>/dev/null | head -1); '
                f'n=$(systemctl show -p NextElapseUSecRealtime --value {unit}.timer 2>/dev/null); '
                f'l=$(systemctl show -p LastTriggerUSec --value {unit}.timer 2>/dev/null); '
                f'r=$(systemctl show -p Result --value {unit}.service 2>/dev/null); '
                f'n=$([ -n "$n" ] && date -d "$n" +%s 2>/dev/null || echo 0); l=$([ -n "$l" ] && date -d "$l" +%s 2>/dev/null || echo 0); '
                f'echo "TIMER {name} ${{a:-unknown}} $n $l ${{r:-unknown}}"')
    if dockers:
        lines.append("docker ps --format 'DOCKER {{.Names}}|{{.Status}}' 2>/dev/null")
    return "\n".join(lines) + "\n"


def build_transfers(transfers):
    """Shell-Zeilen, die eine laufende Uebertragung (Sicherung) an ihrem Prozess erkennen. `match` ist ein ERE aus der eigenen topology.json
    und beginnt mit einem Buchstaben; der wird geklammert, damit die Suche sich nicht selbst findet."""
    lines = []
    for t in transfers:
        tid, pat = str(t.get("id", "")), str(t.get("match", ""))
        if not _NAME_OK.fullmatch(tid) or not pat[:1].isalnum():
            continue
        muster = shlex.quote(f"[{pat[0]}]{pat[1:]}")
        lines.append(f"if ps -eo args= 2>/dev/null | grep -E -- {muster} >/dev/null; then echo 'XFER {tid}'; fi")
    return "".join(line + "\n" for line in lines)


XFER_NACH = 90          # so lange bleibt eine beendete Uebertragung noch zu sehen (Sekunden)


def containers_shown(node, docker):
    """Container fuer die Anzeige. Absichtlich abgeschaltete (node["aus_absicht"]) fehlen, solange sie nicht laufen."""
    off = node.get("aus_absicht") or ()
    return [{"name": k, "status": v} for k, v in sorted(docker.items()) if k not in off or v.startswith("Up")]


class HostMonitor(threading.Thread):
    def __init__(self, nid, node, state, cfg, transfers=()):
        super().__init__(daemon=True, name=f"host-{nid}")
        self.nid, self.node, self.state, self.cfg = nid, node, state, cfg
        self.probe = node.get("probe", {})
        self.prev_cpu = None
        self.prev_net = None
        self.tick = 0
        self.windows_local = self.probe.get("type") == "local" and sys.platform == "win32"
        self.win = winstats.WindowsLocal() if self.windows_local else None
        if self.windows_local:
            self.extra = "x" if winstats.wants_extra(node.get("components", [])) else ""      # nur: gibt es etwas zu pruefen
        else:
            self.extra = build_extra(node.get("components", [])) + build_transfers(transfers)
        self.xfer_now, self.xfer_seen = [], {}
        self.stop = threading.Event()

    # --- Aufrufe ------------------------------------------------------------------------------------------------
    def _ssh_opts(self):
        rt = runtime_dir()
        opts = ["-oBatchMode=yes", "-oConnectTimeout=3"]
        if sys.platform != "win32":      # unter Windows ohne gemeinsame Verbindung (nicht ausprobiert): jede Abfrage meldet sich neu an
            opts += ["-oControlMaster=auto", f"-oControlPath={rt}/lk-%C", "-oControlPersist=300"]
        if not self.probe.get("proxy"):
            opts.append("-oProxyCommand=none")
        agent = os.path.expanduser(self.cfg.get("ssh_agent") or "")
        if not agent and not os.environ.get("SSH_AUTH_SOCK") and sys.platform != "win32":
            agent = os.path.join(rt, "openssh_agent")          # als Dienst gestartet: Standard-Socket mancher Distributionen
        if agent and os.path.exists(agent):
            opts.append(f"-oIdentityAgent={agent}")
        return opts

    def _run(self, argv, stdin=None, timeout=7):
        # Ausgabe in Datei: ein frisch gestarteter ControlPersist-Master haelt sonst die Pipe offen
        out = os.path.join(runtime_dir(), f"laborkarte.res.{os.getpid()}.{self.nid}")
        try:
            with open(out, "wb") as fo:
                kw = {"input": stdin} if stdin is not None else {"stdin": subprocess.DEVNULL}
                p = subprocess.run(argv, stdout=fo, stderr=subprocess.DEVNULL, timeout=timeout, **no_window(), **kw)
            with open(out, "r", errors="replace") as f:
                return p.returncode, f.read()
        except Exception:
            return 255, ""

    def _ping(self, addr):
        return ping_ms(addr) is not None

    def fetch(self, with_extra):
        t = self.probe.get("type")
        script = BASE_SCRIPT + (self.extra if with_extra else "")
        if t == "local" and self.windows_local:
            try:
                return 0, self.win.collect(self.node.get("components", []) if with_extra else None)
            except Exception:
                return 255, ""
        if t == "local":
            return self._run(["bash", "-s"], stdin=script.encode(), timeout=6)
        if t == "ssh":
            return self._run(["ssh", *self._ssh_opts(), self.probe["alias"], "bash -s"], stdin=script.encode(), timeout=8)
        return 255, ""

    # --- Auswertung ---------------------------------------------------------------------------------------------
    def parse(self, text):
        self.xfer_now = []
        m, chk, docker, procs, temps, gpu, timers = {}, {}, {}, [], {}, None, {}
        now = time.time()
        for line in text.splitlines():
            p = line.split()
            if not p:
                continue
            k = p[0]
            try:
                if k == "cpu":
                    vals = list(map(int, p[1:9]))
                    idle, total = vals[3] + vals[4], sum(vals)
                    if self.prev_cpu and total > self.prev_cpu[1]:
                        dt, di = total - self.prev_cpu[1], idle - self.prev_cpu[0]
                        m["cpu"] = round(clamp(100.0 * (dt - di) / dt, 0, 100), 1)
                    self.prev_cpu = (idle, total)
                elif k == "MemTotal:":
                    m["ram_total"] = int(p[1]) // 1024
                elif k == "MemAvailable:":
                    m["ram_avail"] = int(p[1]) // 1024
                elif k == "SwapTotal:":
                    m["swap_total"] = int(p[1]) // 1024
                elif k == "SwapFree:":
                    m["swap_free"] = int(p[1]) // 1024
                elif k == "LOAD":
                    m["load"] = [float(x) for x in p[1:4]]
                elif k == "UP":
                    m["uptime"] = int(p[1])
                elif k == "NET":
                    rx, tx = int(p[1]), int(p[2])
                    if self.prev_net and now > self.prev_net[0]:
                        dt = now - self.prev_net[0]
                        m["rx"] = max(0, int((rx - self.prev_net[1]) / dt))
                        m["tx"] = max(0, int((tx - self.prev_net[2]) / dt))
                    self.prev_net = (now, rx, tx)
                elif k == "DISK":
                    m["disk_used"], m["disk_total"] = int(p[1]) // 1024, int(p[2]) // 1024
                elif k == "GPU":
                    g = (int(p[1]), int(p[2]) // 1048576, int(p[3]) // 1048576, int(p[4]) / 1000 if len(p) > 4 and p[4].isdigit() else None)
                    if gpu is None or g[0] > gpu[0] or (g[2] > gpu[2] and g[0] == gpu[0]):
                        gpu = g
                elif k == "TEMP":
                    temps[p[1]] = int(p[2]) / 1000
                elif k == "PS" and len(p) >= 4:
                    procs.append({"cpu": float(p[1]), "mem": float(p[2]), "name": " ".join(p[3:])})
                elif k == "WHO":
                    m["users"] = int(p[1])
                elif k == "CHK" and len(p) >= 2:
                    chk[p[1]] = p[2] if len(p) > 2 else "unknown"
                elif k == "TIMER" and len(p) >= 6:
                    timers[p[1]] = {"active": p[2], "next": int(p[3]), "last": int(p[4]), "res": p[5]}
                elif k == "XFER" and len(p) >= 2:
                    self.xfer_now.append(p[1])
                elif k == "DOCKER":
                    name, _, status = line[7:].partition("|")
                    docker[name] = status
            except (ValueError, IndexError):
                continue
        if "ram_total" in m and "ram_avail" in m:
            m["ram_used"] = m["ram_total"] - m["ram_avail"]
        if gpu:
            m["gpu"], m["vram_used"], m["vram_total"] = gpu[0], gpu[1], gpu[2]
            if gpu[3] is not None:
                m["gpu_temp"] = gpu[3]
        if temps:
            m["temp"] = round(max(temps.values()), 1)
        return m, chk, docker, procs, timers

    def comp_states(self, chk, docker, timers, have_extra):
        """Zustand und Zusatzinfo je Komponente: (states, info)."""
        out, info = {}, {}
        for c in self.node.get("components", []):
            ch = c.get("check") or {}
            t, cid = ch.get("type"), c["id"]
            if t == "self" and self.probe.get("type") == "local":
                out[cid] = "up"            # die Karte selbst: laeuft, solange sie Messwerte liefert (auf jedem System gleich)
            elif t in ("systemd", "systemd-user", "process"):
                if cid in chk:
                    out[cid] = "up" if chk[cid] == "active" else ("down" if chk[cid] in ("inactive", "failed", "activating", "deactivating") else "unknown")
            elif t == "docker" and have_extra:
                st = docker.get(ch.get("name"))
                out[cid] = "up" if st and st.startswith("Up") else "down"
                info[cid] = {"status": st or "nicht vorhanden"}
            elif t == "timer" and have_extra:
                tm = timers.get(ch.get("name"))
                if tm:
                    out[cid] = "up" if tm["active"] == "active" and tm["res"] in ("success", "unknown") else "down"
                    info[cid] = {"next": tm["next"], "last": tm["last"], "res": tm["res"]}
        return out, info

    def run(self):
        nid, t = self.nid, self.probe.get("type")
        may_off = bool(self.node.get("may_be_off"))
        ping_addr = self.probe.get("ping")
        last_extra = 0.0
        while not self.stop.is_set():
            t0 = time.time()
            try:
                up = True
                if t == "ssh" and ping_addr:
                    up = self._ping(ping_addr)
                if not up:
                    self.prev_cpu = self.prev_net = None
                    self.state.set_state(nid, "off" if may_off else "down", "Ping ohne Antwort")
                    self.xfer_seen = {}
                    self.state.update(nid, metrics={}, comp={}, compinfo={}, xfer=[])
                    self.state.clear_alert(f"ssh:{nid}")
                    if not may_off:
                        self.state.set_alert(f"down:{nid}", "error", f"{self.node['label']} nicht erreichbar", "Ping ohne Antwort")
                else:
                    self.state.clear_alert(f"down:{nid}")
                    with_extra = bool(self.extra) and (t0 - last_extra > 15)
                    rc, out = self.fetch(with_extra)
                    if not out.strip():
                        self.fehlschlaege = getattr(self, "fehlschlaege", 0) + 1
                        if self.fehlschlaege >= 2:
                            self.prev_cpu = self.prev_net = None
                            self.xfer_seen = {}
                            self.state.update(nid, metrics={}, comp={}, compinfo={}, xfer=[])
                        self.state.set_state(nid, "warn", "Anmeldung/Abfrage fehlgeschlagen")
                        self.state.set_alert(f"ssh:{nid}", "warn", f"{self.node['label']}: keine Messwerte", "Rechner antwortet auf Ping, aber die Abfrage per SSH schlug fehl")
                    else:
                        if getattr(self, "fehlschlaege", 0) >= 2:
                            last_extra = 0                      # die Bauteile gleich wieder mitholen
                            with_extra = False
                        self.fehlschlaege = 0
                        self.state.clear_alert(f"ssh:{nid}")
                        m, chk, docker, procs, timers = self.parse(out)
                        if with_extra:
                            last_extra = t0
                            comp, cinfo = self.comp_states(chk, docker, timers, True)
                            self.xfer_seen.update({i: t0 for i in self.xfer_now})
                            self.state.update(nid, comp=comp, compinfo=cinfo, xfer=sorted(i for i, t in self.xfer_seen.items() if t0 - t < XFER_NACH))
                        if "cpu" in m or self.prev_cpu:
                            self.state.merge_metrics(nid, m)
                        if procs:
                            self.state.update(nid, detail={**self.state.nodes[nid]["detail"], "procs": procs})
                        if docker or with_extra:
                            d = dict(self.state.nodes[nid]["detail"])
                            if docker:
                                d["docker"] = containers_shown(self.node, docker)
                            self.state.update(nid, detail=d)
                        cur = self.state.nodes[nid]["metrics"]
                        warn = None
                        if cur.get("disk_total") and cur.get("disk_used", 0) / cur["disk_total"] > 0.9:
                            warn = f"Platte zu {100 * cur['disk_used'] // cur['disk_total']} % voll"
                        self.state.set_state(nid, "warn" if warn else "on", warn or "")
                        if warn:
                            self.state.set_alert(f"disk:{nid}", "warn", f"{self.node['label']}: Platte fast voll", warn)
                        else:
                            self.state.clear_alert(f"disk:{nid}")
                        rt = cur
                        ram = 100.0 * rt["ram_used"] / rt["ram_total"] if rt.get("ram_total") and "ram_used" in rt else None
                        self.state.push_history(nid, (time.time(), rt.get("cpu"), ram, rt.get("gpu"), rt.get("rx"), rt.get("tx")))
            except Exception as e:  # nie den Sammler beenden
                self.state.set_state(nid, "warn", f"Sammler-Fehler: {type(e).__name__}")
            self.stop.wait(max(0.5, 3.0 - (time.time() - t0)))
