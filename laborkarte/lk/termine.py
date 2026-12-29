"""Termine der Konferenz: Titel, Beginn, Dauer und eine Kalenderdatei (.ics) mit dem Einladungslink. Versendet wird nichts, die Datei nimmt
der Gastgeber selbst in Thunderbird oder Outlook. Zum Termin oeffnet die Karte die Konferenz selbst (lk/conf.py), ausser der Gastgeber hat
sie fuer diesen Termin von Hand beendet.

Damit der Link in einem Termin am Tag des Termins noch stimmt, behaelt die Einladung ihren Code, solange ein Termin ansteht, auch ueber
"Sitzung beenden" und Neustarts hinweg (Datei neben der Einrichtung, nur fuer den Benutzer lesbar). Ohne anstehenden Termin ist er vergessen.
Reingelassen wird weiterhin jede Person einzeln. Alle Zeiten sind die Uhr dieses Rechners (Unix-Zeit)."""
import json
import os
import secrets
import threading
import time
from urllib.parse import quote, urlencode

from .room import RoomError, bad, number, whole

MAX_TERMINE = 20
MAX_TITLE = 80
WARMUP_S = 60               # so lange vor Beginn laeuft der Countdown
OPEN_S = 2 * 60             # so lange vor Beginn oeffnet die Karte die Konferenz selbst
REMIND_S = 15 * 60          # ab dann sagt die Karte dem Gastgeber, dass ein Termin kommt
KEEP_S = 15 * 60            # so lange nach dem Ende bleiben Termin und Link noch
AHEAD_S = 400 * 86400


def end_of(t):
    return t["start"] + t["minutes"] * 60


def clean_title(v):
    if not isinstance(v, str) or len(v) > 200:
        raise RoomError(f"Titel mit 1 bis {MAX_TITLE} Zeichen", 400)
    v = v.strip()
    if not 1 <= len(v) <= MAX_TITLE or not v.isprintable():
        raise RoomError(f"Titel mit 1 bis {MAX_TITLE} Zeichen", 400)
    return v


class Termine:
    """Die in der Karte angelegten Termine, dazu (kalender, lk/kalender.py) die passenden aus dem Kalender des Gastgebers: beides zaehlt
    gleich, derselbe Termin in beiden nur einmal."""

    def __init__(self, path=None, clock=time.time, kalender=None):
        """path: Datei zum Merken, None = nur im Speicher (Demo, Tests)."""
        self.path, self.clock, self.kalender = path, clock, kalender
        self.lock = threading.RLock()
        self.items = {}
        self.gone = {}              # von Hand beendete Kalender-Termine: Kennung -> Ende
        self.code = None
        self._load()

    def _load(self):
        if not self.path:
            return
        try:
            with open(self.path, encoding="utf-8") as f:
                data = json.load(f)
            for t in data["items"]:
                t = {"id": str(t["id"])[:32], "title": clean_title(t["title"]), "start": int(t["start"]), "minutes": whole(t["minutes"], 5, 480),
                     "name": str(t.get("name") or "")[:24], "closed": t.get("closed") is True}
                self.items[t["id"]] = t
            self.gone = {str(k)[:32]: int(v) for k, v in dict(data.get("gone") or {}).items()}
            code = data.get("code")
            self.code = code if isinstance(code, str) and 20 <= len(code) <= 100 else None
        except FileNotFoundError:
            pass
        except (OSError, ValueError, KeyError, TypeError, RoomError):
            print(f"laborkarte: Konferenz: {self.path} ist nicht lesbar, die Termine darin fehlen.", flush=True)
        if self.items and not self.code:
            self.code = secrets.token_urlsafe(24)

    def _save(self):
        if not self.path:
            return
        part = self.path + ".neu"
        try:
            os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
            fd = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"code": self.code, "items": list(self.items.values()), "gone": self.gone}, f, ensure_ascii=False)
            os.replace(part, self.path)
        except OSError as e:
            print(f"laborkarte: Konferenz: Termine nicht gespeichert ({e.strerror or e}).", flush=True)

    def permanent(self):
        """Mit eingetragenem Kalender bleibt der Einladungslink immer derselbe: er steht in Terminen, die die Karte nicht angelegt hat."""
        return bool(self.kalender and self.kalender.configured())

    def _prune(self):
        now = self.clock()
        old = [i for i, t in self.items.items() if now > end_of(t) + KEEP_S]
        for i in old:
            del self.items[i]
        stale = [k for k, end in self.gone.items() if now > end + KEEP_S]
        for k in stale:
            del self.gone[k]
        changed = bool(old or stale)
        if self.permanent():
            if not self.code:
                self.code, changed = secrets.token_urlsafe(24), True
        elif not self.items and self.code:
            self.code, changed = None, True
        if changed:
            self._save()

    def list(self):
        with self.lock:
            self._prune()
            return [{k: t[k] for k in ("id", "title", "start", "minutes")} for t in sorted(self.items.values(), key=lambda t: (t["start"], t["id"]))]

    def link_code(self):
        """Der Code, den die Einladung behalten muss; None ohne anstehenden Termin und ohne Kalender."""
        with self.lock:
            self._prune()
            return self.code

    def set_code(self, code):
        """"Neuer Link" (oder die Sitzung, waehrend ein Kalender eingetragen wird): Links in schon abgelegten Terminen gelten dann nicht mehr."""
        with self.lock:
            self._prune()
            if self.items or self.permanent():
                self.code = code
                self._save()

    def entries(self):
        """Alle Konferenz-Termine, die eigenen und die aus dem Kalender, jeder nur einmal, nach Beginn geordnet."""
        with self.lock:
            self._prune()
            own = {i: {"id": i, "title": t["title"], "start": t["start"], "end": end_of(t), "closed": t["closed"], "name": t["name"], "own": i,
                       "keys": []} for i, t in self.items.items()}
            out = []
            if self.permanent():
                name = self.kalender.name
                for o in self.kalender.items(self.code):
                    if not o["match"]:
                        continue
                    # derselbe Termin: an der UID erkannt (unsere Kalenderdatei), sonst an derselben Anfangszeit
                    uid = o["uid"][:-len("@laborkarte")] if o["uid"].endswith("@laborkarte") else None
                    mine = own.get(uid) or next((e for e in own.values() if abs(e["start"] - o["start"]) <= 60), None)
                    if mine is not None and abs(mine["start"] - o["start"]) <= 60:
                        mine["keys"].append((o["key"], o["end"]))
                        mine["closed"] = mine["closed"] or o["key"] in self.gone
                        continue
                    if mine is not None:                # im Kalender verschoben: der Kalender hat recht
                        del own[mine["id"]]
                    out.append({"id": o["key"], "title": o["title"], "start": o["start"], "end": o["end"], "closed": o["key"] in self.gone,
                                "name": name, "own": None, "keys": [(o["key"], o["end"])]})
            return sorted(out + list(own.values()), key=lambda e: (e["start"], e["id"]))

    def _within(self, before):
        """Die Termine, fuer die jetzt zwischen "before" Sekunden vor Beginn und Ende ist."""
        now = self.clock()
        return [e for e in self.entries() if e["start"] - before <= now < e["end"]]

    def around(self):
        """Fuer das Schliessen einer selbst geoeffneten Konferenz -> (laeuft oder beginnt bald ein Termin?, spaetestes Ende der schon
        begonnenen bzw. gleich beginnenden oder 0)."""
        now, live = self.clock(), self._within(REMIND_S)
        return bool(live), max([e["end"] for e in live if e["start"] - OPEN_S <= now], default=0)

    def to_open(self):
        """Wofuer die Karte die Konferenz jetzt selbst oeffnen soll: (Titel, Name des Gastgebers) oder None."""
        for e in self._within(OPEN_S):
            if not e["closed"]:
                return e["title"], e["name"]
        return None

    def ended_by_hand(self, opened):
        """Der Gastgeber hat die Konferenz selbst beendet (opened: seit wann sie offen war): fuer die Termine, zu denen sie gehoerte, bleibt sie
        zu. Dazu zaehlt, was jetzt laeuft oder gleich beginnt, und was bevorsteht, wenn sie erst kurz davor geoeffnet wurde."""
        now, changed = self.clock(), False
        with self.lock:
            for e in self._within(REMIND_S):
                if e["closed"] or not (now >= e["start"] - OPEN_S or opened >= e["start"] - REMIND_S):
                    continue
                if e["own"]:
                    self.items[e["own"]]["closed"] = True
                self.gone.update(dict(e["keys"]))          # nur diese eine Wiederholung
                changed = True
            if changed:
                self._save()

    def add(self, title, start, minutes, code=None, name=""):
        """code: der Code der laufenden Sitzung, sonst der gemerkte oder ein neuer. name: so heisst der Gastgeber, wenn die Karte die
        Konferenz selbst oeffnet."""
        title, minutes = clean_title(title), whole(minutes, 5, 480)
        start = int(number(start, 0, 1e11))
        now = self.clock()
        if not now - 30 <= start <= now + AHEAD_S:
            raise RoomError("der Beginn muss in der Zukunft liegen (höchstens ein gutes Jahr)", 400)
        with self.lock:
            self._prune()
            if len(self.items) >= MAX_TERMINE:
                raise RoomError(f"mehr als {MAX_TERMINE} Termine gehen nicht, bitte alte löschen", 409)
            item = {"id": secrets.token_hex(6), "title": title, "start": start, "minutes": minutes, "name": name, "closed": False}
            self.items[item["id"]] = item
            self.code = code or self.code or secrets.token_urlsafe(24)
            self._save()
            return {k: item[k] for k in ("id", "title", "start", "minutes")}

    def get(self, tid):
        with self.lock:
            self._prune()
            t = self.items.get(tid) if isinstance(tid, str) else None
            if not t:
                raise RoomError("diesen Termin gibt es nicht", 404)
            return dict(t)

    def remove(self, tid):
        if not isinstance(tid, str):
            raise bad()
        with self.lock:
            if self.items.pop(tid, None):
                self._prune()
                self._save()

    def due(self):
        """Der Termin, dessen Countdown oder Zeit gerade laeuft (der juengste), mit Sekunden statt Uhrzeiten: die Uhr eines Gasts zaehlt nicht.
        Jede Wiederholung hat ihre eigene Kennung: so zaehlt und beamt die Seite jedes Mal neu."""
        now = self.clock()
        live = self._within(WARMUP_S)
        if not live:
            return None
        e = live[-1]
        return {"id": e["id"], "title": e["title"], "in": round(e["start"] - now, 2), "left": round(e["end"] - now, 2)}

    def soon(self):
        """Fuer den Hinweis beim Gastgeber: der naechste Termin, der bald beginnt oder laeuft. "auto": die Karte oeffnet dafuer noch selbst."""
        now = self.clock()
        for e in self._within(REMIND_S):
            return {"id": e["id"], "title": e["title"], "in": round(e["start"] - now, 2), "auto": not e["closed"]}
        return None

    def week(self, begin, end):
        """Fuer die Wochenansicht an der Tafel, die auch Gaeste sehen: Konferenz-Termine mit Titel, alles andere nur als belegte Zeit
        (zusammengefasst, ohne Titel, Ort, Teilnehmer oder auch nur Anzahl)."""
        ours = [{"start": e["start"], "end": e["end"], "title": e["title"]} for e in self.entries() if e["start"] < end and e["end"] > begin]
        busy = []
        if self.permanent():
            for o in self.kalender.items(self.link_code()):
                if o["match"] or o["start"] >= end or o["end"] <= begin:
                    continue
                a, b = max(o["start"], int(begin)), min(o["end"], int(end))
                if busy and a <= busy[-1][1]:
                    busy[-1][1] = max(busy[-1][1], b)
                else:
                    busy.append([a, b])
        return {"ours": ours, "busy": busy}


# ------------------------------------------------------------ Kalenderdatei (RFC 5545)
def _text(v):
    return v.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _fold(line):
    """Zeilen hoechstens 75 Bytes, Fortsetzungen beginnen mit einem Leerzeichen; Umlaute werden nicht zerschnitten."""
    out, part = [], b""
    for ch in line:
        b = ch.encode("utf-8", "replace")
        if len(part) + len(b) > 75:
            out.append(part)
            part = b" "
        part += b
    out.append(part)
    return b"\r\n".join(out)


def _stamp(t):
    return time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(t))


def about(link):
    """Der Einladungstext, in der Kalenderdatei wie im Termin-Fenster von Outlook."""
    return ("Treffpunkt ist die 3D-Szene der Laborkarte.\n\n"
            f"Einladungslink: {link}\n\n"
            "Link im Browser öffnen, Namen eingeben und kurz warten, bis du reingelassen wirst. Er funktioniert ab zwei Minuten vor Beginn.\n"
            "Eine Minute vor Beginn läuft ein Countdown (Warm-up), zum Beginn werden alle an den Konferenztisch gebeamt.")


def compose_urls(termin, link):
    """Outlook im Web oeffnet damit sein Fenster fuer ein neues Ereignis, vorausgefuellt; eingeladen und gesendet wird dort, von Hand. Die
    Zeiten stehen in UTC mit "Z", Outlook zeigt sie in seiner eigenen Zeitzone. Der Text gilt dort als HTML, daher <br>.
    "office": Konto von Firma oder Schule, "live": privates Outlook.com."""
    utc = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))
    query = urlencode({"path": "/calendar/action/compose", "rru": "addevent", "subject": termin["title"], "startdt": utc(termin["start"]),
                       "enddt": utc(end_of(termin)), "location": link, "body": about(link).replace("\n", "<br>")}, quote_via=quote)
    return {"office": "https://outlook.office.com/calendar/deeplink/compose?" + query,
            "live": "https://outlook.live.com/calendar/deeplink/compose?" + query}


def ics(termin, link, now=None):
    title = termin["title"]
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Laborkarte//Konferenz//DE", "CALSCALE:GREGORIAN",
             "BEGIN:VEVENT", f"UID:{termin['id']}@laborkarte", f"DTSTAMP:{_stamp(time.time() if now is None else now)}",
             f"DTSTART:{_stamp(termin['start'])}", f"DTEND:{_stamp(end_of(termin))}",
             f"SUMMARY:{_text(title)}", f"LOCATION:{_text(link)}", f"DESCRIPTION:{_text(about(link))}", f"URL:{link}",
             "BEGIN:VALARM", "ACTION:DISPLAY", f"DESCRIPTION:{_text(title)}", "TRIGGER:-PT1M", "END:VALARM",
             "END:VEVENT", "END:VCALENDAR"]
    return b"".join(_fold(line) + b"\r\n" for line in lines)
