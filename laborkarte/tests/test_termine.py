"""Fuehrung und Termine der Konferenz: wer darf was, die Kalenderdatei, und dass der Link eines Termins gilt, ohne den Zugang zu oeffnen."""
import json
import os
import stat
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lk import conf, room, termine
import test_conference as base


class Tour(base.Base):
    joins = 0

    def setUp(self):
        super().setUp()
        self.start()

    def admitted(self, name):
        g = base.Guest(self, name)
        self.joins += 1                                 # je ein eigener Anschluss: die Bremse zaehlt Beitritte je Quelle
        self.assertEqual(g.join(**{"X-Forwarded-For": f"10.0.0.{self.joins}"})[0], 200)
        self.hop("admit", pid=g.pid, ok=True)
        return g

    def test_offer_follow_and_end(self):
        a, b = self.admitted("Alex"), self.admitted("Berta")
        self.assertEqual(a.op("tour", on=True)[0], 200)
        tour = b.poll()["tour"]
        self.assertEqual((tour["by"], tour["count"]), (a.pid, 0))
        b.poll(follow=tour["n"])
        a.poll(follow=tour["n"])                                        # wer fuehrt, zaehlt nicht mit
        self.assertEqual(self.host("poll", {"rev": 0, "wait": 0})["tour"]["count"], 1)
        self.assertEqual(b.op("tour", on=False)[0], 403)                # beenden nur Fuehrende oder der Gastgeber
        self.assertEqual(b.op("tour", on=True)[0], 409)                 # es laeuft schon eine
        self.assertEqual(a.op("tour", on=False)[0], 200)
        self.assertIsNone(b.poll()["tour"])

    def test_host_takes_over_and_ends(self):
        a = self.admitted("Alex")
        a.op("tour", on=True)
        first = a.poll()["tour"]["n"]
        self.hop("tour", on=True)
        tour = a.poll()["tour"]
        self.assertEqual(tour["by"], self.session.room.host.id)
        self.assertNotEqual(tour["n"], first)                           # wird neu gefragt
        self.hop("tour", on=False)
        self.assertEqual(a.op("tour", on=True)[0], 429)                 # nicht sofort wieder alle fragen

    def test_gone_with_the_guide(self):
        a, b = self.admitted("Alex"), self.admitted("Berta")
        a.op("tour", on=True)
        self.hop("kick", pid=a.pid)
        self.assertIsNone(b.poll()["tour"])

    def test_pause_hides_it_and_strangers_cannot(self):
        a, b = self.admitted("Alex"), self.admitted("Berta")
        a.op("tour", on=True)
        self.hop("pause", on=True)
        self.assertIsNone(b.poll()["tour"])
        self.assertEqual(b.op("tour", on=True)[0], 423)
        waiting = base.Guest(self, "Carl")
        waiting.join()
        self.assertEqual(waiting.op("tour", on=True)[0], 403)
        self.assertEqual(a.op("tour", on="ja")[0], 400)

    def test_any_seat(self):
        guests = [self.admitted(f"G{i}") for i in range(11)]
        seats = [g.op("seat", seat="any")[1]["seat"] for g in guests]
        self.assertEqual(sorted(seats[:10]), list(range(10)))
        self.assertIsNone(seats[10])                                    # voll: man steht dabei
        self.assertEqual(guests[0].op("seat", seat="any")[1]["seat"], seats[0])      # wer sitzt, bleibt sitzen


class Store(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, "lk", "termine.json")
        self.now = 1_800_000_000.0

    def make(self, path=True):
        return termine.Termine(self.path if path else None, clock=lambda: self.now)

    def test_kept_over_a_restart_and_private(self):
        t = self.make()
        item = t.add("Planung", self.now + 3600, 30)
        code = t.link_code()
        self.assertGreaterEqual(len(code), 30)
        again = self.make()
        self.assertEqual((again.list(), again.link_code()), ([item], code))
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(os.stat(self.path).st_mode), 0o600)

    def test_code_is_forgotten_after_the_last_one(self):
        t = self.make()
        first = t.add("Eins", self.now + 100, 30)
        code = t.link_code()
        t.add("Zwei", self.now + 9000, 30)
        t.remove(first["id"])
        self.assertEqual(t.link_code(), code)
        self.now += 9000 + 30 * 60 + termine.KEEP_S + 1
        self.assertEqual((t.list(), t.link_code()), ([], None))
        self.assertNotEqual(t.add("Drei", self.now + 60, 30) and t.link_code(), code)

    def test_refused(self):
        t = self.make(False)
        for bad in (("", self.now + 60, 30), ("x" * 81, self.now + 60, 30), ("a\nb", self.now + 60, 30), ("x", self.now - 3600, 30),
                    ("x", self.now + 500 * 86400, 30), ("x", "morgen", 30), ("x", self.now + 60, 1), ("x", self.now + 60, 30.5), ("x", float("nan"), 30)):
            with self.assertRaises(room.RoomError, msg=bad):
                t.add(*bad)
        for _ in range(termine.MAX_TERMINE):
            t.add("x", self.now + 60, 30)
        with self.assertRaises(room.RoomError):
            t.add("x", self.now + 60, 30)

    def test_broken_file(self):
        os.makedirs(os.path.dirname(self.path))
        with open(self.path, "w") as f:
            f.write("{kaputt")
        self.assertEqual(self.make().list(), [])

    def test_countdown_is_relative(self):
        t = self.make(False)
        t.add("Planung", self.now + 600, 30)
        self.assertIsNone(t.due())
        self.assertEqual(t.soon()["in"], 600)
        self.now += 600 - 59
        self.assertEqual((t.due()["in"], t.due()["left"]), (59, 59 + 1800))
        self.now += 120
        self.assertEqual(t.due()["in"], -61)
        self.now += 1800
        self.assertIsNone(t.due())


class Calendar(unittest.TestCase):
    def test_file(self):
        start = 1_800_000_000          # 2027-01-15 08:00:00 UTC
        link = "https://einlass.example/#" + "c" * 32
        data = termine.ics({"id": "abc", "title": "Planung; Teil 1, für alle – " + "ü" * 40, "start": start, "minutes": 45}, link, now=start - 100)
        self.assertTrue(data.endswith(b"END:VCALENDAR\r\n"))
        lines = data.split(b"\r\n")
        self.assertTrue(all(len(x) <= 75 and b"\n" not in x for x in lines))
        for x in lines:
            x.decode("utf-8")                                           # kein Zeichen zerschnitten
        text = data.decode("utf-8").replace("\r\n ", "")
        for want in ("DTSTART:20270115T080000Z", "DTEND:20270115T084500Z", "SUMMARY:Planung\\; Teil 1\\, für alle", f"LOCATION:{link}",
                     f"Einladungslink: {link}", "BEGIN:VALARM", "TRIGGER:-PT2M", "UID:abc@laborkarte"):
            self.assertIn(want, text)
        for never in ("ATTENDEE", "ORGANIZER", "METHOD"):               # nichts, was ein Programm zum Versenden bewegt
            self.assertNotIn(never, text)


class Routes(base.Base):
    def add(self, **more):
        d = dict({"title": "Planung", "start": time.time() + 3600, "minutes": 30}, **more)
        status, out = self.host_raw("termin", d)
        self.assertEqual(status, 200, out)
        return out["termine"][-1]

    def link(self, tid):
        status, _, data = base.request(self.port, "POST", "/api/conf/ics", {"id": tid}, self.host_headers())
        self.assertEqual(status, 200, data)
        return data.decode().replace("\r\n ", "").split("LOCATION:")[1].split("\r\n")[0]

    def test_link_stays_while_a_termin_is_due(self):
        self.app.cfg["conference"]["public_url"] = "https://einlass.example"
        self.app.conf = conf.make(self.app, self.port)
        self.addCleanup(self.app.conf.shutdown)
        self.token = self.host_raw("session", {}, token=None)[1]["token"]
        t = self.add()                                                  # ohne laufende Sitzung
        link = self.link(t["id"])
        self.start()
        self.assertEqual(link, "https://einlass.example/#" + self.code)
        self.host_raw("stop", {})
        self.start()
        self.assertTrue(link.endswith("#" + self.code))                  # auch nach "Sitzung beenden"
        self.host_raw("newlink", {})
        self.assertNotEqual(self.link(t["id"]), link)                    # "Neuer Link" gilt auch fuer Termine
        fresh = self.session.code
        status, out = self.host_raw("termin-del", {"id": t["id"]})
        self.assertEqual((status, out["termine"]), (200, []))
        self.host_raw("stop", {})
        self.start()
        self.assertNotEqual(self.code, fresh)                            # ohne Termin wieder ein neuer Code je Sitzung

    def test_running_session_gives_its_code(self):
        self.start()
        code = self.code
        t = self.add()
        self.assertTrue(self.link(t["id"]).endswith("#" + code))

    def test_who_is_let_in_does_not_change(self):
        t = self.add()
        self.start()
        g = base.Guest(self, "Alex")
        self.assertEqual(g.join()[1]["state"], "waiting")               # der Link allein laesst niemanden rein
        self.assertEqual(g.post("poll", {"rev": 0, "wait": 0})[0], 403)
        self.hop("admit", pid=g.pid, ok=True)
        self.assertIsNone(g.poll()["termin"])                           # erst eine Minute vorher
        for path in ("/api/conf/termin", "/api/conf/ics", "/api/conf/session", "/api/conf/termin-del"):
            status, _, data = base.request(self.gport, "POST", path, {"id": t["id"]}, g.headers())
            self.assertEqual(status, 404, path)

    def test_everyone_gets_the_countdown(self):
        self.start()
        self.add(start=time.time() + 30)
        g = base.Guest(self, "Alex")
        g.join()
        self.hop("admit", pid=g.pid, ok=True)
        for out in (g.poll()["termin"], self.host("poll", {"rev": 0, "wait": 0})["termin"]):
            self.assertEqual(out["title"], "Planung")
            self.assertTrue(25 < out["in"] <= 30, out)
        self.hop("pause", on=True)
        self.assertEqual(g.poll()["termin"]["title"], "Planung")

    def test_paint_weapons_only_when_switched_on(self):
        for raw, want in (({}, False), ({"countdown_weapons": "ja"}, False), ({"countdown_weapons": True}, True)):
            self.assertIs(conf.settings({"conference": raw}, 8790)["countdown_weapons"], want, raw)
        self.start()
        self.add(start=time.time() + 30)
        self.assertIs(self.host("poll", {"rev": 0, "wait": 0})["termin"]["weapons"], False)
        self.app.conf.settings["countdown_weapons"] = True
        self.assertIs(self.host("poll", {"rev": 0, "wait": 0})["termin"]["weapons"], True)

    def test_needs_the_host_token(self):
        for path in ("termin", "termin-del", "ics"):
            self.assertEqual(self.host_raw(path, {}, token=None)[0], 401)
        self.assertEqual(self.host_raw("ics", {"id": "nix"})[0], 404)
        self.assertEqual(self.host_raw("termin", {"title": "x", "start": "bald", "minutes": 30})[0], 400)


if __name__ == "__main__":
    unittest.main()
