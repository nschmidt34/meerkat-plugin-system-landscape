r"""Orte der Einrichtung je Betriebssystem. Eine Codebasis: nur diese Datei kennt die Unterschiede der Ordner.

  Linux    Einrichtung ~/.config/laborkarte · Programm ~/.local/opt/laborkarte
  Windows  Einrichtung %APPDATA%\laborkarte · Programm %LOCALAPPDATA%\laborkarte

Die Funktionen nehmen System, Umgebung und Heimordner als Angabe, damit sich beide Fassungen auf jedem System pruefen lassen."""
import ntpath
import os
import posixpath
import sys

NAME = "laborkarte"


def is_windows(platform=None):
    return (platform or sys.platform) == "win32"


def _parts(platform, environ, home):
    env = os.environ if environ is None else environ
    return (ntpath if is_windows(platform) else posixpath), env, home or os.path.expanduser("~")


def config_dir(platform=None, environ=None, home=None):
    """Eigene Dateien des Benutzers: config.json, topology.json, key."""
    p, env, home = _parts(platform, environ, home)
    if is_windows(platform):
        return p.join(env.get("APPDATA") or p.join(home, "AppData", "Roaming"), NAME)
    return p.join(home, ".config", NAME)


def install_dir(platform=None, environ=None, home=None):
    """Wohin deploy/install.sh bzw. install.ps1 das Programm legt."""
    p, env, home = _parts(platform, environ, home)
    if is_windows(platform):
        return p.join(env.get("LOCALAPPDATA") or p.join(home, "AppData", "Local"), NAME)
    return p.join(home, ".local", "opt", NAME)


def log_file(platform=None, environ=None, home=None):
    """Meldungen des Dienstes, wo es keine Konsole gibt (Windows: pythonw). Unter Linux sammelt systemd sie: None."""
    if not is_windows(platform):
        return None
    p, env, home = _parts(platform, environ, home)
    return p.join(env.get("LOCALAPPDATA") or p.join(home, "AppData", "Local"), NAME + "-log", NAME + ".log")


def default_config(**kw):
    return (ntpath if is_windows(kw.get("platform")) else posixpath).join(config_dir(**kw), "config.json")


def user_topology(**kw):
    return (ntpath if is_windows(kw.get("platform")) else posixpath).join(config_dir(**kw), "topology.json")


def default_key(**kw):
    return (ntpath if is_windows(kw.get("platform")) else posixpath).join(config_dir(**kw), "key")


def bridge_key(platform=None, environ=None, home=None):
    """Schluessel der Bruecke zu Meerkat. Das Plugin sucht ihn auf jedem System im Heimordner unter .config, auch unter Windows."""
    p, env, home = _parts(platform, environ, home)
    return p.join(home, ".config", NAME, "bridge.key")


def expand(path, platform=None):
    """~ und (unter Windows auch) %VAR% in einer Pfadangabe der Konfiguration aufloesen."""
    p = os.path.expanduser(str(path))
    if p and is_windows(platform):
        p = os.path.normpath(os.path.expandvars(p))
    return p
