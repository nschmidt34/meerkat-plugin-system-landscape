"""Einmessung des Gamepads dauerhaft in <Einrichtung>/gamepad.json (web/c3pad.js). Nur die Karte selbst, im Browser desselben Benutzers."""
import json
import math
import os

from .bridge import page_refusal
from .canvas import discard_body
from .paths import config_dir

NAMES = {"mx", "my", "lx", "ly", "lt", "rt", "lb", "rb", "a", "b", "x", "y", "up", "down", "left", "right", "start", "back"}
MAX_PADS, MAX_BODY = 16, 8000


def path():
    return os.path.join(config_dir(), "gamepad.json")


def load(file):
    try:
        with open(file, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def number(v):
    return type(v) in (int, float) and math.isfinite(v) and -2 <= v <= 2


def valid(mapping):
    return isinstance(mapping, dict) and set(mapping) <= NAMES and all(
        isinstance(s, dict) and set(s) == {"k", "i", "rest", "to"} and s["k"] in ("a", "b")
        and type(s["i"]) is int and 0 <= s["i"] < 64 and number(s["rest"]) and number(s["to"]) for s in mapping.values())


def exchange(body, file):
    """{"id": Geraet, "map": neue Einmessung oder weg} -> (Status, {"map": gespeicherte oder null})"""
    pad, new = body.get("id"), body.get("map")
    if not isinstance(pad, str) or not 0 < len(pad) <= 200 or (new is not None and not valid(new)):
        return 400, {"error": "Anfrage ungueltig"}
    stored = load(file)
    if new is not None:
        stored.pop(pad, None)
        stored[pad] = new
        stored = dict(list(stored.items())[-MAX_PADS:])
        os.makedirs(os.path.dirname(file), mode=0o700, exist_ok=True)
        with open(file + ".neu", "w", encoding="utf-8") as f:
            json.dump(stored, f, indent=1)
        os.replace(file + ".neu", file)
    return 200, {"map": stored.get(pad)}


def handle(h, own_port, headers_out, file=None):
    """Bedient POST /api/pad."""
    def send(code, body):
        data = json.dumps(body).encode()
        h.send_response(code)
        for k, v in {"Content-Type": "application/json; charset=utf-8", "Content-Length": str(len(data)), "Cache-Control": "no-store", **headers_out}.items():
            h.send_header(k, v)
        if h.close_connection:
            h.send_header("Connection", "close")
        h.end_headers()
        h.wfile.write(data)

    if page_refusal(h.client_address, h.connection.getsockname(), h.headers, own_port):
        discard_body(h)
        return send(403, {"error": "nur von der Karte auf diesem Rechner"})
    try:
        n = int(h.headers.get("Content-Length") or 0)
        if not 0 <= n <= MAX_BODY:
            raise ValueError
        body = json.loads(h.rfile.read(n) or b"{}")
        if not isinstance(body, dict):
            raise ValueError
    except ValueError:
        h.close_connection = True
        return send(400, {"error": "Anfrage ungueltig"})
    return send(*exchange(body, file or path()))
