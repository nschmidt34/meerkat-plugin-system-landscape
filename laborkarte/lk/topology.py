"""Topologie laden, Routen berechnen, Rechner in Befehlen erkennen."""
import fnmatch
import json
import re
from collections import deque

# Nur Befehle, die ueberhaupt ins Netz gehen koennen, werden nach Rechnernamen durchsucht ("command_words" ergaenzt eigene).
_NETWORK_WORDS = ["ssh", "scp", "sftp", "rsync", "ping", "curl", "wget", "nc", "ncat", "wakeonlan", "etherwake", "git", "gh", "docker",
                  "mosquitto\\w*"]
_ID_OK = re.compile(r"^[A-Za-z0-9_.\-]+$")


class Topology:
    def __init__(self, path):
        with open(path, encoding="utf-8-sig") as f:
            self.raw = json.load(f)
        self.nodes = {n["id"]: n for n in self.raw["nodes"]}
        self.edges = self.raw["edges"]
        # Uebertragungen, die die Karte am Prozess erkennt (Sicherungen): {"id", "on": Knoten, "match": ERE, "chain": [Knoten..], "label"}
        ids = {n["id"] for n in self.raw["nodes"]}
        self.transfers = [t for t in self.raw.get("transfers", []) if isinstance(t, dict) and t.get("on") in ids
                          and isinstance(t.get("chain"), list) and len(t["chain"]) > 1 and all(c in ids for c in t["chain"])]
        self.home = self.raw.get("home", "nb")          # der Rechner, auf dem Claude Code und diese Karte laufen
        if self.home not in self.nodes or self.nodes[self.home].get("kind") == "claude":
            raise ValueError(f'{path}: "home" muss auf einen Rechner-Knoten zeigen (nicht gefunden: {self.home!r})')
        zones = {z["id"] for z in self.raw["zones"]}
        for n in self.raw["nodes"]:
            missing = [k for k in ("kind", "label", "zone", "pos") if k not in n]
            if missing or n["zone"] not in zones:
                raise ValueError(f'{path}: Knoten {n.get("id")!r}: ' + (f"es fehlt {', '.join(missing)}" if missing else f'unbekannte Zone {n["zone"]!r}'))
            for item in [n, *n.get("components", [])]:
                if not _ID_OK.match(str(item.get("id", ""))):
                    raise ValueError(f'{path}: unzulaessige id {item.get("id")!r} (erlaubt: Buchstaben, Ziffern, _ . -)')
        for e in self.edges:
            if e.get("a") not in self.nodes or e.get("b") not in self.nodes:
                raise ValueError(f'{path}: Kante {e.get("a")!r} - {e.get("b")!r} nennt einen unbekannten Knoten')
        if "world" not in self.raw:
            raise ValueError(f'{path}: es fehlt "world"')
        words = _NETWORK_WORDS + [re.escape(w) for w in self.raw.get("command_words", [])]
        self._networkish = re.compile(r"(?<![\w-])(?:" + "|".join(words) + r")(?![\w])|https?://")
        self.tool_targets = self.raw.get("tool_targets", {})
        self._matchers = [(nid, [re.compile(p, re.I) for p in pats]) for nid, pats in self.raw.get("matches", {}).items()
                          if nid in self.nodes]
        self._adj = {}
        for e in self.edges:
            if e.get("type", "link") == "link":
                self._adj.setdefault(e["a"], []).append(e["b"])
                self._adj.setdefault(e["b"], []).append(e["a"])

    def route(self, a, b):
        """Kuerzester Weg ueber Netzwerk-Kanten (Liste von Knoten-IDs, inkl. a und b)."""
        if a == b:
            return [a]
        if a not in self._adj or b not in self._adj:
            return [a, b]
        prev = {a: None}
        q = deque([a])
        while q:
            x = q.popleft()
            for y in self._adj.get(x, ()):
                if y not in prev:
                    prev[y] = x
                    if y == b:
                        q.clear()
                        break
                    q.append(y)
        if b not in prev:
            return [a, b]
        out = [b]
        while prev[out[-1]] is not None:
            out.append(prev[out[-1]])
        return out[::-1]

    def hosts_in_command(self, cmd):
        """Reihenfolge der in einem Shell-Befehl genannten Knoten (ssh nas 'ssh gpubox ..' -> [nas, gpu])."""
        cmd = (cmd or "").split("<<")[0]    # Heredoc-Inhalt (z.B. geschriebene Dateien) nicht auswerten
        if not cmd or not self._networkish.search(cmd):
            return []
        hits = []
        for nid, rxs in self._matchers:
            first = None
            for rx in rxs:
                m = rx.search(cmd)
                if m and (first is None or m.start() < first):
                    first = m.start()
            if first is not None:
                hits.append((first, nid))
        hits.sort()
        return [n for _, n in hits]

    def components_in_command(self, cmd, targets):
        """Komponenten (z.B. 'vm.git'), die ein Befehl auf den genannten Rechnern anspricht."""
        cmd = (cmd or "").split("<<")[0]
        out = []
        for nid in targets:
            for c in self.nodes.get(nid, {}).get("components", []):
                for pat in c.get("match", []):
                    if re.search(pat, cmd, re.I):
                        out.append(c["id"])
                        break
        return out

    def tool_nodes(self, tool):
        for pat, nodes in self.tool_targets.items():
            if fnmatch.fnmatch(tool, pat):
                return [n for n in nodes if n in self.nodes]
        return []

    def public(self):
        """Fuer die Oberflaeche: ohne Pruefdetails mit Adressen/Aliassen."""
        nodes = []
        for n in self.raw["nodes"]:
            d = {k: v for k, v in n.items() if k not in ("probe", "shell")}      # "shell" nennt einen ssh-Namen (lk/shell.py)
            d["components"] = [{k: v for k, v in c.items() if k not in ("check", "match", "probe")} for c in n.get("components", [])]
            d["probe_type"] = n.get("probe", {}).get("type", "none")
            nodes.append(d)
        return {"title": self.raw.get("title", "Labor"), "home": self.home, "world": self.raw["world"], "sworld": self.raw.get("sworld"), "zones": self.raw["zones"],
                "nodes": nodes, "edges": self.edges, "transfers": [{k: t[k] for k in ("id", "on", "chain", "label") if k in t} for t in self.transfers]}
