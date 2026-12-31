"""Konferenzraum: Teilnehmer und Warteraum, Tafel, Chat, Bilder, Sperren. Nur Daten und Regeln, kein HTTP (lk/conf.py, lk/guest.py).

Alles liegt im Speicher und verschwindet mit der Sitzung. Jede Regel "wer darf was" steht hier, damit Gastgeber und Gaeste denselben Weg gehen."""
import hashlib
import json
import math
import re
import secrets
import struct
import threading
import time
import unicodedata
from collections import deque

HOST_PAGE_GONE = 5.0          # so lange darf die sprechende Seite des Gastgebers schweigen, bis eine andere uebernimmt
MAX_GUESTS = 16             # wartend und zugelassen zusammen
MAX_KNOWN = 200             # auch abgelehnte: aeltere werden vergessen
SEATS = 10
PAGES = 4
MAX_NAME = 24
MAX_TEXT = 500
MAX_PTS = 4000              # Punkte je Strich
MAX_ITEMS = 4000
MAX_ITEMS_PAGE = 1500
MAX_BOARD_BYTES = 2 * 1024 * 1024       # alle Elemente als JSON: so gross wird die Antwort, die ein Neuankommender holt
MAX_WAITING_SOURCE = 3      # Wartende je Anschluss
MAX_GIF_FRAMES = 500
MAX_GIF_PIXELS = 200_000_000            # Flaeche mal Bilderzahl
MAX_IMAGE = 5 * 1024 * 1024
MAX_IMAGES_TOTAL = 100 * 1024 * 1024
MAX_GUEST_IMAGES = 70 * 1024 * 1024      # alle Gaeste zusammen: fuer den Gastgeber bleibt immer Platz
MAX_IMAGES = 500
MAX_SIDE, MAX_PIXELS = 8192, 40_000_000      # Masse laut Bildkopf: ein winziges Bild darf den Browser der anderen nicht sprengen
KEEP_EVENTS = 1500
KEEP_EVENT_BYTES = 1024 * 1024   # auch die Ereignisse sind begrenzt: oft geaenderte grosse Striche fuellen sonst Speicher und Antworten
KEEP_CHAT = 200
WAIT_GONE = 120             # Wartende ohne Lebenszeichen
AWAY_AFTER = 30             # Zugelassene ohne Lebenszeichen: Platz frei, nicht mehr in der Liste
DROP_AFTER = 600            # ... und nach dieser Zeit ganz vergessen
COLORS = ("#38bdf8", "#f472b6", "#a3e635", "#fbbf24", "#c084fc", "#fb7185", "#34d399", "#f97316", "#818cf8", "#2dd4bf", "#facc15", "#e879f9")
ITEM_TYPES = ("stroke", "line", "rect", "ellipse", "text", "note", "image")
IMAGE_TYPES = ("image/png", "image/jpeg", "image/gif", "image/webp")
_COLOR = re.compile(r"#[0-9a-fA-F]{6}\Z")
_PID = re.compile(r"p[0-9]{1,6}\Z")
# Gimmick (web/c3shoot.js): je Waffe (Schuss je Sekunde, auf einmal). Kein Schaden, nur ein Effekt bei denen, die selbst mitmachen.
GUNS = {"mg": (12.0, 8), "rail": (1.0, 2)}
SHOT_AGE = 3                # so alte Schuesse werden nicht mehr zugestellt
TOUR_PAUSE = 15             # so lange wartet ein Gast, bis er wieder eine Fuehrung anbieten darf (alle werden dabei gefragt)
SEAT_ORDER = (4, 5, 3, 6, 2, 7, 1, 8, 0, 9)     # von der Mitte nach aussen


class RoomError(Exception):
    def __init__(self, message, code=409):
        super().__init__(message)
        self.code = code


def bad():
    return RoomError("Anfrage ungueltig", 400)


def number(v, lo, hi):
    if type(v) not in (int, float) or not -1e12 < v < 1e12:      # schliesst NaN, unendlich und riesige Ganzzahlen aus
        raise bad()
    v = max(lo, min(hi, v))
    return v if type(v) is int else round(v, 2)


def whole(v, lo, hi):
    if type(v) is not int or not lo <= v <= hi:
        raise bad()
    return v


def clean_name(v):
    if not isinstance(v, str) or len(v) > 200:
        raise RoomError(f"Name mit 1 bis {MAX_NAME} Zeichen", 400)
    v = v.strip()
    if not 1 <= len(v) <= MAX_NAME or not v.isprintable():       # keine Steuer- und Umkehrzeichen
        raise RoomError(f"Name mit 1 bis {MAX_NAME} Zeichen", 400)
    return v


def clean_text(v, lines=True):
    if not isinstance(v, str) or len(v) > MAX_TEXT:
        raise RoomError(f"Text mit höchstens {MAX_TEXT} Zeichen", 400)
    out = "".join(c for c in v if c.isprintable() or (lines and c == "\n"))
    if not out.strip():
        raise RoomError("leerer Text", 400)
    return out


def point(v):
    if not isinstance(v, list) or len(v) != 2:
        raise bad()
    return [number(v[0], -4000, 4000), number(v[1], -4000, 4000)]


def clean_item(d):
    """Ein Element der Tafel aus Angaben eines Teilnehmers: nur bekannte Felder, alle geprueft."""
    if not isinstance(d, dict) or d.get("type") not in ITEM_TYPES:
        raise bad()
    kind = d["type"]
    out = {"type": kind, "page": whole(d.get("page"), 0, PAGES - 1)}
    color = d.get("color", "#111827")
    if not isinstance(color, str) or not _COLOR.match(color):
        raise bad()
    if kind != "image":
        out["color"] = color
    if kind in ("stroke", "line", "rect", "ellipse"):
        out["width"] = number(d.get("width", 4), 1, 100)
    elif kind != "image" and d.get("width") is not None:
        out["width"] = number(d["width"], 1, 100)        # bei Text und Zettel: die gewaehlte Strichstaerke bestimmt die Schrift
    if "alpha" in d and d["alpha"] is not None and kind != "image":
        out["alpha"] = number(d["alpha"], 0.05, 1)
    if kind == "stroke":
        pts = d.get("pts")
        if not isinstance(pts, list) or not 1 <= len(pts) <= MAX_PTS:
            raise bad()
        out["pts"] = [point(p) for p in pts]
    elif kind in ("line", "rect", "ellipse"):
        out["a"], out["b"] = point(d.get("a")), point(d.get("b"))
    else:
        out["x"], out["y"] = number(d.get("x"), -4000, 4000), number(d.get("y"), -4000, 4000)
        if kind == "image":
            out["w"], out["h"] = number(d.get("w"), 1, 4000), number(d.get("h"), 1, 4000)
            if not isinstance(d.get("image"), str) or len(d["image"]) > 40:
                raise bad()
            out["image"] = d["image"]
        else:
            out["text"] = clean_text(d.get("text"))
            for key in ("w", "h"):                       # Zettel lassen sich groesser ziehen
                if d.get(key) is not None:
                    out[key] = number(d[key], 1, 4000)
            if d.get("size") is not None:
                out["size"] = number(d["size"], 8, 200)
    return out


def _gif_size(data):
    """Alle Bildteile eines GIF, nicht nur der Kopf: ein Bild von 1x1 mit einem 20000x20000-Teil darin kostet jeden Betrachter Gigabytes.
    -> (Breite, Hoehe) oder None (kaputt, Teil ragt hinaus, zu viele Teile)."""
    width, height, packed = struct.unpack("<HHB", data[6:11])
    i = 13 + (3 * (2 << (packed & 7)) if packed & 0x80 else 0)
    frames = 0

    def skip_blocks(i):
        while True:
            n = data[i]                                  # IndexError: abgeschnitten
            i += 1 + n
            if not n:
                return i

    while True:
        kind = data[i]
        if kind == 0x3B:                                 # Schluss
            return (width, height) if frames else None
        if kind == 0x21:                                 # Erweiterung
            i = skip_blocks(i + 2)
        elif kind == 0x2C:                               # Bildteil
            left, top, w, h, flags = struct.unpack("<HHHHB", data[i + 1:i + 10])
            frames += 1
            if not w or not h or left + w > width or top + h > height or frames > MAX_GIF_FRAMES or width * height * frames > MAX_GIF_PIXELS:
                return None
            i += 10 + (3 * (2 << (flags & 7)) if flags & 0x80 else 0)
            i = skip_blocks(i + 1)                       # erst die Codegroesse, dann die Daten
        else:
            return None


def _webp_chunks(data, start, end):
    i = start
    while i + 8 <= end:
        tag, n = data[i:i + 4], struct.unpack("<I", data[i + 4:i + 8])[0]
        if n > end - i - 8:
            raise IndexError("abgeschnitten")
        yield tag, data[i + 8:i + 8 + n]
        i += 8 + n + (n & 1)


def _webp_frame(tag, body):
    if tag == b"VP8 " and body[3:6] == b"\x9d\x01\x2a":
        w, h = struct.unpack("<HH", body[6:10])
        return w & 0x3FFF, h & 0x3FFF
    if tag == b"VP8L" and body[:1] == b"\x2f":
        bits = struct.unpack("<I", body[1:5])[0]
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    return None


def _webp_size(data):
    """Wie bei GIF: jedes Bild in der Datei muss in die angegebene Flaeche passen. -> (Breite, Hoehe) oder None."""
    end = min(len(data), 8 + struct.unpack("<I", data[4:8])[0])
    canvas, frames, total = None, [], 0

    def uint(b):
        return int.from_bytes(b, "little")

    for n, (tag, body) in enumerate(_webp_chunks(data, 12, end)):
        if tag == b"VP8X":
            if n or len(body) < 10:
                return None
            canvas = uint(body[4:7]) + 1, uint(body[7:10]) + 1
        elif tag in (b"VP8 ", b"VP8L"):
            size = _webp_frame(tag, body)
            if not size:
                return None
            frames.append((0, 0) + size)
        elif tag == b"ANMF":
            if len(body) < 16:
                return None
            x, y, w, h = uint(body[0:3]) * 2, uint(body[3:6]) * 2, uint(body[6:9]) + 1, uint(body[9:12]) + 1
            inner = [_webp_frame(t, b) for t, b in _webp_chunks(body, 16, len(body)) if t in (b"VP8 ", b"VP8L")]
            if len(inner) != 1 or not inner[0] or inner[0][0] > w or inner[0][1] > h:
                return None
            frames.append((x, y, w, h))
    if not frames or len(frames) > MAX_GIF_FRAMES:
        return None
    canvas = canvas or (frames[0][2], frames[0][3])
    if any(x + w > canvas[0] or y + h > canvas[1] for x, y, w, h in frames) or canvas[0] * canvas[1] * len(frames) > MAX_GIF_PIXELS:
        return None
    return canvas


def image_size(data):
    """(Typ, Breite, Hoehe) nach den ersten Bytes, oder None. SVG und alles andere kommt nicht vor."""
    try:
        if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
            return ("image/png",) + struct.unpack(">II", data[16:24])
        if data[:6] in (b"GIF87a", b"GIF89a"):
            size = _gif_size(data)
            return ("image/gif",) + size if size else None
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            size = _webp_size(data)
            return ("image/webp",) + size if size else None
        if data[:3] == b"\xff\xd8\xff":
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xFF:
                    return None
                marker = data[i + 1]
                if marker == 0xFF:
                    i += 1
                    continue
                if marker in (0x01, 0xD8) or 0xD0 <= marker <= 0xD7:
                    i += 2
                    continue
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return "image/jpeg", w, h
                i += 2 + struct.unpack(">H", data[i + 2:i + 4])[0]
    except (struct.error, IndexError):
        pass
    return None


def checked_image(ctype, data):
    """Art und Groesse eines hochgeladenen Bildes pruefen. -> Bildart"""
    ctype = (ctype or "").split(";")[0].strip().lower()
    if len(data) > MAX_IMAGE:
        raise RoomError("das Bild ist größer als 5 MB", 413)
    found = image_size(data) if ctype in IMAGE_TYPES else None
    if not found or found[0] != ctype:
        raise RoomError("nur PNG, JPEG, GIF und WebP", 415)
    if not (0 < found[1] <= MAX_SIDE and 0 < found[2] <= MAX_SIDE and found[1] * found[2] <= MAX_PIXELS):
        raise RoomError("das Bild hat zu viele Bildpunkte", 413)
    return ctype


def digest(token):
    return hashlib.sha256(token.encode("utf-8", "replace")).hexdigest()


def same_name(name):
    """So verglichen gelten Namen als gleich (Gross/klein, Breitformen, Leerzeichen)."""
    return " ".join(unicodedata.normalize("NFKC", name).split()).casefold()


class Person:
    def __init__(self, pid, name, color, host=False, state="waiting"):
        self.id, self.name, self.color, self.host, self.state = pid, name, color, host, state
        self.seat = None
        self.pos = self.pointer = None
        self.at = None
        self.seen = 0.0
        self.away = False
        self.source = None              # Anschluss, von dem er kam (nur wenn bekannt)
        self.token = None               # Pruefsumme seines Cookies
        self.armed = False              # hat den Schiess-Modus selbst eingeschaltet
        self.shots = deque(maxlen=40)   # (Zeit, Schuss): noch nicht abgeholt
        self.ammo = {}                  # Waffe -> (Vorrat, Zeit) fuer die Begrenzung
        self.follows = None             # Nummer der Fuehrung, der er gerade folgt
        self.offered = None             # wann er zuletzt selbst eine angeboten hat

    def public(self, live=True):
        return {"id": self.id, "name": self.name, "color": self.color, "host": self.host, "seat": self.seat,
                "at": self.at or ("room" if self.seat is not None else "map"),
                "pos": self.pos if live else None, "pointer": self.pointer if live else None}


class Room:
    def __init__(self, host_name="Gastgeber", clock=time.monotonic):
        self.cond = threading.Condition(threading.RLock())
        self.clock = clock
        self.started = time.time()
        # Die Zaehlung beginnt bei der Uhrzeit: ein Stand aus einer frueheren Sitzung ist damit immer "zu alt" und bekommt alles neu.
        self.dropped = int(self.started) * 1000
        self.rev = self.dropped + 1
        self.presence = 0
        self.events = deque()
        self.event_bytes = 0
        self.items = {}
        self.sizes = {}                        # Element -> Bytes als JSON
        self.board_bytes = 0
        self.version = 0                       # zaehlt Aenderungen an Tafel und Chat (fuer den gemerkten Vollstand)
        self.blob = (None, b"")
        self.chat = deque(maxlen=KEEP_CHAT)
        self.images = {}
        self.image_bytes = 0
        self.guest_image_bytes = 0
        self.view = {"surface": "board", "page": 0, "window": None, "by": "p1"}
        self.cal = {"week": 0, "proposal": None, "confirmed": None, "n": 0}      # Wochenansicht an der Tafel (nur wenn gezeigt)
        self.locked = self.paused = self.closed = False
        self.pauses = []                       # [Beginn, Ende|None]: was in dieser Zeit geschah, sehen Gaeste auch spaeter nicht
        self.hidden = {}                       # Fenster-Kennung -> {kind, title, slot}: verborgen bleiben Kennung UND Platz
        self.hidden_sessions = {}              # Fenster-Kennung -> alle Claude-Sitzungen, die je dahinter steckten
        self.banned_sources = set()            # Entfernte und Abgelehnte: ihr Anschluss ...
        self.banned_tokens = set()             # ... und ihr Cookie
        self.host_ws = None
        self.tour = None                       # laufende Fuehrung: {"by": Person, "n": Nummer}
        self.tour_no = 0
        self.ids = 0
        self.item_ids = 0
        self.tokens = {}                       # Pruefsumme des Cookies -> Person-Kennung
        self.host_page, self.host_heard = None, 0.0
        self.host = Person(self._pid(), host_name, COLORS[0], host=True, state="admitted")
        self.people = {self.host.id: self.host}

    def _pid(self):
        self.ids += 1
        return f"p{self.ids}"

    def bump(self, event=None):
        """Etwas hat sich geaendert: Wartende wecken. Nur unter self.cond oder von aussen (nimmt sie dann selbst)."""
        with self.cond:
            self.rev += 1
            if event:
                size = len(json.dumps(event, ensure_ascii=False).encode("utf-8", "replace"))
                self.version += 1
                self.events.append((self.rev, event, size))
                self.event_bytes += size
                while len(self.events) > KEEP_EVENTS or self.event_bytes > KEEP_EVENT_BYTES:
                    self.dropped, _, size = self.events.popleft()
                    self.event_bytes -= size
            self.cond.notify_all()

    def close(self):
        with self.cond:
            self.closed = True
            self.tokens.clear()
            self.images.clear()
            self.items.clear()
            self.chat.clear()
            self.events.clear()
            self.blob = (None, b"")
            for p in self.people.values():
                if not p.host:
                    p.state = "ended"
            self.cond.notify_all()

    # ------------------------------------------------------------ Teilnehmer
    def _guests(self, *states):
        return [p for p in self.people.values() if not p.host and p.state in states]

    def join(self, name, source=None, cookie=None):
        """source: Anschluss des Beitretenden, None wenn unbekannt; cookie: ein schon mitgebrachtes."""
        name = clean_name(name)
        with self.cond:
            if self.closed:
                raise RoomError("Sitzung beendet", 410)
            if source in self.banned_sources or cookie and len(cookie) <= 200 and digest(cookie) in self.banned_tokens:
                raise RoomError("Der Gastgeber hat dich (oder jemanden von deinem Anschluss) aus dieser Sitzung ausgeloggt. "
                                "Ein neuer Einladungslink von ihm hebt das auf.", 403)
            self.tidy()
            here = self._guests("waiting", "admitted")
            if source is not None and sum(p.state == "waiting" and p.source == source for p in here) >= MAX_WAITING_SOURCE:
                raise RoomError("von deinem Anschluss warten schon mehrere, bitte erst reingelassen werden", 429)
            if len(here) >= MAX_GUESTS:
                raise RoomError("der Raum ist voll", 429)
            if same_name(name) in {same_name(n) for n in [self.host.name, "Gastgeber"] + [p.name for p in here]}:
                raise RoomError("diesen Namen gibt es schon im Raum, bitte nimm einen anderen", 409)
            while len(self.people) >= MAX_KNOWN:
                old = next(p for p in self.people.values() if not p.host and p.state not in ("waiting", "admitted"))
                self._forget(old.id)
            pid = self._pid()
            p = Person(pid, name, COLORS[(self.ids - 1) % len(COLORS)])
            p.seen, p.source = self.clock(), source
            token = secrets.token_urlsafe(32)
            p.token = digest(token)
            self.people[pid], self.tokens[p.token] = p, pid
            self.bump()
            return token, p

    def _ban(self, p):
        if p.source is not None:
            self.banned_sources.add(p.source)
        self.banned_tokens.add(p.token)

    def forgive(self):
        """Neuer Einladungslink: alle Sperren weg; wer noch mit dem alten wartet, faellt raus."""
        with self.cond:
            self.banned_sources.clear()
            self.banned_tokens.clear()
            for p in self._guests("waiting"):
                p.state = "ended"
            self.bump()

    def _forget(self, pid):
        self.people.pop(pid, None)
        for k in [k for k, v in self.tokens.items() if v == pid]:
            del self.tokens[k]

    def by_token(self, token):
        if not token or len(token) > 200:
            return None
        with self.cond:
            return self.people.get(self.tokens.get(digest(token)))

    def touch(self, p):
        with self.cond:
            p.seen = self.clock()
            if p.away:
                p.away = False
                self.bump()

    def present(self, p):
        return p.host or (p.state == "admitted" and not p.away)

    def tidy(self):
        with self.cond:
            now, changed = self.clock(), False
            for p in list(self.people.values()):
                if p.host:
                    continue
                idle = now - p.seen
                if p.state == "waiting" and idle > WAIT_GONE or p.state == "admitted" and idle > DROP_AFTER:
                    p.state, p.seat, changed = "ended", None, True
                elif p.state == "admitted" and not p.away and idle > AWAY_AFTER:
                    p.away, p.seat, p.pos, p.pointer, changed = True, None, None, None, True
            if changed:
                self.bump()

    def _guest(self, pid):
        p = self.people.get(pid) if isinstance(pid, str) and _PID.match(pid) else None
        if not p or p.host:
            raise RoomError("diesen Teilnehmer gibt es nicht", 404)
        return p

    def admit(self, pid, ok):
        with self.cond:
            p = self._guest(pid)
            if p.state != "waiting":
                raise RoomError("wartet nicht (mehr)", 409)
            p.state = "admitted" if ok is True else "denied"
            if ok is not True:
                self._ban(p)
            p.seen = self.clock()
            self.bump()

    def kick(self, pid):
        with self.cond:
            p = self._guest(pid)
            p.state, p.seat, p.pos, p.pointer = "denied", None, None, None
            self._ban(p)
            self.bump()

    # ------------------------------------------------------------ Rechte
    def require_host(self, p):
        if not p.host:
            raise RoomError("das darf nur der Gastgeber", 403)

    def require_member(self, p):
        """Zugelassen, Sitzung laeuft, und (Gaeste) nicht pausiert."""
        with self.cond:
            if self.closed:
                raise RoomError("Sitzung beendet", 410)
            if p.state != "admitted":
                raise RoomError("nicht zugelassen", 403)
            if self.paused and not p.host:
                raise RoomError("pausiert", 423)

    def require_actor(self, p):
        """Zeichnen, Umschalten, Web: der Gastgeber immer, Gaeste nur mit Sitzplatz und ohne Sperre."""
        with self.cond:
            self.require_member(p)
            if p.host:
                return
            if self.locked:
                raise RoomError("der Gastgeber hat gesperrt", 403)
            if p.seat is None:
                raise RoomError("dazu erst einen Platz nehmen", 403)

    # ------------------------------------------------------------ Aktionen
    def sit(self, p, seat):
        seat = whole(seat, 0, SEATS - 1)
        with self.cond:
            self.require_member_or_paused(p)
            self.tidy()
            if any(o is not p and o.seat == seat and self.present(o) for o in self.people.values()):
                raise RoomError("der Platz ist besetzt", 409)
            p.seat = seat
            self.bump()

    def stand(self, p):
        with self.cond:
            self.require_member_or_paused(p)
            if p.seat is not None:
                p.seat = None
                self.bump()

    def sit_any(self, p):
        """Der erste freie Platz von der Mitte aus, in einem Zug: beim Beamen zum Termin fragen alle gleichzeitig. -> Platz oder None"""
        with self.cond:
            self.require_member_or_paused(p)
            if p.seat is None:
                self.tidy()
                taken = {o.seat for o in self.people.values() if o is not p and self.present(o)}
                p.seat = next((i for i in SEAT_ORDER if i not in taken), None)
                if p.seat is not None:
                    self.bump()
            return p.seat

    # ------------------------------------------------------------ Fuehrung: alle anderen werden gefragt, wer will, folgt (web/conftour.js)
    def guide(self, p, on):
        """Anbieten oder beenden. Es gibt eine zur Zeit; der Gastgeber darf jede abloesen oder beenden."""
        if type(on) is not bool:
            raise bad()
        with self.cond:
            self.require_member(p)
            tour = self._tour()
            if not on:
                if tour:
                    if tour["by"] != p.id and not p.host:
                        raise RoomError("das darf nur, wer führt, oder der Gastgeber", 403)
                    self.tour = None
                    self.bump()
                return
            if tour and tour["by"] == p.id:
                return
            if tour and not p.host:
                raise RoomError(f"es läuft schon eine Führung von {self.people[tour['by']].name}", 409)
            now = self.clock()
            if not p.host and p.offered is not None and now - p.offered < TOUR_PAUSE:
                raise RoomError("bitte kurz warten, bis du wieder eine Führung anbietest", 429)
            p.offered = now
            self.tour_no += 1
            self.tour = {"by": p.id, "n": self.tour_no}
            self.bump()

    def _tour(self):
        """Die laufende Fuehrung; ist, wer fuehrt, nicht mehr da, ist sie zu Ende (nur unter self.cond)."""
        if self.tour:
            by = self.people.get(self.tour["by"])
            if not by or not self.present(by):
                self.tour = None
        return self.tour

    def require_member_or_paused(self, p):
        with self.cond:
            if self.closed:
                raise RoomError("Sitzung beendet", 410)
            if p.state != "admitted":
                raise RoomError("nicht zugelassen", 403)

    def _check_image(self, item):
        if item["type"] == "image" and item["image"] not in self.images:
            raise RoomError("dieses Bild gibt es nicht", 400)

    @staticmethod
    def _bytes(item):
        return len(json.dumps(item, ensure_ascii=False).encode("utf-8", "replace")) + 1

    def _fits(self, grow):
        if grow > 0 and self.board_bytes + grow > MAX_BOARD_BYTES:
            raise RoomError("die Tafel ist voll, bitte eine Seite leeren", 409)

    def add(self, p, data):
        item = clean_item(data)
        with self.cond:
            self.require_actor(p)
            self._check_image(item)
            if len(self.items) >= MAX_ITEMS or sum(i["page"] == item["page"] for i in self.items.values()) >= MAX_ITEMS_PAGE:
                raise RoomError("die Tafel ist voll, bitte eine Seite leeren", 409)
            item = dict(item, id=f"i{self.item_ids + 1}", by=p.id)
            size = self._bytes(item)
            self._fits(size)
            self.item_ids += 1
            self.items[item["id"]], self.sizes[item["id"]] = item, size
            self.board_bytes += size
            self.bump({"t": "add", "item": item})
            return item["id"]

    def _item(self, iid):
        item = self.items.get(iid) if isinstance(iid, str) else None
        if not item:
            raise RoomError("dieses Element gibt es nicht mehr", 404)
        return item

    def update(self, p, iid, patch):
        if not isinstance(patch, dict):
            raise bad()
        with self.cond:
            self.require_actor(p)
            old = self._item(iid)
            merged = dict(old)
            merged.update({k: v for k, v in patch.items() if k in ("color", "width", "alpha", "pts", "a", "b", "x", "y", "w", "h", "text", "size")})
            item = dict(clean_item(merged), id=old["id"], by=old["by"])
            size = self._bytes(item)
            self._fits(size - self.sizes[iid])
            self.board_bytes += size - self.sizes[iid]
            self.items[iid], self.sizes[iid] = item, size
            self.bump({"t": "update", "item": item})

    def _remove(self, iid):
        del self.items[iid]
        self.board_bytes -= self.sizes.pop(iid)

    def delete(self, p, iid):
        with self.cond:
            self.require_actor(p)
            self._item(iid)
            self._remove(iid)
            self.bump({"t": "del", "id": iid})

    def clear(self, p, page):
        page = whole(page, 0, PAGES - 1)
        with self.cond:
            self.require_actor(p)
            for iid in [i for i, item in self.items.items() if item["page"] == page]:
                self._remove(iid)
            self.bump({"t": "clear", "page": page})

    def set_view(self, p, view):
        if not isinstance(view, dict) or view.get("surface") not in ("board", "web", "window", "kalender"):
            raise bad()
        window = view.get("window")
        if window is not None and (not isinstance(window, str) or len(window) > 40):
            raise bad()
        page = whole(view.get("page", 0), 0, PAGES - 1)
        with self.cond:
            self.require_actor(p)
            if not p.host and "kalender" in (view["surface"], self.view["surface"]):
                raise RoomError("den Kalender blendet nur der Gastgeber ein und aus", 403)
            self.view = {"surface": view["surface"], "page": page, "window": window, "by": p.id}
            self.bump()

    def shows_calendar(self, p):
        """Darf p den Kalender sehen? Gaeste nur, solange er an der Tafel eingeblendet ist."""
        with self.cond:
            self.require_member(p)
            if not p.host and self.view["surface"] != "kalender":
                raise RoomError("der Kalender ist nicht eingeblendet", 403)

    def cal_week(self, p, week):
        week = whole(week, -1, 8)
        with self.cond:
            self.require_actor(p)
            self.shows_calendar(p)
            self.cal = dict(self.cal, week=week)
            self.bump()

    def cal_propose(self, p, start, minutes=None):
        """Tag, Uhrzeit und Dauer vorschlagen (start None: zuruecknehmen). Alle sehen den Vorschlag, bestaetigen kann nur der Gastgeber."""
        item = None
        if start is not None:
            start, minutes = int(number(start, 0, 1e11)) // 900 * 900, whole(minutes, 15, 480)
            if not time.time() - 900 <= start <= time.time() + 62 * 86400:
                raise RoomError("der Vorschlag muss in den nächsten zwei Monaten liegen", 400)
        with self.cond:
            self.require_actor(p)
            self.shows_calendar(p)
            if start is not None:
                item = {"start": start, "minutes": minutes, "by": p.name}
            self.cal = dict(self.cal, proposal=item, confirmed=None if item else self.cal["confirmed"], n=self.cal["n"] + 1)
            self.bump()

    def cal_confirmed(self, termin):
        with self.cond:
            self.cal = dict(self.cal, proposal=None, n=self.cal["n"] + 1,
                            confirmed={k: termin[k] for k in ("id", "title", "start", "minutes")})
            self.bump()

    def say(self, p, text):
        text = clean_text(text, lines=False)
        with self.cond:
            self.require_member(p)
            msg = {"by": p.id, "name": p.name, "text": text, "at": int(time.time())}
            self.chat.append(msg)
            self.bump({"t": "chat", "msg": msg})

    def lock(self, p, on):
        self.require_host(p)
        with self.cond:
            self.locked = on is True
            self.bump()

    def pause(self, p, on):
        self.require_host(p)
        with self.cond:
            if on is True and not self.paused:
                self.pauses.append([time.time(), None])
            elif on is not True and self.paused:
                self.pauses[-1][1] = time.time()
            self.paused = on is True
            self.bump()

    def during_pause(self, t, until=None):
        """Fiel dieser Zeitpunkt (Unix-Zeit), oder etwas von t bis until, in eine Pause?"""
        with self.cond:
            until = t if until is None else max(t, until)
            return any(a - 1 <= until and (b is None or t <= b) for a, b in self.pauses)

    def pause_end(self):
        """Ende der letzten Pause (unendlich, wenn sie noch laeuft; 0 ohne Pause)."""
        with self.cond:
            if not self.pauses:
                return 0.0
            return math.inf if self.pauses[-1][1] is None else self.pauses[-1][1]

    def hide(self, p, window, hidden, info=None):
        """Ein Fenster verbergen oder zeigen. info: seine Zeile aus der Fensterliste (Art, Titel, Platz, Claude-Sitzung)."""
        self.require_host(p)
        if not isinstance(window, str) or not 0 < len(window) <= 40:
            raise bad()
        with self.cond:
            if hidden is True:
                if len(self.hidden) >= 500:
                    raise bad()
                info = info or {}
                # unbekanntes Fenster: im Zweifel ein Terminal
                self.hidden[window] = {"kind": info.get("kind") or "shell", "title": info.get("title") or window, "slot": info.get("slot")}
                self.note_session(window, info.get("claude"))
            else:
                entry = self.hidden.get(window)
                slot = entry["slot"] if entry else (info or {}).get("slot")
                for wid in [w for w, e in self.hidden.items() if w == window or slot is not None and e["slot"] == slot]:
                    del self.hidden[wid]
                    self.hidden_sessions.pop(wid, None)
            self.bump()

    def note_session(self, window, session):
        """Welche Claude-Sitzung hinter einem verborgenen Fenster steckt (bleibt gemerkt, bis es wieder gezeigt wird)."""
        if session:
            with self.cond:
                self.hidden_sessions.setdefault(window, set()).add(session)

    # ------------------------------------------------------------ Schiess-Modus (versteckt, nur Spass)
    def arm(self, p, on):
        """Mitmachen oder aufhoeren; aufhoeren geht auch in der Pause."""
        if type(on) is not bool:
            raise bad()
        with self.cond:
            self.require_member_or_paused(p)
            p.armed = on
            p.shots.clear()
            self.presence += 1
            self.cond.notify_all()

    def shoot(self, p, d):
        """Eine Schussmeldung. Sie aendert nichts am Raum: sie wird geprueft und an die anderen Mitmachenden weitergereicht.
        Abschussort ist die dem Dienst bekannte Kamera des Schuetzen. -> getroffene Kennung oder None"""
        gun, to, hit = d.get("w"), d.get("to"), d.get("hit")
        if not isinstance(gun, str) or gun not in GUNS or not isinstance(to, list) or len(to) != 3 \
                or hit is not None and not (isinstance(hit, str) and _PID.match(hit)):
            raise bad()
        to = [number(v, -1e5, 1e5) for v in to]
        with self.cond:
            self.require_member(p)
            if not p.armed:
                raise RoomError("erst mitmachen", 403)
            if p.pos is None:
                raise RoomError("nur in der 3D-Szene", 409)
            now = self.clock()
            rate, burst = GUNS[gun]
            left, at = p.ammo.get(gun, (burst, now))
            left = min(burst, left + max(0.0, now - at) * rate)
            if left < 1:
                p.ammo[gun] = (left, now)
                raise RoomError("zu schnell", 429)
            p.ammo[gun] = (left - 1, now)
            target = self.people.get(hit)
            if not (target and target is not p and target.armed and target.state == "admitted" and self.present(target)
                    and target.pos is not None and target.at != "workspace" and (target.host or not self.paused)):
                hit = None
            shot = {"by": p.id, "w": gun, "from": p.pos[:3], "to": to, "hit": hit}
            for o in self.people.values():
                if o is not p and o.armed and o.state == "admitted" and self.present(o) and (o.host or not self.paused):
                    o.shots.append((now, shot))
            self.cond.notify_all()
            return hit

    # ------------------------------------------------------------ Bilder
    def upload(self, p, ctype, data):
        ctype = checked_image(ctype, data)
        with self.cond:
            self.require_actor(p)
            return self._store(ctype, data, p)

    def _store(self, ctype, data, p):
        if len(self.images) >= MAX_IMAGES or self.image_bytes + len(data) > MAX_IMAGES_TOTAL or (
                not p.host and self.guest_image_bytes + len(data) > MAX_GUEST_IMAGES):
            raise RoomError("mehr Bilder passen nicht in diese Sitzung", 413)
        iid = secrets.token_urlsafe(9)
        self.images[iid] = (ctype, data)
        self.image_bytes += len(data)
        if not p.host:
            self.guest_image_bytes += len(data)
        return iid

    def image(self, p, iid):
        with self.cond:
            self.require_member(p)
            found = self.images.get(iid)
            if not found:
                raise RoomError("dieses Bild gibt es nicht", 404)
            return found

    # ------------------------------------------------------------ Abholen
    def present_yourself(self, p, pos, pointer, at, ws, page=None, front=False, follows=None):
        """Was ein Teilnehmer beim Abholen ueber sich sagt. ws (Arbeitsplatz des Gastgebers) ist schon geprueft und gilt nur von ihm."""
        def vector(v, n):
            if v is None:
                return None
            if not isinstance(v, list) or len(v) != n:
                raise bad()
            return [number(x, -1e7, 1e7) for x in v]

        pos, pointer = vector(pos, 5), vector(pointer, 2)
        at = at if at in ("room", "map", "workspace") else None
        with self.cond:
            self.touch(p)
            # Die Karte kann beim Gastgeber mehrfach offen sein (Reiter in Meerkat und Browser): es spricht nur eine Seite, sonst
            # blinkt die Figur und der Arbeitsplatz-Stand springt. Die Seite mit dem Fokus uebernimmt, eine verstummte gibt frei.
            if p.host and isinstance(page, str):
                now = self.clock()
                if page != self.host_page and front is not True and self.host_page is not None and now - self.host_heard < HOST_PAGE_GONE:
                    return
                self.host_page, self.host_heard = page[:40], now
            follows = follows if type(follows) is int else None
            if (p.pos, p.pointer, p.at, p.follows) != (pos, pointer, at, follows):
                p.pos, p.pointer, p.at, p.follows = pos, pointer, at, follows
                self.presence += 1
                self.cond.notify_all()
            if p.host and ws != self.host_ws:
                self.host_ws = ws
                self.bump()

    def wait(self, p, rev, seconds):
        """Haelt an, bis es etwas Neueres als rev gibt, sich jemand bewegt hat oder die Zeit um ist."""
        start = time.monotonic()
        end = start + seconds
        with self.cond:
            seen, paused = self.presence, self.paused
            while not self.closed and p.state == "admitted":
                now = time.monotonic()
                if now >= end or self.paused != paused or p.shots:
                    break
                if not (self.paused and not p.host):
                    if self.rev > rev or rev > self.rev or self.presence != seen and now - start >= .15:
                        break
                self.cond.wait(min(.1, end - now))

    def _full(self):
        """Tafel und Chat als fertiges JSON-Stueck, je Stand nur einmal erzeugt."""
        if self.blob[0] != self.version:
            text = json.dumps({"items": list(self.items.values()), "chat": list(self.chat)}, ensure_ascii=False, separators=(",", ":"))
            self.blob = (self.version, text[1:-1].encode("utf-8", "replace"))
        return self.blob[1]

    def snapshot(self, p, rev, packed=False):
        """Antwort auf "poll" (ohne host_ws und web, die setzt lk/conf.py dazu). packed: statt items/chat das fertige Stueck unter "blob"."""
        with self.cond:
            if self.closed:
                raise RoomError("Sitzung beendet", 410)
            if p.state != "admitted":
                raise RoomError("nicht zugelassen", 403)
            self.tidy()
            paused = self.paused and not p.host
            me = {"id": p.id, "host": p.host, "seat": p.seat}
            people = [o.public(not paused) for o in self.people.values() if self.present(o)]
            shots = [s for t, s in p.shots if self.clock() - t < SHOT_AGE]
            p.shots.clear()
            if p.armed:                                 # nur wer mitmacht, erfaehrt, wer sonst mitmacht
                me["shooter"] = True
                for o in people:
                    if self.people[o["id"]].armed:
                        o["shooter"] = True
            tour = None if paused else self._tour()
            if tour:
                tour = dict(tour, count=sum(o.follows == tour["n"] and o.id != tour["by"] and self.present(o) for o in self.people.values()))
            if paused:                                  # nichts vom Inhalt; danach (rev 0) alles neu
                return {"rev": 0, "full": False, "paused": True, "locked": self.locked, "me": me, "people": people, "tour": None,
                        "view": {"surface": "board", "page": 0, "window": None, "by": self.host.id}, "events": []}
            full = not self.dropped <= rev <= self.rev
            out = {"rev": self.rev, "full": full, "paused": self.paused, "locked": self.locked, "me": me, "people": people, "tour": tour,
                   "view": dict(self.view), "events": [] if full else [e for r, e, _ in self.events if r > rev]}
            if p.host or self.view["surface"] == "kalender":
                out["cal"] = dict(self.cal)
            if p.armed and shots:
                out["shots"] = shots
            if full and packed:
                out["blob"] = self._full()
            elif full:
                out["items"], out["chat"] = list(self.items.values()), list(self.chat)
            if p.host:
                out["lobby"] = [{"id": o.id, "name": o.name} for o in self.people.values() if o.state == "waiting"]
            return out
