"""Was ein unsichtbarer Browser nicht zeichnet, fuer die Leinwaende (lk/canvas.py) und das Web der Konferenz (lk/confweb.py).

1. Rueckfragen (alert, confirm, prompt): sie halten die Seite an und erscheinen in keinem Bild. Solange eine offen ist, zeigt die
   Leinwand eine eigene kleine Seite mit der Frage und den Knoepfen; erst deren Antwort geht an die Seite zurueck.
2. Aufklappende Elemente (Auswahllisten, Datum, Uhrzeit, Farbe, Vorschlagslisten, Hinweistexte): der Browser oeffnet dafuer eigene
   Fensterchen, die im Bild fehlen. PICKERS_JS zeichnet sie stattdessen in die Seite selbst, in einer abgetrennten Skriptwelt."""
import json
import threading
from urllib.parse import urlparse

WORLD = "lk-ui"
BINDING = "lkAntwort"
ASKED = ("alert", "confirm", "prompt")          # "beforeunload" wird nicht erfragt: verlassen ist immer erlaubt


def script():
    """Parameter fuer Page.addScriptToEvaluateOnNewDocument (gilt auch fuer die Rahmen der Seite)."""
    return {"source": PICKERS_JS, "worldName": WORLD, "runImmediately": True}


class Ask:
    """Eine offene Rueckfrage. `page` ist die Sitzung, die gefragt hat; `session` die der Frageseite, sobald sie steht."""

    def __init__(self, br, page, params, picture, context=None):
        self.br, self.page, self.picture, self.context = br, page, picture, context
        self.data = {"kind": params.get("type"), "message": str(params.get("message") or "")[:4000],
                     "default": str(params.get("defaultPrompt") or "")[:1000], "host": urlparse(str(params.get("url") or "")).hostname or ""}
        self.target = self.session = None
        self.done = False
        self.lock = threading.Lock()
        br.block(page)                                    # Aufrufe an die angehaltene Seite kaemen erst nach der Antwort zurueck

    def show(self, width, height):
        """Die Frageseite oeffnen (nie aus dem Lese-Thread)."""
        br = self.br
        wanted = {"url": "about:blank", "newWindow": True, "width": width, "height": height}
        if self.context:
            wanted["browserContextId"] = self.context
        target = br.call("Target.createTarget", wanted)["targetId"]
        with self.lock:
            self.target = target
            if self.done:                                  # inzwischen erledigt (Leinwand zu)
                self._drop()
                return
        sid = br.call("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
        br.call("Page.enable", session=sid)
        br.call("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": False}, sid)
        br.call("Emulation.setFocusEmulationEnabled", {"enabled": True}, sid)
        br.call("Runtime.enable", session=sid)
        br.call("Runtime.addBinding", {"name": BINDING}, sid)
        data = dict(self.data, picture=base64_text(self.picture))
        r = br.call("Runtime.evaluate", {"expression": DIALOG_JS % json.dumps(data), "returnByValue": True}, sid)
        if r.get("exceptionDetails"):
            raise RuntimeError("Frageseite")
        self.session = sid

    def answer(self, payload):
        """Was die Frageseite gemeldet hat."""
        try:
            d = json.loads(payload)
            ok, text = d.get("ok") is True, str(d.get("text") or "")[:10000]
        except (ValueError, AttributeError):
            ok, text = False, ""
        self.finish(ok, text)

    def finish(self, accept, text=""):
        """Der Seite antworten und die Frageseite schliessen."""
        if self._end():
            try:
                self.br.post("Page.handleJavaScriptDialog", {"accept": bool(accept), "promptText": text}, self.page)
            except Exception:
                pass

    def gone(self):
        """Die Frage hat sich ohne uns erledigt (Seite weg)."""
        self._end()

    def _end(self):
        with self.lock:
            if self.done:
                return False
            self.done = True
            self.br.unblock(self.page)
            self._drop()
            return True

    def _drop(self):
        if self.target:
            try:
                self.br.post("Target.closeTarget", {"targetId": self.target})
            except Exception:
                pass


def base64_text(data):
    import base64
    return base64.b64encode(data).decode("ascii") if data else ""


DIALOG_JS = r"""((d) => {
  const mk = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text != null) e.textContent = text; return e; };
  const b = document.body;
  b.style.cssText = 'margin:0;width:100vw;height:100vh;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#0b1424 center/cover no-repeat;font:19px system-ui,sans-serif;color:#e8eefc';
  if (d.picture) b.style.backgroundImage = 'linear-gradient(rgba(5,9,18,.68),rgba(5,9,18,.68)),url(data:image/jpeg;base64,' + d.picture + ')';
  const box = mk('div', 'box-sizing:border-box;width:600px;max-height:580px;display:flex;flex-direction:column;gap:18px;background:#14203a;border:2px solid #6f8fe8;border-radius:16px;padding:26px 28px;box-shadow:0 24px 70px #000c');
  box.append(mk('div', 'font-size:15px;color:#9db0d8', (d.host || 'Die Seite') + ' fragt:'));
  box.append(mk('div', 'white-space:pre-wrap;overflow:auto;line-height:1.45;overflow-wrap:anywhere;min-height:0', d.message));
  let field = null;
  if (d.kind === 'prompt') {
    field = mk('input', 'box-sizing:border-box;width:100%%;font:19px system-ui,sans-serif;padding:10px 12px;border-radius:8px;border:1px solid #6f8fe8;background:#fff;color:#111');
    field.value = d.default; box.append(field);
  }
  const since = performance.now();
  let sent = false;
  const answer = ok => {
    if (sent || performance.now() - since < 350) return;          // ein Doppelklick auf den Ausloeser bestaetigt nicht gleich mit
    sent = true; window.lkAntwort(JSON.stringify({ ok, text: field ? field.value : '' }));
  };
  const row = mk('div', 'display:flex;justify-content:flex-end;gap:14px');
  const button = (text, ok, main) => {
    const e = mk('button', 'font:600 19px system-ui,sans-serif;padding:12px 34px;border-radius:10px;cursor:pointer;border:1px solid #6f8fe8;color:#fff;background:' + (main ? '#2f63d6' : 'transparent'), text);
    e.onclick = () => answer(ok); row.append(e);
  };
  if (d.kind !== 'alert') button('Abbrechen', false, false);
  button('OK', true, true);
  box.append(row); b.append(box);
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); answer(d.kind === 'alert'); }
    else if (e.key === 'Enter' && field && e.target === field) { e.preventDefault(); answer(true); }
  });
  if (field) { field.focus(); field.select(); }
  return true;
})(%s)"""


PICKERS_JS = r"""(() => {
  if (window.__lkUi) return;
  window.__lkUi = true;
  const BOX = 'box-sizing:border-box;overflow:auto;background:#fff;color:#14171f;border:1px solid #7a869c;border-radius:8px;box-shadow:0 10px 30px rgba(0,0,0,.35);font:15px/1.35 system-ui,sans-serif;text-align:left;cursor:default;padding:4px 0';
  const ROW = 'display:block;padding:6px 14px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  const CELL = 'display:block;box-sizing:border-box;padding:5px 0;text-align:center;border-radius:5px;cursor:pointer';
  const HI = '#cfe0ff', ON = '#2f63d6';
  const DATES = ['date', 'month', 'week', 'time', 'datetime-local'];
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  let open = null;                                            // { host, root, box, anchor, key, timer }

  const mk = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css || ''; if (text != null) e.textContent = text; return e; };
  const fire = el => { el.dispatchEvent(new Event('input', { bubbles: true, composed: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const set = (el, v) => { if (el.value !== v) { el.value = v; fire(el); } };

  function makeHost(parent, extra) {
    const host = mk('div', 'all:initial;position:fixed;left:0;top:0;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;overflow:visible;' + extra);
    host.setAttribute('popover', 'manual');
    const root = host.attachShadow({ mode: 'closed' });
    parent.appendChild(host);
    try { host.showPopover(); } catch (e) { }
    return { host, root };
  }
  // in einem modalen Dialog ist alles ausserhalb gesperrt: dann gehoert die Liste hinein
  const home = el => el.closest('dialog:modal') || document.documentElement;

  function position() {
    if (!open) return;
    const { anchor, box, host } = open;
    if (!anchor.isConnected) { close(); return; }
    const r = anchor.getBoundingClientRect(), below = innerHeight - r.bottom - 6, above = r.top - 6;
    box.style.maxHeight = 'none';
    const want = Math.min(box.scrollHeight + 2, 380), up = below < want && above > below;
    box.style.maxHeight = Math.max(70, Math.min(380, up ? above : below)) + 'px';
    host.style.left = Math.max(4, Math.min(r.left, innerWidth - box.offsetWidth - 4)) + 'px';
    host.style.top = (up ? Math.max(4, r.top - box.offsetHeight - 2) : r.bottom + 2) + 'px';
  }
  function show(anchor, css) {
    close();
    const { host, root } = makeHost(home(anchor), 'pointer-events:auto;');
    const box = mk('div', BOX + ';' + (css || ''));
    root.append(box);
    open = { host, root, box, anchor, key: null, timer: setInterval(() => { if (open && !open.anchor.isConnected) close(); }, 300) };
    return box;
  }
  function close() {
    if (!open) return;
    clearInterval(open.timer); open.host.remove(); open = null;
  }
  function item(tag, css, text, act) {
    const e = mk(tag, css, text);
    if (act) {
      e.lkAct = act;
      let was = '';
      e.addEventListener('mouseenter', () => { was = e.style.background; e.style.background = HI; });
      e.addEventListener('mouseleave', () => { e.style.background = was; });
    }
    return e;
  }

  /* ------------------------------------------------------------ Auswahlliste */
  function selectList(s) {
    const box = show(s, 'min-width:' + Math.max(120, s.offsetWidth) + 'px;max-width:' + (innerWidth - 8) + 'px');
    const rows = [];
    let cur = -1;
    const pick = o => { close(); if (s.selectedIndex !== o.index) { s.selectedIndex = o.index; fire(s); } };
    const add = (o, inset) => {
      if (o.hidden) return;
      const off = o.disabled || (o.parentElement.localName === 'optgroup' && o.parentElement.disabled);
      const e = item('div', ROW + (inset ? ';padding-left:28px' : '') + (off ? ';color:#9aa1ad;cursor:default' : ''), o.label || o.text || ' ', off ? null : () => pick(o));
      if (o.selected) { e.style.background = ON; e.style.color = '#fff'; }
      if (!off) { if (o.selected) cur = rows.length; rows.push({ e, o }); }
      box.append(e);
    };
    for (const c of s.children) {
      if (c.localName === 'option') add(c);
      else if (c.localName === 'hr') box.append(mk('div', 'border-top:1px solid #d4d8e0;margin:4px 0'));
      else if (c.localName === 'optgroup') { box.append(mk('div', 'padding:6px 14px 2px;font-weight:700', c.label)); for (const o of c.children) if (o.localName === 'option') add(o, true); }
    }
    const mark = n => {
      if (!rows.length) return;
      if (cur >= 0) { rows[cur].e.style.background = rows[cur].o.selected ? ON : ''; rows[cur].e.style.color = rows[cur].o.selected ? '#fff' : ''; }
      cur = (n + rows.length) % rows.length;
      rows[cur].e.style.background = HI; rows[cur].e.style.color = '#14171f'; rows[cur].e.scrollIntoView({ block: 'nearest' });
    };
    open.key = k => {
      if (k === 'ArrowDown') mark(cur + 1);
      else if (k === 'ArrowUp') mark(cur < 0 ? -1 : cur - 1);
      else if ((k === 'Enter' || k === ' ') && cur >= 0) pick(rows[cur].o);
      else return false;
      return true;
    };
    position();
    if (cur >= 0) rows[cur].e.scrollIntoView({ block: 'nearest' });
  }

  /* ------------------------------------------------------------ Vorschlagsliste (datalist) */
  function suggestions(input) {
    const list = input.list;
    if (!list) return;
    const typed = input.value.toLowerCase(), all = [...list.options].filter(o => !o.disabled && o.value);
    let hits = all.filter(o => (o.value + ' ' + (o.label || '')).toLowerCase().includes(typed));
    if (all.some(o => o.value === input.value)) hits = all;
    if (!hits.length) { close(); return; }
    const box = show(input, 'min-width:' + Math.max(160, input.offsetWidth) + 'px;max-width:' + (innerWidth - 8) + 'px');
    for (const o of hits.slice(0, 200)) box.append(item('div', ROW, o.label && o.label !== o.value ? o.value + '  –  ' + o.label : o.value, () => { close(); set(input, o.value); }));
    position();
  }

  /* ------------------------------------------------------------ Datum, Monat, Woche, Uhrzeit */
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const iso = d => pad(d.getFullYear(), 4) + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function isoWeek(d) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    t.setDate(t.getDate() + 3 - (t.getDay() + 6) % 7);                  // der Donnerstag bestimmt das Jahr
    const first = new Date(t.getFullYear(), 0, 4);
    return pad(t.getFullYear(), 4) + '-W' + pad(1 + Math.round(((t - first) / 864e5 - 3 + (first.getDay() + 6) % 7) / 7));
  }
  function dates(input) {
    const type = input.type, now = new Date();
    const m = /^(\d{4})-(\d\d)/.exec(input.value), w = /^(\d{4})-W(\d\d)/.exec(input.value);
    let year = m ? +m[1] : w ? +w[1] : now.getFullYear(), month = m ? +m[2] - 1 : w ? Math.min(11, Math.floor((+w[2] - 1) / 4.35)) : now.getMonth();
    const box = show(input, 'width:' + (type === 'time' ? 190 : 290) + 'px;padding:8px 10px');
    const allowed = v => (!input.min || v >= input.min.slice(0, v.length)) && (!input.max || v <= input.max.slice(0, v.length));
    const clock = () => { const t = /(\d\d):(\d\d)/.exec(type === 'time' ? input.value : input.value.slice(10)); return t ? [t[1], t[2]] : null; };
    const day = () => /^\d{4}-\d\d-\d\d/.test(input.value) ? input.value.slice(0, 10) : iso(now);
    const cell = (text, act, chosen, off) => {
      const e = item('div', CELL + (off ? ';color:#b6bcc7;cursor:default' : ''), text, off ? null : act);
      if (chosen) { e.style.background = ON; e.style.color = '#fff'; }
      return e;
    };
    const draw = () => {
      box.textContent = '';
      if (type !== 'time') {
        const head = mk('div', 'display:grid;grid-template-columns:30px 30px 1fr 30px 30px;align-items:center;font-weight:700;margin-bottom:4px');
        const step = (y, mo) => () => { const d = new Date(year + y, month + mo, 1); year = d.getFullYear(); month = d.getMonth(); draw(); };
        head.append(cell('«', step(-1, 0)), type === 'month' ? mk('span') : cell('‹', step(0, -1)),
          mk('div', 'text-align:center', type === 'month' ? String(year) : MONTHS[month] + ' ' + year),
          type === 'month' ? mk('span') : cell('›', step(0, 1)), cell('»', step(1, 0)));
        box.append(head);
        if (type === 'month') {
          const grid = mk('div', 'display:grid;grid-template-columns:repeat(3,1fr);gap:4px');
          MONTHS.forEach((name, i) => { const v = pad(year, 4) + '-' + pad(i + 1); grid.append(cell(name, () => { close(); set(input, v); }, input.value === v, !allowed(v))); });
          box.append(grid);
        } else {
          const grid = mk('div', 'display:grid;grid-template-columns:repeat(7,1fr);gap:2px');
          for (const n of ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']) grid.append(mk('div', 'text-align:center;color:#6b7280;font-size:13px', n));
          for (let i = (new Date(year, month, 1).getDay() + 6) % 7; i > 0; i--) grid.append(mk('div'));
          const last = new Date(year, month + 1, 0).getDate();
          for (let n = 1; n <= last; n++) {
            const d = new Date(year, month, n), v = type === 'week' ? isoWeek(d) : iso(d);
            const chosen = type === 'datetime-local' ? input.value.slice(0, 10) === v : input.value === v;
            grid.append(cell(String(n), () => {
              if (type === 'datetime-local') { set(input, v + 'T' + (clock() || ['00', '00']).join(':')); draw(); }
              else { close(); set(input, v); }
            }, chosen, !allowed(v)));
          }
          box.append(grid);
        }
      }
      if (type === 'time' || type === 'datetime-local') {
        const cols = mk('div', 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px');
        const take = (h, min) => { const t = h + ':' + min; set(input, type === 'time' ? t : day() + 'T' + t); draw(); };
        const now2 = clock();
        for (const [name, count, part] of [['Stunde', 24, 0], ['Minute', 60, 1]]) {
          const col = mk('div', 'height:' + (type === 'time' ? 200 : 96) + 'px;overflow:auto;border:1px solid #d4d8e0;border-radius:6px');
          col.append(mk('div', 'text-align:center;color:#6b7280;font-size:13px;position:sticky;top:0;background:#fff', name));
          let chosen = null;
          for (let n = 0; n < count; n++) {
            const v = pad(n), on = !!now2 && now2[part] === v;
            const e = cell(v, () => take(part ? (now2 || ['00'])[0] : v, part ? v : (now2 || ['00', '00'])[1]), on);
            if (on) chosen = e;
            col.append(e);
          }
          cols.append(col);
          if (chosen) requestAnimationFrame(() => { col.scrollTop = chosen.offsetTop - 40; });
        }
        box.append(cols);
      }
      const done = mk('div', 'display:flex;justify-content:space-between;margin-top:6px');
      done.append(item('span', ROW + ';padding:4px 8px', 'Leeren', () => { close(); set(input, ''); }), item('span', ROW + ';padding:4px 8px;font-weight:700', 'Fertig', close));
      box.append(done);
      position();
    };
    draw();
  }

  /* ------------------------------------------------------------ Farbe */
  function colours(input) {
    const box = show(input, 'width:300px;padding:8px');
    const grid = mk('div', 'display:grid;grid-template-columns:repeat(12,1fr);gap:2px');
    const hex = (h, s, l) => {
      const a = s * Math.min(l, 1 - l);
      return '#' + [0, 8, 4].map(n => { const k = (n + h / 30) % 12; return pad(Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16)); }).join('');
    };
    const sw = c => {
      const e = mk('div', 'height:22px;border-radius:3px;cursor:pointer;background:' + c + (input.value === c ? ';outline:3px solid #14171f' : ''));
      e.title = c; e.lkAct = () => { close(); set(input, c); }; grid.append(e);
    };
    for (let i = 0; i < 12; i++) sw(hex(0, 0, i / 11));
    for (const l of [.2, .32, .44, .55, .66, .77, .88]) for (let i = 0; i < 12; i++) sw(hex(i * 30, .85, l));
    box.append(grid);
    position();
  }

  /* ------------------------------------------------------------ Hinweistexte (title) */
  let tip = null, tipFor = null, tipTimer = 0;
  function untip() { clearTimeout(tipTimer); if (tip) tip.remove(); tip = null; }
  function hover(target, x, y) {
    const el = target && target.closest ? target.closest('[title]') : null;
    if (el === tipFor) return;
    untip(); tipFor = el;
    const text = el && el.getAttribute('title');
    if (!text) return;
    tipTimer = setTimeout(() => {
      if (!el.isConnected || open) return;
      const { host, root } = makeHost(home(el), 'pointer-events:none;');
      tip = host;
      const box = mk('div', 'box-sizing:border-box;max-width:420px;white-space:pre-wrap;background:#14171f;color:#fff;font:13px/1.35 system-ui,sans-serif;padding:6px 9px;border-radius:6px', text.slice(0, 600));
      root.append(box);
      host.style.left = Math.max(4, Math.min(x + 10, innerWidth - box.offsetWidth - 4)) + 'px';
      host.style.top = (y + 20 + box.offsetHeight > innerHeight ? y - box.offsetHeight - 8 : y + 18) + 'px';
    }, 600);
  }

  /* ------------------------------------------------------------ Bedienung: ganz vorne, vor den Skripten der Seite */
  const first = e => e.composedPath()[0];
  const ours = e => !!open && e.composedPath().includes(open.host);
  const usable = el => !el.matches(':disabled') && !el.readOnly;
  const isSelect = el => el instanceof HTMLSelectElement && !el.multiple && el.size <= 1 && usable(el) && getComputedStyle(el).appearance !== 'base-select';
  const own = e => { e.stopImmediatePropagation(); e.preventDefault(); };          // die Seite sieht Klicks in unsere Liste nicht

  addEventListener('pointerdown', e => { if (ours(e)) e.stopImmediatePropagation(); }, true);
  addEventListener('pointerup', e => { if (ours(e)) e.stopImmediatePropagation(); }, true);
  addEventListener('mouseup', e => { if (ours(e)) own(e); }, true);
  addEventListener('click', e => {
    if (!ours(e)) return;
    own(e);
    let n = open.root.elementFromPoint(e.clientX, e.clientY);
    while (n && !n.lkAct) n = n.parentElement;
    if (n) n.lkAct();
  }, true);
  addEventListener('mousedown', e => {
    untip();
    if (ours(e)) { own(e); return; }                          // Fokus bleibt auf dem Feld
    if (!e.isTrusted || e.button !== 0) return;
    const t = first(e), again = open && open.anchor === t;
    close();
    if (t instanceof HTMLSelectElement) {
      if (!isSelect(t)) return;
      e.preventDefault(); t.focus();
      if (!again) selectList(t);
    } else if (t instanceof HTMLInputElement && usable(t)) {
      const button = e.clientX > t.getBoundingClientRect().right - 34;          // dort sitzt das Kalender- bzw. Uhrzeichen
      if (t.type === 'color') { e.preventDefault(); t.focus(); if (!again) colours(t); }
      else if (DATES.includes(t.type)) { if (button) { e.preventDefault(); t.focus(); } if (!(again && button)) dates(t); }
      else if (t.list) setTimeout(() => suggestions(t), 0);
    }
  }, true);
  addEventListener('input', e => { const t = first(e); if (e.isTrusted && t instanceof HTMLInputElement && t.list && !DATES.includes(t.type) && t.type !== 'color') suggestions(t); }, true);
  addEventListener('keydown', e => {
    if (open) {
      if (e.key === 'Escape') { own(e); close(); return; }
      if (e.key === 'Tab') { close(); return; }
      if (open.key && open.key(e.key)) { own(e); return; }
    }
    const t = first(e);
    if (e.isTrusted && (e.key === ' ' || e.altKey && e.key === 'ArrowDown') && t instanceof HTMLSelectElement && isSelect(t)) { own(e); selectList(t); }
  }, true);
  addEventListener('focusin', e => { if (open && !ours(e) && first(e) !== open.anchor) close(); }, true);
  addEventListener('scroll', () => position(), true);
  addEventListener('resize', () => position(), true);
  addEventListener('mousemove', e => { if (!ours(e)) hover(first(e), e.clientX, e.clientY); }, true);
  addEventListener('wheel', () => { untip(); tipFor = null; }, { capture: true, passive: true });
})();"""
