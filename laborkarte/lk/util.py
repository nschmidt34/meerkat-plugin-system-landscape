"""Kleine Helfer: Schwaerzen von Geheimnissen, Kuerzen, privates Laufzeitverzeichnis."""
import os
import re
import subprocess
import sys
import tempfile
import time

_MASK = "▮▮▮"
_VALUE = r"(\"[^\"\n]*\"|'[^'\n]*'|[^\s\"',;&]+)"          # ein Wert, mit oder ohne Anfuehrungszeichen
_NAMES = r"(?:token|secret|passw(?:or)?[dt]|kennwort|passwd|passphrase|api[_-]?key|access[_-]?key|access[_-]?code|credential)"

# (Muster, Ersatz). Reihenfolge wichtig: zuerst eindeutige Formate, dann Schluessel=Wert, zuletzt "alles sehr Lange".
_RULES = [(re.compile(p), r) for p, r in [
    (r"(?s)-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", _MASK),
    (r"(?i)\b(?:glpat|gldt|glrt|ghp|gho|ghs|ghu|ghr|github_pat|xox[abprs]|sk|pk|rk|hf|npm)[-_][A-Za-z0-9_\-]{10,}", _MASK),
    (r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b", _MASK),
    (r"\bAIza[0-9A-Za-z_\-]{30,}", _MASK),
    (r"\beyJ[A-Za-z0-9_\-]{5,}\.[A-Za-z0-9_\-]{5,}\.[A-Za-z0-9_\-]*", _MASK),               # JWT
    (r"\b\d{6,12}:[A-Za-z0-9_\-]{30,}", _MASK),                                              # Bot-Token
    (r"(?i)\bkey-[0-9a-f]{20,}\b", _MASK),
    # Kopfzeilen
    (r"(?i)\b((?:set-)?cookie[\"']?\s*:\s*[\"']?)[^\"'\n]+", r"\1" + _MASK),
    (r"(?i)\b((?:proxy-)?authorization|cf-access-client-(?:id|secret)|x-api-key|x-auth-token|private-token)"
     r"([\"']?\s*[:=]\s*[\"']?)(?:(?:bearer|basic|token)\s+)?[^\s\"']+", r"\1\2" + _MASK),
    (r"(?i)\b(bearer)\s+[A-Za-z0-9._~+/\-]{8,}=*", r"\1 " + _MASK),
    # Adressen mit Anmeldedaten und geheime Parameter
    (r"(?i)(?<![a-z0-9+.\-])([a-z][a-z0-9+.\-]*://[^/\s:@\"']*):[^\s/\"']+@", r"\1:" + _MASK + "@"),
    (r"(?i)(?<![a-z0-9+.\-])([a-z][a-z0-9+.\-]*://)[^/\s:@\"']{12,}@", r"\1" + _MASK + "@"),
    (r"(?i)([?&](?:key|sig|signature|auth|code|pass|pw)=)[^&\s\"'#]+", r"\1" + _MASK),
    # Befehle, die ein Passwort als Argument oder ueber die Standardeingabe bekommen
    (r"(\b(?:echo|printf)\b)[^\n|]*(?=\|[^\n;&]*(?:sudo\b[^\n|;&]*\s-[A-Za-z]*S\b|--pass(?:word|wd)-stdin))", r"\1 " + _MASK + " "),
    (r"((?:\bsudo\b[^\n]*\s-[A-Za-z]*S\b|--pass(?:word|wd)-stdin)[^\n]*<<<\s*)" + _VALUE, r"\1" + _MASK),
    (r"(\bsshpass\b[^\n|;&]*?\s-p)(\s*)" + _VALUE, r"\1\2" + _MASK),
    (r"(\b(?:mysql|mysqldump|mariadb)\b[^\n|;&]*?\s-p)(?=\S)" + _VALUE, r"\1" + _MASK),
    (r"(?<!\S)((?:-u|--user|--proxy-user)(?:\s+|=)?[\"']?[^\s\"':=\-][^\s\"':]*):[^\s\"']+", r"\1:" + _MASK),
    (r"(?i)(?<![\w\-])(--?(?:password|passwd|token|secret|passphrase|api-key|apikey|access-code|client-secret))(=|\s+)" + _VALUE,
     r"\1\2" + _MASK),
    # Schluessel=Wert bzw. "schluessel": "wert"
    (r"(?i)(?<![A-Za-z0-9_.\-])([A-Za-z0-9_.\-]{0,80}?" + _NAMES + r"[A-Za-z0-9_.\-]{0,80})([\"']?\s*[=:]\s*)" + _VALUE, r"\1\2" + _MASK),
    (r"(?i)(?<![A-Za-z0-9_])([A-Za-z0-9_]*_(?:pass|pwd|pw|key|auth))(\s*=\s*)" + _VALUE, r"\1\2" + _MASK),
    # alles, was wie ein langer Zufallswert aussieht
    (r"\b[A-Za-z0-9+/_\-]{40,}={0,2}(?![A-Za-z0-9+/_\-])", _MASK),
]]
_CAP = 20_000          # mehr wird nie angezeigt; haelt die Mustersuche auch bei riesigen Ausgaben schnell


def redact(text, limit=None):
    """Ersetzt erkennbare Zugangsdaten durch Platzhalter. Mustersuche, also keine Garantie.
    Immer ZUERST schwaerzen und dann kuerzen, sonst kann ein abgeschnittenes Geheimnis durchrutschen."""
    if not text:
        return ""
    s = str(text)[:_CAP]
    for rx, repl in _RULES:
        s = rx.sub(repl, s)
    if limit and len(s) > limit:
        s = s[: limit - 1] + "…"
    return s


def short(text, n=120):
    s = " ".join(str(text or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def clean(text, n=120):
    """Schwaerzen, dann auf eine Zeile mit hoechstens n Zeichen bringen."""
    return short(redact(text), n)


_runtime = None


def runtime_dir():
    """Nur fuer den eigenen Benutzer lesbares Verzeichnis fuer Zwischendateien und SSH-Steuersockets."""
    global _runtime
    if _runtime is None:
        _runtime = os.environ.get("XDG_RUNTIME_DIR")
        if not _runtime and sys.platform == "win32":
            # Der Temp-Ordner gehoert unter Windows dem Benutzer allein; ein fester Name haeuft bei jedem Start nichts an.
            _runtime = os.path.join(tempfile.gettempdir(), "laborkarte-run")
            os.makedirs(_runtime, exist_ok=True)
        _runtime = _runtime or tempfile.mkdtemp(prefix="laborkarte-")
    return _runtime


def no_window():
    """Zusatzangaben fuer subprocess: unter Windows ohne aufblitzendes Konsolenfenster (der Dienst laeuft ohne Konsole)."""
    return {"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}


def now():
    return time.time()


def clamp(v, lo, hi):
    return max(lo, min(hi, v))
