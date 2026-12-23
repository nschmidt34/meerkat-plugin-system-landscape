"""Leinwaende: echte Webseiten fuer die 3D-Stadt.

Bei Bedarf laeuft ein kopfloses Chrome oder Edge mit eigenem Profil. Gesteuert wird es ueber die DevTools-Pipe (kein Port,
nichts im Netz): Bilder kommen als Screencast, Maus und Tasten gehen als CDP-Eingaben zurueck. Schliesst sich die Pipe
(Dienst endet, auch hart), beendet sich der Browser von selbst. Die HTTP-Seite dazu gibt es nur fuer Loopback, unter Linux nur fuer denselben Benutzer."""
import atexit
import base64
import ipaddress
import itertools
import json
import os
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
from urllib.parse import urlparse

MAX_CANVAS = 4
STOP_CAST_AFTER = 2.5      # ohne Abruf: Screencast anhalten
CLOSE_AFTER = 600          # ohne Lebenszeichen der Seite: Leinwand schliessen
QUIT_AFTER = 90            # ohne Leinwand: Browser beenden
W, H = 1024, 640
LOOPBACK_NAMES = {"127.0.0.1", "localhost", "::1"}


class CanvasError(Exception):
    pass


def find_browser(cfg):
    want = cfg.get("canvas_browser")
    if want:
        p = shutil.which(os.path.expanduser(str(want)))
        return p or None
    if sys.platform == "win32":
        roots = [os.environ.get(k) for k in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA")]
        for tail in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
            for r in roots:
                if r and os.path.isfile(os.path.join(r, tail)):
                    return os.path.join(r, tail)
        return None
    if sys.platform == "darwin":
        for p in ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"):
            if os.path.isfile(p):
                return p
        return None
    for name in ("google-chrome-stable", "google-chrome", "microsoft-edge-stable", "microsoft-edge", "chromium", "chromium-browser"):
        p = shutil.which(name)
        if p and not os.path.realpath(p).endswith("/snap"):      # Snap darf weder unser Profil noch die Pipe benutzen
            return p
    return None


def profile_dir(cfg):
    if cfg.get("canvas_profile"):
        return os.path.abspath(os.path.expanduser(cfg["canvas_profile"]))
    if sys.platform == "win32":
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "Laborkarte", "leinwand-profil")
    base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    return os.path.join(base, "laborkarte", "leinwand-profil")


def check_url(url, own_port=None):
    """Gibt die Adresse zurueck, wenn sie auf eine Leinwand darf, sonst CanvasError."""
    if not isinstance(url, str) or not url or len(url) > 4096 or any(ord(c) <= 0x20 or ord(c) == 0x7F for c in url) or "\\" in url:
        raise CanvasError("Adresse ungueltig")
    try:
        u = urlparse(url)
        port = u.port
    except ValueError:
        raise CanvasError("Adresse ungueltig")
    if u.scheme not in ("http", "https") or not u.hostname:
        raise CanvasError("nur http und https")
    if u.username is not None or u.password is not None:
        raise CanvasError("Adresse mit Zugangsdaten")
    if own_port is not None and (port or (443 if u.scheme == "https" else 80)) == own_port:
        h = u.hostname.rstrip(".")
        own = h == "localhost" or h.endswith(".localhost")
        if not own:
            try:
                ip = ipaddress.ip_address(h)
                own = ip.is_loopback or ip.is_unspecified
            except ValueError:
                own = h.replace(".", "").isdigit() or h.startswith("0x")     # Kurzformen wie 127.1
        if own:
            raise CanvasError("die Karte selbst gehoert nicht auf eine Leinwand")
    return url


# ---------------------------------------------------------------------------------------------- Browser an der Pipe
class Browser:
    def __init__(self, exe, profile, on_event, on_exit, extra=(), features=(), env=None):
        # extra, features, env: zusaetzliche Schalter, abzuschaltende Funktionen und Umgebung (Konferenz-Browser, lk/confweb.py)
        os.makedirs(profile, mode=0o700, exist_ok=True)
        self.env = dict(os.environ) if env is None else env
        self.on_event, self.on_exit = on_event, on_exit
        self.ids = itertools.count(1)
        self.waiting = {}
        self.wlock = threading.Lock()
        self.dead = False
        self.ua = ""
        args = ["--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check",
                "--disable-gpu", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update",
                "--disable-features=" + ",".join(("Translate", "MediaRouter", "OptimizationHints", "msImplicitSignin", *features)), "--password-store=basic", "--mute-audio", "--hide-crash-restore-bubble",
                "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", f"--window-size={W},{H}", *extra]
        self.pid = None
        self.proc = None
        if sys.platform == "win32":
            self._spawn_windows(exe, args)
        else:
            self._spawn_posix(exe, args)
        threading.Thread(target=self._read, name="leinwand-cdp", daemon=True).start()

    def _spawn_posix(self, exe, args):
        import fcntl
        to_r, to_w = os.pipe()
        from_r, from_w = os.pipe()
        high = []
        for fd in (to_r, from_w):                    # ueber 10 legen, damit dup2 auf 3 und 4 sich nicht selbst trifft
            high.append(fcntl.fcntl(fd, fcntl.F_DUPFD_CLOEXEC, 10))
            os.close(fd)
        acts = [(os.POSIX_SPAWN_DUP2, high[0], 3), (os.POSIX_SPAWN_DUP2, high[1], 4),
                (os.POSIX_SPAWN_OPEN, 0, os.devnull, os.O_RDONLY, 0), (os.POSIX_SPAWN_OPEN, 1, os.devnull, os.O_WRONLY, 0),
                (os.POSIX_SPAWN_OPEN, 2, os.devnull, os.O_WRONLY, 0)]
        try:
            self.pid = os.posix_spawn(exe, [exe] + args + ["about:blank"], self.env, file_actions=acts, setsid=True)
        except Exception:
            os.close(to_w), os.close(from_r)
            raise
        finally:
            os.close(high[0]), os.close(high[1])
        self.w, self.r = to_w, from_r

    def _spawn_windows(self, exe, args):
        import msvcrt
        to_r, to_w = os.pipe()
        from_r, from_w = os.pipe()
        h_in, h_out = msvcrt.get_osfhandle(to_r), msvcrt.get_osfhandle(from_w)
        os.set_handle_inheritable(h_in, True)
        os.set_handle_inheritable(h_out, True)
        si = subprocess.STARTUPINFO()
        si.lpAttributeList = {"handle_list": [h_in, h_out]}
        try:
            self.proc = subprocess.Popen([exe] + args + [f"--remote-debugging-io-pipes={h_in},{h_out}", "about:blank"], startupinfo=si,
                                         env=self.env, close_fds=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            self.pid = self.proc.pid
        except Exception:
            os.close(to_w), os.close(from_r)
            raise
        finally:
            os.close(to_r), os.close(from_w)
        self.w, self.r = to_w, from_r

    def _read(self):
        buf = bytearray()
        try:
            while True:
                chunk = os.read(self.r, 262144)
                if not chunk:
                    break
                start = len(buf)
                buf += chunk
                while True:
                    i = buf.find(b"\0", start)
                    if i < 0:
                        break
                    raw, start = bytes(buf[:i]), 0
                    del buf[:i + 1]
                    msg = json.loads(raw)
                    if "id" in msg:
                        slot = self.waiting.pop(msg["id"], None)
                        if slot:
                            slot[1] = msg
                            slot[0].set()
                    else:
                        try:
                            self.on_event(self, msg)
                        except Exception:
                            pass
        except OSError:
            pass
        finally:
            self.dead = True
            for slot in list(self.waiting.values()):
                slot[0].set()
            self._reap()
            self.on_exit(self)

    def _reap(self):
        self.close_pipe()
        try:
            os.close(self.r)
        except OSError:
            pass
        if self.proc is not None:
            try:
                self.proc.wait(8)
            except subprocess.TimeoutExpired:
                self.proc.kill()
            return
        for _ in range(80):
            try:
                if os.waitpid(self.pid, os.WNOHANG)[0]:
                    return
            except ChildProcessError:
                return
            time.sleep(.1)
        try:
            os.killpg(self.pid, signal.SIGKILL)
            os.waitpid(self.pid, 0)
        except (OSError, ChildProcessError):
            pass

    def close_pipe(self):
        with self.wlock:
            if self.w is not None:
                try:
                    os.close(self.w)
                except OSError:
                    pass
                self.w = None

    def _write(self, obj):
        data = json.dumps(obj).encode() + b"\0"
        with self.wlock:
            if self.w is None or self.dead:
                raise CanvasError("Browser ist beendet")
            try:
                while data:
                    n = os.write(self.w, data)
                    data = data[n:]
            except OSError:
                raise CanvasError("Browser ist beendet")

    def post(self, method, params=None, session=None):
        """Abschicken ohne auf die Antwort zu warten (auch aus dem Lese-Thread erlaubt)."""
        m = {"id": next(self.ids), "method": method, "params": params or {}}
        if session:
            m["sessionId"] = session
        self._write(m)

    def call(self, method, params=None, session=None, timeout=15):
        i = next(self.ids)
        slot = [threading.Event(), None]
        self.waiting[i] = slot
        m = {"id": i, "method": method, "params": params or {}}
        if session:
            m["sessionId"] = session
        try:
            self._write(m)
            if not slot[0].wait(timeout) or slot[1] is None:
                raise CanvasError(f"Browser antwortet nicht ({method})")
        finally:
            self.waiting.pop(i, None)
        if "error" in slot[1]:
            raise CanvasError(f"{method}: {slot[1]['error'].get('message')}")
        return slot[1].get("result", {})


# ---------------------------------------------------------------------------------------------- Leinwaende
class Canvas:
    def __init__(self, cid, target, session, url):
        self.id, self.target, self.session, self.url = cid, target, session, url
        self.title = ""
        self.seq = 0
        self.jpeg = None
        self.casting = False
        self.polled = self.alive = time.monotonic()


class Canvases:
    def __init__(self, cfg, own_port):
        self.cfg, self.own_port = cfg, own_port
        self.exe = find_browser(cfg) if cfg.get("canvas", True) else None
        self.token = secrets.token_urlsafe(32)
        self.br = None
        self.items = {}
        self.popups = {}
        self.cond = threading.Condition()
        self.oplock = threading.RLock()          # oeffnen/schliessen/Browserstart nacheinander
        self.idle_since = time.monotonic()
        self.housekeeper = None
        atexit.register(self.shutdown)

    # -- Ereignisse aus dem Lese-Thread (hier nie call(), nur post())
    def _event(self, br, msg):
        m, p, sid = msg.get("method"), msg.get("params") or {}, msg.get("sessionId")
        if m == "Page.screencastFrame":
            br.post("Page.screencastFrameAck", {"sessionId": p["sessionId"]}, sid)
            data = base64.b64decode(p["data"])
            with self.cond:
                for c in self.items.values():
                    if c.session == sid:
                        c.jpeg, c.seq = data, c.seq + 1
                        self.cond.notify_all()
        elif m == "Page.javascriptDialogOpening":
            br.post("Page.handleJavaScriptDialog", {"accept": p.get("type") == "beforeunload"}, sid)
        elif m in ("Target.targetInfoChanged", "Target.targetCreated"):
            info = p.get("targetInfo") or {}
            if info.get("type") != "page":
                return
            tid, url = info.get("targetId"), info.get("url") or ""
            with self.cond:
                owner = next((c for c in self.items.values() if c.target == tid), None)
                if owner:
                    if url.startswith(("http://", "https://")):
                        try:
                            check_url(url, self.own_port)
                        except CanvasError:
                            br.post("Page.navigate", {"url": "about:blank"}, owner.session)
                            return
                    elif url and not url.startswith(("about:blank", "chrome-error:")):
                        br.post("Page.navigate", {"url": "about:blank"}, owner.session)
                        return
                    if url.startswith(("http://", "https://")):
                        owner.url = url
                    owner.title = info.get("title") or ""
                    return
                opener = info.get("openerId")
                if m == "Target.targetCreated" and opener:
                    self.popups[tid] = opener
                src = self.popups.get(tid)
                if src and url.startswith(("http://", "https://")):
                    # Seite wollte einen neuen Tab: auf derselben Leinwand weiter
                    del self.popups[tid]
                    back = next((c for c in self.items.values() if c.target == src), None)
                    br.post("Target.closeTarget", {"targetId": tid})
                    if back:
                        try:
                            br.post("Page.navigate", {"url": check_url(url, self.own_port)}, back.session)
                        except CanvasError:
                            pass
        elif m == "Target.targetDestroyed":
            tid = p.get("targetId")
            with self.cond:
                self.popups.pop(tid, None)
                for cid, c in list(self.items.items()):
                    if c.target == tid:
                        del self.items[cid]
                self.cond.notify_all()

    def _gone(self, br):
        with self.cond:
            if self.br is br:
                self.br = None
                self.items.clear()
                self.popups.clear()
            self.cond.notify_all()

    def _browser(self):
        if self.br and not self.br.dead:
            return self.br
        if not self.exe:
            raise CanvasError("kein Chrome oder Edge gefunden")
        try:
            br = Browser(self.exe, profile_dir(self.cfg), self._event, self._gone)
        except OSError:
            raise CanvasError("Chrome/Edge liess sich nicht starten")
        try:
            ver = br.call("Browser.getVersion", timeout=25)
            br.ua = (ver.get("userAgent") or "").replace("HeadlessChrome", "Chrome")
            br.call("Target.setDiscoverTargets", {"discover": True})
            br.call("Browser.setDownloadBehavior", {"behavior": "deny"})
        except Exception:
            br.close_pipe()
            raise CanvasError("Chrome/Edge liess sich nicht starten")
        self.br = br
        if not self.housekeeper or not self.housekeeper.is_alive():
            self.housekeeper = threading.Thread(target=self._housekeeping, name="leinwand-pflege", daemon=True)
            self.housekeeper.start()
        return br

    def _housekeeping(self):
        while True:
            time.sleep(1)
            now = time.monotonic()
            with self.cond:
                br = self.br
                items = list(self.items.values())
            if not br:
                return
            for c in items:
                try:
                    if now - c.alive > CLOSE_AFTER:
                        self.close(c.id)
                    elif c.casting and now - c.polled > STOP_CAST_AFTER:
                        c.casting = False
                        br.post("Page.stopScreencast", {}, c.session)
                except CanvasError:
                    pass
            with self.oplock:
                if self.items:
                    self.idle_since = now
                elif now - self.idle_since > QUIT_AFTER:
                    self.shutdown()
                    return

    # -- was die HTTP-Seite aufruft
    def open(self, url):
        check_url(url, self.own_port)
        with self.oplock:
            br = self._browser()
            self.idle_since = time.monotonic()
            while len(self.items) >= MAX_CANVAS:
                with self.cond:
                    old = min(self.items.values(), key=lambda c: c.polled).id
                self.close(old)
            tid = br.call("Target.createTarget", {"url": "about:blank", "newWindow": True, "width": W, "height": H})["targetId"]
            sid = br.call("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
            c = Canvas(secrets.token_urlsafe(9), tid, sid, url)
            br.call("Page.enable", session=sid)
            br.call("Emulation.setDeviceMetricsOverride", {"width": W, "height": H, "deviceScaleFactor": 1, "mobile": False}, sid)
            br.call("Emulation.setFocusEmulationEnabled", {"enabled": True}, sid)
            if br.ua:
                br.call("Emulation.setUserAgentOverride", {"userAgent": br.ua}, sid)
            br.call("Page.setInterceptFileChooserDialog", {"enabled": True}, sid)       # keine Dateien vom Rechner hochladen
            with self.cond:
                self.items[c.id] = c
            self._cast(br, c)
            br.post("Page.navigate", {"url": url}, sid)
            return c.id

    def _cast(self, br, c):
        c.casting = True
        br.post("Page.startScreencast", {"format": "jpeg", "quality": 72, "maxWidth": W, "maxHeight": H, "everyNthFrame": 1}, c.session)

    def _get(self, cid):
        with self.cond:
            c, br = self.items.get(cid), self.br
        if not c or not br:
            raise CanvasError("Leinwand gibt es nicht mehr")
        return br, c

    def frames(self, want, keep, wait):
        """want: {id: zuletzt gesehene Bildnummer}. Wartet bis zu `wait` Sekunden auf ein neues Bild. -> (Kopf, [jpeg])"""
        deadline = time.monotonic() + wait
        with self.cond:
            while True:
                now = time.monotonic()
                out, gone = [], [i for i in list(want) + list(keep) if i not in self.items]
                for i in keep:
                    if i in self.items:
                        self.items[i].alive = now
                for i, since in want.items():
                    c = self.items.get(i)
                    if not c:
                        continue
                    c.polled = c.alive = now
                    if not c.casting and self.br:
                        try:
                            self._cast(self.br, c)
                        except CanvasError:
                            pass
                    if c.jpeg is not None and c.seq != since:
                        out.append(c)
                if out or gone or now >= deadline:
                    head = {"frames": [{"id": c.id, "seq": c.seq, "len": len(c.jpeg)} for c in out], "gone": gone,
                            "info": {i: {"url": c.url, "title": c.title[:200]} for i, c in self.items.items()}}
                    return head, [c.jpeg for c in out]
                self.cond.wait(min(.25, deadline - now))

    # -- nur lesen, fuer die Konferenz (lk/conf.py): kein Lebenszeichen (haelt nichts offen), keine Groesse, keine Adresse, keine Eingabe
    def listing(self):
        with self.cond:
            return [(c.id, c.url, c.title) for c in self.items.values()]

    def peek(self, cid, since):
        """(Bildnummer, JPEG) bei einem neueren Bild, sonst (since, None); None, wenn es die Leinwand nicht gibt."""
        with self.cond:
            c = self.items.get(cid)
            if not c:
                return None
            c.polled = time.monotonic()
            if not c.casting and self.br:
                try:
                    self._cast(self.br, c)
                except CanvasError:
                    pass
            if c.jpeg is not None and c.seq != since:
                return c.seq, c.jpeg
            return since, None

    def input(self, cid, events):
        br, c = self._get(cid)
        c.alive = time.monotonic()
        if not isinstance(events, list) or len(events) > 128:
            raise CanvasError("Eingabe ungueltig")
        cmds = [cdp_input(e) for e in events]
        released = False
        for method, params in cmds:
            br.post(method, params, c.session)
            released |= method == "Input.dispatchMouseEvent" and params["type"] == "mouseReleased"
        if not released:
            return {}
        r = br.call("Runtime.evaluate", {"returnByValue": True, "timeout": 1500, "expression": EDITABLE_JS}, c.session, timeout=4)
        return {"editable": bool((r.get("result") or {}).get("value"))}

    def nav(self, cid, action):
        br, c = self._get(cid)
        c.alive = time.monotonic()
        if action == "reload":
            br.call("Page.reload", session=c.session)
        elif action == "back":
            h = br.call("Page.getNavigationHistory", session=c.session)
            i = h["currentIndex"] - 1
            if i >= 0 and h["entries"][i]["url"].startswith(("http://", "https://")):
                br.call("Page.navigateToHistoryEntry", {"entryId": h["entries"][i]["id"]}, c.session)
        else:
            raise CanvasError("unbekannte Aktion")
        return {}

    def close(self, cid):
        with self.cond:
            c = self.items.pop(cid, None)
            br = self.br
            self.cond.notify_all()
        if c and br:
            try:
                br.post("Target.closeTarget", {"targetId": c.target})
            except CanvasError:
                pass
        return {}

    def shutdown(self):
        with self.cond:
            br, self.br = self.br, None
            self.items.clear()
            self.popups.clear()
            self.cond.notify_all()
        if br:
            try:
                br.post("Browser.close")
            except CanvasError:
                pass
            t = time.monotonic()
            while not br.dead and time.monotonic() - t < 3:
                time.sleep(.05)
            br.close_pipe()


EDITABLE_JS = """(()=>{let e=document.activeElement;while(e&&e.shadowRoot&&e.shadowRoot.activeElement)e=e.shadowRoot.activeElement;
if(!e)return false;if(e.isContentEditable||e.tagName==='TEXTAREA'||e.tagName==='IFRAME')return true;
return e.tagName==='INPUT'&&!['button','submit','reset','checkbox','radio','range','color','file','image'].includes(e.type)})()"""

_MOUSE = {"move": "mouseMoved", "down": "mousePressed", "up": "mouseReleased", "wheel": "mouseWheel"}


def _num(v, lo, hi):
    if not isinstance(v, (int, float)) or isinstance(v, bool) or v != v:
        raise CanvasError("Eingabe ungueltig")
    return max(lo, min(hi, v))


def cdp_input(e):
    """Uebersetzt ein Ereignis der Seite in genau eine erlaubte CDP-Eingabe."""
    if not isinstance(e, dict):
        raise CanvasError("Eingabe ungueltig")
    t = e.get("t")
    if isinstance(t, str) and t in _MOUSE:
        p = {"type": _MOUSE[t], "x": _num(e.get("x", 0), 0, W - 1), "y": _num(e.get("y", 0), 0, H - 1)}
        if t in ("down", "up"):
            p.update(button="left", clickCount=int(_num(e.get("n", 1), 1, 3)), buttons=1 if t == "down" else 0)
        elif t == "move":
            held = bool(e.get("held"))
            p.update(button="left" if held else "none", buttons=1 if held else 0)
        else:
            p.update(deltaX=_num(e.get("dx", 0), -2000, 2000), deltaY=_num(e.get("dy", 0), -2000, 2000))
        return "Input.dispatchMouseEvent", p
    if t == "text":
        s = e.get("text")
        if not isinstance(s, str) or len(s) > 20000:
            raise CanvasError("Eingabe ungueltig")
        return "Input.insertText", {"text": s}
    if t == "key":
        key, code = e.get("key"), e.get("code", "")
        if not isinstance(key, str) or not isinstance(code, str) or len(key) > 40 or len(code) > 40:
            raise CanvasError("Eingabe ungueltig")
        mods = int(_num(e.get("mods", 0), 0, 15))
        vk = int(_num(e.get("kc", 0), 0, 255))
        p = {"key": key, "code": code, "modifiers": mods, "windowsVirtualKeyCode": vk, "nativeVirtualKeyCode": vk}
        if not e.get("down"):
            p["type"] = "keyUp"
        else:
            text = "\r" if key == "Enter" else key if len(key) == 1 and not mods & 6 else ""
            p["type"] = "keyDown" if text else "rawKeyDown"
            if text:
                p["text"] = p["unmodifiedText"] = text
            if mods & 2 and len(key) == 1:
                cmd = {"a": "selectAll", "c": "copy", "x": "cut", "z": "undo", "y": "redo"}.get(key.lower())
                if cmd:
                    p["commands"] = [cmd]
        return "Input.dispatchKeyEvent", p
    raise CanvasError("Eingabe ungueltig")


# ---------------------------------------------------------------------------------------------- HTTP
def discard_body(h, limit=65536):
    """Abgelehnt, ohne den Rumpf zu brauchen: erst wegwerfen. Wird mit Ungelesenem geschlossen, reisst die Verbindung
    ab (unter Windows: WinError 10053), bevor die Meldung angekommen ist."""
    h.close_connection = True
    n = h.headers.get("Content-Length") or ""
    if n.isascii() and n.isdigit() and len(n) <= 9 and int(n) <= limit and h.headers.get("Transfer-Encoding") is None:
        try:
            h.rfile.read(int(n))
        except OSError:
            pass


def refuse_reason(client_ip, headers, own_port):
    """None, wenn die Anfrage von der Karte selbst auf diesem Rechner kommen kann; sonst der Grund."""
    try:
        ip = ipaddress.ip_address(client_ip.split("%")[0])
        ip = getattr(ip, "ipv4_mapped", None) or ip
    except ValueError:
        return "client"
    if not ip.is_loopback:
        return "client"
    hosts = headers.get_all("Host") or []
    if len(hosts) != 1:
        return "host"
    host = hosts[0].strip().lower()
    if host not in {f"127.0.0.1:{own_port}", f"localhost:{own_port}", f"[::1]:{own_port}"}:
        return "host"
    origins = headers.get_all("Origin") or []
    if len(origins) != 1 or origins[0].strip().lower() != "http://" + host:
        return "origin"
    site = headers.get("Sec-Fetch-Site")
    if site is not None and site != "same-origin":
        return "origin"
    for h in ("Forwarded", "X-Forwarded-For", "X-Real-IP", "Cf-Connecting-Ip"):
        if headers.get(h) is not None:
            return "proxy"
    if (headers.get("Content-Type") or "").split(";")[0].strip().lower() != "application/json":
        return "type"
    return None


SOCKET_TABLES = ("/proc/net/tcp", "/proc/net/tcp6")


def same_user(client, server, tables=SOCKET_TABLES):
    """Gehoert die Gegenstelle dieser Verbindung (client und server je (ip, port), IPv4) dem Benutzer des Dienstes?
    Loopback allein trennt die Benutzer eines Rechners nicht."""
    if sys.platform == "win32" and tables is SOCKET_TABLES:
        from . import winuser
        return winuser.same_user(client, server)
    def hexed(addr, mapped):
        return ("0000000000000000FFFF0000" if mapped else "") + socket.inet_aton(addr[0])[::-1].hex().upper() + ":%04X" % addr[1]
    for table in tables:
        mapped = table.endswith("6")             # ein Browser mit IPv6-Sockel steht mit ::ffff:127.0.0.1 in der zweiten Liste
        try:
            local, remote = hexed(client, mapped), hexed(server, mapped)
            with open(table, encoding="ascii") as f:
                for line in f:
                    p = line.split()
                    if len(p) > 7 and p[1] == local and p[2] == remote:
                        return int(p[7]) == os.getuid()
        except (OSError, ValueError):
            continue
    return False


def other_user(h):
    """True, wenn die Gegenstelle der Anfrage nicht erkennbar demselben Benutzer gehoert wie der Dienst (nur Linux; unter Windows
    laesst sich das so nicht feststellen). Eine Zusage gilt fuer die ganze Verbindung: bei Dauerabfragen wird /proc nur einmal gelesen."""
    if not sys.platform.startswith("linux"):
        return False
    if not getattr(h, "own_user", False):
        h.own_user = same_user(h.client_address, h.connection.getsockname())
    return not h.own_user


def handle(h, canvases, path, headers_out):
    """Bedient POST /api/canvas/*. `h` ist der BaseHTTPRequestHandler."""
    def send(code, body, ctype="application/json; charset=utf-8"):
        if isinstance(body, dict):
            body = json.dumps(body, ensure_ascii=False).encode()
        h.send_response(code)
        h.send_header("Content-Type", ctype)
        h.send_header("Content-Length", str(len(body)))
        h.send_header("Cache-Control", "no-store")
        for k, v in headers_out.items():
            h.send_header(k, v)
        if h.close_connection:
            h.send_header("Connection", "close")
        h.end_headers()
        h.wfile.write(body)

    if refuse_reason(h.client_address[0], h.headers, canvases.own_port) or other_user(h):
        discard_body(h)
        return send(403, {"error": "nur von der Karte auf diesem Rechner"})
    op = path[len("/api/canvas/"):]
    if op != "session":
        given = (h.headers.get("X-LK-Canvas") or "").encode("latin-1", "replace")
        if not secrets.compare_digest(given, canvases.token.encode()):
            discard_body(h)
            return send(401, {"error": "Sitzung abgelaufen"})
    try:
        n = int(h.headers.get("Content-Length") or 0)
    except ValueError:
        n = -1
    if not 0 <= n <= 131072:
        h.close_connection = True
        return send(400, {"error": "Anfrage ungueltig"})
    try:
        d = json.loads(h.rfile.read(n) or b"{}")
        if not isinstance(d, dict):
            raise ValueError
    except ValueError:
        return send(400, {"error": "Anfrage ungueltig"})
    try:
        if op == "session":
            if not canvases.exe:
                return send(200, {"available": False})
            return send(200, {"available": True, "token": canvases.token, "w": W, "h": H, "max": MAX_CANVAS})
        if op == "open":
            return send(200, {"id": canvases.open(d.get("url"))})
        if op == "frames":
            want, keep = d.get("want") or {}, d.get("keep") or []
            if not isinstance(want, dict) or not isinstance(keep, list) or len(want) > 16 or len(keep) > 16 \
                    or not all(isinstance(k, str) and isinstance(v, int) for k, v in want.items()) or not all(isinstance(k, str) for k in keep):
                return send(400, {"error": "Anfrage ungueltig"})
            head, blobs = canvases.frames(want, keep, _num(d.get("wait", 1), 0, 5))
            j = json.dumps(head, ensure_ascii=False).encode()
            return send(200, b"".join([struct.pack(">I", len(j)), j] + blobs), "application/octet-stream")
        if op == "input":
            return send(200, canvases.input(str(d.get("id")), d.get("events")))
        if op == "nav":
            return send(200, canvases.nav(str(d.get("id")), d.get("action")))
        if op == "close":
            return send(200, canvases.close(str(d.get("id"))))
        return send(404, {"error": "unbekannt"})
    except CanvasError as e:
        return send(409, {"error": str(e)})
