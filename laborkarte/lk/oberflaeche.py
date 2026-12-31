"""Einstellungen der Oberflaeche beim Dienst sichern, in <Einrichtung>/oberflaeche.json (web/speicher.js).

Der Browser merkt sie sich sonst nur fuer sich: das Vollbildfenster hat ein eigenes Profil, und geleerte Zwischenspeicher nehmen sie mit.
Nur benannte Schluessel (nichts Geheimes, keine Anmeldungen), nur die Karte selbst im Browser desselben Benutzers."""
import json
import os
import threading

from .bridge import page_refusal
from .canvas import discard_body, other_user
from .paths import config_dir

SCHLUESSEL = ("lk.3d", "lk.view", "lk.mode", "lk.fenster", "lk.konf.side", "lk.konf.forall", "lk.ws.track",
              "lk.open", "lk.pos")
VORSILBE = ("lk.pad.",)                       # Belegung des Gamepads
MAX_WERT = 20000
MAX_DATEI = 100000
PROXY_KOEPFE = ("Forwarded", "X-Forwarded-For", "X-Real-IP", "Cf-Connecting-Ip")
_lock = threading.Lock()


def nur_hier(h):
    """True nur fuer die Seite auf diesem Rechner: Loopback, Host 127.0.0.1/localhost, kein Proxy davor, derselbe Benutzer.
    Der LAN-Schluessel und "allowed_hosts" gelten hier nicht."""
    hosts = h.headers.get_all("Host") or []
    host = hosts[0].strip().lower().rsplit(":", 1)[0] if len(hosts) == 1 else ""
    if not h.client_address[0].startswith("127.") or host not in ("127.0.0.1", "localhost"):
        return False
    if any(h.headers.get(k) is not None for k in PROXY_KOEPFE):
        return False
    if h.headers.get("X-LK-Page") != "1" or h.headers.get("Sec-Fetch-Site") not in (None, "same-origin"):
        return False
    return not other_user(h)


def datei():
    return os.path.join(config_dir(), "oberflaeche.json")


def erlaubt(k):
    return isinstance(k, str) and len(k) <= 40 and (k in SCHLUESSEL or k.startswith(VORSILBE))


def lesen(pfad):
    try:
        with open(pfad, encoding="utf-8") as f:
            d = json.loads(f.read(MAX_DATEI + 1))
        return {k: v for k, v in d.items() if erlaubt(k) and isinstance(v, str) and len(v) <= MAX_WERT}
    except (OSError, ValueError, AttributeError, RecursionError):
        return {}


def schreiben(pfad, neu):
    """neu: {Schluessel: Text oder None (vergessen)}; alles andere bleibt. Unbekanntes wird still ausgelassen."""
    with _lock:
        d = lesen(pfad)
        for k, v in neu.items():
            if not erlaubt(k):
                continue
            if v is None:
                d.pop(k, None)
            elif isinstance(v, str) and len(v) <= MAX_WERT:
                d[k] = v
        text = json.dumps(d, ensure_ascii=False, indent=1)
        if len(text) > MAX_DATEI:
            return False
        os.makedirs(os.path.dirname(pfad), mode=0o700, exist_ok=True)
        tmp = pfad + ".neu"
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, pfad)
        return True


def handle(h, own_port, headers_out, pfad=None):
    """GET /api/ui liefert die Werte, POST /api/ui {"werte": {...}} merkt sie."""
    def send(code, body):
        data = json.dumps(body, ensure_ascii=False).encode()
        h.send_response(code)
        for k, v in {"Content-Type": "application/json; charset=utf-8", "Content-Length": str(len(data)), "Cache-Control": "no-store", **headers_out}.items():
            h.send_header(k, v)
        if h.close_connection:
            h.send_header("Connection", "close")
        h.end_headers()
        h.wfile.write(data)

    # Lesen: der Browser schickt bei GET keinen Origin mit, dort gilt die Pruefung der uebrigen Lese-Routen
    if not (nur_hier(h) if h.command == "GET" else page_refusal(h.client_address, h.connection.getsockname(), h.headers, own_port) is None):
        discard_body(h)
        return send(403, {"error": "nur von der Karte auf diesem Rechner"})
    pfad = pfad or datei()
    if h.command == "GET":
        return send(200, {"werte": lesen(pfad)})
    try:
        n = int(h.headers.get("Content-Length") or 0)
        if not 0 < n <= MAX_DATEI:
            raise ValueError
        werte = json.loads(h.rfile.read(n))["werte"]
        if not isinstance(werte, dict):
            raise ValueError
    except (ValueError, KeyError, TypeError, RecursionError):
        h.close_connection = True
        return send(400, {"error": "Anfrage ungueltig"})
    return send(200, {"ok": schreiben(pfad, werte)})
