"""Den Kalender des Gastgebers lesen (nur lesen): ein Abo-Link (https oder webcal), eine .ics-Datei oder die lokalen Kalender von Thunderbird
auf diesem Rechner.

Jeder Termin darin, dessen Ort oder Beschreibung den Einladungscode der Konferenz enthaelt, zaehlt wie ein in der Karte angelegter
(lk/termine.py): die Konferenz oeffnet sich, Countdown, Beamen. Alle anderen zaehlen nur als "belegt" fuer die Wochenansicht an der
Konferenztafel; ihre Titel, Orte und Teilnehmer werden gar nicht erst uebernommen. Serien (RRULE, RDATE, EXDATE), verschobene und abgesagte
Einzeltermine (RECURRENCE-ID, STATUS) gelten wie im Kalender.

Der Abo-Link ist ein Geheimnis (wer ihn hat, liest den Kalender): Er liegt in einer nur fuer den Benutzer lesbaren Datei, geht nie zurueck
an die Seite und steht in keiner Meldung."""
import calendar
import datetime
import glob
import hashlib
import json
import os
import re
import shutil
import sqlite3
import stat
import tempfile
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

try:
    import zoneinfo
except ImportError:                                      # Python vor 3.9
    zoneinfo = None

from .room import RoomError

EVERY_S = 180                   # so oft wird neu gelesen
MAX_BYTES = 10 * 1024 * 1024
MAX_SECONDS = 20
MAX_EVENTS = 20000
MAX_PERIODS = 40000             # Sicherung gegen endlose Wiederholungsregeln
MAX_FOUND = 4000
BACK_S, AHEAD_S = 8 * 86400, 63 * 86400

# Zeitzonennamen von Windows (Outlook) -> IANA, nach der Zuordnung des CLDR; was fehlt, erklaert die Datei selbst (VTIMEZONE)
WINDOWS = {
    "UTC": "UTC", "GMT Standard Time": "Europe/London", "Greenwich Standard Time": "Atlantic/Reykjavik",
    "W. Europe Standard Time": "Europe/Berlin", "Central Europe Standard Time": "Europe/Budapest", "Romance Standard Time": "Europe/Paris",
    "Central European Standard Time": "Europe/Warsaw", "GTB Standard Time": "Europe/Bucharest", "FLE Standard Time": "Europe/Kiev",
    "E. Europe Standard Time": "Europe/Chisinau", "Turkey Standard Time": "Europe/Istanbul", "Russian Standard Time": "Europe/Moscow",
    "Israel Standard Time": "Asia/Jerusalem", "South Africa Standard Time": "Africa/Johannesburg", "Arabian Standard Time": "Asia/Dubai",
    "India Standard Time": "Asia/Kolkata", "SE Asia Standard Time": "Asia/Bangkok", "China Standard Time": "Asia/Shanghai",
    "Singapore Standard Time": "Asia/Singapore", "Tokyo Standard Time": "Asia/Tokyo", "Korea Standard Time": "Asia/Seoul",
    "AUS Eastern Standard Time": "Australia/Sydney", "New Zealand Standard Time": "Pacific/Auckland",
    "Atlantic Standard Time": "America/Halifax", "Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago",
    "Mountain Standard Time": "America/Denver", "US Mountain Standard Time": "America/Phoenix",
    "Pacific Standard Time": "America/Los_Angeles", "Alaskan Standard Time": "America/Anchorage", "Hawaiian Standard Time": "Pacific/Honolulu",
    "E. South America Standard Time": "America/Sao_Paulo",
}
DAYS = ("MO", "TU", "WE", "TH", "FR", "SA", "SU")


class Unclear(ValueError):
    """Ein Teil des Kalenders, den die Karte nicht sicher versteht."""


# ------------------------------------------------------------ Datei lesen (RFC 5545)
LINE = re.compile(r'^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):(.*)$', re.S)
PARAM = re.compile(r';([A-Za-z0-9-]+)=("[^"]*"|[^";]*)')


def parse(text):
    """-> (Termine, Zeitzonen). Ein Termin ist {NAME: [(Angaben, Wert), …]}."""
    lines = []
    for raw in text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1].append(raw[1:])
        else:
            lines.append([raw])
    events, zones, stack, seen = [], {}, [], False
    event = zone = part = None
    for pieces in lines:
        m = LINE.match("".join(pieces))
        if not m:
            continue
        name, params, value = m.group(1).upper(), {k.upper(): v.strip('"') for k, v in PARAM.findall(m.group(2))}, m.group(3)
        if name == "BEGIN":
            kind = value.strip().upper()
            stack.append(kind)
            if kind == "VCALENDAR":
                seen = True
            elif kind == "VEVENT":
                event = {}
            elif kind == "VTIMEZONE":
                zone = {"id": "", "parts": []}
            elif kind in ("STANDARD", "DAYLIGHT") and zone is not None:
                part = {}
        elif name == "END":
            kind = value.strip().upper()
            if stack:
                stack.pop()
            if kind == "VEVENT" and event is not None:
                events.append(event)
                event = None
                if len(events) > MAX_EVENTS:
                    raise Unclear("der Kalender hat zu viele Einträge")
            elif kind == "VTIMEZONE" and zone is not None:
                zones[zone["id"]] = zone["parts"]
                zone = None
            elif kind in ("STANDARD", "DAYLIGHT") and part is not None and zone is not None:
                zone["parts"].append(part)
                part = None
        elif part is not None:
            part.setdefault(name, []).append((params, value))
        elif zone is not None:
            if name == "TZID":
                zone["id"] = value
        elif event is not None and stack and stack[-1] == "VEVENT":          # nicht die Angaben eines VALARM darin
            event.setdefault(name, []).append((params, value))
    if not seen:
        raise Unclear("das ist keine Kalenderdatei")
    return events, zones


def one(event, name, default=""):
    return event.get(name, [({}, default)])[0][1]


def text_of(v):
    return re.sub(r"\\(.)", lambda m: "\n" if m.group(1) in "nN" else m.group(1), v)


def stamp(value):
    """"20270104T100000[Z]" oder "20270104" -> (datetime ohne Zone, in UTC?, nur Datum?)."""
    m = re.fullmatch(r"(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?", value.strip())
    if not m:
        raise Unclear("Zeitangabe")
    y, mo, d, h, mi, s, z = m.groups()
    try:
        return datetime.datetime(int(y), int(mo), int(d), int(h or 0), int(mi or 0), min(59, int(s or 0))), z == "Z", h is None
    except ValueError:
        raise Unclear("Zeitangabe")


def _offset(v):
    m = re.fullmatch(r"([+-])(\d\d)(\d\d)(\d\d)?", v.strip())
    if not m:
        raise Unclear("Zeitzone")
    return (-1 if m.group(1) == "-" else 1) * (int(m.group(2)) * 3600 + int(m.group(3)) * 60 + int(m.group(4) or 0))


def _nth_day(year, month, nth, weekday):
    days = [d for d in range(1, calendar.monthrange(year, month)[1] + 1) if calendar.weekday(year, month, d) == weekday]
    try:
        return days[nth - 1 if nth > 0 else nth]
    except IndexError:
        return None


def rules_offset(parts, local):
    """Abstand zu UTC nach den Regeln eines VTIMEZONE fuer eine Ortszeit: es gilt die juengste Umstellung davor."""
    best, earliest = None, None
    for p in parts:
        start = stamp(one(p, "DTSTART"))[0]
        before, after = _offset(one(p, "TZOFFSETFROM")), _offset(one(p, "TZOFFSETTO"))
        onsets = []
        rule = one(p, "RRULE")
        if rule:
            r = dict(x.split("=", 1) for x in rule.upper().split(";") if "=" in x)
            m = re.fullmatch(r"([+-]?\d)(MO|TU|WE|TH|FR|SA|SU)", r.get("BYDAY", ""))
            if r.get("FREQ") != "YEARLY" or not m or not r.get("BYMONTH", "").isdigit():
                raise Unclear("Zeitzone")
            until = stamp(r["UNTIL"])[0] if r.get("UNTIL") else None
            last = min(local.year, until.year) if until else local.year
            for year in (last - 1, last):
                day = _nth_day(year, int(r["BYMONTH"]), int(m.group(1)), DAYS.index(m.group(2))) if year >= start.year else None
                if day:
                    onset = start.replace(year=year, month=int(r["BYMONTH"]), day=day)
                    if until is None or onset - datetime.timedelta(seconds=before) <= until:
                        onsets.append(onset)
        else:
            onsets = [start] + [stamp(v)[0] for _, values in p.get("RDATE", []) for v in values.split(",")]
        for onset in onsets:
            if onset <= local and (best is None or onset > best[0]):
                best = (onset, after)
        if earliest is None or start < earliest[0]:
            earliest = (start, before)
    if best:
        return best[1]
    if earliest:
        return earliest[1]
    raise Unclear("Zeitzone")


def iana_of(name):
    """Die Zone des Systems zu einem TZID (auch Windows-Namen und alte Thunderbird-Pfade) oder None."""
    m = re.search(r"(?:^|/)((?:Africa|America|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)/[A-Za-z0-9_+/-]+|UTC)$", name)
    iana = m.group(1) if m else WINDOWS.get(name)
    if iana and zoneinfo:
        try:
            return zoneinfo.ZoneInfo(iana)
        except (zoneinfo.ZoneInfoNotFoundError, ValueError, OSError):
            pass
    return None


def zone_of(tzid, zones):
    """-> Funktion: Ortszeit (datetime ohne Zone) -> Unix-Zeit."""
    name = tzid or ""
    info = iana_of(name)
    if info:
        return lambda local: local.replace(tzinfo=info).timestamp()
    if name in zones:
        parts = zones[name]
        return lambda local: calendar.timegm(local.timetuple()) - rules_offset(parts, local)
    if name:
        raise Unclear("unbekannte Zeitzone")
    return lambda local: time.mktime(local.timetuple())        # ohne Angabe: die Ortszeit dieses Rechners


def instant(params, value, zones):
    """Eine Zeitangabe -> Unix-Zeit."""
    local, utc, _ = stamp(value)
    return calendar.timegm(local.timetuple()) if utc else zone_of(params.get("TZID"), zones)(local)


# ------------------------------------------------------------ Wiederholungen
def _by_day(text):
    out = []
    for item in filter(None, text.split(",")):
        m = re.fullmatch(r"([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)", item)
        if not m:
            raise Unclear("Wiederholung")
        out.append((int(m.group(1) or 0), DAYS.index(m.group(2))))
    return out


def _numbers(text, low, high):
    try:
        out = [int(x) for x in text.split(",") if x]
    except ValueError:
        raise Unclear("Wiederholung")
    if not all(low <= x <= high and x for x in out):
        raise Unclear("Wiederholung")
    return out


def _month_days(year, month, by_day, by_month_day, fallback):
    last = calendar.monthrange(year, month)[1]
    found = None
    if by_month_day:
        found = {d if d > 0 else last + 1 + d for d in by_month_day}
        found = {d for d in found if 1 <= d <= last}
    if by_day:
        days = set()
        for nth, weekday in by_day:
            if nth:
                d = _nth_day(year, month, nth, weekday)
                days.update([d] if d else [])
            else:
                days.update(d for d in range(1, last + 1) if calendar.weekday(year, month, d) == weekday)
        found = days if found is None else found & days
    if found is None:
        found = {fallback} if fallback <= last else set()
    return [datetime.date(year, month, d) for d in sorted(found)]


def repeats(rule, start, to_time, end):
    """Alle Beginnzeiten einer Regel als (Ortszeit, Unix-Zeit), von start an bis hoechstens end."""
    r = dict(x.split("=", 1) for x in rule.upper().split(";") if "=" in x)
    freq = r.get("FREQ")
    known = {"FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYSETPOS", "WKST"}
    if freq not in ("DAILY", "WEEKLY", "MONTHLY", "YEARLY") or set(r) - known:
        raise Unclear("Wiederholung")
    try:
        step, count = int(r.get("INTERVAL", 1)), int(r.get("COUNT", 0))
    except ValueError:
        raise Unclear("Wiederholung")
    by_day, by_month_day = _by_day(r.get("BYDAY", "")), _numbers(r.get("BYMONTHDAY", ""), -31, 31)
    by_month, set_pos = _numbers(r.get("BYMONTH", ""), 1, 12), _numbers(r.get("BYSETPOS", ""), -366, 366)
    if not 1 <= step <= 1000 or r.get("WKST", "MO") not in DAYS or freq == "YEARLY" and by_day and not by_month:
        raise Unclear("Wiederholung")
    wkst = DAYS.index(r.get("WKST", "MO"))
    until = stamp(r["UNTIL"]) if r.get("UNTIL") else None

    def past(local, at):
        if until is None:
            return False
        last, utc, date_only = until
        if date_only:
            return local.date() > last.date()
        return at > calendar.timegm(last.timetuple()) if utc else local > last

    first, clock, given = start.date(), start.time(), 0
    for n in range(MAX_PERIODS):
        k = n * step
        if freq == "DAILY":
            day = first + datetime.timedelta(days=k)
            found = [day]
            if by_day and day.weekday() not in [w for _, w in by_day]:
                found = []
            if by_month_day and day.day not in by_month_day and day.day - calendar.monthrange(day.year, day.month)[1] - 1 not in by_month_day:
                found = []
        elif freq == "WEEKLY":
            week = first - datetime.timedelta(days=(first.weekday() - wkst) % 7) + datetime.timedelta(weeks=k)
            days = {w for _, w in by_day} or {first.weekday()}
            found = sorted(week + datetime.timedelta(days=(w - wkst) % 7) for w in days)
        elif freq == "MONTHLY":
            index = first.year * 12 + first.month - 1 + k
            found = _month_days(index // 12, index % 12 + 1, by_day, by_month_day, first.day)
        else:
            found = [d for month in sorted(by_month or [first.month]) for d in _month_days(first.year + k, month, by_day, by_month_day, first.day)]
        if by_month and freq != "YEARLY":
            found = [d for d in found if d.month in by_month]
        if set_pos:
            found = sorted({found[p - 1 if p > 0 else p] for p in set_pos if -len(found) <= p <= len(found)})
        if n == 0 and first not in found:                   # der Beginn selbst ist immer der erste Termin
            found = [first] + found
        for day in found:
            if day < first:
                continue
            local = datetime.datetime.combine(day, clock)
            at = to_time(local)
            if past(local, at) or at > end:
                return
            yield local, at
            given += 1
            if count and given >= count:
                return
        ahead = first + datetime.timedelta(days=k * {"DAILY": 1, "WEEKLY": 7, "MONTHLY": 28, "YEARLY": 365}[freq])
        if to_time(datetime.datetime.combine(ahead, clock)) > end + 40 * 86400:      # auch Regeln ohne Treffer enden
            return


# ------------------------------------------------------------ die Termine
def _mentions(event, code):
    return bool(code) and any(code in value for name in ("LOCATION", "DESCRIPTION", "URL", "X-ALT-DESC") for _, value in event.get(name, []))


def _title(event):
    t = "".join(c for c in text_of(one(event, "SUMMARY")).replace("\n", " ") if c.isprintable()).strip()
    return t[:80] or "Termin"


def _free(event):
    """Abgesagt, oder im Kalender ausdruecklich als frei gefuehrt."""
    return (one(event, "STATUS").strip().upper() == "CANCELLED" or one(event, "TRANSP").strip().upper() == "TRANSPARENT"
            or one(event, "X-MICROSOFT-CDO-BUSYSTATUS").strip().upper() == "FREE")


def _length(event, zones, begin):
    if "DTEND" in event:
        params, value = event["DTEND"][0]
        return instant(params, value, zones) - begin
    m = re.fullmatch(r"\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", one(event, "DURATION"))
    if m and any(m.groups()):
        w, d, h, mi, s = (int(x or 0) for x in m.groups())
        return ((w * 7 + d) * 24 + h) * 3600 + mi * 60 + s
    return 86400 if stamp(one(event, "DTSTART"))[2] else 0


def occurrences(events, zones, code, now):
    """Alles zwischen letzter Woche und in zwei Monaten -> ([{start, end, match, …}], [Titel passender Termine, die unklar blieben], Zahl der
    uebrigen unklaren). Nur ein passender Termin (match) traegt Titel, Kennung und UID."""
    groups = {}
    for n, e in enumerate(events):
        groups.setdefault(one(e, "UID") or f"ohne-{n}", []).append(e)
    low, high, out, unclear, others = now - BACK_S, now + AHEAD_S, [], [], 0

    def add(uid, event, original, begin, length, whole_day=False):
        match = _mentions(event, code) and not whole_day and one(event, "STATUS").strip().upper() != "CANCELLED"
        if not match and (_free(event) or length <= 0):
            return
        length = max(300, min(8 * 3600, length)) if match else length
        if begin + length < low or begin > high or len(out) >= MAX_FOUND:
            return
        o = {"start": int(begin), "end": int(begin + length), "match": match}
        if match:
            key = hashlib.sha256(f"{uid}|{int(original)}|{int(begin)}".encode("utf-8", "replace")).hexdigest()[:16]
            o.update(key="k" + key, uid=uid, title=_title(event))
        out.append(o)

    for uid, group in groups.items():
        try:
            master = next((e for e in group if "RECURRENCE-ID" not in e), None)
            moved = {}
            for e in group:
                if "RECURRENCE-ID" in e:
                    params, value = e["RECURRENCE-ID"][0]
                    if params.get("RANGE"):
                        raise Unclear("Änderung ab einem Termin")
                    moved[int(instant(params, value, zones))] = e
            if master is not None and one(master, "STATUS").strip().upper() != "CANCELLED":
                params, value = master["DTSTART"][0]
                local, utc, whole_day = stamp(value)
                to_time = (lambda t: calendar.timegm(t.timetuple())) if utc else zone_of(params.get("TZID"), zones)
                begin = to_time(local)
                length = _length(master, zones, begin)
                exdates = [(p, v) for p, values in master.get("EXDATE", []) for v in values.split(",")]
                skip = {int(instant(p, v, zones)) for p, v in exdates if "T" in v}
                skip_days = {stamp(v)[0].date() for _, v in exdates if "T" not in v}
                times = repeats(one(master, "RRULE"), local, to_time, high) if "RRULE" in master else [(local, begin)]
                extra = [(stamp(v)[0], instant(p, v, zones)) for p, values in master.get("RDATE", []) if p.get("VALUE") != "PERIOD"
                         for v in values.split(",")]
                seen = set()
                for when, at in list(times) + extra:
                    at = int(at)
                    if at in seen or at in skip or when.date() in skip_days or at in moved:
                        continue
                    seen.add(at)
                    add(uid, master, at, at, length, whole_day)
            for original, e in moved.items():                # verschobene oder geaenderte Einzeltermine gelten mit ihren eigenen Angaben
                params, value = e["DTSTART"][0]
                begin = instant(params, value, zones)
                add(uid, e, original, begin, _length(e, zones, begin), stamp(value)[2])
        except (Unclear, KeyError, ValueError, OverflowError, OSError):
            if any(_mentions(e, code) for e in group):
                unclear.append(_title(group[0]))
            else:
                others += 1
    return sorted(out, key=lambda o: (o["start"], o["end"])), unclear, others


# ------------------------------------------------------------ Thunderbird auf diesem Rechner (nur lesen)
THUNDERBIRD = "thunderbird"
PROFILES = ("~/snap/thunderbird/common/.thunderbird/*", "~/.thunderbird/*", "~/.var/app/org.mozilla.Thunderbird/.thunderbird/*",
            "~/AppData/Roaming/Thunderbird/Profiles/*", "~/Library/Thunderbird/Profiles/*")
MAX_DB = 200 * 1024 * 1024
ALL_DAY, ALL_DAY_ID = 8, 512                     # Flags von Thunderbird: ganztaegig; die Kennung einer Ausnahme ist ein Datum
WANTED = ("LOCATION", "DESCRIPTION", "URL", "STATUS", "TRANSP", "X-MICROSOFT-CDO-BUSYSTATUS")


def thunderbird_db():
    """Die Kalenderdatenbank des zuletzt benutzten Profils."""
    found = [p for g in PROFILES for p in glob.glob(os.path.join(os.path.expanduser(g), "calendar-data", "local.sqlite"))]
    if not found:
        raise Unclear("auf diesem Rechner ist kein Thunderbird-Kalender zu finden")
    return max(found, key=lambda p: max(os.path.getmtime(q) for q in (p, p + "-wal") if os.path.exists(q)))


def _marks(path):
    out = []
    for suffix in ("", "-wal", "-journal"):
        try:
            s = os.stat(path + suffix)
            out.append((s.st_size, s.st_mtime_ns))
        except FileNotFoundError:
            out.append(None)
    return out


def _private_copy(path, folder):
    """Die Datei samt Schreibprotokoll nur lesend kopieren: so wird Thunderbird nie gesperrt oder veraendert. Schrieb es dabei, noch einmal."""
    copy = os.path.join(folder, "kopie.sqlite")
    for attempt in range(4):
        before = _marks(path)
        if sum(m[0] for m in before if m) > MAX_DB:
            raise Unclear("die Kalenderdatenbank ist zu groß")
        for suffix in ("", "-wal", "-journal"):
            if os.path.exists(copy + suffix):
                os.remove(copy + suffix)
            try:
                shutil.copyfile(path + suffix, copy + suffix)
            except FileNotFoundError:
                if not suffix:
                    raise
        if _marks(path) == before:
            return copy
        time.sleep(.3 * (attempt + 1))
    raise Unclear("Thunderbird schreibt gerade, die Karte versucht es gleich wieder")


def _from_thunderbird(db):
    """Die Zeilen der Datenbank in dieselbe Form bringen wie eine gelesene Kalenderdatei -> (Termine, Zeitzonen)."""
    zones, definitions = {}, {}

    def when(us, tz, all_day):
        seconds = int(us) // 1000000                          # Mikrosekunden seit 1970, UTC; "floating": die Ortszeit als UTC
        utc = datetime.datetime(1970, 1, 1) + datetime.timedelta(seconds=seconds)
        if all_day:
            return {"VALUE": "DATE"}, utc.strftime("%Y%m%d")
        if not tz or tz == "floating":
            return {}, utc.strftime("%Y%m%dT%H%M%S")
        if tz.upper() == "UTC":
            return {}, utc.strftime("%Y%m%dT%H%M%SZ")
        if tz.startswith("BEGIN:VTIMEZONE"):                   # eine fremde Zone steht mit ihren Regeln in der Spalte
            if tz not in definitions:
                found = parse("BEGIN:VCALENDAR\n" + tz + "\nEND:VCALENDAR")[1]
                zones.update(found)
                definitions[tz] = next(iter(found), "")
            tz = definitions[tz]
        info, local = iana_of(tz), utc
        if info:
            local = datetime.datetime.fromtimestamp(seconds, info).replace(tzinfo=None)
        elif tz in zones:
            for _ in range(2):
                local = utc + datetime.timedelta(seconds=rules_offset(zones[tz], local))
        return {"TZID": tz}, local.strftime("%Y%m%dT%H%M%S")     # unbekannte Zone: occurrences() meldet den Termin

    def text(v):
        return v.decode("utf-8", "replace") if isinstance(v, bytes) else "" if v is None else str(v)

    db.row_factory = sqlite3.Row
    props, rules = {}, {}
    for r in db.execute(f"SELECT * FROM cal_properties WHERE key IN ({','.join('?' * len(WANTED))})", WANTED):
        props.setdefault((r["cal_id"], r["item_id"], r["recurrence_id"]), []).append((r["key"], text(r["value"])))
    for r in db.execute("SELECT item_id, cal_id, icalString FROM cal_recurrence"):
        for line in text(r["icalString"]).replace("\r\n ", "").replace("\r\n", "\n").split("\n"):
            m = LINE.match(line.strip())
            if m:
                rules.setdefault((r["cal_id"], r["item_id"]), []).append(
                    (m.group(1).upper(), {k.upper(): v.strip('"') for k, v in PARAM.findall(m.group(2))}, m.group(3)))
    events = []
    for r in db.execute("SELECT * FROM cal_events LIMIT ?", (MAX_EVENTS + 1,)):
        flags = r["flags"] or 0
        e = {"UID": [({}, text(r["id"]))], "SUMMARY": [({}, text(r["title"]).replace("\\", "\\\\"))]}
        try:
            e["DTSTART"] = [when(r["event_start"], r["event_start_tz"], flags & ALL_DAY)]
            e["DTEND"] = [when(r["event_end"], r["event_end_tz"], flags & ALL_DAY)]
            if r["recurrence_id"] is not None:
                e["RECURRENCE-ID"] = [when(r["recurrence_id"], r["recurrence_id_tz"], flags & ALL_DAY_ID)]
        except (Unclear, TypeError, ValueError, OverflowError):
            continue
        if r["ical_status"]:
            e["STATUS"] = [({}, text(r["ical_status"]))]
        for key, value in props.get((r["cal_id"], r["id"], r["recurrence_id"]), []):
            e[key] = [({}, value)]
        if r["recurrence_id"] is None:
            for name, params, value in rules.get((r["cal_id"], r["id"]), []):
                e.setdefault(name, []).append((params, value))
        events.append(e)
    if len(events) > MAX_EVENTS:
        raise Unclear("der Kalender hat zu viele Einträge")
    return events, zones


def read_thunderbird(path):
    """Aus einer privaten Kopie lesen, die gleich wieder geloescht wird."""
    runtime = os.environ.get("XDG_RUNTIME_DIR")
    try:
        with tempfile.TemporaryDirectory(prefix="lk-kalender-", dir=runtime if runtime and os.path.isdir(runtime) else None) as folder:
            db = sqlite3.connect(_private_copy(path, folder))
            try:
                return _from_thunderbird(db)
            finally:
                db.close()
    except sqlite3.Error:
        raise Unclear("die Kalenderdatenbank von Thunderbird ließ sich nicht lesen")
    except (IndexError, KeyError):
        raise Unclear("die Kalenderdatenbank von Thunderbird hat ein unbekanntes Format")
    except OSError as e:
        raise Unclear(f"die Kalenderdatenbank von Thunderbird ist nicht lesbar ({e.strerror or 'Fehler'})")


# ------------------------------------------------------------ holen
class _Https(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl).scheme != "https":
            raise Unclear("der Link führt auf eine unverschlüsselte Adresse")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(source):
    """Der Inhalt als Text; Unclear mit einem Satz ohne den Link."""
    if source.startswith("https://"):
        end = time.monotonic() + MAX_SECONDS
        try:
            opener = urllib.request.build_opener(_Https())
            request = urllib.request.Request(source, headers={"User-Agent": "Laborkarte", "Accept": "text/calendar"})
            with opener.open(request, timeout=10) as r:
                data = bytearray()
                while True:
                    part = r.read1(65536)
                    if not part:
                        break
                    data += part
                    if len(data) > MAX_BYTES:
                        raise Unclear("der Kalender ist größer als 10 MB")
                    if time.monotonic() > end:
                        raise Unclear("das Laden dauert zu lange")
        except Unclear:
            raise
        except urllib.error.HTTPError as e:
            raise Unclear(f"der Server antwortet mit Fehler {e.code}")
        except Exception:                        # die Meldungen der Bibliothek koennen den Link enthalten
            raise Unclear("der Server ist nicht erreichbar")
    else:
        try:
            if not stat.S_ISREG(os.stat(source).st_mode):
                raise Unclear("das ist keine Datei")
            with open(source, "rb") as f:
                data = f.read(MAX_BYTES + 1)
        except OSError as e:
            raise Unclear(f"die Datei ist nicht lesbar ({e.strerror or 'Fehler'})")
        if len(data) > MAX_BYTES:
            raise Unclear("der Kalender ist größer als 10 MB")
    return bytes(data).decode("utf-8", "replace")


def clean_source(v):
    """Ein Abo-Link (https, webcal), der volle Pfad einer .ics-Datei oder "thunderbird"."""
    if not isinstance(v, str) or len(v) > 2000 or not v.strip().isprintable():
        raise RoomError("das ist weder ein Kalender-Link noch ein Dateipfad", 400)
    v = v.strip()
    if v.lower() == THUNDERBIRD:
        return THUNDERBIRD
    if v.lower().startswith(("webcal://", "webcals://")):
        v = "https://" + v.split("://", 1)[1]
    if "://" in v:
        u = urlsplit(v)
        if u.scheme.lower() != "https" or not u.hostname or " " in v:
            raise RoomError("der Kalender-Link muss mit https:// oder webcal:// beginnen", 400)
        return "https://" + v.split("://", 1)[1]
    path = os.path.expanduser(v)
    if not os.path.isabs(path) or not path.lower().endswith(".ics"):
        raise RoomError("bitte den ganzen Pfad einer .ics-Datei oder einen https-Link angeben", 400)
    return path


class Kalender:
    def __init__(self, path=None, clock=time.time, load=fetch, find=None):
        """path: Datei fuer den Link (0600), None = nur im Speicher. find: liefert den Pfad der Thunderbird-Datenbank."""
        self.path, self.clock, self.load, self.find = path, clock, load, find
        self.lock = threading.RLock()
        self.source, self.name = "", ""
        self._forget()
        if path:
            try:
                with open(path, encoding="utf-8") as f:
                    d = json.load(f)
                self.source, self.name = clean_source(d["source"]), str(d.get("name") or "")[:24]
            except FileNotFoundError:
                pass
            except (OSError, ValueError, KeyError, TypeError, RoomError):
                self.error = "die gespeicherte Angabe ist nicht lesbar, bitte den Kalender neu eintragen"

    def _forget(self):
        self.events, self.zones = [], {}
        self.found, self.unclear, self.others, self.stamp = [], [], 0, None
        self.error, self.read_at, self.tried_at = "", 0.0, 0.0

    def configured(self):
        return bool(self.source)

    def set(self, source, name=""):
        """Eintragen oder mit "" austragen."""
        source = clean_source(source) if source else ""
        with self.lock:
            self.source, self.name = source, name
            self._forget()
            if not self.path:
                return
            try:
                if not source:
                    if os.path.exists(self.path):
                        os.remove(self.path)
                    return
                os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
                fd = os.open(self.path + ".neu", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump({"source": source, "name": name}, f, ensure_ascii=False)
                os.replace(self.path + ".neu", self.path)
            except OSError as e:
                raise RoomError(f"nicht gespeichert ({e.strerror or e})", 409)

    def due(self):
        return bool(self.source) and self.clock() - self.tried_at >= EVERY_S

    def refresh(self):
        """Neu holen; ein Fehler bleibt sichtbar stehen, der letzte gute Stand gilt weiter."""
        with self.lock:
            source = self.source
            if not source:
                return
            self.tried_at = self.clock()
        try:
            if source == THUNDERBIRD:                                # ohne Sperre: das kann dauern
                events, zones = read_thunderbird((self.find or thunderbird_db)())
            else:
                events, zones = parse(self.load(source))
            error = ""
        except Unclear as e:
            events, zones, error = None, None, str(e)
        with self.lock:
            if self.source != source:
                return
            self.error = error
            if events is not None:
                self.events, self.zones, self.read_at, self.stamp = events, zones, self.clock(), None

    def items(self, code):
        """Alle Zeiten aus dem zuletzt gelesenen Stand; was zum jetzigen Code passt, hat "match"."""
        with self.lock:
            stamp_ = (code, self.read_at, int(self.clock() // 3600))
            if stamp_ != self.stamp:
                self.stamp = stamp_
                self.found, self.unclear, self.others = occurrences(self.events, self.zones, code, self.clock())
            return self.found

    def status(self, code):
        """Fuer den Gastgeber; ohne den Link."""
        found = self.items(code)
        with self.lock:
            if not self.source:
                return {"set": False, "error": self.error}
            now = self.clock()
            ahead = [o for o in found if o["match"] and o["end"] > now]
            name = ("Thunderbird auf diesem Rechner" if self.source == THUNDERBIRD else
                    urlsplit(self.source).hostname if self.source.startswith("https://") else os.path.basename(self.source))
            return {"set": True, "from": name, "error": self.error,
                    "read_at": self.read_at, "count": len(ahead), "unclear": self.unclear[:5], "others": self.others,
                    "next": [{"title": o["title"], "start": o["start"]} for o in ahead[:3]]}
