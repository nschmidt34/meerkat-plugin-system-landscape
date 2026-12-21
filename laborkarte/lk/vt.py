"""Kleines Terminal fuer die Shell in der Szene: verarbeitet die Ausgabe eines PTY zu einem Raster aus Zeichen mit Farben.

Kein vollstaendiger VT100: was eine Shell, ls, df, top, less und nano brauchen. Unbekanntes wird verschluckt, nie angezeigt."""
import re
from collections import deque

BASE = ["#1d2430", "#ff6b6b", "#6ee7a8", "#f5d06f", "#6ea8fe", "#c79bff", "#5fd7e8", "#d5deee",
        "#66738f", "#ff9494", "#9ff2c6", "#ffe29a", "#9cc4ff", "#dbbdff", "#97eaf5", "#ffffff"]
PLAIN = (None, None, False, False)                # Vordergrund, Hintergrund, fett, vertauscht
FINAL = re.compile(r"[@-~]")


def color(n):
    """Farbnummer 0..255 (xterm) als CSS-Wert."""
    if n < 16:
        return BASE[n]
    if n < 232:
        n -= 16
        return "#" + "".join("%02x" % (0 if v == 0 else 55 + 40 * v) for v in (n // 36, n // 6 % 6, n % 6))
    return "#" + "%02x" % (8 + 10 * (n - 232)) * 3


class Screen:
    def __init__(self, cols=80, rows=24):
        self.cols, self.rows = cols, rows
        self.lines = [self._blank() for _ in range(rows)]
        self.history = deque(maxlen=1000)          # oben hinausgerollte Zeilen (nur erster Bildschirm), zum Zurueckblaettern
        self.x = self.y = 0
        self.attr = PLAIN
        self.top, self.bottom = 0, rows - 1
        self.wrap = False                          # Zeiger steht hinter der letzten Spalte
        self.cursor = True
        self.saved = (0, 0, PLAIN)
        self.other = None                          # der Hauptschirm, waehrend der zweite gezeigt wird
        self.state, self.buf = "", ""
        self.replies = []                          # Antworten an das Programm (Zeigerposition, Geraetekennung)

    def _blank(self, attr=PLAIN):
        return [(" ", (None, attr[1], False, False))] * self.cols

    # ------------------------------------------------------------ Eingang
    def feed(self, text):
        for c in text:
            if self.state:
                self._escape(c)
            elif c == "\x1b":
                self.state, self.buf = "esc", ""
            elif c >= " " and c != "\x7f":
                self._put(c)
            elif c == "\r":
                self.x, self.wrap = 0, False
            elif c in "\n\x0b\x0c":
                self._down()
            elif c == "\b":
                self.x, self.wrap = max(0, self.x - 1), False
            elif c == "\t":
                self.x = min(self.cols - 1, (self.x // 8 + 1) * 8)

    def _escape(self, c):
        s = self.state
        if s == "esc":
            if c == "[":
                self.state = "csi"
                return
            if c in "]P_^":                         # Titel und Aehnliches: bis BEL oder ESC \
                self.state = "str"
                return
            if c in "()*+#%":
                self.state = "skip"
                return
            self.state = ""
            if c == "7":
                self.saved = (self.x, self.y, self.attr)
            elif c == "8":
                self.x, self.y, self.attr = self.saved
                self.wrap = False
            elif c == "D":
                self._down()
            elif c == "E":
                self.x = 0
                self._down()
            elif c == "M":
                if self.y == self.top:
                    self._scroll(-1)
                else:
                    self.y = max(0, self.y - 1)
            elif c == "c":
                self.__init__(self.cols, self.rows)
        elif s == "csi":
            if FINAL.match(c):
                self.state = ""
                self._csi(self.buf, c)
            elif c == "\x1b":
                self.state, self.buf = "esc", ""
            elif len(self.buf) < 64:
                self.buf += c
        elif s == "str":
            if c == "\x07":
                self.state = ""
            elif c == "\x1b":
                self.state = "esc"                  # das folgende "\" beendet die Zeichenkette und tut sonst nichts
        else:
            self.state = ""

    # ------------------------------------------------------------ Schreiben und Rollen
    def _put(self, c):
        if self.wrap:
            self.x, self.wrap = 0, False
            self._down()
        self.lines[self.y][self.x] = (c, self.attr)
        if self.x == self.cols - 1:
            self.wrap = True
        else:
            self.x += 1

    def _down(self):
        self.wrap = False
        if self.y == self.bottom:
            self._scroll(1)
        else:
            self.y = min(self.rows - 1, self.y + 1)

    def _scroll(self, n, top=None):
        top = self.top if top is None else top
        for _ in range(min(abs(n), self.bottom - top + 1)):
            if n > 0:
                if top == 0 and self.other is None:
                    self.history.append(self.lines[top])
                del self.lines[top]
                self.lines.insert(self.bottom, self._blank(self.attr))
            else:
                del self.lines[self.bottom]
                self.lines.insert(top, self._blank(self.attr))

    # ------------------------------------------------------------ Steuerfolgen
    def _csi(self, params, final):
        private = params[:1] if params[:1] in "?<=>" else ""
        args = [int(p) if p.isascii() and p.isdigit() else 0 for p in re.split("[;:]", params[len(private):].rstrip(" !\"$'")) ] or [0]
        n = max(1, args[0])
        if private:
            if private == "?" and final in "hl":
                for a in args:
                    self._mode(a, final == "h")
            elif private == ">" and final == "c":
                self.replies.append("\x1b[>0;0;0c")
            return
        if final in "ABCDEFGHfd":
            x, y = self.x, self.y
            if final == "A": y -= n
            elif final == "B": y += n
            elif final == "C": x += n
            elif final == "D": x -= n
            elif final == "E": x, y = 0, y + n
            elif final == "F": x, y = 0, y - n
            elif final == "G": x = n - 1
            elif final == "d": y = n - 1
            else: x, y = (max(1, args[1]) if len(args) > 1 else 1) - 1, n - 1
            self.x, self.y, self.wrap = max(0, min(self.cols - 1, x)), max(0, min(self.rows - 1, y)), False
        elif final == "J":
            blank = self._blank(self.attr)
            if args[0] == 0:
                self.lines[self.y][self.x:] = blank[self.x:]
                for i in range(self.y + 1, self.rows): self.lines[i] = list(blank)
            elif args[0] == 1:
                self.lines[self.y][:self.x + 1] = blank[:self.x + 1]
                for i in range(self.y): self.lines[i] = list(blank)
            elif args[0] == 2:
                self.lines = [list(blank) for _ in range(self.rows)]
        elif final == "K":
            blank = self._blank(self.attr)
            a, b = {0: (self.x, self.cols), 1: (0, self.x + 1), 2: (0, self.cols)}.get(args[0], (0, 0))
            self.lines[self.y][a:b] = blank[a:b]
        elif final in "@PX":
            line, n = self.lines[self.y], min(n, self.cols - self.x)
            blank = self._blank(self.attr)[:n]
            if final == "@":
                line[self.x:] = (blank + line[self.x:])[:self.cols - self.x]
            elif final == "P":
                line[self.x:] = line[self.x + n:] + blank
            else:
                line[self.x:self.x + n] = blank
        elif final in "LM":
            if self.top <= self.y <= self.bottom:
                self._scroll(-n if final == "L" else n, self.y)
        elif final in "ST":
            self._scroll(n if final == "S" else -n)
        elif final == "r":
            top = max(1, args[0]) - 1
            bottom = (args[1] if len(args) > 1 and args[1] else self.rows) - 1
            if 0 <= top < bottom < self.rows:
                self.top, self.bottom, self.x, self.y, self.wrap = top, bottom, 0, 0, False
        elif final == "s":
            self.saved = (self.x, self.y, self.attr)
        elif final == "u":
            self.x, self.y, self.attr = self.saved
        elif final == "m":
            self._sgr(args)
        elif final == "n" and args[0] == 6:
            self.replies.append(f"\x1b[{self.y + 1};{self.x + 1}R")
        elif final == "c" and args[0] == 0:
            self.replies.append("\x1b[?6c")

    def _mode(self, n, on):
        if n == 25:
            self.cursor = on
        elif n in (47, 1047, 1049):
            if on and self.other is None:
                self.other = (self.lines, self.x, self.y)
                self.lines = [self._blank() for _ in range(self.rows)]
                self.x = self.y = 0
            elif not on and self.other is not None:
                self.lines, self.x, self.y = self.other
                self.other = None
            self.top, self.bottom, self.wrap = 0, self.rows - 1, False

    def _sgr(self, args):
        fg, bg, bold, inverse = self.attr
        i = 0
        while i < len(args):
            a = args[i]
            if a == 0: fg, bg, bold, inverse = PLAIN
            elif a == 1: bold = True
            elif a == 22: bold = False
            elif a == 7: inverse = True
            elif a == 27: inverse = False
            elif 30 <= a <= 37: fg = a - 30
            elif 90 <= a <= 97: fg = a - 82
            elif a == 39: fg = None
            elif 40 <= a <= 47: bg = a - 40
            elif 100 <= a <= 107: bg = a - 92
            elif a == 49: bg = None
            elif a in (38, 48):
                value = None
                if args[i + 1:i + 2] == [5] and len(args) > i + 2:
                    value, i = min(255, args[i + 2]), i + 2
                elif args[i + 1:i + 2] == [2] and len(args) > i + 4:
                    value, i = "#%02x%02x%02x" % tuple(min(255, v) for v in args[i + 2:i + 5]), i + 4
                if a == 38: fg = value
                else: bg = value
            i += 1
        self.attr = (fg, bg, bold, inverse)

    # ------------------------------------------------------------ Ausgang
    def snapshot(self, back=0):
        """Je Zeile eine Liste von Stuecken [Text, Vordergrund, Hintergrund, fett]; None heisst Grundfarbe."""
        out = []
        lines = self.lines
        if back:
            lines = (list(self.history)[-back:] + self.lines)[:self.rows]
        for line in lines:
            runs, last = [], None
            for c, attr in line:
                if attr != last:
                    fg, bg, bold, inverse = attr
                    if bold and isinstance(fg, int) and fg < 8:
                        fg += 8
                    fg, bg = (color(v) if isinstance(v, int) else v for v in (fg, bg))
                    if inverse:
                        fg, bg = bg or "#0a101c", fg or "#d5deee"
                    runs.append([c, fg, bg, bold])
                    last = attr
                else:
                    runs[-1][0] += c
            if runs and runs[-1][2] is None:
                runs[-1][0] = runs[-1][0].rstrip()
                if not runs[-1][0]:
                    runs.pop()
            out.append(runs)
        return out

    def text(self):
        return "\n".join("".join(c for c, _ in line).rstrip() for line in self.lines)
