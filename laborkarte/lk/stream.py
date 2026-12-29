"""Das Bild des laufenden Moonlight-Streams als Flaeche der 3D-Szene (Linux mit X11/XWayland und Windows).

Moonlight ist ein eigenes Fenster, das Meerkat ueber die Leinwand des Kinos legt. Schaut die Kamera von der Seite, liegt es unsichtbar unter der
Seite; hier werden seine Bildpunkte gelesen (XComposite behaelt sie auch verdeckt), vom X-Server verkleinert (XRender) und roh an die Seite gereicht. Unter Windows uebernimmt das lk/stream_win.py.

Ausserhalb von Meerkat (Karte in einem gewoehnlichen Browser) legt niemand das Fenster von Moonlight auf die Leinwand: es stuende vor der Karte.
Zeichnet die Seite das Bild schon selbst und bleibt das Fenster ein eigenes, holt `Vortritt` die Karte einmal nach vorn (nur KDE)."""
import ctypes as C
import ctypes.util
import os
import secrets
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time

from . import canvas, stream_win

TITLE_END = " - Moonlight"      # nur das Bildfenster von Moonlight, nie ein anderes
WIDTH = 768                     # Breite des gelieferten Bilds
_VIEWABLE = 2
XID = C.c_ulong


class _Attr(C.Structure):
    _fields_ = [("x", C.c_int), ("y", C.c_int), ("width", C.c_int), ("height", C.c_int), ("border_width", C.c_int), ("depth", C.c_int),
                ("visual", C.c_void_p), ("root", XID), ("cls", C.c_int), ("bit_gravity", C.c_int), ("win_gravity", C.c_int),
                ("backing_store", C.c_int), ("backing_planes", C.c_ulong), ("backing_pixel", C.c_ulong), ("save_under", C.c_int), ("colormap", XID),
                ("map_installed", C.c_int), ("map_state", C.c_int), ("all_event_masks", C.c_long), ("your_event_mask", C.c_long),
                ("do_not_propagate_mask", C.c_long), ("override_redirect", C.c_int), ("screen", C.c_void_p)]


class _Image(C.Structure):
    _fields_ = [("width", C.c_int), ("height", C.c_int), ("xoffset", C.c_int), ("format", C.c_int), ("data", C.c_void_p), ("byte_order", C.c_int),
                ("bitmap_unit", C.c_int), ("bitmap_bit_order", C.c_int), ("bitmap_pad", C.c_int), ("depth", C.c_int), ("bytes_per_line", C.c_int),
                ("bits_per_pixel", C.c_int)]


class _Transform(C.Structure):
    _fields_ = [("m", (C.c_int * 3) * 3)]


_ERROR_HANDLER = C.CFUNCTYPE(C.c_int, C.c_void_p, C.c_void_p)

# Nur wenn das Bildfenster von Moonlight gerade vorn ist und ein Browserfenster mit der Karte darunter verdeckt.
FRONT_JS = """(function () {
  const top = workspace.activeWindow;
  if (!top || !/moonlight/i.test(top.resourceClass) || !top.caption.endsWith(' - Moonlight')) return;
  const a = top.frameGeometry, list = workspace.stackingOrder;
  for (let i = list.length - 1; i >= 0; i--) {
    const w = list[i], b = w.frameGeometry;
    if (!w.normalWindow || w.minimized || !/firefox|chrom|edge|brave|vivaldi|opera|falkon|epiphany/i.test(w.resourceClass)) continue;
    if (!/^Laborkarte($|[^_A-Za-z0-9])/.test(w.caption)) continue;
    if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) { workspace.activeWindow = w; return; }
  }
})();
"""


def kwin_front(script=FRONT_JS, run=subprocess.run, pause=0.5):
    """Fuehrt das Skript einmal in KWin aus; auf anderen Desktops geschieht nichts."""
    tool = shutil.which("qdbus6") or shutil.which("qdbus")
    if not tool:
        return
    call, name, path = [tool, "org.kde.KWin", "/Scripting"], "laborkarte-front", None
    opts = {"stdin": subprocess.DEVNULL, "capture_output": True, "timeout": 5}
    try:
        with tempfile.NamedTemporaryFile("w", prefix="laborkarte-front-", suffix=".js", dir=os.environ.get("XDG_RUNTIME_DIR"), delete=False) as f:
            f.write(script)
            path = f.name
        run(call + ["org.kde.kwin.Scripting.unloadScript", name], **opts)
        run(call + ["org.kde.kwin.Scripting.loadScript", path, name], **opts)
        run(call + ["org.kde.kwin.Scripting.start"], **opts)
        time.sleep(pause)
        run(call + ["org.kde.kwin.Scripting.unloadScript", name], **opts)
    except (OSError, subprocess.SubprocessError):
        pass
    finally:
        if path:
            try:
                os.unlink(path)
            except OSError:
                pass


class Vortritt:
    """Entscheidet, wann die Karte vor das Fenster von Moonlight geholt wird: je Fenster einmal, und erst wenn die Seite dessen Bild seit
    AFTER_S zeichnet und es so lange ein eigenes Fenster geblieben ist (das Plugin haette es sonst laengst in die Karte gesetzt).
    Wer Moonlight danach selbst wieder nach vorn holt, um es zu bedienen, behaelt es dort."""
    AFTER_S, GAP_S = 3.0, 2.0

    def __init__(self, front=None, now=time.monotonic):
        self.front = front or (lambda: threading.Thread(target=kwin_front, daemon=True).start())
        self.now, self.done = now, set()
        self.window = self.since = self.last = None

    def note(self, window, toplevel):
        if not toplevel or window in self.done:
            self.window = None
            return
        t = self.now()
        if window != self.window or t - self.last > self.GAP_S:
            self.window, self.since = window, t
        self.last = t
        if t - self.since >= self.AFTER_S:
            self.done.add(window)
            self.front()


def session_env(run=subprocess.run):
    """Der Dienst startet beim Anmelden oft vor der grafischen Sitzung und kennt dann deren Bildschirm nicht: beim systemd des Benutzers
    nachfragen."""
    if os.environ.get("DISPLAY"):
        return
    try:
        out = run(["systemctl", "--user", "show-environment"], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return
    for line in out.splitlines():
        name, _, value = line.partition("=")
        if name in ("DISPLAY", "XAUTHORITY") and value:
            os.environ[name] = value


class Grabber:
    """Eine Verbindung zum X-Server; alle Aufrufe unter einer Sperre."""

    def __init__(self):
        self.lock = threading.Lock()
        self.dpy = None
        self.broken = False                     # die Bibliotheken fehlen: daran aendert sich nichts mehr
        self.retry_at = 0.0                     # kein Bildschirm: kann noch kommen
        self.failed = False
        self.vortritt = Vortritt()

    def _open(self):
        if self.dpy:
            return True
        if self.broken or time.monotonic() < self.retry_at:
            return False
        session_env()
        try:
            x = self.x = C.CDLL("libX11.so.6")
            comp = self.comp = C.CDLL("libXcomposite.so.1")
            r = self.r = C.CDLL("libXrender.so.1")
        except OSError:
            self.broken = True
            return False
        P = C.c_void_p

        def sig(lib, name, res, *args):
            f = getattr(lib, name)
            f.restype, f.argtypes = res, list(args)

        sig(x, "XOpenDisplay", P, C.c_char_p)
        sig(x, "XDefaultRootWindow", XID, P)
        sig(x, "XQueryTree", C.c_int, P, XID, C.POINTER(XID), C.POINTER(XID), C.POINTER(C.POINTER(XID)), C.POINTER(C.c_uint))
        sig(x, "XInternAtom", XID, P, C.c_char_p, C.c_int)
        sig(x, "XGetWindowProperty", C.c_int, P, XID, XID, C.c_long, C.c_long, C.c_int, XID, C.POINTER(XID), C.POINTER(C.c_int),
            C.POINTER(C.c_ulong), C.POINTER(C.c_ulong), C.POINTER(C.c_void_p))
        sig(x, "XGetWindowAttributes", C.c_int, P, XID, C.POINTER(_Attr))
        sig(x, "XCreatePixmap", XID, P, XID, C.c_uint, C.c_uint, C.c_uint)
        sig(x, "XFreePixmap", C.c_int, P, XID)
        sig(x, "XGetImage", C.POINTER(_Image), P, XID, C.c_int, C.c_int, C.c_uint, C.c_uint, C.c_ulong, C.c_int)
        sig(x, "XFree", C.c_int, P)
        sig(x, "XSync", C.c_int, P, C.c_int)
        sig(x, "XSetErrorHandler", P, _ERROR_HANDLER)
        sig(comp, "XCompositeRedirectWindow", None, P, XID, C.c_int)
        sig(comp, "XCompositeNameWindowPixmap", XID, P, XID)
        sig(r, "XRenderFindVisualFormat", P, P, P)
        sig(r, "XRenderFindStandardFormat", P, P, C.c_int)
        sig(r, "XRenderCreatePicture", XID, P, XID, P, C.c_ulong, P)
        sig(r, "XRenderFreePicture", None, P, XID)
        sig(r, "XRenderSetPictureTransform", None, P, XID, C.POINTER(_Transform))
        sig(r, "XRenderSetPictureFilter", None, P, XID, C.c_char_p, P, C.c_int)
        sig(r, "XRenderComposite", None, P, C.c_int, XID, XID, XID, C.c_int, C.c_int, C.c_int, C.c_int, C.c_int, C.c_int, C.c_uint, C.c_uint)
        self.dpy = x.XOpenDisplay(None)
        if not self.dpy:
            self.retry_at = time.monotonic() + 5
            return False

        def on_error(_d, _e):                   # ein Fenster kann jederzeit verschwinden: kein Grund, den Dienst zu beenden (Xlib taete das)
            self.failed = True
            return 0

        self._handler = _ERROR_HANDLER(on_error)
        x.XSetErrorHandler(self._handler)
        self.names = (x.XInternAtom(self.dpy, b"_NET_WM_NAME", 0), 39)          # 39 = WM_NAME
        self.client_list = x.XInternAtom(self.dpy, b"_NET_CLIENT_LIST", 0)
        self.redirected = set()
        return True

    def _name(self, w):
        """Titel eines Fensters. Nicht ueber XFetchName: das liest nur WM_NAME der alten Art, Moonlight (SDL) schreibt UTF-8."""
        for atom in self.names:
            kind, fmt, n, rest, p = XID(), C.c_int(), C.c_ulong(), C.c_ulong(), C.c_void_p()
            if self.x.XGetWindowProperty(self.dpy, w, atom, 0, 256, 0, 0, C.byref(kind), C.byref(fmt), C.byref(n), C.byref(rest), C.byref(p)) != 0 or not p:
                continue
            name = C.string_at(p, n.value).decode("utf-8", "replace") if fmt.value == 8 else ""
            self.x.XFree(p)
            if name:
                return name
        return ""

    def _toplevel(self, w):
        """Ob der Fenstermanager das Fenster als eigenes fuehrt; ein vom Plugin in die Karte gesetztes steht nicht in seiner Liste."""
        kind, fmt, n, rest, p = XID(), C.c_int(), C.c_ulong(), C.c_ulong(), C.c_void_p()
        root = self.x.XDefaultRootWindow(self.dpy)
        if self.x.XGetWindowProperty(self.dpy, root, self.client_list, 0, 4096, 0, 0, C.byref(kind), C.byref(fmt), C.byref(n), C.byref(rest),
                                     C.byref(p)) != 0 or not p:
            return False
        ids = C.cast(p, C.POINTER(C.c_ulong))                    # Format 32 liefert Xlib als long
        out = fmt.value == 32 and w in [ids[i] for i in range(n.value)]
        self.x.XFree(p)
        return out

    def _children(self, w):
        root, parent, kids, n = XID(), XID(), C.POINTER(XID)(), C.c_uint()
        if not self.x.XQueryTree(self.dpy, w, C.byref(root), C.byref(parent), C.byref(kids), C.byref(n)):
            return []
        out = [kids[i] for i in range(n.value)]
        if kids:
            self.x.XFree(kids)
        return out

    def find(self, end=TITLE_END):
        """Das groesste sichtbare Fenster mit diesem Titelende: (Fenster, Attribute) oder None."""
        best, todo = None, [(self.x.XDefaultRootWindow(self.dpy), 0)]
        while todo:
            w, depth = todo.pop()
            if depth and self._name(w).endswith(end):
                a = _Attr()
                if self.x.XGetWindowAttributes(self.dpy, w, C.byref(a)) and a.map_state == _VIEWABLE and a.width >= 64 and a.height >= 64:
                    if best is None or a.width * a.height > best[1].width * best[1].height:
                        best = (w, a)
            if depth < 6:
                todo.extend((k, depth + 1) for k in self._children(w))
        return best

    def grab(self, width=WIDTH, end=TITLE_END):
        """(Breite, Hoehe, RGBA-Bytes) oder None, wenn es kein Bildfenster gibt."""
        with self.lock:
            if not self._open():
                return None
            self.failed = False
            found = self.find(end)
            if not found:
                return None
            w, a = found
            x, r, d = self.x, self.r, self.dpy
            if w not in self.redirected:
                self.comp.XCompositeRedirectWindow(d, w, 0)          # 0 = der Server zeichnet weiter wie gewohnt und behaelt den Inhalt auch verdeckt
                self.redirected.add(w)
            width = min(width, a.width)
            height = max(1, round(width * a.height / a.width))
            root = x.XDefaultRootWindow(d)
            pix = self.comp.XCompositeNameWindowPixmap(d, w)
            small = x.XCreatePixmap(d, root, width, height, 24)
            src = r.XRenderCreatePicture(d, pix, r.XRenderFindVisualFormat(d, a.visual), 0, None)
            dst = r.XRenderCreatePicture(d, small, r.XRenderFindStandardFormat(d, 1), 0, None)       # 1 = RGB24
            t = _Transform()
            t.m[0][0] = t.m[1][1] = int(round(a.width / width * 65536))
            t.m[2][2] = 65536
            r.XRenderSetPictureTransform(d, src, C.byref(t))
            r.XRenderSetPictureFilter(d, src, b"bilinear", None, 0)
            r.XRenderComposite(d, 1, src, 0, dst, 0, 0, 0, 0, 0, 0, width, height)                     # 1 = PictOpSrc
            img = x.XGetImage(d, small, 0, 0, width, height, 0xFFFFFFFF, 2)                             # 2 = ZPixmap
            data = None
            if img and img.contents.bits_per_pixel == 32 and img.contents.bytes_per_line == width * 4:
                data = C.string_at(img.contents.data, width * height * 4)
            if img:
                x.XFree(img.contents.data)
                x.XFree(img)
            r.XRenderFreePicture(d, src)
            r.XRenderFreePicture(d, dst)
            x.XFreePixmap(d, small)
            x.XFreePixmap(d, pix)
            x.XSync(d, 0)
            if self.failed or data is None:
                self.redirected.discard(w)
                return None
            self.vortritt.note(w, self._toplevel(w))
            rgba = bytearray(data)                                   # BGRX -> RGBA
            rgba[0::4], rgba[2::4] = data[2::4], data[0::4]
            rgba[3::4] = b"\xff" * (width * height)
            return width, height, bytes(rgba)


class WindowsGrabber(stream_win.Grabber):
    def grab(self, width=WIDTH, end=TITLE_END):
        return super().grab(width, end)


GRABBER = WindowsGrabber() if sys.platform == "win32" else Grabber()


def _other_user(h):
    """Wie canvas.other_user, und unter Windows ueber die Verbindungstabelle: das Streambild bekommt kein anderer Benutzer des Rechners."""
    if sys.platform != "win32":
        return canvas.other_user(h)
    if not getattr(h, "own_stream_user", False):
        h.own_stream_user = GRABBER.same_user(h.client_address, h.connection.getsockname())
    return not h.own_stream_user


def handle(h, app, headers_out):
    """POST /api/canvas/stream: das aktuelle Streambild (8 Byte Breite/Hoehe, dann RGBA), 204 ohne Bild. Zugang wie bei den Leinwaenden."""
    def send(code, body=b"", ctype="application/octet-stream"):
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

    canvases = app.canvases
    if canvases is None or canvas.refuse_reason(h.client_address[0], h.headers, canvases.own_port) or _other_user(h):
        canvas.discard_body(h)
        return send(403)
    if not secrets.compare_digest((h.headers.get("X-LK-Canvas") or "").encode("latin-1", "replace"), canvases.token.encode()):
        canvas.discard_body(h)
        return send(401)
    n = h.headers.get("Content-Length") or "0"
    if not n.isdigit() or int(n) > 1024:
        h.close_connection = True
        return send(400)
    h.rfile.read(int(n))
    bridge = app.bridge
    if bridge is None or not bridge.alive() or bridge.screen.get("state") != "live":      # ohne laufenden Stream wird nichts gelesen
        return send(204)
    frame = GRABBER.grab()
    if frame is None:
        return send(204)
    width, height, rgba = frame
    return send(200, struct.pack(">II", width, height) + rgba)
