"""Einstellungen beim Dienst (lk/oberflaeche.py): nur benannte Schluessel, nur Text, Datei nur fuer den Benutzer."""
import json
import os
import stat
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk import oberflaeche as o


class Datei(unittest.TestCase):
    def setUp(self):
        self.pfad = os.path.join(tempfile.mkdtemp(), "unter", "oberflaeche.json")

    def test_named_keys_only(self):
        self.assertTrue(o.schreiben(self.pfad, {"lk.3d": "{}", "lk.pad.belegung": "a", "lk.gast": "geheim", "anderes": "x", "lk.view": 7}))
        self.assertEqual(o.lesen(self.pfad), {"lk.3d": "{}", "lk.pad.belegung": "a"})

    def test_keeps_the_rest_and_forgets_on_none(self):
        o.schreiben(self.pfad, {"lk.3d": "a", "lk.view": "3d"})
        o.schreiben(self.pfad, {"lk.view": None, "lk.mode": "tech"})
        self.assertEqual(o.lesen(self.pfad), {"lk.3d": "a", "lk.mode": "tech"})

    def test_limits_and_rights(self):
        o.schreiben(self.pfad, {"lk.3d": "x" * (o.MAX_WERT + 1), "lk.view": "3d"})
        self.assertEqual(o.lesen(self.pfad), {"lk.view": "3d"})
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(os.stat(self.pfad).st_mode), 0o600)

    def test_a_broken_file_counts_as_empty(self):
        os.makedirs(os.path.dirname(self.pfad))
        for inhalt in ("kein json", "[1]", json.dumps({"lk.3d": {"x": 1}})):
            with open(self.pfad, "w") as f:
                f.write(inhalt)
            self.assertEqual(o.lesen(self.pfad), {})


if __name__ == "__main__":
    unittest.main()
