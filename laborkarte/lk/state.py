"""Gemeinsamer Zustand: Knoten, Verlaeufe, Alarme."""
import threading
import time
from collections import deque


class State:
    def __init__(self, topo, bus):
        self.topo = topo
        self.bus = bus
        self.lock = threading.RLock()
        # dynamischer Teil je Knoten
        self.nodes = {nid: {"state": "unknown", "since": time.time(), "metrics": {}, "detail": {}, "comp": {}, "compinfo": {}, "xfer": [], "msg": ""}
                      for nid in topo.nodes}
        self.history = {nid: deque(maxlen=900) for nid in topo.nodes}   # (t, cpu, ram%, gpu, rx/s, tx/s, ms)
        self.alerts = {}      # key -> {severity,title,text,since}
        self.jobs_provider = None   # Funktion -> Liste Job-Zusammenfassungen

    def set_state(self, nid, state, msg=""):
        with self.lock:
            n = self.nodes[nid]
            if n["state"] != state:
                old = n["state"]
                n["state"] = state
                n["since"] = time.time()
                n["msg"] = msg
                if old != "unknown":
                    self.bus.publish({"type": "node", "t": time.time(), "node": nid, "from": old, "to": state, "msg": msg})
            else:
                n["msg"] = msg

    def update(self, nid, **kw):
        with self.lock:
            self.nodes[nid].update(kw)

    def merge_metrics(self, nid, m):
        with self.lock:
            self.nodes[nid]["metrics"].update(m)

    def push_history(self, nid, row):
        with self.lock:
            self.history[nid].append(row)

    def set_alert(self, key, severity, title, text):
        with self.lock:
            cur = self.alerts.get(key)
            if cur and cur["severity"] == severity and cur["text"] == text:
                return
            self.alerts[key] = {"key": key, "severity": severity, "title": title, "text": text,
                                "since": cur["since"] if cur else time.time()}

    def clear_alert(self, key):
        with self.lock:
            self.alerts.pop(key, None)

    def snapshot_nodes(self):
        with self.lock:
            out = {}
            for nid, n in self.nodes.items():
                out[nid] = {"state": n["state"], "since": n["since"], "msg": n["msg"], "metrics": dict(n["metrics"]),
                            "detail": dict(n["detail"]), "comp": dict(n["comp"]), "compinfo": dict(n["compinfo"]), "xfer": list(n.get("xfer", []))}
            return out

    def alert_list(self):
        with self.lock:
            order = {"error": 0, "warn": 1, "info": 2}
            return sorted(self.alerts.values(), key=lambda a: (order.get(a["severity"], 3), a["since"]))
