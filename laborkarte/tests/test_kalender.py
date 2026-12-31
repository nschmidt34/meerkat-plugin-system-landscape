"""Der Kalender des Gastgebers (lk/kalender.py): Serien, Zeitzonen wie bei Outlook und Thunderbird, was Gaeste davon sehen, und dass der
Abo-Link nirgends auftaucht. Alle Kalender hier sind erfunden."""
import calendar
import json
import os
import sqlite3
import stat
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lk import conf, kalender, room, termine
import test_conference as base

CODE = "Abc123_-" * 4
ZONES = kalender.iana_of("Europe/Berlin") is not None


def utc(y, mo, d, h=0, mi=0):
    return calendar.timegm((y, mo, d, h, mi, 0, 0, 0, 0))


def vcal(*parts, prodid="-//Test//DE"):
    return "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:{prodid}", *parts, "END:VCALENDAR", ""])


def vevent(*lines):
    return "\r\n".join(["BEGIN:VEVENT", *lines, "END:VEVENT"])


def outlook(code=CODE):
    """So sehen veroeffentlichte Outlook-Kalender aus: Windows-Zonennamen samt VTIMEZONE, Link in SafeLinks-Verpackung, umgebrochene Zeilen."""
    zone = "\r\n".join(["BEGIN:VTIMEZONE", "TZID:W. Europe Standard Time",
                        "BEGIN:STANDARD", "DTSTART:16010101T030000", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100",
                        "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10", "END:STANDARD",
                        "BEGIN:DAYLIGHT", "DTSTART:16010101T020000", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200",
                        "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3", "END:DAYLIGHT", "END:VTIMEZONE"])
    tz = ";TZID=W. Europe Standard Time:"
    link = f"https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Feinlass.example%2F%23{code}&data=05"
    series = vevent("UID:040000008200E00074C5B7101A82E008AAAA", "SUMMARY:Wochenplanung", f"DTSTART{tz}20270315T100000",
                    f"DTEND{tz}20270315T103000", "RRULE:FREQ=WEEKLY;UNTIL=20270419T080000Z;INTERVAL=1;BYDAY=MO;WKST=MO",
                    f"EXDATE{tz}20270322T100000", f"DESCRIPTION:Treffpunkt: <{link[:40]}\r\n {link[40:]}>\\n")
    moved = vevent("UID:040000008200E00074C5B7101A82E008AAAA", "SUMMARY:Wochenplanung (verschoben)", f"RECURRENCE-ID{tz}20270329T100000",
                   f"DTSTART{tz}20270330T140000", f"DTEND{tz}20270330T150000", f"DESCRIPTION:{link}")
    off = vevent("UID:040000008200E00074C5B7101A82E008AAAA", "SUMMARY:Abgesagt: Wochenplanung", f"RECURRENCE-ID{tz}20270405T100000",
                 f"DTSTART{tz}20270405T100000", f"DTEND{tz}20270405T103000", "STATUS:CANCELLED", f"DESCRIPTION:{link}")
    private = vevent("UID:privat-1", "SUMMARY:Zahnarzt Dr. Geheim", "LOCATION:Praxisstrasse 7", "ATTENDEE;CN=Erika Muster:mailto:erika@example.org",
                     f"DTSTART{tz}20270316T090000", f"DTEND{tz}20270316T100000")
    free = vevent("UID:frei-1", "SUMMARY:Erinnerung", "TRANSP:TRANSPARENT", f"DTSTART{tz}20270317T090000", f"DTEND{tz}20270317T100000")
    return vcal(zone, series, moved, off, private, free, prodid="Microsoft Exchange Server 2010")


def thunderbird(code=CODE):
    link = f"https://einlass.example/#{code}"
    series = vevent("CREATED:20270101T000000Z", "UID:0b7c2d3e-thunderbird", "SUMMARY:Jour fixe\\, Team", "DTSTART;TZID=Europe/Berlin:20271019T090000",
                    "DTEND;TZID=Europe/Berlin:20271019T100000", "RRULE:FREQ=WEEKLY;COUNT=4", f"LOCATION:{link}",
                    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT15M", "DESCRIPTION:Mozilla Alarm", "END:VALARM")
    return vcal(series, prodid="-//Mozilla.org/NONSGML Mozilla Calendar V1.1//EN")


def found(text, now, code=CODE):
    events, zones = kalender.parse(text)
    return kalender.occurrences(events, zones, code, now)


class Reading(unittest.TestCase):
    def test_outlook_series_with_exceptions_over_the_clock_change(self):
        out, unclear, others = found(outlook(), utc(2027, 3, 14))
        ours = [(o["title"], o["start"], o["end"] - o["start"]) for o in out if o["match"]]
        # 22.3. gestrichen, 29.3. auf den 30. verschoben, 5.4. abgesagt; ab 28.3. Sommerzeit (08:00 statt 09:00 UTC)
        self.assertEqual(ours, [("Wochenplanung", utc(2027, 3, 15, 9), 1800), ("Wochenplanung (verschoben)", utc(2027, 3, 30, 12), 3600),
                                ("Wochenplanung", utc(2027, 4, 12, 8), 1800), ("Wochenplanung", utc(2027, 4, 19, 8), 1800)])
        self.assertEqual((unclear, others), ([], 0))
        busy = [o for o in out if not o["match"]]
        self.assertEqual([(o["start"], o["end"]) for o in busy], [(utc(2027, 3, 16, 8), utc(2027, 3, 16, 9))])
        self.assertEqual(set(busy[0]), {"start", "end", "match"})           # von fremden Terminen wird nichts uebernommen
        self.assertEqual(len({o["key"] for o in out if o["match"]}), 4)
        self.assertNotIn("040000008200", "".join(o.get("key", "") for o in out))

    def test_outlook_zone_from_the_file_alone(self):
        text = outlook().replace("W. Europe Standard Time", "Eigene Zone")
        self.assertEqual([o["start"] for o in found(text, utc(2027, 3, 14))[0] if o["match"]],
                         [utc(2027, 3, 15, 9), utc(2027, 3, 30, 12), utc(2027, 4, 12, 8), utc(2027, 4, 19, 8)])

    @unittest.skipUnless(ZONES, "keine Zeitzonendaten (Windows: pip install tzdata)")
    def test_thunderbird_series_over_the_end_of_summer_time(self):
        out = found(thunderbird(), utc(2027, 10, 1))[0]
        self.assertEqual([o["start"] for o in out], [utc(2027, 10, 19, 7), utc(2027, 10, 26, 7), utc(2027, 11, 2, 8), utc(2027, 11, 9, 8)])
        self.assertEqual({o["title"] for o in out}, {"Jour fixe, Team"})

    @unittest.skipUnless(ZONES, "keine Zeitzonendaten (Windows: pip install tzdata)")
    def test_old_thunderbird_zone_name_and_utc(self):
        link = f"LOCATION:{CODE}"
        text = vcal(vevent("UID:a", "SUMMARY:A", "DTSTART;TZID=/mozilla.org/20070129_1/Europe/Berlin:20270701T120000", "DURATION:PT45M", link),
                    vevent("UID:b", "SUMMARY:B", "DTSTART:20270702T120000Z", "DTEND:20270702T123000Z", link))
        out = found(text, utc(2027, 6, 30))[0]
        self.assertEqual([(o["start"], o["end"] - o["start"]) for o in out], [(utc(2027, 7, 1, 10), 2700), (utc(2027, 7, 2, 12), 1800)])

    def test_rules(self):
        def days(rule, start="20270104T120000Z", now=utc(2027, 1, 1), extra=()):
            text = vcal(vevent("UID:r", f"DTSTART:{start}", "DURATION:PT1H", f"RRULE:{rule}", f"LOCATION:{CODE}", *extra))
            return [time.strftime("%m-%d", time.gmtime(o["start"])) for o in found(text, now)[0]]
        self.assertEqual(days("FREQ=DAILY;COUNT=3"), ["01-04", "01-05", "01-06"])
        self.assertEqual(days("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=6"), ["01-04", "01-05", "01-06", "01-07", "01-08", "01-11"])
        self.assertEqual(days("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;UNTIL=20270201T120000Z"), ["01-04", "01-07", "01-18", "01-21", "02-01"])
        self.assertEqual(days("FREQ=MONTHLY;BYDAY=1MO;COUNT=3"), ["01-04", "02-01", "03-01"])
        self.assertEqual(days("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3", "20270129T120000Z", utc(2027, 2, 1)), ["01-29", "02-26", "03-31"])
        self.assertEqual(days("FREQ=MONTHLY;BYMONTHDAY=31;COUNT=2", "20270131T120000Z", utc(2027, 2, 1)), ["01-31", "03-31"])
        self.assertEqual(days("FREQ=YEARLY;COUNT=5"), ["01-04"])            # der naechste liegt weiter als zwei Monate weg
        self.assertEqual(days("FREQ=WEEKLY", "20200106T120000Z")[:2], ["12-28", "01-04"])      # alte Serie: nur das Fenster um heute
        self.assertEqual(days("FREQ=WEEKLY;COUNT=3", extra=("EXDATE;VALUE=DATE:20270111",)), ["01-04", "01-18"])

    def test_what_is_not_understood_is_said(self):
        text = vcal(vevent("UID:a", "SUMMARY:Stuendlich", "DTSTART:20270104T120000Z", "DURATION:PT1H", "RRULE:FREQ=HOURLY", f"LOCATION:{CODE}"),
                    vevent("UID:b", "SUMMARY:Geheim", "DTSTART;TZID=Mond/Krater:20270104T120000", "DURATION:PT1H"),
                    vevent("UID:c", "SUMMARY:Gut", "DTSTART:20270105T120000Z", "DURATION:PT1H", f"LOCATION:{CODE}"))
        out, unclear, others = found(text, utc(2027, 1, 1))
        self.assertEqual(([o["title"] for o in out], unclear, others), (["Gut"], ["Stuendlich"], 1))
        with self.assertRaises(kalender.Unclear):
            kalender.parse("<html>Anmelden</html>")

    def test_another_code_matches_nothing(self):
        self.assertFalse([o for o in found(outlook(), utc(2027, 3, 14), "x" * 32)[0] if o["match"]])
        self.assertFalse([o for o in found(outlook(), utc(2027, 3, 14), None)[0] if o["match"]])

    def test_sources(self):
        self.assertEqual(kalender.clean_source(" webcal://example.org/a.ics "), "https://example.org/a.ics")
        self.assertEqual(kalender.clean_source("~/k.ics"), os.path.expanduser("~/k.ics"))
        for bad in ("http://example.org/a.ics", "file:///etc/passwd", "ftp://x/a.ics", "k.ics", "/etc/passwd", "https://", "a\nb", 5):
            with self.assertRaises(room.RoomError, msg=bad):
                kalender.clean_source(bad)

    def test_a_failed_load_never_names_the_link(self):
        with self.assertRaises(kalender.Unclear) as e:
            kalender.fetch("https://kalender.invalid/sehr-geheim-123/k.ics")
        self.assertNotIn("geheim", str(e.exception))
        self.assertNotIn("invalid", str(e.exception))
        with self.assertRaises(kalender.Unclear):
            kalender.fetch(os.devnull)


class Store(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, "kalender.json")
        self.now = utc(2027, 3, 14)
        self.text = outlook()

    def load(self, source):
        if isinstance(self.text, Exception):
            raise self.text
        return self.text

    def make(self):
        return kalender.Kalender(self.path, clock=lambda: self.now, load=self.load)

    def test_private_kept_and_never_given_back(self):
        k = self.make()
        k.set("https://outlook.example/owa/calendar/geheim-42/calendar.ics", "Kim")
        k.refresh()
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(os.stat(self.path).st_mode), 0o600)
        out = json.dumps(k.status(CODE))
        self.assertNotIn("geheim", out)
        self.assertEqual((k.status(CODE)["from"], k.status(CODE)["count"]), ("outlook.example", 4))
        again = self.make()
        self.assertEqual((again.source, again.name), (k.source, "Kim"))
        again.set("")
        self.assertFalse(os.path.exists(self.path))
        self.assertEqual(again.items(CODE), [])

    def test_an_outage_is_visible_and_the_last_state_stays(self):
        k = self.make()
        k.set("https://outlook.example/k.ics")
        k.refresh()
        self.assertFalse(k.due())
        self.now += kalender.EVERY_S
        self.assertTrue(k.due())
        self.text = kalender.Unclear("der Server ist nicht erreichbar")
        k.refresh()
        s = k.status(CODE)
        self.assertEqual((s["error"], s["count"] > 0), ("der Server ist nicht erreichbar", True))

    def termine(self, k):
        return termine.Termine(os.path.join(self.tmp.name, "termine.json"), clock=lambda: self.now, kalender=k)

    def test_appointments_from_the_calendar_count_once(self):
        k = self.make()
        k.set("https://outlook.example/k.ics", "Kim")
        k.refresh()
        t = self.termine(k)
        t.set_code(CODE)
        self.assertEqual((t.permanent(), t.link_code()), (True, CODE))
        self.assertEqual(len(t.entries()), 4)
        t.add("Gleiche Zeit", utc(2027, 3, 15, 9), 30)                     # von Hand angelegt und in Outlook geplant: einmal
        self.assertEqual([e["title"] for e in t.entries()][:2], ["Gleiche Zeit", "Wochenplanung (verschoben)"])

        self.now = utc(2027, 3, 15, 9) - termine.OPEN_S
        self.assertEqual(t.to_open(), ("Gleiche Zeit", ""))
        t.ended_by_hand(self.now)
        self.assertIsNone(t.to_open())
        self.now = utc(2027, 3, 30, 12) - termine.OPEN_S                   # nur diese eine: die naechste oeffnet wieder
        self.assertEqual(t.to_open(), ("Wochenplanung (verschoben)", "Kim"))
        first = t.due()
        self.assertIsNone(first)
        self.now += termine.OPEN_S - 30
        first = t.due()["id"]
        t.ended_by_hand(self.now)
        self.assertIsNone(self.termine(k).to_open())                       # ueberlebt den Neustart
        self.now = utc(2027, 4, 12, 8) - 30
        self.assertNotEqual(t.due()["id"], first)                          # jede Wiederholung zaehlt und beamt neu
        self.assertIsNotNone(t.to_open())

    def test_our_own_file_in_the_calendar_and_moved_there(self):
        k = self.make()
        k.set(os.path.abspath("/x/k.ics"))
        t = self.termine(k)
        t.set_code(CODE)
        item = t.add("Planung", utc(2027, 3, 20, 9), 30)
        entry = lambda at: vcal(vevent(f"UID:{item['id']}@laborkarte", "SUMMARY:Planung", f"DTSTART:{at}", "DURATION:PT30M", f"LOCATION:{CODE}"))
        self.text = entry("20270320T090000Z")
        k.refresh()
        self.assertEqual([(e["id"], e["start"]) for e in t.entries()], [(item["id"], utc(2027, 3, 20, 9))])
        self.text = entry("20270321T090000Z")
        self.now += kalender.EVERY_S
        k.refresh()
        self.assertEqual([e["start"] for e in t.entries()], [utc(2027, 3, 21, 9)])

    def test_the_week_shows_others_only_as_busy(self):
        self.text = vcal(*[vevent(f"UID:p{i}", f"SUMMARY:Privat {i}", "LOCATION:Daheim", f"DTSTART:20270316T{a}00Z", f"DTEND:20270316T{b}00Z")
                           for i, (a, b) in enumerate((("0800", "0900"), ("0830", "0930"), ("1100", "1130")))],
                         vevent("UID:ours", "SUMMARY:Planung", "DTSTART:20270316T140000Z", "DURATION:PT30M", f"LOCATION:{CODE}"))
        k = self.make()
        k.set(os.path.abspath("/x/k.ics"))
        k.refresh()
        t = self.termine(k)
        t.set_code(CODE)
        out = t.week(utc(2027, 3, 15), utc(2027, 3, 22))
        self.assertEqual(out["ours"], [{"start": utc(2027, 3, 16, 14), "end": utc(2027, 3, 16, 14, 30), "title": "Planung"}])
        self.assertEqual(out["busy"], [[utc(2027, 3, 16, 8), utc(2027, 3, 16, 9, 30)], [utc(2027, 3, 16, 11), utc(2027, 3, 16, 11, 30)]])
        self.assertNotIn("Privat", json.dumps(out))
        self.assertNotIn("Daheim", json.dumps(out))


# Schema wie in Thunderbirds calendar-data/local.sqlite (nur die Spalten, die es dort gibt); alle Zeilen sind erfunden
SCHEMA = """
CREATE TABLE cal_events (cal_id TEXT, id TEXT, time_created INTEGER, last_modified INTEGER, title TEXT, priority INTEGER, privacy TEXT,
    ical_status TEXT, flags INTEGER, event_start INTEGER, event_end INTEGER, event_stamp INTEGER, event_start_tz TEXT, event_end_tz TEXT,
    recurrence_id INTEGER, recurrence_id_tz TEXT, alarm_last_ack INTEGER, offline_journal INTEGER);
CREATE TABLE cal_properties (item_id TEXT, key TEXT, value BLOB, recurrence_id INTEGER, recurrence_id_tz TEXT, cal_id TEXT);
CREATE TABLE cal_recurrence (item_id TEXT, cal_id TEXT, icalString TEXT);
"""
BERLIN = "Europe/Berlin"


def add_event(db, uid, title, start, end, tz=BERLIN, flags=0, status=None, rid=None, location=None, rules=()):
    us = lambda t: None if t is None else t * 1000000
    db.execute("INSERT INTO cal_events (cal_id, id, title, flags, ical_status, event_start, event_end, event_start_tz, event_end_tz, "
               "recurrence_id, recurrence_id_tz) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
               ("k1", uid, title, flags, status, us(start), us(end), tz, tz, us(rid), tz if rid else None))
    if location:
        db.execute("INSERT INTO cal_properties (item_id, key, value, recurrence_id, recurrence_id_tz, cal_id) VALUES (?,?,?,?,?,?)",
                   (uid, "LOCATION", location.encode(), us(rid), tz if rid else None, "k1"))
    for line in rules:
        db.execute("INSERT INTO cal_recurrence VALUES (?,?,?)", (uid, "k1", line + "\r\n"))


@unittest.skipUnless(ZONES, "keine Zeitzonendaten (Windows: pip install tzdata)")
class Thunderbird(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, "local.sqlite")
        self.db = sqlite3.connect(self.path)
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA)

    def fill(self):
        link = f"https://einlass.example/#{CODE}"
        # montags 10 Uhr Ortszeit ab 15.3.2027; 22.3. geloescht, 29.3. auf den 30. verschoben, 5.4. abgesagt
        add_event(self.db, "serie", "Jour fixe", utc(2027, 3, 15, 9), utc(2027, 3, 15, 10), flags=4 | 16 | 32, location=link,
                  rules=("RRULE:FREQ=WEEKLY;COUNT=5", "EXDATE;TZID=Europe/Berlin:20270322T100000"))
        add_event(self.db, "serie", "Jour fixe verschoben", utc(2027, 3, 30, 12), utc(2027, 3, 30, 13), rid=utc(2027, 3, 29, 8), location=link)
        add_event(self.db, "serie", "Jour fixe", utc(2027, 4, 5, 8), utc(2027, 4, 5, 9), rid=utc(2027, 4, 5, 8), status="CANCELLED", location=link)
        add_event(self.db, "privat", "Zahnarzt Geheim", utc(2027, 3, 16, 8), utc(2027, 3, 16, 9), location="Praxis")
        add_event(self.db, "frei", "Geburtstag", utc(2027, 3, 17), utc(2027, 3, 18), tz="floating", flags=8, location=link)
        add_event(self.db, "utc", "In UTC", utc(2027, 3, 18, 12), utc(2027, 3, 18, 13), tz="UTC", location=link)
        self.db.commit()

    def read(self, now=utc(2027, 3, 14)):
        events, zones = kalender.read_thunderbird(self.path)
        return kalender.occurrences(events, zones, CODE, now)

    def test_series_exceptions_and_zones(self):
        self.fill()
        out, unclear, others = self.read()
        self.assertEqual((unclear, others), ([], 0))
        self.assertEqual([(o["title"], o["start"]) for o in out if o["match"]],
                         [("Jour fixe", utc(2027, 3, 15, 9)), ("In UTC", utc(2027, 3, 18, 12)), ("Jour fixe verschoben", utc(2027, 3, 30, 12)),
                          ("Jour fixe", utc(2027, 4, 12, 8))])           # ab 28.3. Sommerzeit
        others = [o for o in out if not o["match"]]                 # der fremde Termin und der ganze Tag: nur belegte Zeit
        self.assertEqual([o["start"] for o in others], [utc(2027, 3, 16, 8), int(time.mktime((2027, 3, 17, 0, 0, 0, 0, 0, -1)))])
        self.assertEqual({k for o in others for k in o}, {"start", "end", "match"})

    def test_floating_own_zone_and_unknown_zone(self):
        zone = "\r\n".join(["BEGIN:VTIMEZONE", "TZID:Eigene", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0300",
                             "TZOFFSETTO:+0300", "END:STANDARD", "END:VTIMEZONE", ""])
        add_event(self.db, "a", "Eigene Zone", utc(2027, 3, 15, 9), utc(2027, 3, 15, 10), tz=zone, location=CODE,
                  rules=("RRULE:FREQ=DAILY;COUNT=2",), flags=16)
        add_event(self.db, "b", "Ohne Zone", utc(2027, 3, 20, 9), utc(2027, 3, 20, 10), tz="floating", location=CODE)
        add_event(self.db, "c", "Unbekannt", utc(2027, 3, 21, 9), utc(2027, 3, 21, 10), tz="Mond/Krater", location=CODE)
        self.db.commit()
        out, unclear, _ = self.read()
        self.assertEqual([o["start"] for o in out], [utc(2027, 3, 15, 9), utc(2027, 3, 16, 9), int(time.mktime((2027, 3, 20, 9, 0, 0, 0, 0, -1)))])
        self.assertEqual(unclear, ["Unbekannt"])

    def state(self):
        out = {}
        for name in sorted(os.listdir(self.tmp.name)):
            with open(os.path.join(self.tmp.name, name), "rb") as f:
                out[name] = (f.read(), os.stat(f.fileno()).st_mtime_ns)
        return out

    def test_only_reads_never_locks(self):
        self.fill()
        before = self.state()
        self.read()
        self.assertEqual(self.state(), before)
        self.db.execute("BEGIN IMMEDIATE")                              # Thunderbird schreibt gerade
        add_event(self.db, "neu", "Halb geschrieben", utc(2027, 3, 19, 9), utc(2027, 3, 19, 10), location=CODE)
        self.assertNotIn("Halb geschrieben", [o.get("title") for o in self.read()[0]])
        self.db.commit()                                                # nichts hat ihn dabei aufgehalten
        self.assertIn("Halb geschrieben", [o.get("title") for o in self.read()[0]])

    def test_write_ahead_log_is_read_too(self):
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA wal_autocheckpoint=0")
        self.fill()
        self.assertGreater(os.path.getsize(self.path + "-wal"), 0)
        self.assertEqual(len([o for o in self.read()[0] if o["match"]]), 4)

    def test_chosen_as_source(self):
        self.fill()
        store = os.path.join(self.tmp.name, "kalender.json")
        k = kalender.Kalender(store, clock=lambda: utc(2027, 3, 14), find=lambda: self.path)
        self.assertEqual(k.items(CODE), [])                             # erst lesen, wenn der Gastgeber es waehlt
        self.assertFalse(k.due())
        k.set("Thunderbird")
        k.refresh()
        s = k.status(CODE)
        self.assertEqual((s["from"], s["error"], s["count"]), ("Thunderbird auf diesem Rechner", "", 4))
        self.assertEqual(kalender.Kalender(store).source, "thunderbird")
        self.assertNotIn(self.path, json.dumps(s))
        k.find = lambda: os.path.join(self.tmp.name, "weg.sqlite")
        k.refresh()
        self.assertIn("nicht lesbar", k.status(CODE)["error"])
        self.assertEqual(k.status(CODE)["count"], 4)

    def test_a_foreign_database_is_refused_with_words(self):
        self.db.executescript("DROP TABLE cal_events; CREATE TABLE cal_events (id TEXT); INSERT INTO cal_events VALUES ('x')")
        with self.assertRaises(kalender.Unclear):
            self.read()


class Routes(base.Base):
    """Die Wege: Kalender eintragen, an der Tafel zeigen, gemeinsam einen Folgetermin festlegen."""

    def setUp(self):
        super().setUp()
        self.app.cfg["conference"]["public_url"] = "https://einlass.example"
        self.app.conf = conf.make(self.app, self.port)
        self.addCleanup(self.app.conf.shutdown)
        self.token = self.host_raw("session", {}, token=None)[1]["token"]
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file = os.path.join(self.tmp.name, "kalender.ics")

    def admitted(self, name="Alex"):
        g = base.Guest(self, name)
        g.join()
        self.hop("admit", pid=g.pid, ok=True)
        return g

    def write(self, code):
        start = (int(time.time()) // 3600 + 30) * 3600
        stamp = lambda t: time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(t))
        with open(self.file, "w", encoding="utf-8") as f:
            f.write(vcal(vevent("UID:p", "SUMMARY:Zahnarzt Geheim", "LOCATION:Praxis", f"DTSTART:{stamp(start)}", "DURATION:PT1H"),
                         vevent("UID:q", "SUMMARY:Planung", f"DTSTART:{stamp(start + 7200)}", "DURATION:PT1H", f"LOCATION:https://x/#{code}")))
        return start

    def show(self):
        self.hop("view", view={"surface": "kalender"})

    def week(self, start):
        return {"from": start - 86400, "to": start + 86400}

    def test_link_stays_and_the_file_is_read(self):
        status, out = self.host_raw("kalender", {"source": self.file})
        self.assertEqual(status, 200, out)
        self.assertIn("nicht lesbar", out["kalender"]["error"])
        self.assertTrue(out["link"].startswith("https://einlass.example/#"))
        code = out["link"].split("#")[1]
        self.write(code)
        out = self.host_raw("kalender-lesen", {})[1]
        self.assertEqual((out["kalender"]["error"], out["kalender"]["count"], out["kalender"]["from"]), ("", 1, "kalender.ics"))
        self.start()
        self.assertEqual(self.code, code)
        self.host_raw("stop", {})
        self.start()
        self.assertEqual(self.code, code)
        self.host_raw("kalender", {"source": ""})
        self.assertIsNone(self.host_raw("session", {}, token=None)[1]["link"])

    def test_entering_it_keeps_the_running_link(self):
        self.start()
        out = self.host_raw("kalender", {"source": self.file})[1]
        self.assertTrue(out["link"].endswith("#" + self.code))

    def test_guests_see_it_only_while_shown_and_only_busy_times(self):
        self.host_raw("kalender", {"source": self.file})
        start = self.write(self.app.conf.termine.link_code())
        self.host_raw("kalender-lesen", {})
        self.start()
        g = self.admitted()
        self.assertEqual(g.op("view", view={"surface": "kalender"})[0], 403)        # gezeigt wird er nur vom Gastgeber
        self.assertEqual(g.post("calendar", self.week(start))[0], 403)
        self.assertNotIn("cal", g.poll())
        self.assertEqual(g.op("cal_propose", start=start, minutes=30)[0], 403)
        self.show()
        status, out = g.post("calendar", self.week(start))
        self.assertEqual(status, 200, out)
        self.assertEqual([e["title"] for e in out["ours"]], ["Planung"])
        self.assertEqual(out["busy"], [[start, start + 3600]])
        everything = json.dumps([out, g.poll()])
        for never in ("Zahnarzt", "Praxis", "kalender.ics", self.file):
            self.assertNotIn(never, everything)
        self.assertEqual(g.op("view", view={"surface": "board"})[0], 403)           # und nicht von Gaesten weggeschaltet
        for path in ("/api/conf/kalender", "/api/conf/kalender-lesen", "/api/conf/planen"):
            self.assertEqual(base.request(self.gport, "POST", path, {}, g.headers())[0], 404, path)
        self.hop("view", view={"surface": "board"})
        self.assertEqual(g.post("calendar", self.week(start))[0], 403)

    def test_propose_together_host_confirms(self):
        self.start()
        g = self.admitted()
        self.hop("seat", seat="any")
        self.assertEqual(g.op("seat", seat="any")[0], 200)
        self.show()
        start = (int(time.time()) // 900 + 200) * 900
        self.assertEqual(g.op("cal_week", week=1)[0], 200)
        self.assertEqual(g.op("cal_propose", start=start + 100, minutes=45)[0], 200)
        cal = self.host("poll", {"rev": 0, "wait": 0})["cal"]
        self.assertEqual((cal["week"], cal["proposal"]), (1, {"start": start, "minutes": 45, "by": "Alex"}))
        self.assertEqual(g.op("cal_confirm")[0], 403)
        self.assertEqual(g.post("cal_ics", {})[0], 404)
        stand = lambda: self.host_raw("session", {}, token=None)[1]["termine"]
        alt = self.host_raw("room/op", {"op": "cal_confirm", "title": "Alt", "start": start + 900, "minutes": 45})   # der Gastgeber sah einen anderen
        self.assertEqual((alt[0], stand()), (409, []))
        self.hop("cal_confirm", title="Folgetermin Planung", start=start, minutes=45)
        cal = g.poll()["cal"]
        self.assertEqual((cal["proposal"], cal["confirmed"]["title"], cal["confirmed"]["start"]), (None, "Folgetermin Planung", start))
        listed = self.host_raw("session", {}, token=None)[1]["termine"]
        self.assertEqual([(t["title"], t["start"], t["minutes"]) for t in listed], [("Folgetermin Planung", start, 45)])
        status, _, data = base.request(self.gport, "POST", "/api/room/cal_ics", {}, g.headers())
        self.assertEqual(status, 200, data)
        self.assertIn("https://einlass.example/#" + self.code, data.decode().replace("\r\n ", ""))
        out = self.host_raw("planen", {"id": cal["confirmed"]["id"]})[1]
        for url, host in ((out["office"], "https://outlook.office.com/calendar/deeplink/compose?"), (out["live"], "https://outlook.live.com/")):
            self.assertTrue(url.startswith(host), url)
            self.assertIn("rru=addevent", url)
            self.assertIn("startdt=" + time.strftime("%Y-%m-%dT%H%%3A%M%%3A%SZ", time.gmtime(start)), url)
            self.assertIn("enddt=" + time.strftime("%Y-%m-%dT%H%%3A%M%%3A%SZ", time.gmtime(start + 2700)), url)
            self.assertIn("location=https%3A%2F%2Feinlass.example%2F%23" + self.code, url)
            self.assertNotIn("+", url)
            self.assertNotIn("&to=", url)                                   # wen er einlaedt, traegt der Gastgeber selbst ein
        self.assertEqual(self.host_raw("planen", {"id": "nix"})[0], 404)
        self.assertEqual(g.op("cal_propose", start=time.time() - 86400, minutes=30)[0], 400)
        self.assertEqual(g.op("cal_week", week=99)[0], 400)


class SelfOpening(base.Base):
    def setUp(self):
        super().setUp()
        self.token = self.host_raw("session", {}, token=None)[1]["token"]
        self.now = time.time()
        self.app.conf.termine.clock = lambda: self.now

    def test_opens_for_a_termin_and_stays_closed_after_stop(self):
        c = self.app.conf
        c.open_due()
        self.assertIsNone(c.session)
        c.termine.add("Planung", self.now + 3600, 30, name="Kim")
        c.open_due()
        self.assertIsNone(c.session)                                        # noch zu frueh
        self.now += 3600 - termine.OPEN_S
        c.open_due()
        self.assertEqual((c.session.auto, c.session.room.host.name), ("Planung", "Kim"))
        self.assertEqual(self.host_raw("session", {}, token=None)[1]["auto"], "Planung")
        same = c.session
        c.open_due()
        self.assertIs(c.session, same)
        self.gport, self.code = same.server.server_address[1], same.code
        g = base.Guest(self, "Alex")
        self.assertEqual(g.join()[1]["state"], "waiting")                   # rein kommt nur, wen der Gastgeber reinlaesst
        self.host_raw("stop", {})
        c.open_due()
        self.assertIsNone(c.session)

    def opened(self, title="Planung", minutes=30):
        c = self.app.conf
        c.termine.add(title, self.now + 60, minutes)
        c.open_due()
        self.assertIsNotNone(c.session)
        self.gport, self.code = c.session.server.server_address[1], c.session.code
        return c

    def admitted(self):
        g = base.Guest(self, "Alex")
        self.assertEqual(g.join()[0], 200)
        self.hop("admit", pid=g.pid, ok=True)
        return g

    def test_closes_after_the_end_once_nobody_is_there(self):
        c = self.opened()
        self.assertFalse(c.close_due())                                     # noch vor dem Beginn
        g = self.admitted()
        self.now += 60 + 1800 + 1
        self.assertFalse(c.close_due())                                     # der Gast ist noch da
        c.session.room.people[g.pid].seen -= room.AWAY_AFTER + 1            # er hat die Seite zugemacht
        self.assertTrue(c.close_due())
        self.assertIsNone(c.session)
        c.open_due()
        self.assertIsNone(c.session)

    def test_someone_knocking_keeps_it_open(self):
        c = self.opened()
        g = base.Guest(self, "Alex")
        g.join()
        self.now += 60 + 1800 + 1
        self.assertFalse(c.close_due())
        self.hop("admit", pid=g.pid, ok=False)
        self.assertTrue(c.close_due())

    def test_not_before_the_end_and_not_before_the_next_one(self):
        c = self.opened()
        self.now += 60 + 1700
        self.assertFalse(c.close_due())                                     # niemand da, aber der Termin laeuft
        c.termine.add("Gleich danach", self.now + 100 + 600, 30)            # beginnt zehn Minuten nach dem Ende
        self.now += 200
        self.assertFalse(c.close_due())
        self.now += 600 + 1800
        self.assertTrue(c.close_due())

    def test_a_deleted_termin_still_waits_for_its_end(self):
        c = self.opened()
        c.termine.remove(c.termine.list()[0]["id"])
        self.assertFalse(c.close_due())
        self.now += 60 + 1800 + 1
        self.assertTrue(c.close_due())

    def test_by_hand_stays_open(self):
        c = self.app.conf
        c.termine.add("Planung", self.now + 60, 30)
        self.start()
        c.open_due()
        self.now += 60 + 1800 + 60
        self.assertFalse(c.close_due())
        self.assertIsNotNone(c.session)

    def test_taken_over_stays_open(self):
        for take in (lambda: self.host_raw("newlink", {}), lambda: self.host_raw("start", {}),
                     lambda: self.hop("tour", on=True)):
            c = self.opened()
            self.now += 60 + 1800 + 1
            take()
            self.assertFalse(c.close_due())
            self.host_raw("stop", {})

    def test_using_it_during_the_termin_is_no_takeover(self):
        c = self.opened()
        self.hop("tour", on=True)
        self.now += 60 + 1800 + 1
        self.hop("tour", on=False)
        self.assertTrue(c.close_due())

    def test_closes_after_a_restart_of_the_service_too(self):
        c = self.opened()
        c.stop(0)                                                           # Dienst weg, nicht von Hand beendet
        c.open_due()                                                        # und wieder da, waehrend der Termin laeuft
        self.assertIsNotNone(c.session.auto)
        self.now += 60 + 1800 + 1
        self.assertTrue(c.close_due())

    def test_not_after_the_end(self):
        self.app.conf.termine.add("Planung", self.now + 100, 30)
        self.now += 100 + 1800 + 1
        self.app.conf.open_due()
        self.assertIsNone(self.app.conf.session)

    def test_an_earlier_session_that_was_stopped_does_not_close_the_termin(self):
        c = self.app.conf
        c.termine.add("Planung", self.now + 3600, 30)
        self.start()
        self.host_raw("stop", {})                                           # eine Stunde vorher, hat damit nichts zu tun
        self.now += 3600
        c.open_due()
        self.assertIsNotNone(c.session)


if __name__ == "__main__":
    unittest.main()
