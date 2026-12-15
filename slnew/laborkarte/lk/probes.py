"""Erreichbarkeitspruefungen: HTTPS (Latenz, Zertifikat), DNS, Ping, Drucker-Statusdatei sowie eigene Befehle
("sources" der Konfiguration) fuer Plattenbelegung und Testgeraete. Die Netzpruefungen senden keine Zugangsdaten."""
import os
import re
import socket
import ssl
import subprocess
import sys
import threading
import time
from http.client import HTTPSConnection
from urllib.parse import urlparse

from .paths import expand
from .util import no_window, runtime_dir


def https_probe(url, timeout=6):
    u = urlparse(url)
    host, port = u.hostname, u.port or 443
    t0 = time.time()
    ctx = ssl.create_default_context()
    out = {"ok": False}
    try:
        ip = socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)[0][4][0]
        t1 = time.time()
        conn = HTTPSConnection(host, port, timeout=timeout, context=ctx)
        conn.connect()
        t2 = time.time()
        cert = conn.sock.getpeercert()
        if cert and cert.get("notAfter"):
            out["cert_days"] = int((ssl.cert_time_to_seconds(cert["notAfter"]) - time.time()) // 86400)
        conn.request("GET", u.path or "/", headers={"User-Agent": "laborkarte/1.0 (status check)", "Accept": "*/*"})
        r = conn.getresponse()
        r.read(256)
        t3 = time.time()
        out.update(ok=True, status=r.status, ip=ip, ms=int((t3 - t0) * 1000), dns_ms=int((t1 - t0) * 1000),
                   tls_ms=int((t2 - t1) * 1000), ttfb_ms=int((t3 - t2) * 1000))
        conn.close()
    except Exception as e:
        out.update(error=type(e).__name__, ms=int((time.time() - t0) * 1000))
    return out


def dns_probe(name):
    t0 = time.time()
    try:
        ips = sorted({a[4][0] for a in socket.getaddrinfo(name, None)})
        return {"ok": True, "ms": int((time.time() - t0) * 1000), "ips": ips[:4]}
    except Exception as e:
        return {"ok": False, "error": type(e).__name__}


def ping_argv(addr, platform=None):
    """Ein Ping, eine Sekunde Wartezeit. Windows: -n Anzahl, -w Millisekunden; Linux: -c Anzahl, -W Sekunden."""
    if (platform or sys.platform) == "win32":
        return ["ping", "-n", "1", "-w", "1000", addr]
    return ["ping", "-c1", "-W1", addr]


_PING_TIME = re.compile(r"[=<]\s*(\d+(?:[.,]\d+)?)\s*ms", re.I)


def parse_ping(returncode, text, platform=None):
    """Antwortzeit in ms, None ohne Antwort. Windows meldet auch "Zielhost nicht erreichbar" mit Rueckgabewert 0, eine
    echte Antwort erkennt man dort an "TTL=" (in jeder Sprache gleich); "<1ms" zaehlt als 0.5."""
    win = (platform or sys.platform) == "win32"
    if returncode != 0 or (win and "ttl=" not in text.lower()):
        return None
    m = _PING_TIME.search(text)
    if not m:
        return 0.0
    return 0.5 if text[m.start()] == "<" else float(m.group(1).replace(",", "."))


def ping_ms(addr):
    try:
        r = subprocess.run(ping_argv(addr), capture_output=True, timeout=3, stdin=subprocess.DEVNULL, **no_window())
        return parse_ping(r.returncode, r.stdout.decode("utf-8", "replace"))
    except Exception:
        return None


DEVICE_FRESH_S = 900          # ab 15 Minuten ohne Meldung gilt ein Geraet als stumm


def parse_devices(text):
    """Zeilen 'DEV kennung|gruppe|ausfuehrung|unixzeit' aus der Quelle "devices"."""
    out = {}
    for line in text.splitlines():
        if not line.startswith("DEV "):
            continue
        p = line[4:].split("|")
        if len(p) == 4 and p[3].isdigit():
            out[p[0]] = {"group": p[1], "edition": p[2], "seen": int(p[3])}
    return out


def node_devices(node, devices, host_state, now):
    """Testgeraete eines Knotens: feste Kennungen ('vdevices') oder alle einer Gruppe ('vdev_group')."""
    wanted = list(node.get("vdevices") or [])
    group = node.get("vdev_group")
    if group:
        ids = sorted(i for i, d in (devices or {}).items() if d["group"] == group)
        wanted += [{"id": i, "name": f"Testgerät {k}"} for k, i in enumerate(ids, 1)]
    out = []
    for w in wanted:
        d = (devices or {}).get(w["id"])
        seen = d["seen"] if d else None
        if host_state == "off":
            state = "off"                      # der Rechner ist aus, also auch seine Testgeraete
        elif devices is None:
            state = "unknown"
        elif seen and now - seen <= DEVICE_FRESH_S:
            state = "up"
        else:
            state = "off" if node.get("probe", {}).get("type") == "devices" else "silent"
        out.append({"name": w["name"], "state": state, "seen": seen})
    return out


class ProbeRunner(threading.Thread):
    """Fuehrt https/dns/ping/printer/disk-Pruefungen der Knoten und Komponenten regelmaessig aus."""

    def __init__(self, topo, state, cfg):
        super().__init__(daemon=True, name="probes")
        self.topo, self.state, self.cfg = topo, state, cfg
        self.stop = threading.Event()
        self.last = {}
        self.devices, self.devices_at, self._fetching = None, 0.0, False

    # --- eigene Befehle ---------------------------------------------------------------------------------------
    def run_source(self, name, timeout=25):
        """Ausgabe des in der Konfiguration unter "sources" hinterlegten Befehls (Liste, ohne Shell); None ohne Eintrag."""
        argv = (self.cfg.get("sources") or {}).get(name)
        if not argv or not isinstance(argv, list):
            return None
        out = os.path.join(runtime_dir(), f"laborkarte.src.{os.getpid()}.{threading.get_ident()}")
        with open(out, "wb") as fo:
            subprocess.run([os.path.expanduser(str(a)) for a in argv], stdout=fo, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, timeout=timeout, **no_window())
        with open(out, encoding="utf-8", errors="replace") as f:
            return f.read()

    # --- Testgeraete ------------------------------------------------------------------------------------------
    def _fetch_devices(self):
        try:
            found = parse_devices(self.run_source("devices") or "")
            if found:
                self.devices, self.devices_at = found, time.time()
        except Exception:
            pass
        finally:
            self._fetching = False

    def devices_step(self, now):
        nodes = [(nid, n) for nid, n in self.topo.nodes.items() if n.get("vdevices") or n.get("vdev_group")]
        if not nodes:
            return
        if not self._fetching and now - self.last.get("_dev", 0) > 60:
            self.last["_dev"], self._fetching = now, True
            threading.Thread(target=self._fetch_devices, daemon=True).start()
        known = self.devices if now - self.devices_at < 600 else None      # veraltete Antwort nicht als Zustand ausgeben
        for nid, n in nodes:
            feed = n.get("probe", {}).get("type") == "devices"
            rows = node_devices(n, known, None if feed else self.state.nodes[nid]["state"], now)
            self.state.update(nid, detail={**self.state.nodes[nid]["detail"], "vdev": rows})
            if feed:
                seen = max((r["seen"] or 0 for r in rows), default=0)
                if known is None:
                    self.state.set_state(nid, "unknown", "keine Gerätedaten")
                elif any(r["state"] == "up" for r in rows):
                    self.state.set_state(nid, "on", "meldet sich")
                else:
                    self.state.set_state(nid, "off", "meldet sich nicht")
                self.state.update(nid, detail={**self.state.nodes[nid]["detail"], "seen": seen or None})

    def run(self):
        while not self.stop.is_set():
            now = time.time()
            for nid, n in self.topo.nodes.items():
                pr = n.get("probe", {})
                t = pr.get("type")
                try:
                    if t in ("https", "dns") and now - self.last.get(nid, 0) > 45:
                        self.last[nid] = now
                        self.node_web(nid, n, pr)
                    elif t == "ping" and now - self.last.get(nid, 0) > 5:
                        self.last[nid] = now
                        self.node_ping(nid, n, pr)
                    elif t == "printer":
                        self.node_printer(nid, n)
                    elif t == "disk" and now - self.last.get(nid, 0) > 120:
                        self.last[nid] = now
                        self.node_disk(nid, n, pr)
                    for c in n.get("components", []):
                        pr2 = c.get("probe") or (c.get("check") if (c.get("check") or {}).get("type") == "https" else None)
                        if pr2 and now - self.last.get(c["id"], 0) > 60:
                            self.last[c["id"]] = now
                            r = https_probe(pr2["url"])
                            r["good"] = bool(r.get("ok") and r.get("status") in pr2.get("expect", [200]))
                            det = dict(self.state.nodes[nid]["detail"])
                            pc = dict(det.get("probe_comp", {}))
                            pc[c["id"]] = r
                            det["probe_comp"] = pc
                            self.state.update(nid, detail=det)
                except Exception:
                    pass
            try:
                self.devices_step(now)
            except Exception:
                pass
            self.stop.wait(1.0)

    def node_web(self, nid, n, pr):
        if pr["type"] == "https":
            r = https_probe(pr["url"])
            ok = r.get("ok") and r.get("status") in pr.get("expect", [200])
            self.state.update(nid, detail={**self.state.nodes[nid]["detail"], "probe": r, "url": pr["url"]})
            self.state.merge_metrics(nid, {"ms": r.get("ms")} if r.get("ms") is not None else {})
            self.state.push_history(nid, (time.time(), None, None, None, None, None, r.get("ms")))
            if ok:
                self.state.set_state(nid, "on", f"HTTP {r.get('status')} in {r['ms']} ms")
                self.state.clear_alert(f"down:{nid}")
                days = r.get("cert_days")
                if days is not None and days < 14:
                    self.state.set_alert(f"cert:{nid}", "warn", f"{n['label']}: Zertifikat laeuft ab", f"noch {days} Tage")
                else:
                    self.state.clear_alert(f"cert:{nid}")
            else:
                msg = r.get("error") or f"HTTP {r.get('status')}"
                self.state.set_state(nid, "down", msg)
                self.state.set_alert(f"down:{nid}", "error", f"{n['label']} nicht erreichbar", msg)
        else:
            r = dns_probe(pr["name"])
            self.state.update(nid, detail={**self.state.nodes[nid]["detail"], "probe": r})
            if r.get("ok"):
                self.state.set_state(nid, "on", f"DNS {r['ms']} ms")
                self.state.merge_metrics(nid, {"ms": r["ms"]})
            else:
                self.state.set_state(nid, "down", r.get("error", "DNS-Fehler"))

    def node_ping(self, nid, n, pr):
        ms = ping_ms(pr["addr"])
        may_off = bool(n.get("may_be_off"))
        if ms is None:
            self.state.set_state(nid, "off" if may_off else "down", "Ping ohne Antwort")
            self.state.merge_metrics(nid, {"ms": None})
            if not may_off:
                self.state.set_alert(f"down:{nid}", "error", f"{n['label']} nicht erreichbar", "Ping ohne Antwort")
        else:
            self.state.set_state(nid, "on", f"Ping {ms:.1f} ms")
            self.state.merge_metrics(nid, {"ms": ms})
            self.state.clear_alert(f"down:{nid}")
            self.state.push_history(nid, (time.time(), None, None, None, None, None, ms))

    def node_printer(self, nid, n):
        # Eine Zeile, die ein eigenes Programm schreibt (Format siehe README), oder "aus" bzw. "fehler"
        path = expand(self.cfg.get("printer_status_file") or "")
        try:
            with open(path, encoding="utf-8", errors="replace") as f:
                raw = f.read().strip()
            age = time.time() - os.stat(path).st_mtime
        except OSError:
            self.state.set_state(nid, "unknown", "keine Druckerdaten")
            return
        if age > 30:
            self.state.set_state(nid, "unknown", "Druckerdaten veraltet")
            return
        if raw == "aus":
            self.state.set_state(nid, "off", "aus")
            self.state.merge_metrics(nid, {})
            self.state.update(nid, detail={})
            self.state.clear_alert("printer:err")
            return
        if raw == "fehler":
            self.state.set_state(nid, "warn", "keine Verbindung (MQTT)")
            return
        p = raw.split("|")
        try:
            d = {"gcode_state": p[1], "percent": int(p[2]), "layer": int(p[3]), "layers": int(p[4]), "remaining_min": int(p[5]),
                 "nozzle": int(p[6]), "nozzle_target": int(p[7]), "bed": int(p[8]), "bed_target": int(p[9]),
                 "file": p[10] if len(p) > 10 else "", "error": int(p[11]) if len(p) > 11 and p[11].lstrip("-").isdigit() else 0}
        except (ValueError, IndexError):
            return
        self.state.update(nid, detail={"printer": d})
        self.state.merge_metrics(nid, {"cpu": None})
        busy = d["gcode_state"] in ("RUNNING", "PREPARE")
        if d["error"]:
            self.state.set_state(nid, "down", f"Druckfehler {d['error']}")
            self.state.set_alert("printer:err", "error", "Drucker meldet Fehler", f"print_error {d['error']} ({d['gcode_state']})")
        else:
            self.state.set_state(nid, "on", {"RUNNING": f"druckt {d['percent']} %", "PAUSE": "pausiert", "FINISH": "fertig", "IDLE": "bereit"}.get(d["gcode_state"], d["gcode_state"].lower()))
            self.state.clear_alert("printer:err")
        self.state.nodes[nid]["metrics"]["busy"] = busy
        self.state.nodes[nid]["metrics"]["progress"] = d["percent"] if busy else None

    def node_disk(self, nid, n, pr):
        """Belegung aus der Ausgabe von "df -Pm" (Kopfzeile, dann: Name, gesamt, belegt in MB)."""
        try:
            text = self.run_source(pr.get("source", ""))
            if text is None:
                self.state.set_state(nid, "unknown", "keine Quelle eingerichtet")
                return
            f = text.splitlines()[1].split()
            used, total = int(f[2]), int(f[1])
            self.state.merge_metrics(nid, {"disk_used": used, "disk_total": total})
            self.state.set_state(nid, "on", f"{used / 1024:.0f} von {total / 1024:.0f} GB belegt")
            if used / total > 0.9:
                self.state.set_alert(f"full:{nid}", "warn", f"{n['label']} fast voll", f"{100 * used // total} % belegt")
            else:
                self.state.clear_alert(f"full:{nid}")
        except Exception:
            self.state.set_state(nid, "warn", "Abfrage fehlgeschlagen")
