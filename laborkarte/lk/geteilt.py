"""Claude-Sitzungen, die ausserhalb der Karte in einem gemeinsamen Terminal laufen (screen "claude-...", etwa: screen -S claude-arbeit claude).
Gefunden werden sie ueber die Sitzungsdateien von Claude Code; gelesen wird nur, was demselben Benutzer gehoert. Nur Linux."""
import glob
import json
import os
import struct
import subprocess

PRAEFIX = "claude-"


def _groesse(pid):
    """(Spalten, Zeilen) des Terminals, in dem der Prozess laeuft, oder None."""
    import fcntl
    import termios
    try:
        fd = os.open(f"/proc/{pid}/fd/0", os.O_RDONLY | os.O_NOCTTY | os.O_NONBLOCK)
    except OSError:
        return None
    try:
        zeilen, spalten = struct.unpack("HHHH", fcntl.ioctl(fd, termios.TIOCGWINSZ, b"\0" * 8))[:2]
    except OSError:
        return None
    finally:
        os.close(fd)
    return (min(spalten, 400), min(zeilen, 150)) if spalten > 10 and zeilen > 3 else None


def _sty(pid):
    try:
        with open(f"/proc/{pid}/environ", "rb") as f:
            for eintrag in f.read(200_000).split(b"\0"):
                if eintrag.startswith(b"STY="):
                    return eintrag[4:].decode("ascii", "replace")
    except OSError:
        pass
    return ""


def _konsole(name):
    """Groesse des Konsolenfensters, aus dem die Sitzung gestartet wurde, solange es offen ist: die Anzeige ist der Elternprozess des screen-Dienstes."""
    try:
        with open(f"/proc/{int(name.partition('.')[0])}/stat", "rb") as f:
            eltern = int(f.read().rsplit(b")", 1)[1].split()[1])
        with open(f"/proc/{eltern}/comm", "rb") as f:
            if f.read().strip() != b"screen":
                return None
    except (OSError, ValueError, IndexError):
        return None
    return _groesse(eltern)


def _anpassen(name, spalten, zeilen):
    """screen zieht die Sitzung nicht selbst mit, solange eine zweite Anzeige haengt."""
    try:
        subprocess.run(["screen", "-S", name, "-X", "width", "-w", str(spalten), str(zeilen)], capture_output=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        pass


def sitzungen(ordner=None, sty=_sty, groesse=_groesse, konsole=_konsole, anpassen=_anpassen):
    """[{screen, claude_session, titel, cols, rows}], die aelteste zuerst."""
    ordner = ordner or os.path.expanduser("~/.claude/sessions")
    gefunden = []
    for datei in glob.glob(os.path.join(ordner, "*.json")):
        try:
            with open(datei, encoding="utf-8") as f:
                d = json.load(f)
            pid = int(d["pid"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
        name = sty(pid)
        nummer, punkt, rest = name.partition(".")
        if not (punkt and nummer.isdigit() and rest.startswith(PRAEFIX) and all(c.isalnum() or c in "-_" for c in rest)):
            continue
        mass, fenster = groesse(pid), konsole(name)
        if mass and fenster and fenster != mass:
            anpassen(name, *fenster)
            mass = fenster
        if mass:
            gefunden.append((d.get("startedAt") or 0, {"screen": name, "claude_session": str(d.get("sessionId") or ""),
                                                        "titel": " ".join(str(d.get("name") or "Claude").split())[:60], "cols": mass[0], "rows": mass[1]}))
    return [g for _, g in sorted(gefunden, key=lambda x: x[0])]
