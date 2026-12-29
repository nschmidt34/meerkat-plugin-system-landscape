"""Eigene Inhaltsseite je Komponente: ein paar Angaben zu genau diesem Dienst, erst auf Anfrage und nur ueber feste Befehle.
Keine Protokolle, keine Befehlszeilen, keine Umgebungsvariablen (dort koennen Geheimnisse stehen)."""
import threading
import time

from .hosts import _NAME_OK, HostMonitor

_DOCKER = "docker inspect -f 'I|{{.Config.Image}}|{{.State.Status}}|{{.State.StartedAt}}|{{.RestartCount}}|{{.HostConfig.RestartPolicy.Name}}' NAME 2>/dev/null; docker stats --no-stream --format 'S|{{.CPUPerc}}|{{.MemUsage}}' NAME 2>/dev/null"
_PROPS = "Description,ActiveState,SubState,ActiveEnterTimestamp,MemoryCurrent,NRestarts,UnitFileState"


def script(check):
    """Shell-Zeilen fuer eine Pruefung, oder None. Namen mit anderen Zeichen werden nie in ein Skript gesetzt."""
    t, name = check.get("type"), str(check.get("name", ""))
    names = name.split("|") if t == "process" else [name]
    if not all(_NAME_OK.fullmatch(x) for x in names):
        return None
    if t == "docker":
        return _DOCKER.replace("NAME", name) + "\n"
    if t in ("systemd", "systemd-user"):
        return (f'export XDG_RUNTIME_DIR=/run/user/$(id -u); S=; [ "$(systemctl is-active {name} 2>/dev/null)" = active ] || '
                f'{{ [ "$(systemctl --user is-active {name} 2>/dev/null)" = active ] && S=--user; }}; systemctl $S show {name} -p {_PROPS}\n')
    if t == "process":
        pat = "|".join(n.lower()[:15] for n in names)
        return f"ps -eo pcpu=,rss=,etimes=,comm= | awk 'tolower($4) ~ /^({pat.replace('.', '[.]')})$/'\n"
    return None


def _dur(sec):
    sec = int(sec)
    d, h, m = sec // 86400, sec % 86400 // 3600, sec % 3600 // 60
    return f"{d} Tage {h} h" if d else f"{h} h {m} min" if h else f"{m} min"


def _mib(n):
    return f"{n / 1048576:.0f} MB"


def rows(kind, out):
    """Ausgabe des Skripts -> [[Bezeichnung, Wert]]."""
    res = []
    lines = [x for x in out.splitlines() if x.strip()]
    if kind == "docker":
        for line in lines:
            f = line.split("|")
            if f[0] == "I" and len(f) >= 6:
                res += [["Abbild", f[1]], ["Zustand", f[2]], ["Gestartet", f[3][:16].replace("T", " ") + " UTC"], ["Neustarts", f[4]], ["Neustart-Regel", f[5] or "keine"]]
            elif f[0] == "S" and len(f) >= 3:
                res += [["Prozessor", f[1]], ["Arbeitsspeicher", f[2]]]
    elif kind in ("systemd", "systemd-user"):
        p = dict(x.split("=", 1) for x in lines if "=" in x)
        if p.get("Description"):
            res.append(["Beschreibung", p["Description"]])
        if p.get("ActiveState"):
            res.append(["Zustand", f"{p['ActiveState']} ({p.get('SubState', '')})"])
        if p.get("ActiveEnterTimestamp"):
            res.append(["Läuft seit", p["ActiveEnterTimestamp"]])
        if p.get("MemoryCurrent", "").isdigit() and int(p["MemoryCurrent"]) < 1 << 60:
            res.append(["Arbeitsspeicher", _mib(int(p["MemoryCurrent"]))])
        if p.get("NRestarts"):
            res.append(["Neustarts", p["NRestarts"]])
        if p.get("UnitFileState"):
            res.append(["Start beim Hochfahren", "ja" if p["UnitFileState"] == "enabled" else p["UnitFileState"]])
    elif kind == "process":
        cpu = rss = age = n = 0
        for line in lines:
            f = line.split()
            try:
                cpu, rss, age, n = cpu + float(f[0]), rss + int(f[1]) * 1024, max(age, int(f[2])), n + 1
            except (ValueError, IndexError):
                continue
        res = [["Prozesse", str(n)], ["Prozessor", f"{cpu:.1f} %"], ["Arbeitsspeicher", _mib(rss)], ["Läuft seit", _dur(age)]] if n else [["Prozesse", "läuft nicht"]]
    return res


class Components:
    def __init__(self, topo, state, cfg):
        self.topo, self.state, self.cfg = topo, state, cfg
        self.cache, self.lock = {}, threading.Lock()
        self.ask_machines = True

    def detail(self, cid):
        found = next(((nid, c) for nid, n in self.topo.nodes.items() for c in n.get("components", []) if c["id"] == cid), None)
        if not found:
            return None
        nid, c = found
        with self.lock:
            hit = self.cache.get(cid)
            if hit and time.time() - hit["t"] < 8:
                return hit
            data = {"id": cid, "node": nid, "t": time.time(), **self._ask(nid, c)}
            self.cache[cid] = data
            return data

    def _ask(self, nid, c):
        node, check = self.topo.nodes[nid], c.get("check") or {}
        kind, how = check.get("type"), node.get("probe", {}).get("type")
        live = self.state.snapshot_nodes().get(nid, {})
        info = (live.get("compinfo") or {}).get(c["id"]) or {}
        if self.ask_machines and how in ("local", "ssh") and live.get("state") in ("on", "warn") and (live.get("detail") or {}).get("os") != "Windows":
            text = script(check)
            if text:
                mon = HostMonitor(nid + ".detail", node, self.state, self.cfg)          # eigener Name: eigene Ergebnisdatei
                argv = ["bash", "-s"] if how == "local" else ["ssh", *mon._ssh_opts(), node["probe"]["alias"], "bash -s"]
                _, out = mon._run(argv, stdin=text.encode(), timeout=12)
                got = rows(kind, out)
                if got:
                    return {"rows": got, "source": "gerade abgefragt"}
        res = []
        if info.get("status"):
            res.append(["Container", info["status"]])
        for key, label in (("last", "Zuletzt gelaufen"), ("next", "Nächster Lauf")):
            if info.get(key):
                sec = info[key] / 1e6 if info[key] > 1e12 else info[key]
                res.append([label, time.strftime("%d.%m.%Y %H:%M", time.localtime(sec))])
        if info.get("res"):
            res.append(["Ergebnis", {"success": "erfolgreich", "unknown": "unbekannt"}.get(info["res"], info["res"])])
        return {"rows": res, "source": "aus der laufenden Überwachung" if res else "keine Messwerte für dieses Bauteil"}
