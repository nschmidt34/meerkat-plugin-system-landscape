"""Hilfe fuer install.sh.
  portcheck.py PORT PID          0 = Port frei oder nur von PID belegt, 1 = ein anderes Programm lauscht dort
  portcheck.py --wait PORT BIND  0 = die Karte antwortet (wartet bis zu 15 s), 1 = keine Antwort
"""
import os
import sys
import time
from http.client import HTTPConnection


def listeners(port, tables=("/proc/net/tcp", "/proc/net/tcp6")):
    """Kennungen (inodes) aller Sockets, die auf diesem Port lauschen."""
    found = set()
    for table in tables:
        try:
            with open(table) as f:
                rows = f.read().splitlines()[1:]
        except OSError:
            continue
        for row in rows:
            p = row.split()
            if len(p) > 9 and p[3] == "0A" and int(p[1].rsplit(":", 1)[1], 16) == port:
                found.add(p[9])
    return found


def sockets_of(pid):
    out = set()
    try:
        for fd in os.listdir(f"/proc/{pid}/fd"):
            try:
                target = os.readlink(f"/proc/{pid}/fd/{fd}")
            except OSError:
                continue
            if target.startswith("socket:["):
                out.add(target[8:-1])
    except OSError:
        pass
    return out


def answers(port, bind, seconds=15.0):
    host = "127.0.0.1" if bind in ("0.0.0.0", "localhost", "") else bind
    end = time.time() + seconds
    while time.time() < end:
        try:
            c = HTTPConnection(host, port, timeout=3)
            c.request("GET", "/healthz")
            server = c.getresponse().getheader("Server", "")
            c.close()
            if server.startswith("laborkarte/"):
                return True
        except OSError:
            pass
        time.sleep(0.5)
    return False


def main(argv):
    if argv[0] == "--wait":
        return 0 if answers(int(argv[1]), argv[2]) else 1
    used = listeners(int(argv[0]))
    pid = int(argv[1])
    return 1 if used and (pid <= 0 or used - sockets_of(pid)) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
