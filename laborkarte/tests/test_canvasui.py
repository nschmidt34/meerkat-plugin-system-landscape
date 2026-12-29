"""Rueckfragen und aufklappende Elemente auf den Leinwaenden und im Web der Konferenz (lk/canvasui.py)."""
import json
import os
import sys
import tempfile
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lk import canvas, canvasui
from test_conference_web import BROWSER, ConfWeb, FakeNet, Site, serve_site

CLICK = lambda x, y: [{"t": "move", "x": x, "y": y}, {"t": "down", "x": x, "y": y}, {"t": "up", "x": x, "y": y}]


class Fake:
    """Ein Browser, der nur mitschreibt."""
    dead = False

    def __init__(self):
        self.posted, self.called, self.blocked = [], [], set()

    def post(self, method, params=None, session=None):
        self.posted.append((method, params or {}, session))

    def call(self, method, params=None, session=None, timeout=15):
        self.called.append((method, session))
        return {"targetId": "frageziel", "sessionId": "frage", "result": {"value": False}}

    def block(self, session):
        self.blocked.add(session)

    def unblock(self, session):
        self.blocked.discard(session)

    def answers(self):
        return [(p["accept"], p["promptText"], s) for m, p, s in self.posted if m == "Page.handleJavaScriptDialog"]


def dialog(kind, session="seite"):
    return {"method": "Page.javascriptDialogOpening", "sessionId": session, "params": {"type": kind, "message": "Sicher?", "url": "https://x.example/a"}}


class DialogTests(unittest.TestCase):
    def setUp(self):
        self.br = Fake()
        self.cv = canvas.Canvases({}, 8790)
        self.cv.br = self.br
        self.addCleanup(setattr, self.cv, "br", None)          # nichts Echtes zu beenden
        self.c = canvas.Canvas("a", "ziel", "seite", "https://x.example/")
        self.c.jpeg, self.c.seq = b"seitenbild", 1
        self.cv.items["a"] = self.c

    def wait_ask(self):
        end = time.monotonic() + 5
        while not (self.c.ask and self.c.ask.session) and time.monotonic() < end:
            time.sleep(.01)
        self.assertEqual(self.c.view, "frage")

    def reply(self, ok, text=""):
        self.cv._event(self.br, {"method": "Runtime.bindingCalled", "sessionId": "frage",
                                 "params": {"name": canvasui.BINDING, "payload": json.dumps({"ok": ok, "text": text})}})

    def test_the_question_waits_for_the_answer(self):
        self.cv._event(self.br, dialog("confirm"))
        self.assertEqual(self.br.answers(), [])                     # nichts wird von selbst beantwortet
        self.wait_ask()
        self.assertEqual(self.br.blocked, {"seite"})
        self.cv.input("a", CLICK(5, 5))
        self.assertEqual({s for m, _, s in self.br.posted if m.startswith("Input.")}, {"frage"})   # die Seite bekommt nichts
        self.reply(True)
        self.assertEqual(self.br.answers(), [(True, "", "seite")])
        self.assertEqual((self.c.ask, self.c.view, self.c.jpeg, self.br.blocked), (None, "seite", b"seitenbild", set()))
        self.assertIn(("Target.closeTarget", {"targetId": "frageziel"}, None), self.br.posted)

    def test_prompt_gets_the_text_and_cancel_is_cancel(self):
        for ok, text in ((True, "Name"), (False, "")):
            self.br.posted.clear()
            self.cv._event(self.br, dialog("prompt"))
            self.wait_ask()
            self.reply(ok, text)
            self.assertEqual(self.br.answers(), [(ok, text, "seite")])

    def test_only_the_question_page_can_answer(self):
        self.cv._event(self.br, dialog("confirm"))
        self.wait_ask()
        self.cv._event(self.br, {"method": "Runtime.bindingCalled", "sessionId": "seite",
                                 "params": {"name": canvasui.BINDING, "payload": '{"ok": true}'}})
        self.assertEqual(self.br.answers(), [])

    def test_leaving_the_page_is_never_asked(self):
        self.cv._event(self.br, dialog("beforeunload"))
        self.assertIsNone(self.c.ask)
        self.assertEqual(self.br.posted[-1], ("Page.handleJavaScriptDialog", {"accept": True}, "seite"))

    def test_reload_and_close_cancel_an_open_question(self):
        for act in (lambda: self.cv.nav("a", "reload"), lambda: self.cv.close("a")):
            self.br.posted.clear()
            self.cv.items["a"] = self.c
            self.cv._event(self.br, dialog("confirm"))
            self.wait_ask()
            act()
            self.assertEqual(self.br.answers(), [(False, "", "seite")])
            self.assertEqual(self.br.blocked, set())


PAGE = """<!doctype html><title>Probe</title><style>*{margin:0}body{font:16px sans-serif}
#v,#g,#o{position:absolute;top:20px;width:160px;height:30px}#v{left:20px}#g{left:220px}#o{left:420px}</style>
<select id=v><option value=alt>v2.21.0</option><option value=neu selected>v2.22.0</option></select>
<button id=g>Erteilen</button><button id=o>nichts</button>
<script>const tell=t=>fetch('/melden?'+t);
g.onclick=()=>tell('antwort='+confirm('Version verteilen?')+'&version='+v.value);
v.onchange=()=>tell('gewaehlt='+v.value)</script>"""


class RealPage:
    """Was beide Browser koennen muessen. `send`, `ask` und `picture` liefert die jeweilige Klasse."""

    def wait(self, what, seconds=20):
        end = time.monotonic() + seconds
        while not what() and time.monotonic() < end:
            time.sleep(.1)
        return what()

    def reports(self):
        return [p for _, p, _ in Site.seen if p.startswith("/melden")]

    def flow(self):
        self.assertTrue(self.wait(lambda: any(p == "/probe.html" for _, p, _ in Site.seen)))
        time.sleep(1.5)
        # Auswahlliste: aufklappen und die erste Zeile nehmen
        self.send(CLICK(60, 35))
        time.sleep(.6)
        self.send(CLICK(60, 70))
        self.assertTrue(self.wait(lambda: "/melden?gewaehlt=alt" in self.reports()), self.reports())
        # Rueckfrage: erst Abbrechen, dann OK (die Knoepfe stehen unten rechts im Kasten)
        for ok, x in ((False, 0), (True, 1)):
            self.send(CLICK(300, 35))
            self.assertTrue(self.wait(lambda: self.ask() and self.ask().session), "keine Frageseite")
            time.sleep(.8)
            before = len(self.reports())
            self.send(CLICK(*self.button(x)))
            self.assertTrue(self.wait(lambda: len(self.reports()) > before), "Antwort kam nicht an")
            self.assertEqual(self.reports()[-1], f"/melden?antwort={'true' if ok else 'false'}&version=alt")
            self.assertIsNone(self.ask())

    def button(self, which):
        br, sid = self.browser(), self.ask().session
        r = br.call("Runtime.evaluate", {"returnByValue": True, "expression":
                    "[...document.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})"}, sid)
        return r["result"]["value"][which]


@unittest.skipUnless(BROWSER, "kein Chrome, Chromium oder Edge")
class RealCanvas(RealPage, unittest.TestCase):
    def test_list_and_question(self):
        Site.pages, Site.seen = {"/probe.html": PAGE}, []
        site = serve_site()
        self.addCleanup(site.server_close)
        self.addCleanup(site.shutdown)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        cv = canvas.Canvases({"canvas_browser": BROWSER, "canvas_profile": tmp.name, "canvas_keep_logins": False}, 1)
        self.addCleanup(time.sleep, 1)
        self.addCleanup(cv.shutdown)
        cid = cv.open(f"http://127.0.0.1:{site.server_address[1]}/probe.html")
        self.send = lambda events: cv.input(cid, events)
        self.ask = lambda: cv.items[cid].ask
        self.browser = lambda: cv.br
        self.flow()


@unittest.skipUnless(BROWSER, "kein Chrome, Chromium oder Edge")
class RealConference(RealPage, unittest.TestCase):
    def test_list_and_question(self):
        Site.pages, Site.seen = {"/probe.html": PAGE}, []
        site = serve_site()
        self.addCleanup(site.server_close)
        self.addCleanup(site.shutdown)
        web = ConfWeb({"canvas_browser": BROWSER, "conference": {"web": True}}, 8790, guard=FakeNet(site.server_address[1]).guard,
                      switches=["--unsafely-treat-insecure-origin-as-secure=http://seite.test"])
        self.addCleanup(web.close, True)
        web.open("http://seite.test/probe.html")
        self.send = web.input
        self.ask = lambda: web.ask
        self.browser = lambda: web.br
        self.flow()


if __name__ == "__main__":
    unittest.main()
