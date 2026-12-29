"""Der Browser der Konferenz: ein Fenster, das zugelassene Teilnehmer gemeinsam steuern.

Er ist NICHT der Leinwand-Browser des Gastgebers (lk/canvas.py), denn hier steuern Gaeste aus dem Internet:
  eigenes Wegwerf-Profil und eigener Heimordner je Sitzung, dazu ein privater Kontext (keine Anmeldungen, Zertifikate, Passwoerter des Gastgebers),
  jede Verbindung geht durch den filternden Proxy (lk/proxy.py), auch die zu 127.0.0.1; Chrome selbst darf keinen Namen aufloesen,
  vor der ersten Seite wird geprueft, dass der Browser sich daran haelt (eine Firmenrichtlinie koennte den Proxy uebergehen): sonst bleibt er zu,
  keine Downloads, keine Dateiauswahl, keine Berechtigungen, nur http und https.
  Verweise wie mailto: wuerde der Browser an Programme des Rechners weitergeben. Kein Schalter verhindert das; unter Linux fangen eigene
  Attrappen von xdg-open usw. es ab (und die Selbstpruefung belegt es). Unter Windows und macOS geht das nicht: dort ist der Browser der
  Konferenz aus, solange ihn die Konfiguration ("conference": {"web": true}) nicht ausdruecklich einschaltet.
  Tasten gehen nur zum Tippen, Bearbeiten und Bewegen durch, nie als Kurzbefehl des Browsers.
Die Karte auf 127.0.0.1 traut Programmen desselben Benutzers; eine Seite in diesem Browser darf sie deshalb nie erreichen."""
import atexit
import base64
import os
import secrets
import shlex
import shutil
import socket
import sys
import tempfile
import threading
import time

from . import canvas, canvasui
from .canvas import H, W, CanvasError
from .proxy import Proxy

IDLE_CLOSE = 10 * 60        # so lange ohne Zuschauer, dann wird der Browser beendet
STOP_CAST_AFTER = canvas.STOP_CAST_AFTER
ID = "conf-web"

SWITCHES = [
    "--proxy-bypass-list=<-loopback>",                    # sonst gingen 127.0.0.1 und 169.254/16 am Proxy vorbei
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--disable-quic", "--no-pings", "--dns-prefetch-disable", "--auth-schemes=basic,digest",     # nie selbsttaetig mit dem Benutzerkonto anmelden
    "--deny-permission-prompts", "--disable-notifications", "--disable-breakpad", "--disable-domain-reliability", "--disable-default-apps",
    "--disable-client-side-phishing-detection", "--disable-file-system", "--disk-cache-size=33554432",
]
FEATURES = ("msImplicitSignin", "WebTransport", "AutofillServerCommunication", "InterestFeedContentSuggestions", "CertificateTransparencyComponentUpdater")

# Zweite Absicherung zum Proxy: was ohne HTTP nach draussen spraeche, gibt es in diesen Seiten gar nicht erst.
NO_DIRECT = """(()=>{for(const n of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','RTCIceTransport','WebTransport','TCPSocket','UDPSocket'])
{try{Object.defineProperty(window,n,{value:undefined,configurable:false,writable:false})}catch(e){}}})()"""


# Damit oeffnen Linux-Browser Verweise, die keine Webseiten sind (mailto:, tel: ...)
OPENERS = ("xdg-open", "xdg-email", "open", "gio", "gnome-open", "kde-open", "gvfs-open", "exo-open", "sensible-browser", "x-www-browser", "wslview")

# Die Pruefseite im fremden Rahmen: geht an WebRTC vorbei am Proxy etwas hinaus?
PROBE_FRAME = """<!doctype html><script>
const done = () => { new Image().src = 'http://%(done)s/'; };
try { const p = new RTCPeerConnection({ iceServers: [{ urls: %(servers)s }] });
  p.onicegatheringstatechange = () => { if (p.iceGatheringState === 'complete') done(); };
  p.createDataChannel('x'); p.createOffer().then(o => p.setLocalDescription(o)).catch(done); setTimeout(done, 3000);
} catch (e) { done(); }
</script>"""

# Tasten, die aus dem Raum durchgehen (mit ihrem Tastencode). Alles andere koennte den Browser selbst meinen: F12, Strg+W, Alt+Pfeil ...
NAMED_KEYS = {"Enter": 13, "Tab": 9, "Backspace": 8, "Delete": 46, "Escape": 27, "ArrowLeft": 37, "ArrowUp": 38, "ArrowRight": 39,
              "ArrowDown": 40, "Home": 36, "End": 35, "PageUp": 33, "PageDown": 34, "Shift": 16, "Control": 17}
CTRL_NAMED = ("Control", "Shift", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Delete", "Home", "End", "Enter")


def safe_key(e):
    """Ein Tastenereignis in seiner erlaubten Form, oder None. Den Tastencode bestimmt der Dienst, nie der Teilnehmer: danach geht der Browser."""
    key, mods = e.get("key"), e.get("mods", 0)
    if not isinstance(key, str) or type(mods) is not int:
        raise CanvasError("Eingabe ungueltig")
    alt, ctrl, meta, shift = mods & 1, mods & 2, mods & 4, mods & 8
    if alt:
        return None
    if key in NAMED_KEYS:
        if (ctrl or meta) and (key not in CTRL_NAMED or ctrl and shift and key in ("Delete", "Backspace")):
            return None
        if meta and key.startswith("Arrow") or shift and key == "Escape":      # Mac: Befehl+Pfeil blaettert im Verlauf
            return None
        code, vk = {"Shift": "ShiftLeft", "Control": "ControlLeft"}.get(key, key), NAMED_KEYS[key]
    elif len(key) == 1 and key.isprintable():
        low = key.lower()
        # mit Strg/Befehl nur Alles-markieren, Rueckgaengig, Wiederholen; nichts mit der Zwischenablage (unter Windows die des Rechners)
        if (ctrl or meta) and not (low == "z" or not shift and (low == "a" or low == "y" and not meta)):
            return None
        if key.isascii() and key.isalnum():
            code, vk = ("Key" + key.upper()) if key.isalpha() else "Digit" + key, ord(key.upper())
        else:
            code, vk = ("Space", 32) if key == " " else ("", 0)
    else:
        return None
    return {"t": "key", "key": key, "code": code, "kc": vk, "mods": mods & 14, "down": bool(e.get("down"))}


def is_stun(packet):
    return len(packet) >= 20 and packet[4:8] == b"\x21\x12\xa4\x42"


def own_address():
    """Die Adresse dieses Rechners im Heimnetz (oder 127.0.0.1)."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:        # verschickt nichts
            s.connect(("192.0.2.1", 9))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def browser_env(home):
    """Umgebung des Browsers: eigener Heimordner (auch ~/.pki mit Zertifikaten liegt damit dort), keine Sitzung und keine Agenten des Gastgebers."""
    env = dict(os.environ)
    drop = {"http_proxy", "https_proxy", "ftp_proxy", "all_proxy", "no_proxy", "ssh_auth_sock", "krb5ccname", "sslkeylogfile"}
    if sys.platform != "win32":
        drop |= {"display", "wayland_display", "dbus_session_bus_address", "xauthority", "xdg_runtime_dir"}
        env.update(HOME=home, XDG_CONFIG_HOME=os.path.join(home, "config"), XDG_CACHE_HOME=os.path.join(home, "cache"),
                   XDG_DATA_HOME=os.path.join(home, "data"), BROWSER="true")
    env = {k: v for k, v in env.items() if k.lower() not in drop}
    if sys.platform != "win32":
        # Attrappen vor allem anderen im Pfad: sie notieren nur, was der Browser oeffnen wollte
        shims, log = os.path.join(home, "bin"), os.path.join(home, "extern.log")
        os.makedirs(shims, mode=0o700, exist_ok=True)
        for name in OPENERS:
            path = os.path.join(shims, name)
            with open(path, "w", encoding="utf-8") as f:
                f.write(f"#!/bin/sh\necho x >> {shlex.quote(log)}\nexit 0\n")
            os.chmod(path, 0o700)
        env["PATH"] = shims + os.pathsep + env.get("PATH", os.defpath)
    return env


class ConfWeb:
    def __init__(self, cfg, card_port, on_change=None, guard=None, switches=(), ready=None):
        self.extra = list(switches)                # nur fuer die Tests
        self.cfg, self.card_port, self.on_change, self.guard = cfg, card_port, on_change or (lambda: None), guard
        self.ready = ready                         # erst starten, wenn alle zu sperrenden Adressen bekannt sind
        section = cfg.get("conference")
        wanted = section.get("web") if isinstance(section, dict) else None
        self.allowed = wanted is True or wanted is None and sys.platform.startswith("linux")
        self.checked = sys.platform.startswith("linux")      # nur hier laesst sich das Abfangen externer Verweise pruefen
        self.children = set()                      # Sitzungen fremder Rahmen in der Seite
        self.ask = None                            # offene Rueckfrage der Seite (canvasui.Ask)
        self.exe = canvas.find_browser(cfg) if cfg.get("canvas", True) else None
        self.oplock = threading.RLock()            # Start, Ende, Navigation nacheinander
        self.cond = threading.Condition()
        self.br = self.proxy = self.tmp = None
        self.session = self.target = self.context = None
        self.before = set()                        # Tabs, die beim Start schon da waren
        self.url = self.title = ""
        self.jpeg, self.seq, self.casting = None, 0, False
        self.polled = self.used = 0.0
        self.cast_at = 0.0                                  # wann die Bildfolge zuletzt angefordert wurde
        self.probing = False                        # solange die Selbstpruefung laeuft, zeigt der Raum nichts davon
        self.gone = False                          # Sitzung beendet: nie wieder starten
        atexit.register(self.close)

    # ------------------------------------------------------------ Start und Ende
    def _start(self):
        if self.br and not self.br.dead and self.session:
            return self.br
        if self.gone:
            raise CanvasError("Sitzung beendet")
        if not self.allowed:
            raise CanvasError("das Web ist in der Konferenz auf diesem System aus: ein Verweis könnte Programme des Gastgebers öffnen"
                              if not sys.platform.startswith("linux") else "das Web ist in der Konferenz ausgeschaltet")
        if self.ready:
            self.ready.wait(25)
        if not self.exe:
            raise CanvasError("kein Chrome oder Edge gefunden")
        self._stop_browser()
        try:
            self.proxy = Proxy(self.guard)
            self.tmp = tempfile.mkdtemp(prefix="lk-konferenz-")
            br = canvas.Browser(self.exe, os.path.join(self.tmp, "profil"), self._event, self._exited,
                                extra=[f"--proxy-server=http://127.0.0.1:{self.proxy.port}", *SWITCHES, *self.extra], features=FEATURES,
                                env=browser_env(self.tmp))
        except OSError:
            self._stop_browser()
            raise CanvasError("Chrome/Edge ließ sich nicht starten")
        self.br = br
        try:
            ver = br.call("Browser.getVersion", timeout=30)
            br.call("Target.setDiscoverTargets", {"discover": True})
            self.before = {t["targetId"] for t in br.call("Target.getTargets").get("targetInfos", [])}
            self.context = br.call("Target.createBrowserContext", {"disposeOnDetach": True})["browserContextId"]
            br.call("Browser.setDownloadBehavior", {"behavior": "deny", "browserContextId": self.context})
            br.call("Browser.grantPermissions", {"permissions": [], "browserContextId": self.context})      # alles andere ist damit verboten
            self.target = br.call("Target.createTarget", {"url": "about:blank", "browserContextId": self.context, "newWindow": True,
                                                          "width": W, "height": H})["targetId"]
            sid = br.call("Target.attachToTarget", {"targetId": self.target, "flatten": True})["sessionId"]
            self.session = sid
            br.call("Page.enable", session=sid)
            br.call("Emulation.setDeviceMetricsOverride", {"width": W, "height": H, "deviceScaleFactor": 1, "mobile": False}, sid)
            br.call("Emulation.setFocusEmulationEnabled", {"enabled": True}, sid)
            ua = (ver.get("userAgent") or "").replace("HeadlessChrome", "Chrome")
            if ua:
                br.call("Emulation.setUserAgentOverride", {"userAgent": ua}, sid)
            br.call("Page.setInterceptFileChooserDialog", {"enabled": True}, sid)       # keine Dateien vom Rechner hochladen
            br.call("Page.addScriptToEvaluateOnNewDocument", canvasui.script(), sid)    # Auswahllisten und dergleichen ins Bild
            self.probing = True
            try:
                self._probe(br, sid)          # ohne die Absicherung unten: geprueft werden die Schalter selbst
                br.call("Page.addScriptToEvaluateOnNewDocument", {"source": NO_DIRECT}, sid)
                br.call("Target.setAutoAttach", {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": True}, sid)  # auch fremde Rahmen
                br.call("Page.navigate", {"url": "about:blank"}, sid)
                self._forget_history(br, sid)
            finally:
                self.probing = False
                self.url = self.title = ""
        except CanvasError:
            self._stop_browser()
            raise
        except (KeyError, OSError):
            self._stop_browser()
            raise CanvasError("Chrome/Edge ließ sich nicht starten")
        self.used = time.monotonic()
        threading.Thread(target=self._housekeeping, args=(br,), name="konferenz-web", daemon=True).start()
        return br

    @staticmethod
    def _forget_history(br, sid):
        """"Zurueck" fuehrt nicht auf die Pruefseiten. Waehrend des Seitenwechsels lehnt der Browser ab, deshalb mehrmals."""
        end = time.monotonic() + 8
        while True:
            try:
                br.call("Page.resetNavigationHistory", session=sid)
                return
            except CanvasError:
                if br.dead or time.monotonic() > end:
                    raise
                time.sleep(.1)

    def _probe(self, br, sid):
        """Haelt der Browser, was die Schalter versprechen? Sonst (Firmenrichtlinie, unbekannter Schalter, andere Bauart) bleibt er zu:
          1. eine Lockadresse auf 127.0.0.1 und ein erfundener Name kommen beim Proxy an, die Lockadresse sieht keine Verbindung,
          2. WebRTC in einem fremden Rahmen schickt kein Paket am Proxy vorbei,
          3. ein mailto:-Verweis landet in der Attrappe (nur Linux)."""
        def closed(why):
            raise CanvasError(f"{why}, das Web bleibt in der Konferenz aus")

        def until(done, seconds=8):
            end = time.monotonic() + seconds
            while time.monotonic() < end and not done():
                time.sleep(.05)
            return done()

        def go(url):
            br.post("Page.navigate", {"url": url}, sid)          # nicht auf die Antwort warten: ohne Proxy kaeme keine

        with socket.socket() as bait:
            bait.bind(("127.0.0.1", 0))
            bait.listen(8)
            bait.setblocking(False)
            port, name, hit = bait.getsockname()[1], secrets.token_hex(8) + ".invalid", []

            def direct():
                try:
                    bait.accept()[0].close()
                    hit.append(True)
                except OSError:
                    pass
                return bool(hit)

            def reaches(url, host, port=None):
                go(url)
                until(lambda: self.proxy.saw(host, port) or direct())
                return self.proxy.saw(host, port) and not direct()

            # beim Namen ohne Port: Chrome hebt http gern selbst auf https an
            if not (reaches(f"http://127.0.0.1:{port}/", "127.0.0.1", port) and reaches(f"http://{name}/", name)):
                closed("der Browser hält sich nicht an den Filter")

        outer, frame, done = (f"lk{secrets.token_hex(6)}{c}" for c in "abc")      # drei verschiedene "Websites"
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
            udp.bind(("0.0.0.0", 0))                       # nimmt nur entgegen
            udp.setblocking(False)
            port, got = udp.getsockname()[1], []

            def packets():
                try:
                    while True:
                        if is_stun(udp.recv(2048)):
                            got.append(True)
                except OSError:
                    pass
                return bool(got)

            servers = [f"stun:{a}:{port}" for a in dict.fromkeys(("127.0.0.1", own_address()))]
            self.proxy.server.pages = {outer: f'<!doctype html><iframe src="http://{frame}/"></iframe>',
                                       frame: PROBE_FRAME % {"servers": servers, "done": done}}
            go(f"http://{outer}/")
            if not until(lambda: self.proxy.saw(done) or packets(), 12):
                closed("die Prüfung von WebRTC lief nicht durch")
            until(packets, .5)
            if packets():
                closed("der Browser schickt über WebRTC Pakete am Filter vorbei")

        if self.checked:
            log, page = os.path.join(self.tmp, "extern.log"), f"lk{secrets.token_hex(6)}d"
            self.proxy.server.pages = {page: "<!doctype html><script>location.href = 'mailto:pruefung@laborkarte.invalid'</script>"}
            go(f"http://{page}/")
            if not until(lambda: os.path.exists(log)):
                closed("Verweise wie mailto: lassen sich in diesem Browser nicht abfangen")
        self.proxy.server.pages = {}

    def _drop(self, br):
        """Die Seite ist weg (abgestuerzt oder geschlossen): den ganzen Browser wegwerfen."""
        with self.oplock:
            if self.br is br:
                self._stop_browser()
        self.on_change()

    def _stop_browser(self):
        br, proxy, tmp = self.br, self.proxy, self.tmp
        self.br = self.proxy = self.tmp = self.session = self.target = self.context = None
        self.children = set()
        self.ask = None
        if br:
            try:
                br.post("Browser.close")
            except CanvasError:
                pass
            end = time.monotonic() + 3
            while not br.dead and time.monotonic() < end:
                time.sleep(.05)
            br.close_pipe()
            end = time.monotonic() + 10
            while not br.dead and time.monotonic() < end:
                time.sleep(.05)
        if proxy:
            proxy.close()
        if tmp:
            for _ in range(20):                    # Hilfsprozesse des Browsers schreiben noch kurz weiter
                shutil.rmtree(tmp, ignore_errors=True)
                if not os.path.exists(tmp):
                    break
                time.sleep(.25)
        with self.cond:
            self.url = self.title = ""
            self.jpeg, self.casting = None, False
            self.cond.notify_all()

    def _exited(self, br):
        with self.cond:
            if self.br is br:
                self.url = self.title = ""
                self.jpeg = None
                self.cond.notify_all()
        self.on_change()

    def _housekeeping(self, br):
        while self.br is br and not br.dead:
            time.sleep(.7)
            now = time.monotonic()
            try:
                if now - max(self.used, self.polled) < 30:          # Titel und pushState melden sich nicht als Ereignis
                    info = br.call("Target.getTargetInfo", {"targetId": self.target}, timeout=5).get("targetInfo") or {}
                    if self.br is br:
                        self._take(info.get("url") or "", info.get("title") or "")
                if self.url and self.jpeg is None and not self.probing and now - self.polled < 2 and now - self.cast_at > 2:
                    self._revive(br)
                if self.casting and now - self.polled > STOP_CAST_AFTER:
                    self.casting = False
                    br.post("Page.stopScreencast", {}, self.view)
                if now - max(self.used, self.polled) > IDLE_CLOSE:
                    with self.oplock:
                        if self.br is br:
                            self._stop_browser()
                    self.on_change()
            except CanvasError:
                pass

    def _revive(self, br):
        """Es schaut jemand zu, aber es kommt kein Bild (beim ersten Versuch des Besitzers so geschehen): Bildfolge neu anfordern und
        fuer den Anfang ein Einzelbild holen."""
        sid, self.casting, self.cast_at = self.view, True, time.monotonic()
        br.post("Page.stopScreencast", {}, sid)
        br.post("Page.startScreencast", {"format": "jpeg", "quality": 72, "maxWidth": W, "maxHeight": H, "everyNthFrame": 1}, sid)
        data = br.call("Page.captureScreenshot", {"format": "jpeg", "quality": 72}, sid, timeout=4).get("data")
        with self.cond:
            if data and self.br is br and self.view == sid and self.jpeg is None:
                self.jpeg, self.seq = base64.b64decode(data), self.seq + 1
                self.cond.notify_all()

    def close(self, final=False):
        if final:
            self.gone = True
        with self.oplock:
            self._stop_browser()
        self.on_change()

    # ------------------------------------------------------------ Ereignisse aus dem Lese-Thread (nie call(), nur post())
    def _event(self, br, msg):
        m, p, sid = msg.get("method"), msg.get("params") or {}, msg.get("sessionId")
        if br is not self.br:
            return
        if m == "Target.attachedToTarget":
            # ein fremder Rahmen (oder Arbeiter): absichern, bevor er loslaeuft
            child = p.get("sessionId")
            if child and (p.get("targetInfo") or {}).get("type") == "iframe":
                self.children.add(child)
                br.post("Target.setAutoAttach", {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": True}, child)
                br.post("Page.enable", {}, child)
                br.post("Page.setInterceptFileChooserDialog", {"enabled": True}, child)
                br.post("Page.addScriptToEvaluateOnNewDocument", {"source": NO_DIRECT, "runImmediately": True}, child)
                br.post("Page.addScriptToEvaluateOnNewDocument", canvasui.script(), child)
            if child and p.get("waitingForDebugger"):
                br.post("Runtime.runIfWaitingForDebugger", {}, child)
        elif m in ("Target.targetDestroyed", "Target.targetCrashed") and self.target and p.get("targetId") == self.target:
            self.session = self.target = None
            self.ask = None
            with self.cond:
                self.url = self.title = ""
                self.jpeg = None
                self.cond.notify_all()
            threading.Thread(target=self._drop, args=(br,), daemon=True).start()
        elif m == "Page.screencastFrame" and sid == self.view:
            br.post("Page.screencastFrameAck", {"sessionId": p["sessionId"]}, sid)
            data = base64.b64decode(p["data"])
            with self.cond:
                self.jpeg, self.seq = data, self.seq + 1
                self.cond.notify_all()
        elif m == "Page.javascriptDialogOpening":
            if not self.ask and not self.probing and p.get("type") in canvasui.ASKED and (sid == self.session or sid in self.children):
                self._ask(br, sid, p)
            else:
                br.post("Page.handleJavaScriptDialog", {"accept": p.get("type") == "beforeunload"}, sid)
        elif m == "Page.javascriptDialogClosed" and self.ask and self.ask.page == sid:
            ask = self.ask
            ask.gone()
            self._restore(br, ask)
        elif m == "Runtime.bindingCalled" and p.get("name") == canvasui.BINDING and self.ask and self.ask.session == sid:
            ask = self.ask
            ask.answer(p.get("payload"))
            self._restore(br, ask)
        elif m == "Target.targetDestroyed" and self.ask and p.get("targetId") == self.ask.target:
            ask = self.ask                                     # die Frageseite ist weg: das gilt als Abbrechen
            ask.finish(False)
            self._restore(br, ask)
        elif m in ("Target.targetInfoChanged", "Target.targetCreated"):
            info = p.get("targetInfo") or {}
            tid, url = info.get("targetId"), info.get("url") or ""
            if info.get("type") != "page" or not self.target or tid in self.before:
                return
            if tid == self.target:
                if url.startswith(("http://", "https://")):
                    try:
                        canvas.check_url(url, self.card_port)
                    except CanvasError:
                        br.post("Page.navigate", {"url": "about:blank"}, self.session)
                        return
                elif url and not url.startswith(("about:blank", "chrome-error:")):
                    br.post("Page.navigate", {"url": "about:blank"}, self.session)
                    return
                self._take(url, info.get("title") or "")
            elif url.startswith(("http://", "https://")):              # Seite wollte einen neuen Tab: im selben Fenster weiter
                br.post("Target.closeTarget", {"targetId": tid})
                try:
                    br.post("Page.navigate", {"url": canvas.check_url(url, self.card_port)}, self.session)
                except CanvasError:
                    pass
            elif url and not url.startswith("about:blank"):
                br.post("Target.closeTarget", {"targetId": tid})

    # ------------------------------------------------------------ Rueckfragen der Seite (alert, confirm, prompt)
    @property
    def view(self):
        """Wessen Bild der Raum sieht und wer Maus und Tasten bekommt: die Seite oder ihre Frageseite."""
        ask = self.ask
        return ask.session if ask and ask.session else self.session

    def _ask(self, br, sid, params):
        with self.cond:
            ask = canvasui.Ask(br, sid, params, self.jpeg, self.context)
            self.ask = ask
        br.post("Page.stopScreencast", {}, self.session)
        threading.Thread(target=self._show_ask, args=(br, ask), name="konferenz-frage", daemon=True).start()

    def _show_ask(self, br, ask):
        try:
            ask.show(W, H)
            with self.cond:
                if self.ask is ask and not ask.done:
                    self.casting = False
                    self.cond.notify_all()
                    self._cast(br)
        except Exception:                             # keine Frageseite: abbrechen wie frueher, die Seite laeuft weiter
            ask.finish(False)
            self._restore(br, ask)

    def _cast(self, br):
        self.casting, self.cast_at = True, time.monotonic()
        br.post("Page.startScreencast", {"format": "jpeg", "quality": 72, "maxWidth": W, "maxHeight": H, "everyNthFrame": 1}, self.view)

    def _restore(self, br, ask):
        with self.cond:
            if self.ask is not ask:
                return
            self.ask = None
            if ask.picture:
                self.jpeg, self.seq = ask.picture, self.seq + 1
            self.cond.notify_all()
        try:
            br.post("Page.stopScreencast", {}, self.session)
            self._cast(br)
        except CanvasError:
            pass

    def _dismiss(self, br):
        ask = self.ask
        if ask:
            ask.finish(False)
            self._restore(br, ask)

    def _take(self, url, title):
        """Adresse und Titel fuer den Raum; Fehlerseiten und about:blank aendern die Adresse nicht."""
        url = url[:4096] if url.startswith(("http://", "https://")) else self.url
        title = "" if title.startswith("about:") else title[:200]
        if not self.probing and (url, title) != (self.url, self.title):
            self.url, self.title = url, title
            self.on_change()

    # ------------------------------------------------------------ was die Konferenz aufruft
    def state(self):
        br = self.br
        return {"url": self.url, "title": self.title, "open": bool(br and not br.dead and self.session)}

    def open(self, url):
        canvas.check_url(url, self.card_port)
        with self.oplock:
            br = self._start()
            self._dismiss(br)
            self.used = time.monotonic()
            self.url, self.title = url, ""
            with self.cond:
                self.jpeg, self.cast_at = None, time.monotonic()
            br.post("Page.navigate", {"url": url}, self.session)
        self.on_change()

    def _need(self):
        br = self.br
        if not br or br.dead or not self.session:
            raise CanvasError("im Web der Konferenz ist keine Seite offen")
        self.used = time.monotonic()
        return br

    def nav(self, action, url=None):
        if action == "goto":
            return self.open(url)
        if action not in ("back", "forward", "reload"):
            raise CanvasError("unbekannte Aktion")
        with self.oplock:
            br = self._need()
            self._dismiss(br)
            if action == "reload":
                br.call("Page.reload", session=self.session)
                return
            history = br.call("Page.getNavigationHistory", session=self.session)
            i = history["currentIndex"] + (1 if action == "forward" else -1)
            if 0 <= i < len(history["entries"]) and history["entries"][i]["url"].startswith(("http://", "https://")):
                br.call("Page.navigateToHistoryEntry", {"entryId": history["entries"][i]["id"]}, self.session)

    def input(self, events):
        if not isinstance(events, list) or len(events) > 128:
            raise CanvasError("Eingabe ungueltig")
        allowed = [safe_key(e) if isinstance(e, dict) and e.get("t") == "key" else e for e in events]
        cmds = [canvas.cdp_input(e) for e in allowed if e is not None]
        with self.oplock:
            br = self._need()
            if self.ask and not self.ask.session:       # die Frageseite entsteht gerade
                return {}
            view = self.view
            released = False
            for method, params in cmds:
                br.post(method, params, view)
                released |= method == "Input.dispatchMouseEvent" and params["type"] == "mouseReleased"
            if not released:
                return {}
            try:
                r = br.call("Runtime.evaluate", {"returnByValue": True, "timeout": 1500, "expression": canvas.EDITABLE_JS}, view, timeout=4)
            except CanvasError:                         # der Klick hat eine Rueckfrage geoeffnet oder beantwortet
                return {}
        return {"editable": bool((r.get("result") or {}).get("value"))}

    def peek(self, since):
        """Wie Canvases.peek: (Bildnummer, JPEG|None), oder None ohne Seite."""
        with self.cond:
            br = self.br
            if not br or br.dead or not self.session:
                return None
            self.polled = time.monotonic()
            if not self.casting:
                try:
                    self._cast(br)
                except CanvasError:
                    return None
            if self.jpeg is not None and self.seq != since:
                return self.seq, self.jpeg
            return since, None
