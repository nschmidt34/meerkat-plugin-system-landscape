import os
import tempfile
import unittest

from lk import pad

GOOD = {"rt": {"k": "a", "i": 5, "rest": -1, "to": 1}}


class PadStoreTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = os.path.join(self.dir.name, "sub", "gamepad.json")

    def test_stored_and_read_back(self):
        self.assertEqual(pad.exchange({"id": "x"}, self.file), (200, {"map": None}))
        self.assertEqual(pad.exchange({"id": "x", "map": GOOD}, self.file)[0], 200)
        self.assertEqual(pad.exchange({"id": "x"}, self.file), (200, {"map": GOOD}))

    def test_rejects_nonsense(self):
        for body in ({}, {"id": ""}, {"id": "x", "map": {"evil": GOOD["rt"]}}, {"id": "x", "map": {"rt": {"k": "a", "i": 99, "rest": 0, "to": 1}}},
                     {"id": "x", "map": {"rt": {"k": "a", "i": 1, "rest": float("nan"), "to": 1}}}):
            self.assertEqual(pad.exchange(body, self.file)[0], 400, body)
        self.assertFalse(os.path.exists(self.file))


if __name__ == "__main__":
    unittest.main()
