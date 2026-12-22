"""Terminal eines Programms unter Linux (PTY), fuer lk/shell.py. Gegenstueck: lk/tty_windows.py."""
import fcntl
import os
import select
import signal
import struct
import subprocess
import termios
import threading


class Terminal:
    def __init__(self, argv, cols, rows, env, cwd):
        master, slave = os.openpty()
        try:
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
            # setsid -c: eigene Sitzung, und das PTY wird ihr steuerndes Terminal
            self.proc = subprocess.Popen(["setsid", "-c", *argv], stdin=slave, stdout=slave, stderr=slave, env=env, cwd=cwd, close_fds=True)
        except Exception:
            os.close(master)
            raise
        finally:
            os.close(slave)
        os.set_blocking(master, False)
        self.fd = master
        self.io = threading.Lock()                  # schuetzt fd: nach dem Schliessen darf die Nummer niemand mehr benutzen
        self.ready = select.poll()
        self.ready.register(master, select.POLLIN)

    def read(self, timeout):
        """Bytes, None (noch nichts) oder b"" (zu Ende). Nur der Lese-Faden ruft das auf."""
        if not self.ready.poll(int(timeout * 1000)):
            return None
        try:
            return os.read(self.fd, 65536)
        except BlockingIOError:
            return None
        except OSError:
            return b""

    def write(self, data):
        """Wie viele Bytes angenommen wurden (0: gerade keine); OSError, wenn das Terminal zu ist."""
        with self.io:
            if self.fd < 0:
                raise OSError("zu")
            try:
                return os.write(self.fd, data)
            except BlockingIOError:
                return 0

    def end(self):
        """Das Programm samt seinen Kindern beenden."""
        for sig in (signal.SIGHUP, signal.SIGKILL):
            if self.proc.poll() is not None:
                break
            try:
                os.killpg(self.proc.pid, sig)
                self.proc.wait(2)
            except (OSError, subprocess.TimeoutExpired):
                pass

    def release(self):
        """Nur der Lese-Faden, als Letztes."""
        with self.io:
            os.close(self.fd)
            self.fd = -1
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            pass
