"""Claude-Sitzungen und Agenten aus den Protokollen (~/.claude/projects/*/*.jsonl, <sitzung>/subagents/agent-*.jsonl).
Liest nur lokale Dateien, liest groessere Dateien nur am Ende, folgt neuen Zeilen. Anzuzeigende Texte werden vorher
durch die Schwaerzung (util.redact) geschickt."""
import glob
import json
import os
import re
import threading
import time
from collections import deque
from datetime import datetime

from .paths import expand
from .util import clean, redact, short

SESSION_ACTIVE_S = 30 * 60      # Sitzung gilt 30 min nach der letzten Zeile als sichtbar
AGENT_ACTIVE_S = 45 * 60
DONE_VISIBLE_S = 10 * 60        # fertige Agenten bleiben 10 min sichtbar
RUN_S = 90                      # juenger als 90 s = laeuft
WINDOW = 600_000                # Anfangsfenster beim ersten Lesen
MAX_READ = 4_000_000
KEEP_EVENTS = 400
TARGET_KEEP_S = 300             # so lange gilt der zuletzt angesprochene Rechner noch als Arbeitsort
MARKS = "ABCDEFGHJKLMNPQRSTUVWXYZ"      # Kennbuchstaben der Sitzungen (ohne I und O)
_NAMED = re.compile(r"^([A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]{1,15})(?:\s*\([^)]*\))?\s*:\s*(.*)$", re.S)


def split_name(desc, meta_name=None):
    """Agentenname aus der Auftragsbeschreibung ("Nora: ..."); ohne Namen -> (None, Beschreibung)."""
    desc = (desc or "").strip()
    m = _NAMED.match(desc)
    if m:
        return m.group(1), m.group(2).strip()
    if meta_name:
        return str(meta_name).strip()[:16], desc
    return None, desc


def read_meta(path):
    try:
        with open(path, encoding="utf-8-sig") as f:
            m = json.load(f)
        return m if isinstance(m, dict) else {}
    except Exception:
        return {}


def _ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except Exception:
        return time.time()


_PLAIN_BASH = [
    (r"\b(pytest|unittest|dotnet test|npm test|ctest|make test)\b|\btest\b", "testet etwas"),
    (r"\b(dotnet build|dotnet publish|cmake|make|cargo build|npm run build|gcc|ninja|build)\b", "baut etwas zusammen"),
    (r"\bgit\b.*\b(commit|push|pull|fetch|clone|merge|rebase|checkout|status|log|diff|add)\b", "arbeitet mit der Code-Verwaltung"),
    (r"\b(rsync|scp|sftp|cp|mv)\b", "kopiert Dateien"),
    (r"\b(curl|wget)\b", "ruft eine Webseite ab"),
    (r"\b(systemctl|journalctl)\b", "prüft einen Dienst"),
    (r"\bdocker\b", "kümmert sich um Programm-Behälter"),
    (r"\bborg|backup", "kümmert sich um Sicherungen"),
    (r"\b(sleep|until|wait)\b", "wartet auf etwas"),
    (r"\b(cat|ls|head|tail|grep|sed|awk|find|stat|du|df|wc|jq|stat)\b", "schaut sich Dateien an"),
    (r"\b(python3?|node)\b", "führt ein Programm aus"),
]
_PLAIN_TOOL = {"Read": "liest eine Datei", "Grep": "sucht in Dateien", "Glob": "sucht in Dateien", "Edit": "schreibt an einer Datei",
               "Write": "schreibt an einer Datei", "NotebookEdit": "schreibt an einer Datei", "WebFetch": "ruft eine Webseite ab",
               "WebSearch": "recherchiert im Internet", "Agent": "beauftragt einen Helfer", "Task": "beauftragt einen Helfer",
               "SendMessage": "spricht sich mit einem Helfer ab", "TodoWrite": "plant die nächsten Schritte"}
_PLAIN_KIND = {"api": "denkt nach", "say": "schreibt", "prompt": "bekommt einen neuen Auftrag", "done": "ist fertig", "notify": "meldet etwas"}


def plain_tool(name, inp):
    """Alltagssprache fuer einen Werkzeugaufruf (ohne Rechnernamen)."""
    if name == "Bash":
        cmd = (inp.get("command") or "").split("<<")[0].lower()
        for pat, txt in _PLAIN_BASH:
            if re.search(pat, cmd):
                return txt
        return "führt einen Befehl aus"
    if name.startswith("mcp__claude-in-chrome") or name.startswith("mcp__Claude_Browser"):
        return "bedient den Browser"
    return _PLAIN_TOOL.get(name, "arbeitet")


class Job:
    def __init__(self, jid, kind, sid, path):
        self.id, self.kind, self.sid, self.path = jid, kind, sid, path
        self.name = "Claude" if kind == "session" else "Agent"
        self.title = ""
        self.task = ""
        self.brief = ""
        self.parent = "s:" + sid if kind == "agent" else None
        self.parent_fixed = False       # Herkunft steht sicher fest (aus den Metadaten)
        self.parent_name = ""
        self.tuid = None
        self.model = ""
        self.agent_type = ""
        self.depth = 0
        self.background = False
        self.started = None
        self.last_ts = 0.0
        self.file_mtime = 0.0
        self.finished = False
        self.stopped = False        # von aussen abgebrochen (TaskStop, Esc)
        self.tools = 0
        self.tok_in = 0
        self.tok_out = 0
        self.targets = []
        self.targets_ts = 0.0
        self.comps = []
        self.current = ""
        self.doing = ""
        self.events = deque(maxlen=KEEP_EVENTS)
        self.pending = {}
        self.seen_msgs = set()
        self.recent_tools = deque(maxlen=60)
        self.eid = 0

    def state(self, now):
        if self.finished:
            return "done"
        age = now - self.last_ts if self.last_ts else 9999
        if age < RUN_S or any(now - p["t"] < 1800 for p in self.pending.values()):
            return "run"
        return "wait"

    def visible(self, now):
        if self.kind == "agent" and self.finished:
            return now - max(self.last_ts, self.file_mtime) < DONE_VISIBLE_S
        lim = SESSION_ACTIVE_S if self.kind == "session" else AGENT_ACTIVE_S
        return now - max(self.last_ts, self.file_mtime) < lim

    def summary(self, now):
        rate = sum(1 for t in self.recent_tools if now - t < 60)
        label = self.title if self.kind == "session" and self.title else (f"Sitzung {self.sid[:4]}" if self.kind == "session" else self.name)
        return {"id": self.id, "kind": self.kind, "sid": self.sid, "name": self.name, "label": label, "title": self.title,
                "task": short(self.task, 200), "parent": self.parent, "state": self.state(now), "model": self.model,
                "age": int(now - self.last_ts) if self.last_ts else None, "started": self.started, "tools": self.tools,
                "tok_in": self.tok_in, "tok_out": self.tok_out, "targets": self.targets, "comps": self.comps, "current": self.current, "doing": self.doing,
                "pending": len(self.pending), "rate": rate, "background": self.background, "agent_type": self.agent_type,
                "depth": self.depth}


class ClaudeWatcher(threading.Thread):
    def __init__(self, topo, bus, cfg):
        super().__init__(daemon=True, name="claude-watch")
        self.topo, self.bus = topo, bus
        self.root = expand(cfg.get("claude_projects", "~/.claude/projects"))
        self.lock = threading.RLock()
        self.jobs = {}
        self.files = {}       # pfad -> {off, ino, buf, job}
        self.spawn_by = {}    # tool_use_id -> job-id
        self.marks = {}       # sitzungs-id -> Kennbuchstabe (bleibt, solange die Sitzung sichtbar ist)
        self.nameless = {}    # sitzungs-id -> Zaehler fuer Agenten ohne Namen
        self.stop = threading.Event()

    # ---------------------------------------------------------------- oeffentliche Sicht
    def summaries(self):
        now = time.time()
        with self.lock:
            vis = {j.id: j for j in self.jobs.values() if j.visible(now)}
            # Wer arbeitende Agenten losgeschickt hat, bleibt sichtbar, auch wenn er selbst lange still ist
            for j in list(vis.values()):
                s = self.jobs.get("s:" + j.sid)
                if j.kind == "agent" and not j.finished and s:
                    vis.setdefault(s.id, s)
            self.assign_marks(vis.values())
            return [self.describe(j, now) for j in vis.values()]

    def assign_marks(self, jobs):
        first = {}
        for j in jobs:
            t = j.started or j.file_mtime
            first[j.sid] = min(t, first.get(j.sid, t))
        for sid in [s for s in self.marks if s not in first]:
            del self.marks[sid]
        for sid in sorted((s for s in first if s not in self.marks), key=lambda s: (first[s], s)):
            used = set(self.marks.values())
            self.marks[sid] = next((m for m in MARKS if m not in used), "?")

    def describe(self, j, now):
        """Zusammenfassung samt Herkunft: Kennbuchstabe und Titel der Sitzung, direkter Auftraggeber."""
        d = j.summary(now)
        s = self.jobs.get("s:" + j.sid)
        d["mark"] = self.marks.get(j.sid, "?")
        d["session_title"] = (s.title if s else "") or f"Sitzung {j.sid[:4]}"
        d["parent_name"] = ""
        if j.kind == "agent":
            if (j.parent or "").startswith("a:"):
                p = self.jobs.get(j.parent)
                d["parent_name"] = p.name if p else (j.parent_name or "Helfer")
            else:
                d["parent_name"] = "Claude"
        return d

    def detail(self, jid, limit=300):
        now = time.time()
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                return None
            if j.sid not in self.marks:
                self.assign_marks([x for x in self.jobs.values() if x.visible(now) or x is j])
            d = self.describe(j, now)
            d["brief"] = j.brief
            d["events"] = list(j.events)[-limit:]
            d["pending_list"] = [{"tool": p["tool"], "text": p["text"], "since": int(now - p["t"])} for p in j.pending.values()]
            return d

    # ---------------------------------------------------------------- Scannen
    def run(self):
        n = 0
        while not self.stop.is_set():
            try:
                if n % 4 == 0:
                    self.discover()
                self.follow()
                self.link_parents()
            except Exception as e:  # nie abbrechen
                self.last_error = f"{type(e).__name__}: {e}"
            n += 1
            self.stop.wait(1.0)

    def discover(self):
        now = time.time()
        base = glob.escape(self.root)
        paths = glob.glob(os.path.join(base, "*", "*.jsonl")) + glob.glob(os.path.join(base, "*", "*", "subagents", "agent-*.jsonl"))
        for p in paths:
            if p in self.files:
                continue
            try:
                st = os.stat(p)
            except OSError:
                continue
            is_agent = os.sep + "subagents" + os.sep in p
            if now - st.st_mtime > (AGENT_ACTIVE_S if is_agent else SESSION_ACTIVE_S):
                continue
            self.track(p, st, is_agent)
            if is_agent:      # die zugehoerige Sitzung mitlesen, auch wenn sie gerade still ist (Titel, Herkunft)
                sp = os.path.dirname(os.path.dirname(p)) + ".jsonl"
                if sp not in self.files and os.path.isfile(sp):
                    try:
                        self.track(sp, os.stat(sp), False)
                    except OSError:
                        pass

    def track(self, p, st, is_agent):
        if is_agent:
            sid = os.path.basename(os.path.dirname(os.path.dirname(p)))
            aid = os.path.basename(p)[len("agent-"):-len(".jsonl")]
            job = Job("a:" + aid, "agent", sid, p)
            m = read_meta(p[:-len(".jsonl")] + ".meta.json")
            name, task = split_name(m.get("description"), m.get("name"))
            if name:
                job.name, job.task = clean(name, 16), clean(task, 400)
            else:
                self.nameless[sid] = self.nameless.get(sid, 0) + 1
                job.name, job.task = f"Helfer {self.nameless[sid]}", clean(task or m.get("agentType", ""), 400)
            job.tuid = m.get("toolUseId")
            job.agent_type = m.get("agentType", "")
            job.depth = m.get("spawnDepth", 1)
            job.background = m.get("requestShape") == "background"
            job.model = m.get("model", "")
            up = str(m.get("parentAgentId") or "")
            if re.fullmatch(r"[A-Za-z0-9_-]+", up):
                job.parent, job.parent_fixed = "a:" + up, True
                pm = read_meta(os.path.join(os.path.dirname(p), f"agent-{up}.meta.json"))
                job.parent_name = clean(split_name(pm.get("description"), pm.get("name"))[0], 16) or "Helfer"
            try:
                with open(p, "rb") as f:
                    first = json.loads(f.readline() or b"{}")
                c = first.get("message", {}).get("content")
                if isinstance(c, list):
                    c = " ".join(x.get("text", "") for x in c if isinstance(x, dict))
                job.brief = redact(c or "", 1800)
            except Exception:
                pass
        else:
            sid = os.path.basename(p)[:-len(".jsonl")]
            job = Job("s:" + sid, "session", sid, p)
        job.file_mtime = st.st_mtime
        with self.lock:
            self.jobs[job.id] = job
        fsz = st.st_size
        off = max(0, fsz - WINDOW)
        self.files[p] = {"off": off, "ino": st.st_ino, "buf": b"", "job": job, "skip_first": off > 0}
        self.read_file(p, backfill=True)

    def follow(self):
        now = time.time()
        for p, fi in list(self.files.items()):
            try:
                st = os.stat(p)
            except OSError:
                self.files.pop(p, None)
                continue
            job = fi["job"]
            job.file_mtime = st.st_mtime
            if st.st_ino != fi["ino"] or st.st_size < fi["off"]:
                fi.update(off=0, ino=st.st_ino, buf=b"", skip_first=False)
            if st.st_size > fi["off"]:
                self.read_file(p, backfill=False)
            if job.kind == "agent":
                meta = p[:-len(".jsonl")] + ".meta.json"
                try:
                    ms = os.stat(meta)
                    if job.finished and not job.stopped and st.st_mtime > ms.st_mtime + 5:
                        job.finished = False        # fortgesetzt: schreibt wieder, nachdem er fertig war
                    elif ms.st_mtime >= st.st_mtime - 5 and not job.finished:
                        with open(meta, encoding="utf-8-sig") as mf:
                            fin = json.load(mf).get("finished")
                        if fin:
                            job.finished = True
                            job.current = "fertig"; job.doing = "ist fertig"
                            self.publish(job, {"kind": "done", "text": f"{job.name} ist fertig", "t": time.time()})
                except Exception:
                    pass
        # Alte Auftraege nach 6 h vergessen
        with self.lock:
            busy = {j.sid for j in self.jobs.values() if j.kind == "agent" and not j.finished and j.visible(now)}
            old = {k for k, j in self.jobs.items() if now - max(j.last_ts, j.file_mtime) > 6 * 3600
                   and not (j.kind == "session" and j.sid in busy)}
            for jid in old:
                self.jobs.pop(jid, None)
            for p in [p for p, fi in self.files.items() if fi["job"].id in old]:
                self.files.pop(p)           # damit eine spaeter fortgesetzte Sitzung wieder gefunden wird

    def link_parents(self):
        with self.lock:
            for j in self.jobs.values():
                if j.kind == "agent" and not j.parent_fixed and j.tuid and j.tuid in self.spawn_by:
                    j.parent = self.spawn_by[j.tuid]

    # ---------------------------------------------------------------- Lesen
    def read_file(self, p, backfill):
        fi = self.files[p]
        job = fi["job"]
        try:
            with open(p, "rb") as f:
                f.seek(fi["off"])
                data = f.read(MAX_READ)
        except OSError:
            return
        fi["off"] += len(data)
        data = fi["buf"] + data
        lines = data.split(b"\n")
        fi["buf"] = lines.pop()    # evtl. unvollstaendige letzte Zeile
        if fi.pop("skip_first", False) and lines:
            lines = lines[1:]
        with self.lock:
            for raw in lines:
                if not raw.strip():
                    continue
                try:
                    e = json.loads(raw)
                except Exception:
                    continue
                try:
                    self.handle(job, e, backfill)
                except Exception:
                    continue

    # ---------------------------------------------------------------- Auswerten
    def publish(self, job, ev, backfill=False):
        job.eid += 1
        ev["id"] = f"{job.id}#{job.eid}"
        ev["job"] = job.id
        ev["name"] = job.name
        ev.setdefault("targets", [])
        ev.setdefault("plain", _PLAIN_KIND.get(ev.get("kind"), ""))
        job.events.append(ev)
        if not backfill and time.time() - ev["t"] < 120:
            self.bus.publish({"type": "evt", **ev})

    def summarize_tool(self, name, inp):
        if name == "Bash":
            cmd = (inp.get("command") or "").strip()
            cmd = re.sub(r"^\s*cd\s+[^;&\n]+(;|&&)\s*", "", cmd)
            first = cmd.split("\n")[0]
            return redact(inp.get("description") or first, 140), redact(cmd, 600)
        if name in ("Read", "Edit", "Write", "NotebookEdit"):
            fp = inp.get("file_path") or inp.get("notebook_path") or ""
            return f"{name}: {os.path.basename(fp)}", redact(fp, 300)
        if name in ("Grep", "Glob"):
            return f"{name}: {clean(inp.get('pattern', ''), 60)}", redact(json.dumps(inp, ensure_ascii=False), 300)
        if name in ("Agent", "Task"):
            return redact(inp.get("description", "Agent"), 120), redact(inp.get("prompt", ""), 1200)
        if name == "SendMessage":
            return f"an {clean(inp.get('to', '?'), 40)}: {clean(inp.get('message') if isinstance(inp.get('message'), str) else '', 90)}", ""
        if name in ("WebFetch", "WebSearch"):
            return f"{name}: {clean(inp.get('url') or inp.get('query') or '', 80)}", ""
        arg = inp.get("file_path") or inp.get("path") or inp.get("query") or inp.get("url") or inp.get("pattern") or ""
        return (f"{name}: {clean(str(arg), 80)}" if arg else name), ""

    def recipient(self, to):
        """Name zum Empfaenger einer Nachricht; rohe Agenten-Kennungen werden nie angezeigt."""
        if to == "main":
            return "dem Auftraggeber"
        known = self.jobs.get("a:" + to)
        if known and known.name != "Agent":
            return known.name
        if known or not to or re.fullmatch(r"a[0-9a-f]{12,}(-[0-9a-f]+)*", to):
            return "einem Helfer"
        return to

    def handle(self, job, e, backfill):
        t = e.get("type")
        if t == "ai-title":
            job.title = clean(e.get("aiTitle", ""), 120) or job.title
            return
        if t == "last-prompt":
            if job.kind == "session":
                job.task = redact(e.get("lastPrompt", ""), 240) or job.task
            return
        if t not in ("user", "assistant"):
            return
        ts = _ts(e["timestamp"]) if e.get("timestamp") else time.time()
        job.last_ts = max(job.last_ts, ts)
        if job.started is None or ts < job.started:
            job.started = ts
        msg = e.get("message") or {}
        content = msg.get("content")
        if t == "user":
            if isinstance(content, str):
                items = [{"type": "text", "text": content}]
            else:
                items = content or []
            for it in items:
                if not isinstance(it, dict):
                    continue
                if it.get("type") == "tool_result":
                    p = job.pending.pop(it.get("tool_use_id"), None)
                    if p:
                        res = it.get("content")
                        if isinstance(res, list):
                            res = " ".join(x.get("text", "") for x in res if isinstance(x, dict))
                        ev = p["ev"]
                        ev["dur"] = round(ts - p["t"], 1)
                        ev["err"] = bool(it.get("is_error"))
                        ev["result"] = clean(res or "", 400)
                        if not backfill and time.time() - ts < 120:
                            self.bus.publish({"type": "result", "t": ts, "job": job.id, "id": ev["id"], "dur": ev["dur"], "err": ev["err"],
                                              "result": ev["result"], "targets": ev["targets"]})
                elif it.get("type") == "text":
                    txt = it.get("text", "")
                    if txt.startswith("<system-reminder>") or not txt.strip():
                        continue
                    if txt.startswith("<task-notification"):
                        self.publish(job, {"kind": "notify", "t": ts, "text": clean(re.sub(r"<[^>]+>", " ", txt), 200)}, backfill)
                        continue
                    if txt.startswith("[Request interrupted"):          # Abbruch, kein neuer Auftrag
                        job.pending.clear()
                        if job.kind == "agent":
                            job.finished = job.stopped = True
                        job.current = "gestoppt"; job.doing = "wurde gestoppt"
                        self.publish(job, {"kind": "done", "t": ts, "text": f"{job.name} wurde gestoppt", "plain": "wurde gestoppt"}, backfill)
                        continue
                    if job.stopped:                          # spaeter fortgesetzt
                        job.stopped = job.finished = False
                    if job.kind == "session":
                        job.task = clean(txt, 240)
                    elif not job.brief:                      # der Auftrag steht nicht immer in der ersten Zeile des Protokolls
                        job.brief = redact(txt, 1800)
                    self.publish(job, {"kind": "prompt", "t": ts, "text": clean(txt, 400)}, backfill)
                    job.current = "neuer Auftrag"; job.doing = "bekommt einen neuen Auftrag"
            return
        # assistant
        mid = msg.get("id")
        if mid and mid not in job.seen_msgs:
            job.seen_msgs.add(mid)
            job.pending.clear()     # eine neue Modellantwort setzt voraus, dass alle frueheren Werkzeuge beantwortet sind
            if len(job.seen_msgs) > 2000:
                job.seen_msgs.clear()
            u = msg.get("usage") or {}
            job.tok_in += (u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0)
            job.tok_out += u.get("output_tokens") or 0
            job.model = msg.get("model") or job.model
            self.publish(job, {"kind": "api", "t": ts, "text": "Modellantwort", "tok": u.get("output_tokens") or 0, "targets": ["anthropic"]}, backfill)
        if not isinstance(content, list):
            return
        for it in content:
            if not isinstance(it, dict):
                continue
            if it.get("type") == "text" and it.get("text", "").strip():
                job.current = "schreibt"; job.doing = "schreibt"
                self.publish(job, {"kind": "say", "t": ts, "text": clean(it["text"], 300), "end": msg.get("stop_reason") == "end_turn"}, backfill)
            elif it.get("type") == "tool_use":
                name, inp = it.get("name", ""), it.get("input") or {}
                text, detail = self.summarize_tool(name, inp)
                comps = []
                if name == "Bash":
                    targets = self.topo.hosts_in_command(inp.get("command", ""))
                    comps = self.topo.components_in_command(inp.get("command", ""), targets)
                else:
                    targets = self.topo.tool_nodes(name)
                ev = {"kind": "tool", "t": ts, "tool": name, "text": text, "detail": detail, "targets": targets, "comps": comps, "tuid": it.get("id")}
                job.tools += 1
                job.recent_tools.append(ts)
                job.current = text
                ev["plain"] = job.doing = plain_tool(name, inp)
                if targets:
                    job.targets, job.targets_ts, job.comps = targets, ts, comps
                elif ts - job.targets_ts > TARGET_KEEP_S:
                    job.targets, job.comps = [], []
                if name in ("Agent", "Task"):
                    ev["kind"] = "spawn"
                    nm = clean(split_name(inp.get("description"), inp.get("name"))[0], 16) or "einen Helfer"
                    ev["to"] = nm
                    ev["plain"] = job.doing = f"beauftragt {nm}"
                    if it.get("id"):
                        self.spawn_by[it["id"]] = job.id
                elif name == "SendMessage":
                    ev["kind"] = "msg"
                    ev["to"] = str(inp.get("to", ""))
                    ev["to"] = clean(self.recipient(ev["to"]), 40)
                    ev["plain"] = job.doing = f"spricht sich mit {ev['to']} ab"
                self.publish(job, ev, backfill)
                if it.get("id"):
                    job.pending[it["id"]] = {"t": ts, "tool": name, "text": text, "ev": ev}
                    if len(job.pending) > 50:
                        job.pending.pop(next(iter(job.pending)))
