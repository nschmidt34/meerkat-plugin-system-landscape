"""Der Dienst kann vor der grafischen Sitzung starten: das Streambild muss danach trotzdem kommen."""
import os
import subprocess
import unittest
from unittest import mock

from lk import stream


def answer(text):
    return lambda *a, **k: subprocess.CompletedProcess(a, 0, stdout=text)


class SessionEnvTest(unittest.TestCase):
    def test_takes_display_from_the_user_manager(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            stream.session_env(answer("LANG=de_DE.UTF-8\nDISPLAY=:0\nXAUTHORITY=/run/user/1000/xauth_x\n"))
            self.assertEqual(dict(os.environ), {"DISPLAY": ":0", "XAUTHORITY": "/run/user/1000/xauth_x"})

    def test_keeps_its_own_display(self):
        with mock.patch.dict(os.environ, {"DISPLAY": ":7"}, clear=True):
            stream.session_env(answer("DISPLAY=:0\n"))
            self.assertEqual(os.environ["DISPLAY"], ":7")

    def test_a_missing_display_is_tried_again(self):
        lib = mock.MagicMock()
        lib.XOpenDisplay.return_value = None
        grabber = stream.Grabber()
        with mock.patch.object(stream.C, "CDLL", return_value=lib), mock.patch.object(stream, "session_env"), \
                mock.patch.object(stream.time, "monotonic", side_effect=[100.0, 100.0, 101.0, 106.0, 106.0]):
            self.assertFalse(grabber._open())
            self.assertFalse(grabber._open())
            self.assertEqual(lib.XOpenDisplay.call_count, 1)
            self.assertFalse(grabber._open())
        self.assertEqual(lib.XOpenDisplay.call_count, 2)
        self.assertFalse(grabber.broken)


if __name__ == "__main__":
    unittest.main()
