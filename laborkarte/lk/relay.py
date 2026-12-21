"""Weiterleitung zu einem eigenen Server mit TLS: solange eine Sitzung laeuft, haelt der Dienst ein "ssh -N -R" offen.

Konfiguration "conference": {"relay": {"ssh": "<Name aus ~/.ssh/config>", "remote": "<Adresse>:<Port>"}}. Weitergeleitet wird nur der Gast-Port.
ssh laeuft unter einem kleinen Waechter: endet der Dienst, auch hart abgeschossen, schliesst sich dessen Eingabe, und er beendet ssh."""
import ipaddress
import os
import re
import shutil
import subprocess
import sys
import threading
import time

from .util import no_window, redact

_ALIAS = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.@\-]{0,100}\Z")
_REMOTE = re.compile(r"(?:(?:\[[0-9A-Fa-f:]{2,45}\]|[A-Za-z0-9_.\-]{1,100}|\*):)?[0-9]{1,5}\Z")

# Eingabe zu (oder Dienst weg) = ssh beenden. Sein Ende und seine Meldungen gehen durch.
WATCHDOG = """import os, subprocess, sys, threading
p = subprocess.Popen(sys.argv[1:], stdin=subprocess.DEVNULL)
def gone():
    try:
        sys.stdin.buffer.read()
    finally:
        p.kill()
threading.Thread(target=gone, daemon=True).start()
code = p.wait()
os._exit(code if 0 <= code < 256 else 1)
"""



def valid(settings):
    return (isinstance(settings, dict) and isinstance(settings.get("ssh"), str) and bool(_ALIAS.match(settings["ssh"]))
            and isinstance(settings.get("remote"), str) and bool(_REMOTE.match(settings["remote"])))


def command(settings, port, identity_agent=None, ssh="ssh"):
    argv = [ssh, "-N", "-T", "-v", "-a", "-x", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30",
            "-o", "ServerAliveCountMax=3", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ControlMaster=no", "-o", "ControlPath=none"]
    if identity_agent:
        argv += ["-o", f"IdentityAgent={identity_agent}"]
    return argv + ["-R", f"{settings['remote']}:127.0.0.1:{port}", "--", settings["ssh"]]


def client_address(settings, identity_agent=None, argv=None, timeout=20):
    """Unter welcher oeffentlichen IPv4-Adresse dieser Rechner beim Server ankommt (dessen $SSH_CLIENT), oder None."""
    if argv is None:
        argv = [shutil.which("ssh") or "ssh", "-4", "-T", "-a", "-x", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ControlMaster=no",
                "-o", "ControlPath=none", "-o", "ClearAllForwardings=yes"]
        if identity_agent:
            argv += ["-o", f"IdentityAgent={identity_agent}"]
        argv += ["--", settings["ssh"], "echo $SSH_CLIENT"]
    try:
        out = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout, **no_window()).stdout
        address = ipaddress.ip_address(out.decode("ascii", "replace").split()[0])
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        return None
    return str(address) if address.is_global else None


class Relay:
    def __init__(self, settings, port, identity_agent=None, argv=None):
        self.argv = argv or command(settings, port, identity_agent, shutil.which("ssh") or "ssh")
        self.state, self.error = "connecting", ""
        self.proc = None
        self.stopped = threading.Event()
        self.lock = threading.Lock()
        self.thread = threading.Thread(target=self._run, name="konferenz-relay", daemon=True)
        self.thread.start()

    def status(self):
        return {"state": self.state, "error": self.error}

    def _run(self):
        wait = 2
        while not self.stopped.is_set():
            start = time.monotonic()
            try:
                with self.lock:
                    if self.stopped.is_set():
                        return
                    self.proc = subprocess.Popen([sys.executable, "-I", "-c", WATCHDOG, *self.argv], stdin=subprocess.PIPE,
                                                 stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=dict(os.environ), **no_window())
                self.state = "connecting"
                last = ""
                for raw in self.proc.stderr:
                    line = raw.decode("utf-8", "replace").strip()
                    if "remote forward success" in line or "All remote forwarding requests processed" in line:
                        self.state, self.error = "up", ""
                    elif line and not line.startswith(("debug", "OpenSSH_", "Authenticated to", "Transferred:", "Bytes per second")):
                        last = redact(line, 200)
                code = self.proc.wait()
                self.proc.stderr.close()
                self.error = last or f"ssh endete mit {code}"
            except OSError as e:
                self.error = f"ssh ließ sich nicht starten ({e.strerror or e})"
            if self.stopped.is_set():
                break
            self.state = "error"
            wait = 2 if time.monotonic() - start > 60 else min(60, wait * 2)
            self.stopped.wait(wait)
        self.state = "off"

    def stop(self):
        with self.lock:
            self.stopped.set()
            p = self.proc
        if p:
            try:
                p.stdin.close()                 # der Waechter beendet ssh
                p.wait(3)
            except OSError:
                pass
            except subprocess.TimeoutExpired:
                p.kill()
        self.thread.join(3)
        self.state = "off"
