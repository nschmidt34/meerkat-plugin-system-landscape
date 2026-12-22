"""Das Streambild unter Windows: das Fenster von Moonlight mit PrintWindow lesen (auch verdeckt oder als Kindfenster neben der Seite) und
verkleinert liefern. Gelesen wird nur ein Fenster von moonlight.exe desselben Benutzers; laesst sich das nicht feststellen, nichts."""
import ctypes as C
import socket
import struct
import threading

PROGRAM = "moonlight.exe"


def pick(found, end):
    """found: (Fenster, Titel, Programmpfad, eigener Benutzer, Breite, Hoehe). Das groesste Bildfenster von Moonlight oder None."""
    ok = [f for f in found
          if f[1].endswith(end) and f[2].replace("/", "\\").rsplit("\\", 1)[-1].lower() == PROGRAM and f[3] is True and f[4] >= 64 and f[5] >= 64]
    return max(ok, key=lambda f: f[4] * f[5])[0] if ok else None


def peer_pid(rows, client, server):
    """rows: (lokal, fern, pid) mit Adressen als (IPv4, Port). Der Prozess am anderen Ende der Verbindung oder None."""
    for local, remote, pid in rows:
        if local == client and remote == server:
            return pid
    return None


def parse_tcp4(raw):
    """MIB_TCPTABLE_OWNER_PID."""
    n = struct.unpack_from("<I", raw)[0]
    out = []
    for i in range(min(n, (len(raw) - 4) // 24)):
        _state, la, lp, ra, rp, pid = struct.unpack_from("<I4s4s4s4sI", raw, 4 + 24 * i)
        out.append(((socket.inet_ntoa(la), struct.unpack(">H", lp[:2])[0]), (socket.inet_ntoa(ra), struct.unpack(">H", rp[:2])[0]), pid))
    return out


def parse_tcp6(raw):
    """MIB_TCP6TABLE_OWNER_PID, nur die IPv4-Verbindungen darin (::ffff:a.b.c.d)."""
    n = struct.unpack_from("<I", raw)[0]
    out = []
    mapped = b"\0" * 10 + b"\xff\xff"
    for i in range(min(n, (len(raw) - 4) // 56)):
        la, _ls, lp, ra, _rs, rp, _state, pid = struct.unpack_from("<16sI4s16sI4sII", raw, 4 + 56 * i)
        if la[:12] == mapped and ra[:12] == mapped:
            out.append(((socket.inet_ntoa(la[12:]), struct.unpack(">H", lp[:2])[0]), (socket.inet_ntoa(ra[12:]), struct.unpack(">H", rp[:2])[0]), pid))
    return out


def rgba(bgrx, width, height):
    out = bytearray(bgrx)
    out[0::4], out[2::4] = bgrx[2::4], bgrx[0::4]
    out[3::4] = b"\xff" * (width * height)
    return bytes(out)


class _BitmapInfo(C.Structure):
    _fields_ = [("size", C.c_uint32), ("width", C.c_int32), ("height", C.c_int32), ("planes", C.c_uint16), ("bits", C.c_uint16),
                ("compression", C.c_uint32), ("image", C.c_uint32), ("xppm", C.c_int32), ("yppm", C.c_int32), ("used", C.c_uint32),
                ("important", C.c_uint32)]


class Grabber:
    """Dieselbe Schnittstelle wie lk.stream.Grabber; alle Aufrufe unter einer Sperre."""

    def __init__(self):
        self.lock = threading.Lock()
        self.ready = False
        self.broken = False

    def _open(self):
        if self.ready or self.broken:
            return self.ready
        try:
            from ctypes import wintypes as W
            self.W = W
            u = self.u = C.WinDLL("user32", use_last_error=True)
            g = self.g = C.WinDLL("gdi32")
            k = self.k = C.WinDLL("kernel32", use_last_error=True)
            a = self.a = C.WinDLL("advapi32")
            self.ip = C.WinDLL("iphlpapi")
            self.EnumProc = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)

            def sig(lib, name, res, *args):
                f = getattr(lib, name)
                f.restype, f.argtypes = res, list(args)

            sig(u, "SetThreadDpiAwarenessContext", C.c_void_p, C.c_void_p)
            sig(u, "EnumWindows", W.BOOL, self.EnumProc, W.LPARAM)
            sig(u, "EnumChildWindows", W.BOOL, W.HWND, self.EnumProc, W.LPARAM)
            sig(u, "GetWindowTextW", C.c_int, W.HWND, W.LPWSTR, C.c_int)
            sig(u, "IsWindowVisible", W.BOOL, W.HWND)
            sig(u, "IsIconic", W.BOOL, W.HWND)
            sig(u, "IsHungAppWindow", W.BOOL, W.HWND)
            sig(u, "GetClientRect", W.BOOL, W.HWND, C.POINTER(W.RECT))
            sig(u, "GetWindowThreadProcessId", W.DWORD, W.HWND, C.POINTER(W.DWORD))
            sig(u, "PrintWindow", W.BOOL, W.HWND, W.HDC, W.UINT)
            sig(u, "GetDC", W.HDC, W.HWND)
            sig(u, "ReleaseDC", C.c_int, W.HWND, W.HDC)
            sig(g, "CreateCompatibleDC", W.HDC, W.HDC)
            sig(g, "CreateDIBSection", W.HANDLE, W.HDC, C.POINTER(_BitmapInfo), W.UINT, C.POINTER(C.c_void_p), W.HANDLE, W.DWORD)
            sig(g, "SelectObject", W.HANDLE, W.HDC, W.HANDLE)
            sig(g, "DeleteObject", W.BOOL, W.HANDLE)
            sig(g, "DeleteDC", W.BOOL, W.HDC)
            sig(g, "SetStretchBltMode", C.c_int, W.HDC, C.c_int)
            sig(g, "SetBrushOrgEx", W.BOOL, W.HDC, C.c_int, C.c_int, C.c_void_p)
            sig(g, "StretchBlt", W.BOOL, W.HDC, C.c_int, C.c_int, C.c_int, C.c_int, W.HDC, C.c_int, C.c_int, C.c_int, C.c_int, W.DWORD)
            sig(g, "GdiFlush", W.BOOL)
            sig(k, "OpenProcess", W.HANDLE, W.DWORD, W.BOOL, W.DWORD)
            sig(k, "GetCurrentProcess", W.HANDLE)
            sig(k, "CloseHandle", W.BOOL, W.HANDLE)
            sig(k, "QueryFullProcessImageNameW", W.BOOL, W.HANDLE, W.DWORD, W.LPWSTR, C.POINTER(W.DWORD))
            sig(a, "OpenProcessToken", W.BOOL, W.HANDLE, W.DWORD, C.POINTER(W.HANDLE))
            sig(a, "GetTokenInformation", W.BOOL, W.HANDLE, C.c_int, C.c_void_p, W.DWORD, C.POINTER(W.DWORD))
            sig(a, "EqualSid", W.BOOL, C.c_void_p, C.c_void_p)
            sig(self.ip, "GetExtendedTcpTable", W.DWORD, C.c_void_p, C.POINTER(W.DWORD), W.BOOL, W.ULONG, C.c_int, W.ULONG)
            self.own = self._user(k.GetCurrentProcess())
            self.ready = self.own is not None
        except (OSError, AttributeError):
            pass
        self.broken = not self.ready
        return self.ready

    def _user(self, process):
        """TOKEN_USER eines Prozesses (Puffer, am Anfang der Zeiger auf die SID) oder None."""
        token = self.W.HANDLE()
        if not self.a.OpenProcessToken(process, 0x0008, C.byref(token)):
            return None
        buf, got = C.create_string_buffer(256), self.W.DWORD()
        ok = self.a.GetTokenInformation(token, 1, buf, len(buf), C.byref(got))
        self.k.CloseHandle(token)
        return buf if ok else None

    def _process(self, pid):
        """(Programmpfad, gehoert dem eigenen Benutzer) eines Prozesses; ('', False), wenn er sich nicht oeffnen laesst."""
        h = self.k.OpenProcess(0x1000, False, pid)          # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return "", False
        try:
            path, n = C.create_unicode_buffer(1024), self.W.DWORD(1024)
            if not self.k.QueryFullProcessImageNameW(h, 0, path, C.byref(n)):
                return "", False
            user = self._user(h)
            sid = lambda b: C.c_void_p.from_buffer(b)
            return path.value, bool(user is not None and self.a.EqualSid(sid(user), sid(self.own)))
        finally:
            self.k.CloseHandle(h)

    def same_user(self, client, server):
        """Gehoert die Gegenstelle dieser Verbindung dem Benutzer des Dienstes? Unbekannt heisst nein."""
        with self.lock:
            if not self._open():
                return False
            for family, parse in ((2, parse_tcp4), (23, parse_tcp6)):
                size = self.W.DWORD(0)
                self.ip.GetExtendedTcpTable(None, C.byref(size), False, family, 5, 0)          # 5 = TCP_TABLE_OWNER_PID_ALL
                buf = C.create_string_buffer(size.value + 8192)
                size = self.W.DWORD(len(buf))
                if self.ip.GetExtendedTcpTable(buf, C.byref(size), False, family, 5, 0) != 0:
                    continue
                pid = peer_pid(parse(buf.raw), (client[0], client[1]), (server[0], server[1]))
                if pid:
                    return self._process(pid)[1]
            return False

    def _find(self, end):
        found = []

        def look(hwnd, _):
            title = C.create_unicode_buffer(512)
            self.u.GetWindowTextW(hwnd, title, 512)
            if title.value.endswith(end) and self.u.IsWindowVisible(hwnd) and not self.u.IsIconic(hwnd):
                pid, rect = self.W.DWORD(), self.W.RECT()
                self.u.GetWindowThreadProcessId(hwnd, C.byref(pid))
                if self.u.GetClientRect(hwnd, C.byref(rect)):
                    found.append((hwnd, title.value, *self._process(pid.value), rect.right, rect.bottom))
            return True

        def top(hwnd, _):                                   # auf der Leinwand ist das Fenster ein Kind im Fenster von Meerkat
            look(hwnd, 0)
            self.u.EnumChildWindows(hwnd, inner, 0)
            return True

        inner = self.EnumProc(look)
        self.u.EnumWindows(self.EnumProc(top), 0)
        hwnd = pick(found, end)
        return next((f for f in found if f[0] == hwnd), None) if hwnd else None

    def _dib(self, screen, width, height):
        dc, bits = self.g.CreateCompatibleDC(screen), C.c_void_p()
        info = _BitmapInfo(C.sizeof(_BitmapInfo), width, -height, 1, 32)
        bmp = self.g.CreateDIBSection(dc, C.byref(info), 0, C.byref(bits), None, 0)
        old = self.g.SelectObject(dc, bmp) if bmp else None
        return dc, bmp, old, bits

    def _drop(self, dib):
        dc, bmp, old, _ = dib
        if bmp:
            self.g.SelectObject(dc, old)
            self.g.DeleteObject(bmp)
        self.g.DeleteDC(dc)

    def grab(self, width, end):
        """(Breite, Hoehe, RGBA-Bytes) oder None, wenn es kein Bildfenster gibt."""
        with self.lock:
            if not self._open():
                return None
            before = self.u.SetThreadDpiAwarenessContext(C.c_void_p(-4))        # echte Bildpunkte, nur fuer diesen Faden
            try:
                found = self._find(end)
                if not found or self.u.IsHungAppWindow(found[0]):              # PrintWindow wartet auf das Programm
                    return None
                hwnd, w, h = found[0], min(found[4], 8192), min(found[5], 8192)
                width = min(width, w)
                height = max(1, round(width * h / w))
                screen = self.u.GetDC(None)
                full, small = self._dib(screen, w, h), self._dib(screen, width, height)
                try:
                    if not full[1] or not small[1] or not self.u.PrintWindow(hwnd, full[0], 3):  # nur Inhalt, auch was die GPU zeichnet
                        return None
                    self.g.SetStretchBltMode(small[0], 4)                       # HALFTONE
                    self.g.SetBrushOrgEx(small[0], 0, 0, None)
                    if not self.g.StretchBlt(small[0], 0, 0, width, height, full[0], 0, 0, w, h, 0x00CC0020):
                        return None
                    self.g.GdiFlush()
                    return width, height, rgba(C.string_at(small[3], width * height * 4), width, height)
                finally:
                    self._drop(full)
                    self._drop(small)
                    self.u.ReleaseDC(None, screen)
            finally:
                if before:
                    self.u.SetThreadDpiAwarenessContext(before)
