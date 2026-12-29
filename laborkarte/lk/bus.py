"""Ereignisverteiler (SSE) und Ringpuffer."""
import queue
import threading
from collections import deque


class Bus:
    def __init__(self, keep=400):
        self._subs = set()
        self._lock = threading.Lock()
        self.recent = deque(maxlen=keep)
        self._seq = 0

    def publish(self, evt):
        with self._lock:
            self._seq += 1
            evt["seq"] = self._seq
            self.recent.append(evt)
            subs = list(self._subs)
        for q in subs:
            try:
                q.put_nowait(evt)
            except queue.Full:
                pass

    def send(self, evt):
        """Nur an die gerade offenen Seiten: nicht Teil des Auftragsflusses."""
        with self._lock:
            subs = list(self._subs)
        for q in subs:
            try:
                q.put_nowait(evt)
            except queue.Full:
                pass

    def subscribe(self):
        q = queue.Queue(maxsize=2000)
        with self._lock:
            self._subs.add(q)
        return q

    def unsubscribe(self, q):
        with self._lock:
            self._subs.discard(q)
