"""Der versteckte Schiess-Modus der Konferenz: nur wer selbst mitmacht, sieht oder erlebt etwas, und eine Schussmeldung loest sonst nichts aus."""
import os
import sys
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_conference as tc

POS = [10, 20, 30, 0, 0]


class Shooter(unittest.TestCase):
    FILES, setUp = tc.Base.FILES, tc.Base.setUp
    host_headers, host_raw, host, hop = tc.Base.host_headers, tc.Base.host_raw, tc.Base.host, tc.Base.hop
    start, member = tc.Base.start, tc.Base.member

    def player(self, name, arm=True, pos=POS):
        g = self.member(name)
        self.poll(g, pos=pos, at="map")
        if arm:
            self.assertEqual(g.op("shooter", on=True)[0], 200)
        return g

    def poll(self, g, **d):
        return g.poll(**dict({"pos": POS, "at": "map"}, **d))

    def shot(self, g, w="mg", to=(1, 2, 3), hit=None, **more):
        return g.op("shot", w=w, to=list(to), hit=hit, **more)[:2]

    def setup_room(self):
        self.start()
        return self.player("Anna"), self.player("Bert"), self.player("Zaungast", arm=False)

    def test_only_those_taking_part(self):
        a, b, c = self.setup_room()
        status, out = self.shot(a, hit=b.pid, extra="x", by="p1", **{"from": [9, 9, 9]})
        self.assertEqual((status, out["hit"]), (200, b.pid))
        got = self.poll(b)
        self.assertEqual(got["shots"], [{"by": a.pid, "w": "mg", "from": POS[:3], "to": [1, 2, 3], "hit": b.pid}])
        self.assertNotIn("shots", self.poll(b))                       # nur einmal
        self.assertNotIn("shots", self.poll(a))                       # nicht an sich selbst
        self.assertTrue(got["me"]["shooter"])
        self.assertEqual(sorted(p["id"] for p in got["people"] if p.get("shooter")), sorted([a.pid, b.pid]))
        out = self.poll(c)
        self.assertNotIn("shots", out)
        self.assertNotIn("shooter", str(out))                         # erfaehrt nicht einmal, wer mitmacht
        self.assertNotIn("shots", self.host("poll", {"rev": 0, "wait": 0}))

    def test_a_shot_changes_nothing(self):
        a, b, c = self.setup_room()
        room = self.session.room
        before = (room.rev, room.version, len(room.events), dict(room.items), dict(room.view))
        self.assertEqual(self.shot(a, hit=b.pid)[0], 200)
        self.assertEqual(before, (room.rev, room.version, len(room.events), dict(room.items), dict(room.view)))
        self.assertIsNone(room.people[b.pid].seat)
        self.assertEqual(room.people[b.pid].state, "admitted")

    def test_who_can_be_hit(self):
        a, b, c = self.setup_room()
        for target in (c.pid, a.pid, "p999", "p1", None):              # macht nicht mit, selbst, unbekannt, Gastgeber ohne Modus
            self.assertEqual(self.shot(a, hit=target)[1]["hit"], None, target)
            time.sleep(.1)
        self.poll(b, at="workspace", pos=POS)
        self.assertIsNone(self.shot(a, hit=b.pid)[1]["hit"])
        self.poll(b, at="map", pos=None)                               # nicht in der 3D-Szene
        self.assertIsNone(self.shot(a, hit=b.pid)[1]["hit"])

    def test_refused(self):
        a, b, c = self.setup_room()
        self.assertEqual(self.shot(c)[0], 403)
        for bad in ({"w": "bfg"}, {"w": ["mg"]}, {"w": None}, {"to": [1, 2]}, {"to": "abc"}, {"to": [1, 2, "3"]}, {"to": [1, 2, None]},
                    {"to": [1, 2, 1e99]}, {"to": [True, 2, 3]}, {"hit": 5}, {"hit": "x"}, {"hit": ["p2"]}, {"hit": {}}):
            d = dict({"w": "mg", "to": [1, 2, 3], "hit": None}, **bad)
            self.assertEqual(a.op("shot", **d)[0], 400, bad)
        for on in (1, "true", None, []):
            self.assertEqual(c.op("shooter", on=on)[0], 400, on)
        self.poll(a, pos=None)
        self.assertEqual(self.shot(a)[0], 409)
        self.assertNotIn("shots", self.poll(b))

    def test_rate(self):
        a, b, c = self.setup_room()
        now = [1000.0]
        self.session.room.clock = lambda: now[0]
        self.assertEqual([self.shot(a, "rail")[0] for _ in range(4)], [200, 200, 429, 429])
        now[0] += 1.05
        self.assertEqual(self.shot(a, "rail")[0], 200)
        codes = [self.shot(a)[0] for _ in range(20)]
        self.assertEqual(codes.count(200), 8)
        now[0] += 10
        self.assertNotIn("shots", self.poll(b))                        # veraltete werden verworfen

    def test_pause_and_off(self):
        a, b, c = self.setup_room()
        self.shot(a, hit=b.pid)
        self.hop("pause", on=True)
        self.assertEqual(self.shot(a)[0], 423)
        self.assertNotIn("shots", self.poll(b))
        self.assertEqual(b.op("shooter", on=False)[0], 200)            # ausschalten geht jederzeit
        self.hop("pause", on=False)
        self.assertIsNone(self.shot(a, hit=b.pid)[1]["hit"])
        out = self.poll(b)
        self.assertNotIn("shots", out)
        self.assertNotIn("shooter", str(out))

    def test_host_plays_too_and_strangers_do_not(self):
        a, b, c = self.setup_room()
        self.host("poll", {"rev": 0, "wait": 0, "pos": POS, "at": "map"})
        self.hop("shooter", on=True)
        self.assertEqual(self.hop("shot", w="rail", to=[0, 0, 0], hit=a.pid)["hit"], a.pid)
        self.assertEqual(self.poll(a)["shots"][0]["by"], "p1")
        stranger = tc.Guest(self, "Fremd")
        stranger.join()                                                # wartet noch
        self.assertEqual(stranger.op("shooter", on=True)[0], 403)
        self.assertEqual(stranger.op("shot", w="mg", to=[0, 0, 0])[0], 403)


if __name__ == "__main__":
    unittest.main()
