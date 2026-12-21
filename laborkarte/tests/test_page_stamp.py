"""Der Stand der Oberflaeche aendert sich mit ihren Dateien."""
import os
import tempfile
import unittest

from lk import __version__, server


class PageStamp(unittest.TestCase):
    def test_follows_file_contents(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "a.js")
            with open(p, "w") as f:
                f.write("1")
            first = server.page_stamp(d)
            self.assertEqual(first, server.page_stamp(d))
            with open(p, "w") as f:
                f.write("2")
            self.assertNotEqual(first, server.page_stamp(d))
            self.assertTrue(first.startswith(__version__ + "+"))


if __name__ == "__main__":
    unittest.main()
