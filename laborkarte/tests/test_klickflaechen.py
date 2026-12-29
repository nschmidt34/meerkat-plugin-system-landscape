import glob
import os
import re
import unittest

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")


class Klickflaechen(unittest.TestCase):
    def test_die_liste_wird_nie_ersetzt(self):
        # c3kino und c3konf halten city.pick fest: wer die Liste ersetzt, macht Display und Plaetze unklickbar
        for datei in glob.glob(os.path.join(WEB, "*.js")):
            with open(datei, encoding="utf-8") as f:
                self.assertIsNone(re.search(r"city\.pick\s*=[^=]", f.read()), datei)


if __name__ == "__main__":
    unittest.main()
