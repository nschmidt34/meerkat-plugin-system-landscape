"""Sitzungen aus gemeinsamen Terminals (lk/geteilt.py): nur screens "claude-..." mit Terminal, die aelteste zuerst."""
import json
import os
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk import geteilt


@unittest.skipUnless(sys.platform.startswith("linux"), "nur Linux")
class Sitzungen(unittest.TestCase):
    def test_only_claude_screens_with_a_terminal(self):
        with tempfile.TemporaryDirectory() as d:
            pruefe(pathlib.Path(d))


def pruefe(tmp_path):
    for pid, started in ((11, 2), (12, 1), (13, 3), (14, 4)):
        (tmp_path / f"{pid}.json").write_text(json.dumps({"pid": pid, "sessionId": f"s{pid}", "name": f"Sitzung  {pid}", "startedAt": started}))
    (tmp_path / "kaputt.json").write_text("{")
    sty = {11: "500.claude-1-2", 12: "501.claude-3-4", 13: "502.eigenes", 14: ""}.get
    found = geteilt.sitzungen(str(tmp_path), sty, lambda pid: (100, 30), lambda name: None)
    assert [g["screen"] for g in found] == ["501.claude-3-4", "500.claude-1-2"]
    assert found[0] == {"screen": "501.claude-3-4", "claude_session": "s12", "titel": "Sitzung 12", "cols": 100, "rows": 30}
    assert geteilt.sitzungen(str(tmp_path), sty, lambda pid: None, lambda name: None) == []
    angepasst = []
    found = geteilt.sitzungen(str(tmp_path), sty, lambda pid: (100, 30), lambda name: (90, 25), lambda *a: angepasst.append(a))
    assert (found[0]["cols"], found[0]["rows"]) == (90, 25) and ("501.claude-3-4", 90, 25) in angepasst


if __name__ == "__main__":
    unittest.main()
