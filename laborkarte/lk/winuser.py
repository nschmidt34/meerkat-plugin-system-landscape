"""Wem gehoert die Gegenstelle einer Verbindung? Unter Windows: aus der TCP-Tabelle die Prozessnummer, von dessen Token der Benutzer.
Alles, was sich nicht feststellen laesst, gilt als fremd."""
import ctypes
import os
import socket
import struct
from ctypes import wintypes as w

K = ctypes.WinDLL("kernel32", use_last_error=True)
A = ctypes.WinDLL("advapi32", use_last_error=True)
I = ctypes.WinDLL("iphlpapi")
P = ctypes.POINTER
TABLE_OWNER_PID_CONNECTIONS, QUERY_LIMITED, TOKEN_QUERY = 4, 0x1000, 0x0008
TOKEN_USER, TOKEN_ELEVATION = 1, 20

K.OpenProcess.restype, K.OpenProcess.argtypes = w.HANDLE, (w.DWORD, w.BOOL, w.DWORD)
K.CloseHandle.restype, K.CloseHandle.argtypes = w.BOOL, (w.HANDLE,)
A.OpenProcessToken.restype, A.OpenProcessToken.argtypes = w.BOOL, (w.HANDLE, w.DWORD, P(w.HANDLE))
A.GetTokenInformation.restype, A.GetTokenInformation.argtypes = w.BOOL, (w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, P(w.DWORD))
A.GetLengthSid.restype, A.GetLengthSid.argtypes = w.DWORD, (ctypes.c_void_p,)
I.GetExtendedTcpTable.restype, I.GetExtendedTcpTable.argtypes = w.DWORD, (ctypes.c_void_p, P(w.DWORD), w.BOOL, w.ULONG, ctypes.c_int, w.ULONG)


def _table(family):
    size = w.DWORD(0)
    I.GetExtendedTcpTable(None, ctypes.byref(size), False, family, TABLE_OWNER_PID_CONNECTIONS, 0)
    for _ in range(4):                                   # die Tabelle kann zwischen beiden Aufrufen wachsen
        buf = ctypes.create_string_buffer(size.value + 4096)
        size = w.DWORD(len(buf))
        code = I.GetExtendedTcpTable(buf, ctypes.byref(size), False, family, TABLE_OWNER_PID_CONNECTIONS, 0)
        if code == 0:
            return buf.raw
        if code != 122:                                  # ERROR_INSUFFICIENT_BUFFER
            break
    return b""


def _port(raw):
    return struct.unpack(">H", raw[:2])[0]


def rows_v4(data):
    """(lokal, fern, Prozessnummer) je Zeile von MIB_TCPTABLE_OWNER_PID."""
    n = struct.unpack_from("<I", data)[0] if len(data) >= 4 else 0
    for off in range(4, 4 + n * 24, 24):
        if off + 24 > len(data):
            break
        _, local, lport, remote, rport, pid = struct.unpack_from("<I4s4s4s4sI", data, off)
        yield (socket.inet_ntoa(local), _port(lport)), (socket.inet_ntoa(remote), _port(rport)), pid


def rows_v6(data):
    """Wie rows_v4 aus MIB_TCP6TABLE_OWNER_PID, nur die IPv4-Adressen (::ffff:a.b.c.d) darin."""
    n = struct.unpack_from("<I", data)[0] if len(data) >= 4 else 0
    mapped = bytes(10) + b"\xff\xff"
    for off in range(4, 4 + n * 56, 56):
        if off + 56 > len(data):
            break
        local, _, lport, remote, _, rport, _, pid = struct.unpack_from("<16sI4s16sI4sII", data, off)
        if local[:12] == mapped and remote[:12] == mapped:
            yield (socket.inet_ntoa(local[12:]), _port(lport)), (socket.inet_ntoa(remote[12:]), _port(rport)), pid


def owner(client, server):
    """Prozessnummer, der das Ende `client` der Verbindung zu `server` gehoert, oder None."""
    for family, rows in ((socket.AF_INET, rows_v4), (socket.AF_INET6, rows_v6)):
        for local, remote, pid in rows(_table(family)):
            if local == tuple(client[:2]) and remote == tuple(server[:2]) and pid:
                return pid
    return None


def _token_info(pid, what, length=512):
    process = K.OpenProcess(QUERY_LIMITED, False, pid)
    if not process:
        return None
    token = w.HANDLE()
    try:
        if not A.OpenProcessToken(process, TOKEN_QUERY, ctypes.byref(token)):
            return None
        buf, size = ctypes.create_string_buffer(length), w.DWORD()
        if not A.GetTokenInformation(token, what, buf, len(buf), ctypes.byref(size)):
            return None
        return buf
    finally:
        if token:
            K.CloseHandle(token)
        K.CloseHandle(process)


def user_sid(pid):
    """Der Benutzer eines Prozesses als SID (bytes), oder None."""
    buf = _token_info(pid, TOKEN_USER)
    if buf is None:
        return None
    sid = ctypes.c_void_p.from_buffer(buf).value        # TOKEN_USER beginnt mit dem Zeiger auf die SID
    return ctypes.string_at(sid, A.GetLengthSid(sid)) if sid else None


def same_user(client, server):
    try:
        pid = owner(client, server)
        mine = user_sid(os.getpid())
        return bool(pid and mine) and user_sid(pid) == mine
    except (OSError, ValueError, struct.error):
        return False


SYSTEM_SID = bytes((1, 1, 0, 0, 0, 0, 0, 5, 18, 0, 0, 0))


def privileged():
    """True fuer SYSTEM und fuer jedes Token mit Administratorrechten, auch ueber SSH oder bei abgeschalteter Benutzerkontensteuerung
    (und wenn es sich nicht feststellen laesst)."""
    sid = user_sid(os.getpid())
    elevated = _token_info(os.getpid(), TOKEN_ELEVATION, 4)      # feste Groesse: ein groesserer Puffer wird abgelehnt
    return sid is None or elevated is None or sid == SYSTEM_SID or ctypes.c_uint32.from_buffer(elevated).value != 0
