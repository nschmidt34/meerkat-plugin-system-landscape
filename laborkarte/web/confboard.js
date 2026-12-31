/* Die Leinwand im Konferenzraum: eine Zeichenflaeche (1600x900) fuer Whiteboard, Browser und die Fenster des Gastgebers. Dieselbe Flaeche liegt auf
   dem grossen Schirm in der Szene (c3konf.js) und, wenn man sitzt, als Bedienoberflaeche genau darueber. Werkzeuge, Reiter, Teilnehmer und Chat
   stehen rundherum. Gezeichnet wird nur auf die Flaeche; nichts, was jemand getippt hat, wird als HTML gelesen. */
const BW = 1600, BH = 900, PAGES = 4;
const WEB_K = BH / 640, WEB_X = (BW - 1024 * WEB_K) / 2;          // Seitenbild 1024x640 mittig auf der 16:9-Flaeche
const INK = ['#111827', '#dc2626', '#2563eb', '#16a34a', '#ea580c', '#7c3aed'];
const INK_NAME = ['Schwarz', 'Rot', 'Blau', 'Grün', 'Orange', 'Violett'];
const PAPER = ['#fde68a', '#fecaca', '#bfdbfe', '#bbf7d0', '#fed7aa', '#ddd6fe'];
const WIDTHS = [3, 6, 12];
const svg = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const TOOLS = [
  ['select', 'Auswählen und verschieben', svg('<path d="M6 3l12 9-5.5 1L16 20l-3 1.3-3-6.8L6 18z"/>')],
  ['pen', 'Stift', svg('<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z M14 7l3 3"/>')],
  ['marker', 'Textmarker', svg('<path d="M14 4l6 6-8 8H8l-2-2v-4z M4 21h8"/>')],
  ['line', 'Linie', svg('<path d="M5 19L19 5"/>')],
  ['rect', 'Rechteck', svg('<rect x="4" y="6" width="16" height="12" rx="1"/>')],
  ['ellipse', 'Ellipse', svg('<ellipse cx="12" cy="12" rx="9" ry="7"/>')],
  ['text', 'Text', svg('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>')],
  ['note', 'Notizzettel', svg('<path d="M4 4h16v11l-5 5H4z M15 20v-5h5"/>')],
  ['eraser', 'Radierer (löscht ganze Elemente)', svg('<path d="M8 20h12M5 14l8-9 7 6-8 9H9z M9 10l7 6"/>')],
  ['laser', 'Laserzeiger (für die anderen sichtbar)', svg('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2"/>')],
];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const button = (cls, title, on, html, text) => { const b = el('button', cls); b.type = 'button'; b.title = title; if (html) b.innerHTML = html; if (text != null) b.appendChild(el('span', null, text)); b.addEventListener('click', e => { e.stopPropagation(); b.blur(); on(b); }); return b; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createBoard(c) {
  const { st } = c;
  const cv = el('canvas'); cv.width = BW; cv.height = BH; cv.id = 'konf-cv';
  const g = cv.getContext('2d');
  let version = 0, queued = false, seated = false, near = false;
  let own = { surface: 'board', page: 0, window: null }, following = true;
  let tool = 'pen', ink = 0, width = 1;
  let cur = null, moving = null, erasing = false, selected = null, laser = null, asking = false;
  let pending = [];                               // selbst gezeichnet, vom Dienst noch nicht zurueck
  const hidden = new Map(), patched = new Map(), mine = [], images = new Map(), boxes = new Map();
  const shots = new Map(), screens = new Map();   // Bilder der Browser-Fenster und Raster der Terminals

  const shown = () => !seated || following ? st.view : own;
  const page = () => shown().page || 0;
  const win = id => st.windows.find(w => w.id === id);
  const dirty = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; paint(); }); };

  /* ------------------------------------------------------------ Zeichnen */
  const items = () => {
    const out = [];
    for (const it of st.items.values()) if (!hidden.has(it.id) && (it.page || 0) === page()) out.push(patched.get(it.id)?.item || it);
    for (const it of pending) if ((it.page || 0) === page() && !(it.id && st.items.has(it.id))) out.push(it);
    if (cur && cur.page === page()) out.push(cur);
    return out;
  };
  function wrap(text, max) {
    const out = [];
    for (const par of String(text).split('\n')) {
      let line = '';
      for (const word of par.split(/(\s+)/)) {
        if (g.measureText(line + word).width <= max) { line += word; continue; }
        if (line.trim()) { out.push(line.trimEnd()); line = ''; }
        for (const ch of word.trimStart()) { if (g.measureText(line + ch).width > max && line) { out.push(line); line = ''; } line += ch; }
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  const textSize = it => 22 + clamp(it.width || 6, 1, 20) * 4;
  function draw(it) {
    g.save();
    g.strokeStyle = g.fillStyle = it.color || INK[0]; g.lineWidth = it.width || 6; g.lineCap = g.lineJoin = 'round';
    if (it.alpha) g.globalAlpha = it.alpha;
    let box = null;
    if (it.type === 'stroke') {
      const p = it.pts || [];
      if (p.length === 1) { g.beginPath(); g.arc(p[0][0], p[0][1], (it.width || 6) / 2, 0, 7); g.fill(); }
      else if (p.length) {
        g.beginPath(); g.moveTo(p[0][0], p[0][1]);
        for (let i = 1; i < p.length - 1; i++) g.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
        g.lineTo(p[p.length - 1][0], p[p.length - 1][1]); g.stroke();
      }
    } else if (it.type === 'line') { g.beginPath(); g.moveTo(...it.a); g.lineTo(...it.b); g.stroke(); }
    else if (it.type === 'rect') g.strokeRect(Math.min(it.a[0], it.b[0]), Math.min(it.a[1], it.b[1]), Math.abs(it.b[0] - it.a[0]), Math.abs(it.b[1] - it.a[1]));
    else if (it.type === 'ellipse') { g.beginPath(); g.ellipse((it.a[0] + it.b[0]) / 2, (it.a[1] + it.b[1]) / 2, Math.abs(it.b[0] - it.a[0]) / 2, Math.abs(it.b[1] - it.a[1]) / 2, 0, 0, 7); g.stroke(); }
    else if (it.type === 'text') {
      const s = textSize(it); g.font = `600 ${s}px system-ui, sans-serif`; g.textBaseline = 'top'; g.textAlign = 'left';
      const lines = wrap(it.text, BW - it.x - 20);
      lines.forEach((l, i) => g.fillText(l, it.x, it.y + i * s * 1.25));
      box = [it.x, it.y, Math.max(30, ...lines.map(l => g.measureText(l).width)), lines.length * s * 1.25];
    } else if (it.type === 'note') {
      const w = it.w || 300, h = it.h || 220;
      g.shadowColor = 'rgba(15,23,42,.28)'; g.shadowBlur = 16; g.shadowOffsetY = 6;
      g.fillStyle = it.color && PAPER.includes(it.color) ? it.color : PAPER[0]; g.fillRect(it.x, it.y, w, h);
      g.shadowColor = 'transparent'; g.fillStyle = '#1f2937'; g.textBaseline = 'top'; g.textAlign = 'left';
      let s = 34, lines;
      for (;;) { g.font = `500 ${s}px system-ui, sans-serif`; lines = wrap(it.text, w - 32); if (lines.length * s * 1.25 <= h - 28 || s <= 18) break; s -= 4; }
      g.beginPath(); g.rect(it.x, it.y, w, h); g.clip();
      lines.forEach((l, i) => g.fillText(l, it.x + 16, it.y + 16 + i * s * 1.25));
    } else if (it.type === 'image') {
      const bmp = images.get(it.image);
      if (bmp) g.drawImage(bmp, it.x, it.y, it.w, it.h);
      else {
        g.fillStyle = '#e2e8f0'; g.fillRect(it.x, it.y, it.w, it.h); g.fillStyle = '#64748b'; g.font = '26px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(bmp === false ? 'Bild fehlt' : 'Bild wird geladen …', it.x + it.w / 2, it.y + it.h / 2);
        if (bmp === undefined) load(it.image);
      }
    }
    g.restore();
    if (it.id) boxes.set(it.id, box || bounds(it));
  }
  function bounds(it) {
    if (it.type === 'stroke') { const xs = it.pts.map(p => p[0]), ys = it.pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; }
    if (it.a) return [Math.min(it.a[0], it.b[0]), Math.min(it.a[1], it.b[1]), Math.abs(it.b[0] - it.a[0]), Math.abs(it.b[1] - it.a[1])];
    return [it.x, it.y, it.w || (it.type === 'note' ? 300 : 0), it.h || (it.type === 'note' ? 220 : 0)];
  }
  async function load(id) {
    images.set(id, null);
    try { images.set(id, await c.picture(id)); } catch (e) { images.set(id, false); setTimeout(() => { if (images.get(id) === false) images.delete(id); }, 5000); }
    dirty();
  }
  function note(text, sub, y = BH / 2) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#c9d6f5'; g.font = '600 54px system-ui, sans-serif'; g.fillText(text, BW / 2, y - 24);
    g.fillStyle = '#7f93ba'; g.font = '34px system-ui, sans-serif'; if (sub) g.fillText(sub, BW / 2, y + 44);
    g.textAlign = 'left';
  }
  function dark() { g.fillStyle = '#0a101c'; g.fillRect(0, 0, BW, BH); }
  function paintBoard() {
    g.fillStyle = '#f4f6fb'; g.fillRect(0, 0, BW, BH);
    g.fillStyle = '#d3dbea'; for (let x = 40; x < BW; x += 40) for (let y = 40; y < BH; y += 40) g.fillRect(x - 1.5, y - 1.5, 3, 3);
    const list = items();
    for (const it of list) draw(it);
    if (!list.length) {
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#94a3b8';
      g.font = '600 58px system-ui, sans-serif'; g.fillText('Whiteboard ' + (page() + 1), BW / 2, BH / 2 - 34);
      g.font = '32px system-ui, sans-serif'; g.fillText(seated ? 'Zeichnen, schreiben, Bilder mit Strg+V einfügen' : 'Klick auf einen Platz: mitmachen', BW / 2, BH / 2 + 40);
    } else { g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillStyle = '#94a3b8'; g.font = '24px system-ui, sans-serif'; g.fillText(`Whiteboard ${page() + 1} von ${PAGES}`, BW - 20, BH - 18); }
    g.textAlign = 'left';
    const sel = selected && st.items.has(selected) && (moving && moving.item.id === selected ? moving.item : patched.get(selected)?.item || st.items.get(selected));
    if (sel && seated && tool === 'select' && (sel.page || 0) === page()) {
      const b = boxes.get(sel.id) || bounds(sel);
      g.save(); g.strokeStyle = '#2563eb'; g.lineWidth = 3; g.setLineDash([12, 8]); g.strokeRect(b[0] - 6, b[1] - 6, b[2] + 12, b[3] + 12); g.setLineDash([]);
      if (resizable(sel)) { g.fillStyle = '#2563eb'; g.fillRect(b[0] + b[2] - 8, b[1] + b[3] - 8, 28, 28); g.strokeStyle = '#fff'; g.strokeRect(b[0] + b[2] - 8, b[1] + b[3] - 8, 28, 28); }
      g.restore();
    }
  }
  function paintWeb() {
    dark();
    const s = shots.get('conf-web');
    if (st.web.open && s && s.bmp) return g.drawImage(s.bmp, WEB_X, 0, 1024 * WEB_K, 640 * WEB_K);
    if (st.web.open) return note('Seite wird geladen …', st.web.url);
    note('Gemeinsamer Browser', c.mayAct() ? 'Adresse unten eingeben – alle sehen die Seite' : 'Noch ist keine Seite geöffnet');
  }
  function paintWindow(id) {
    dark();
    const w = win(id);
    if (!w) return note('Dieses Fenster ist nicht offen', 'Vielleicht wurde es geschlossen oder verborgen');
    g.fillStyle = '#101a30'; g.fillRect(0, 0, BW, 52);
    g.fillStyle = w.kind === 'claude' ? '#ffb38a' : w.kind === 'web' ? '#c9a7ff' : '#6ee7a8'; g.beginPath(); g.arc(28, 26, 9, 0, 7); g.fill();
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#e8eefc'; g.font = '600 28px system-ui, sans-serif'; g.fillText(w.title || id, 50, 28);
    g.textAlign = 'right'; g.fillStyle = w.hidden ? '#ffb4b4' : '#8ea0c4'; g.font = '24px system-ui, sans-serif';
    g.fillText(w.hidden ? 'für Gäste verborgen' : 'nur zum Ansehen', BW - 22, 28); g.textAlign = 'left';
    if (w.kind === 'web') {
      const s = shots.get(id);
      if (s && s.bmp) g.drawImage(s.bmp, (BW - 848 * 1.6) / 2, 52, 848 * 1.6, 848);
      else note('Bild wird geholt …', '');
      return;
    }
    const s = screens.get(id);
    if (!s || !s.rows) return note('Bild wird geholt …', '');
    const cols = w.cols || 118, lines = w.rows || 34, lh = Math.min((BH - 70) / lines, 30), cw = Math.min((BW - 40) / cols, lh * .62), size = Math.floor(Math.min(cw / .602, lh * .92));
    const x0 = (BW - cw * cols) / 2, y0 = 62;
    g.font = `${size}px "DejaVu Sans Mono", "Hack", ui-monospace, monospace`;
    s.rows.forEach((runs, y) => {
      let x = 0;
      for (const [text, fg, bg, bold] of runs) {
        const chars = [...text], px = x0 + x * cw, py = y0 + y * lh;
        if (bg) { g.fillStyle = bg; g.fillRect(px, py, chars.length * cw + .5, lh + .5); }
        g.fillStyle = fg || '#d5deee'; g.font = `${bold ? 'bold ' : ''}${size}px "DejaVu Sans Mono", "Hack", ui-monospace, monospace`;
        chars.forEach((ch, i) => { if (ch !== ' ') g.fillText(ch, px + i * cw, py + lh / 2 + 1); });
        x += chars.length;
      }
    });
    if (s.cursor && s.alive) { g.fillStyle = '#6ee7a8'; g.globalAlpha = .7; g.fillRect(x0 + s.cursor[0] * cw, y0 + s.cursor[1] * lh, cw, lh); g.globalAlpha = 1; }
  }
  /* ------------------------------------------------------------ der Kalender: eine Woche, nur wenn der Gastgeber ihn zeigt. Der Dienst gibt
     Gaesten nur Konferenz-Termine mit Titel und sonst belegte Zeiten (lk/termine.py, week). */
  const DAY_NAME = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const GRID_X = 90, GRID_Y = 150, GRID_W = BW - GRID_X - 24, GRID_H = BH - GRID_Y - 28;
  const two = n => String(n).padStart(2, '0');
  const clockText = d => `${two(d.getHours())}:${two(d.getMinutes())}`;
  let week = null, weekSig = '', weekAt = 0, weekBusy = false, length = 30, hours = [8, 19];
  const cal = () => st.cal || { week: 0, proposal: null, confirmed: null, n: 0 };
  const monday = off => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 + off * 7); return d; };
  const dayOf = (start, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; };
  const weekNo = d => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + 3)); return 1 + Math.floor((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 6048e5); };
  async function fetchWeek() {
    const sig = `${cal().week}:${cal().n}`;
    if (weekBusy || (sig === weekSig && performance.now() - weekAt < 15000)) return;
    weekBusy = true;
    const first = monday(cal().week);
    try {
      const r = await c.room('calendar', { from: first.getTime() / 1000, to: dayOf(first, 7).getTime() / 1000 });
      week = { ...r, off: cal().week }; weekSig = sig; weekAt = performance.now(); dirty(); sync();
    } catch (e) { weekAt = performance.now(); weekSig = sig; }
    weekBusy = false;
  }
  /* die Stunden der Ansicht: 8 bis 19 Uhr, weiter, wenn etwas davor oder danach liegt */
  function span(list, first) {
    let lo = 8, hi = 19;
    for (const e of list) {
      const a = new Date(e.start * 1000), b = new Date(e.end * 1000);
      if (b <= first || a >= dayOf(first, 7) || b - a >= 20 * 36e5) continue;          // ganze Tage dehnen die Ansicht nicht
      if (a.toDateString() !== b.toDateString()) { lo = 0; hi = 24; break; }
      lo = Math.min(lo, a.getHours()); hi = Math.max(hi, b.getHours() + (b.getMinutes() ? 1 : 0));
    }
    return [lo, hi];
  }
  function block(e, first, fill, stroke, lines, dash) {
    for (let i = 0; i < 7; i++) {
      const day = dayOf(first, i), next = dayOf(first, i + 1);
      const a = Math.max(e.start * 1000, day.getTime()), b = Math.min(e.end * 1000, next.getTime());
      if (b <= a) continue;
      const hourOf = t => { if (t >= next.getTime()) return 24; const d = new Date(t); return d.getHours() + d.getMinutes() / 60; };
      const top = clamp(hourOf(a), hours[0], hours[1]), end = clamp(hourOf(b), hours[0], hours[1]);
      const x = GRID_X + i * GRID_W / 7 + 4, y = GRID_Y + (top - hours[0]) / (hours[1] - hours[0]) * GRID_H, w = GRID_W / 7 - 8;
      const h = Math.max(22, (end - top) / (hours[1] - hours[0]) * GRID_H);
      g.save(); g.fillStyle = fill; g.fillRect(x, y, w, h); g.strokeStyle = stroke; g.lineWidth = 3; if (dash) g.setLineDash(dash); g.strokeRect(x, y, w, h);
      g.beginPath(); g.rect(x, y, w, h); g.clip(); g.setLineDash([]);
      g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = '#eef3ff';
      const small = h < 66;                                   // eine Dreiviertelstunde: Titel und Zeit kleiner, je eine Zeile
      let ly = y + (h < 34 ? 2 : small ? 5 : 7);
      lines.forEach((text, k) => {
        g.font = `${k ? 500 : 600} ${k ? (small ? 16 : 19) : small ? 17 : 21}px system-ui, sans-serif`;
        for (const l of k ? [text] : wrap(text, w - 14).slice(0, small ? 1 : 2)) { if (ly < y + h - (small ? 14 : 8)) g.fillText(l, x + 8, ly); ly += k ? 22 : small ? 21 : 25; }
      });
      g.restore();
    }
  }
  function paintCalendar() {
    dark();
    const off = cal().week, first = monday(off), data = week && week.off === off ? week : null;
    const p = cal().proposal, k = cal().confirmed, extra = [p, k].filter(Boolean).map(e => ({ start: e.start, end: e.start + e.minutes * 60 }));
    hours = span([...(data ? [...data.ours, ...data.busy.map(b => ({ start: b[0], end: b[1] }))] : []), ...extra], first);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#e8eefc'; g.font = '600 40px system-ui, sans-serif';
    const last = dayOf(first, 6);
    g.fillText(`Kalender · Woche ${weekNo(first)} · ${two(first.getDate())}.${two(first.getMonth() + 1)}. bis ${two(last.getDate())}.${two(last.getMonth() + 1)}.`, 24, 38);
    g.font = '26px system-ui, sans-serif'; g.fillStyle = data && data.stale ? '#ffcf7a' : '#8ea0c4';
    g.fillText(!data ? 'Wird geladen …' : data.stale ? 'Kalender gerade nicht lesbar – vielleicht nicht aktuell' : !data.set ? 'Ohne verknüpften Kalender: nur Konferenz-Termine' : seated && c.mayAct() ? 'Klick in eine freie Zeit: Folgetermin vorschlagen' : 'Folgetermin gemeinsam finden', 24, 82);
    const col = GRID_W / 7, now = new Date();
    for (let i = 0; i < 7; i++) {
      const d = dayOf(first, i), today = d.toDateString() === now.toDateString();
      if (i > 4) { g.fillStyle = '#0d1526'; g.fillRect(GRID_X + i * col, GRID_Y, col, GRID_H); }
      g.textAlign = 'center'; g.fillStyle = today ? '#c4b5fd' : '#b9c8e6'; g.font = `${today ? 700 : 500} 28px system-ui, sans-serif`;
      g.fillText(`${DAY_NAME[i]} ${two(d.getDate())}.${two(d.getMonth() + 1)}.`, GRID_X + i * col + col / 2, GRID_Y - 24);
    }
    g.strokeStyle = '#1d2b4a'; g.lineWidth = 2; g.beginPath();
    for (let i = 0; i <= 7; i++) { g.moveTo(GRID_X + i * col, GRID_Y); g.lineTo(GRID_X + i * col, GRID_Y + GRID_H); }
    const n = hours[1] - hours[0];
    for (let h = 0; h <= n; h++) { const y = GRID_Y + h / n * GRID_H; g.moveTo(GRID_X, y); g.lineTo(GRID_X + GRID_W, y); }
    g.stroke();
    g.textAlign = 'right'; g.fillStyle = '#7f93ba'; g.font = '22px system-ui, sans-serif';
    for (let h = 0; h < n; h += n > 14 ? 2 : 1) g.fillText(`${two(hours[0] + h)}:00`, GRID_X - 12, GRID_Y + h / n * GRID_H + 2);
    const when = (a, b) => `${clockText(new Date(a * 1000))}–${clockText(new Date(b * 1000))}`;
    if (data) {
      for (const [a, b] of data.busy) block({ start: a, end: b }, first, '#27324d', '#3c4a6e', ['belegt']);
      for (const e of data.ours) if (!(k && Math.abs(e.start - k.start) < 61)) block(e, first, '#3b2a78', '#a78bfa', [e.title, when(e.start, e.end)]);
    }
    if (k) block({ start: k.start, end: k.start + k.minutes * 60 }, first, '#14532d', '#6ee7a8', ['✓ ' + k.title, when(k.start, k.start + k.minutes * 60)]);
    if (p) block({ start: p.start, end: p.start + p.minutes * 60 }, first, '#6ee7a833', '#6ee7a8', [p.by + ' schlägt vor', when(p.start, p.start + p.minutes * 60)], [10, 7]);
    const at = now.getHours() + now.getMinutes() / 60;
    if (off === 0 && at > hours[0] && at < hours[1]) {
      const x = GRID_X + (now.getDay() + 6) % 7 * col, y = GRID_Y + (at - hours[0]) / n * GRID_H;
      g.strokeStyle = '#f87171'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + col, y); g.stroke();
    }
    g.textAlign = 'left';
  }
  /* ein Klick ins Raster schlaegt diese halbe Stunde vor */
  function calendarClick(p) {
    if (!c.mayAct() || p[0] < GRID_X || p[0] >= GRID_X + GRID_W || p[1] < GRID_Y || p[1] >= GRID_Y + GRID_H) return;
    const d = dayOf(monday(cal().week), Math.floor((p[0] - GRID_X) / (GRID_W / 7)));
    const t = Math.floor((hours[0] + (p[1] - GRID_Y) / GRID_H * (hours[1] - hours[0])) * 2) / 2;
    d.setHours(Math.floor(t), t % 1 * 60, 0, 0);
    if (d.getTime() < Date.now() - 6e5) return c.toast('Diese Zeit ist schon vorbei.', 'err');
    propose(d.getTime() / 1000);
  }
  const calAct = async (op, extra) => { try { await c.act(op, extra); } catch (e) { c.toast(e.message, 'err'); } };
  const propose = start => calAct('cal_propose', { start, minutes: length });

  const same = (a, b) => a.surface === b.surface && (a.surface !== 'board' || (a.page || 0) === (b.page || 0)) && (a.surface !== 'window' || a.window === b.window);
  function paintPointers() {
    if (shown().surface !== 'board' || !same(shown(), st.view)) return;    // der Zeiger gehoert auf die Tafel, die alle sehen: nicht auf Web oder Fenster
    for (const p of c.others()) if (p.pointer) {
      const [x, y] = p.pointer;
      g.save(); g.shadowColor = p.color; g.shadowBlur = 28; g.fillStyle = p.color; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill(); g.shadowBlur = 0; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
      g.font = '600 24px system-ui, sans-serif'; const w = g.measureText(p.name).width + 20, lx = Math.min(x + 18, BW - w - 4), ly = Math.min(y + 14, BH - 40);
      g.fillStyle = 'rgba(10,16,30,.9)'; g.fillRect(lx, ly, w, 34); g.fillStyle = p.color; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(p.name, lx + 10, ly + 18); g.restore();
    }
  }
  function paint() {
    if (c.GUEST && st.paused) { dark(); note('Die Übertragung ist pausiert', 'Gleich geht es weiter'); }
    else {
      const v = shown();
      if (v.surface === 'web') paintWeb(); else if (v.surface === 'window') paintWindow(v.window); else if (v.surface === 'kalender') paintCalendar(); else paintBoard();
      paintPointers();
    }
    version++;
  }

  /* ------------------------------------------------------------ Umschalten: Whiteboard 1-4, Web, die Fenster des Gastgebers */
  const surfaces = () => [...Array.from({ length: PAGES }, (_, i) => ({ surface: 'board', page: i, window: null, label: 'Whiteboard ' + (i + 1) })),
    { surface: 'web', page: 0, window: null, label: 'Web' },
    ...((st.me && st.me.host) || st.view.surface === 'kalender' ? [{ surface: 'kalender', page: 0, window: null, label: 'Kalender' }] : []),     // nur der Gastgeber blendet ihn ein
    ...st.windows.map(w => ({ surface: 'window', page: 0, window: w.id, label: w.title || w.id, kind: w.kind, off: w.hidden }))];
  async function go(v) {
    const view = { surface: v.surface, page: v.page || 0, window: v.window || null };
    closeEditor(); selected = null; asking = false; blurWeb();
    own = view;
    const hostsOnly = !(st.me && st.me.host) && (view.surface === 'kalender' || st.view.surface === 'kalender');     // Gaeste schalten den nicht um
    if (c.prefs.forAll && c.mayAct() && !hostsOnly) {
      following = true; st.view = { ...view, by: st.me && st.me.id }; c.emit();
      try { await c.act('view', { view }); } catch (e) { c.toast(e.message, 'err'); }
    } else { following = same(view, st.view); c.emit(); }
  }
  function step(d) { const list = surfaces().filter(v => v.surface !== 'kalender' || same(v, shown())), at = Math.max(0, list.findIndex(v => same(v, shown()))); go(list[(at + d + list.length) % list.length]); }

  /* ------------------------------------------------------------ Elemente anlegen, aendern, loeschen */
  async function add(item) {
    const tmp = { ...item, page: item.page ?? page() };
    pending.push(tmp); dirty();
    try {
      const r = await c.act('add', { item: tmp });
      tmp.id = r.id; tmp.rev = r.rev; if (r.id) mine.push(r.id);
    } catch (e) { pending = pending.filter(q => q !== tmp); c.toast(e.message, 'err'); }
    dirty();
  }
  async function del(id) {
    if (hidden.has(id)) return;
    hidden.set(id, null); dirty();
    try { const r = await c.act('del', { id }); hidden.set(id, r.rev); } catch (e) { hidden.delete(id); c.toast(e.message, 'err'); }
  }
  async function patch(item, p) {
    const e = { item: { ...item, ...p }, rev: null }; patched.set(item.id, e); dirty();
    try { const r = await c.act('update', { id: item.id, patch: p }); e.rev = r.rev; } catch (x) { patched.delete(item.id); c.toast(x.message, 'err'); }
    dirty();
  }
  const undo = () => { while (mine.length) { const id = mine.pop(); if (st.items.has(id) || pending.some(q => q.id === id)) return del(id); } c.toast('Nichts Eigenes mehr zum Zurücknehmen.'); };
  async function clearPage() {
    asking = false; const n = page();
    try { await c.act('clear', { page: n }); } catch (e) { c.toast(e.message, 'err'); }
    sync();
  }

  /* ------------------------------------------------------------ Bilder einfuegen */
  let dropped = 0;
  async function addImage(blob, at) {
    if (!c.mayAct()) return;
    const goal = page();
    let bmp;
    try { bmp = await createImageBitmap(blob); } catch (e) { return c.toast('Dieses Bild lässt sich nicht lesen (PNG, JPEG, GIF oder WebP).', 'err'); }
    let data = blob;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(blob.type) || blob.size > 4.5e6 || Math.max(bmp.width, bmp.height) > 2400) {
      const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height)), small = el('canvas'); small.width = Math.round(bmp.width * k); small.height = Math.round(bmp.height * k);
      small.getContext('2d').drawImage(bmp, 0, 0, small.width, small.height);
      const as = (type, q) => new Promise(r => small.toBlob(r, type, q));
      data = await as(blob.type === 'image/png' ? 'image/png' : 'image/jpeg', .9);
      if (data && data.size > 4.5e6) data = await as('image/jpeg', .82);
    }
    if (!data) return c.toast('Das Bild ließ sich nicht verkleinern.', 'err');
    const t = c.toast('Bild wird hochgeladen …', '', [], 0);
    try {
      const id = await c.upload(data);
      images.set(id, bmp);
      const k = Math.min(1, 900 / bmp.width, 620 / bmp.height), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k), off = (dropped++ % 6) * 30;
      const x = Math.round(clamp((at ? at[0] : BW / 2 + off) - w / 2, 0, BW - w)), y = Math.round(clamp((at ? at[1] : BH / 2 + off) - h / 2, 0, BH - h));
      await add({ type: 'image', x, y, w, h, image: id, page: goal });
    } catch (e) { c.toast('Bild nicht hochgeladen: ' + e.message, 'err'); }
    t.remove();
  }

  /* ------------------------------------------------------------ Maus auf der Flaeche */
  const point = e => { const r = cv.getBoundingClientRect(); return [Math.round(clamp((e.clientX - r.left) / r.width * BW, 0, BW - 1)), Math.round(clamp((e.clientY - r.top) / r.height * BH, 0, BH - 1))]; };
  const resizable = it => it.type === 'image' || it.type === 'note';
  const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l, 0, 1); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
  /* das oberste Element unter dem Zeiger */
  function hit(p) {
    const list = items().filter(i => i.id);
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i], slack = (it.width || 6) / 2 + 12, b = boxes.get(it.id) || bounds(it);
      if (it.type === 'stroke') { if (it.pts.length === 1 ? Math.hypot(p[0] - it.pts[0][0], p[1] - it.pts[0][1]) < slack : it.pts.some((q, k) => k && segDist(p, it.pts[k - 1], q) < slack)) return it; }
      else if (it.type === 'line') { if (segDist(p, it.a, it.b) < slack) return it; }
      else if (it.type === 'rect') { const [x, y, w, h] = b; if ([[[x, y], [x + w, y]], [[x + w, y], [x + w, y + h]], [[x + w, y + h], [x, y + h]], [[x, y + h], [x, y]]].some(([a, z]) => segDist(p, a, z) < slack)) return it; }
      else if (it.type === 'ellipse') { const [x, y, w, h] = b, rx = w / 2 || 1, ry = h / 2 || 1, d = Math.hypot((p[0] - x - rx) / rx, (p[1] - y - ry) / ry); if (Math.abs(d - 1) * Math.min(rx, ry) < slack) return it; }
      else if (p[0] >= b[0] - 6 && p[0] <= b[0] + b[2] + 6 && p[1] >= b[1] - 6 && p[1] <= b[1] + b[3] + 6) return it;
    }
    return null;
  }
  const shift = (it, dx, dy) => it.pts ? { pts: it.pts.map(q => [q[0] + dx, q[1] + dy]) } : it.a ? { a: [it.a[0] + dx, it.a[1] + dy], b: [it.b[0] + dx, it.b[1] + dy] } : { x: it.x + dx, y: it.y + dy };

  cv.addEventListener('pointerdown', e => {
    if (!seated || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    if (document.activeElement && document.activeElement !== keys && document.activeElement.blur) document.activeElement.blur();
    const v = shown(), p = point(e);
    if (v.surface === 'web') return webDown(e, p);
    if (v.surface === 'kalender') return calendarClick(p);
    if (v.surface !== 'board' || !c.mayAct()) return;
    if (editor) { commit(); return; }
    cv.setPointerCapture(e.pointerId);
    const color = INK[ink], w = WIDTHS[width];
    if (tool === 'pen' || tool === 'marker') cur = { type: 'stroke', color, width: tool === 'marker' ? w * 4 : w, ...(tool === 'marker' ? { alpha: .35 } : {}), pts: [p], page: page() };
    else if (tool === 'line' || tool === 'rect' || tool === 'ellipse') cur = { type: tool, color, width: w, a: p, b: p, page: page() };
    else if (tool === 'text' || tool === 'note') openEditor(tool, p);
    else if (tool === 'eraser') { erasing = true; const it = hit(p); if (it) del(it.id); }
    else if (tool === 'select') {
      const sel = selected && items().find(i => i.id === selected), b = sel && (boxes.get(sel.id) || bounds(sel));
      if (sel && resizable(sel) && p[0] >= b[0] + b[2] - 14 && p[0] <= b[0] + b[2] + 30 && p[1] >= b[1] + b[3] - 14 && p[1] <= b[1] + b[3] + 30) moving = { from: p, start: sel, item: sel, size: true };
      else { const it = hit(p); selected = it ? it.id : null; if (it) moving = { from: p, start: it, item: it }; }
      sync();
    }
    dirty();
  });
  cv.addEventListener('pointermove', e => {
    if (!seated) return;
    const v = shown(), p = point(e);
    if (tool === 'laser' && v.surface === 'board' && c.mayAct()) { if (!laser) c.poke(); laser = p; dirty(); }
    if (v.surface === 'web') return webMove(p);
    if (cur) {
      if (cur.pts) {
        const last = cur.pts[cur.pts.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 3) cur.pts.push(p);
        if (cur.pts.length >= 1000) { const done = cur; cur = { ...cur, pts: [p] }; add(done); }
      } else cur.b = p;
      dirty();
    } else if (erasing) { const it = hit(p); if (it) del(it.id); }
    else if (moving) {
      const dx = p[0] - moving.from[0], dy = p[1] - moving.from[1], s = moving.start;
      if (moving.size) {
        const b = bounds(s), w = Math.round(clamp(b[2] + dx, 80, BW)), h = s.type === 'image' ? Math.round(w * s.h / s.w) : Math.round(clamp(b[3] + dy, 60, BH));
        moving.patch = { w, h };
      } else moving.patch = shift(s, dx, dy);
      moving.item = { ...s, ...moving.patch };
      patched.set(s.id, { item: moving.item, rev: null }); dirty();
    }
  });
  const up = e => {
    if (shown().surface === 'web') return webUp(e);
    erasing = false;
    if (cur) {
      const done = cur; cur = null;
      if (!done.a || Math.hypot(done.b[0] - done.a[0], done.b[1] - done.a[1]) > 4) add(done); else dirty();
    }
    if (moving) {
      const m = moving; moving = null;
      if (m.patch && JSON.stringify(m.item) !== JSON.stringify(m.start)) patch(m.start, m.patch); else patched.delete(m.start.id);
      dirty();
    }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (laser) { laser = null; dirty(); c.poke(); } });
  cv.addEventListener('dblclick', e => {
    if (!seated || shown().surface !== 'board' || !c.mayAct() || tool !== 'select') return;
    const it = hit(point(e)); if (it && (it.type === 'text' || it.type === 'note')) openEditor(it.type, [it.x, it.y], it);
  });
  cv.addEventListener('wheel', e => { if (seated && shown().surface === 'web') { e.preventDefault(); const p = webPoint(point(e)); if (p && c.mayAct()) webSend({ t: 'wheel', ...p, dx: e.deltaX, dy: e.deltaY }); } }, { passive: false });

  /* ------------------------------------------------------------ Text und Notizen tippen */
  let editor = null;
  function openEditor(type, p, old) {
    closeEditor();
    const box = el('textarea', 'konf-edit ' + type); box.maxLength = 500; box.value = old ? old.text : ''; box.placeholder = type === 'note' ? 'Notiz … (Eingabe: fertig)' : 'Text … (Eingabe: fertig)';
    const k = cv.clientWidth / BW, x = old ? old.x : Math.min(p[0], BW - 320), y = old ? old.y : Math.min(p[1], BH - (type === 'note' ? 220 : 80));
    const fs = type === 'note' ? 34 : textSize(old || { width: WIDTHS[width] });
    Object.assign(box.style, { left: x * k + 'px', top: y * k + 'px', width: (type === 'note' ? (old && old.w || 300) : Math.min(700, BW - x)) * k + 'px', height: (type === 'note' ? (old && old.h || 220) : fs * 3.2) * k + 'px', fontSize: Math.max(12, fs * k) + 'px' });
    box.style.color = type === 'note' ? '#1f2937' : (old ? old.color : INK[ink]);
    if (type === 'note') box.style.background = old && old.color || PAPER[ink];
    editor = { box, type, x, y, old };
    boardBox.appendChild(box);
    box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeEditor(); } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); } });
    box.addEventListener('blur', () => { if (editor && editor.box === box) commit(); });
    setTimeout(() => box.focus(), 0);
  }
  function commit() {
    if (!editor) return;
    const { box, type, x, y, old } = editor, text = box.value.replace(/\s+$/, '');
    closeEditor();
    if (old) { if (!text) del(old.id); else if (text !== old.text) patch(old, { text }); return; }
    if (!text) return;
    if (type === 'note') add({ type, x, y, w: 300, h: 220, text, color: PAPER[ink] }); else add({ type, x, y, text, color: INK[ink], width: WIDTHS[width] });
  }
  function closeEditor() { if (!editor) return; const b = editor.box; editor = null; b.remove(); }

  /* ------------------------------------------------------------ der gemeinsame Browser: Maus und Tasten gehen an den Dienst */
  const keys = el('textarea', 'konf-keys'); keys.setAttribute('autocomplete', 'off'); keys.spellcheck = false; keys.setAttribute('aria-label', 'Tastatur für die Seite');
  let queue = [], sending = false, held = false, movedAt = 0;
  const webPoint = p => { const x = (p[0] - WEB_X) / WEB_K, y = p[1] / WEB_K; return x < 0 || y < 0 || x >= 1024 || y >= 640 ? null : { x: Math.round(x), y: Math.round(y) }; };
  function webSend(ev) {
    const last = queue[queue.length - 1];
    if (ev.t === 'move' && last && last.t === 'move') queue[queue.length - 1] = ev; else queue.push(ev);
    webFlush();
  }
  async function webFlush() {
    if (sending) return;
    sending = true;
    while (queue.length) { const events = queue.splice(0, 64); try { await c.room('web', { action: 'input', events }); } catch (e) { queue = []; c.toast(e.message, 'err'); } }
    sending = false;
  }
  function webDown(e, p) {
    const q = webPoint(p); if (!q || !c.mayAct() || !st.web.open) return;
    cv.setPointerCapture(e.pointerId); held = true; keys.focus({ preventScroll: true }); sync();
    webSend({ t: 'move', ...q }); webSend({ t: 'down', ...q, n: Math.min(3, e.detail || 1) });
  }
  function webUp(e) { if (!held) return; held = false; webSend({ t: 'up', ...(webPoint(point(e)) || { x: 0, y: 0 }), n: Math.min(3, e.detail || 1) }); }
  function webMove(p) { const now = performance.now(), q = webPoint(p); if (!q || !c.mayAct() || !st.web.open || now - movedAt < 60) return; movedAt = now; webSend({ t: 'move', ...q, held }); }
  const blurWeb = () => { if (document.activeElement === keys) keys.blur(); };
  keys.addEventListener('focus', () => sync()); keys.addEventListener('blur', () => sync());
  keys.addEventListener('input', () => { if (keys.value && c.mayAct()) webSend({ t: 'text', text: keys.value.slice(0, 20000) }); keys.value = ''; });
  keys.addEventListener('paste', e => { const t = e.clipboardData && e.clipboardData.getData('text'); e.preventDefault(); if (t && c.mayAct()) webSend({ t: 'text', text: t.slice(0, 20000) }); });
  function webKey(e, down) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;      // Einfuegen kommt als "paste" an
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); if (down) { addr.focus(); addr.select(); } return; }
    if (e.key === 'Dead' || e.key === 'Process') return;                     // Tottasten: die Zeichen kommen ueber "input"
    const altgr = e.getModifierState && e.getModifierState('AltGraph');
    const mods = altgr ? 0 : (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
    e.preventDefault();
    webSend({ t: 'key', down, key: e.key, code: e.code, kc: e.keyCode & 255, mods });
  }
  async function web(body) { try { await c.room('web', body); c.poke(); } catch (e) { c.toast(e.message, 'err'); } }
  function goUrl() {
    let url = addr.value.trim(); if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    addr.blur(); web(st.web.open ? { action: 'nav', nav: 'goto', url } : { action: 'open', url });
  }

  /* ------------------------------------------------------------ Bild des Browsers und der Terminals holen, solange man es sieht */
  let shotAbort = null;
  const wanted = () => {
    const v = shown();
    if (c.GUEST && st.paused) return null;
    if (v.surface === 'web') return st.web.open ? { id: 'conf-web', pic: true } : null;
    if (v.surface === 'window') { const w = win(v.window); return w ? { id: w.id, pic: w.kind === 'web' } : null; }
    return null;
  };
  let wantKey = '';
  /* den Kalender nachladen, solange man ihn sieht */
  setInterval(() => { if (st.active && (seated || near) && !document.hidden && shown().surface === 'kalender' && !(c.GUEST && st.paused)) fetchWeek(); else if (!st.active) { week = null; weekSig = ''; } }, 700);

  async function media() {
    for (;;) {
      const w = st.active && (seated || near) && !document.hidden ? wanted() : null;
      if (!w) { await sleep(st.active ? 250 : 1000); continue; }
      const ac = shotAbort = new AbortController();
      try {
        if (w.pic) {
          const s = shots.get(w.id) || { seq: 0 }; shots.set(w.id, s);
          const r = await c.frames({ [w.id]: s.seq }, .4);
          for (const f of r.frames) {
            const t = shots.get(f.id) || { seq: 0 }; shots.set(f.id, t); t.seq = f.seq;
            const bmp = await createImageBitmap(new Blob([f.bytes], { type: 'image/jpeg' }));
            if (t.bmp) t.bmp.close(); t.bmp = bmp; dirty();
          }
          for (const id of r.gone) shots.delete(id);
          await sleep(near && !seated ? 500 : 50);
        } else {
          const s = screens.get(w.id) || { seq: 0 }; screens.set(w.id, s);
          const r = await c.room('screen', { id: w.id, seq: s.rows ? s.seq : 0, wait: 1.2 }, { signal: ac.signal });
          s.seq = r.seq; s.alive = r.alive;
          if (r.rows) { s.rows = r.rows; s.cursor = r.cursor; dirty(); }
          await sleep(near && !seated ? 800 : 60);
        }
      } catch (e) { if (e.name !== 'AbortError') await sleep(900); }
    }
  }

  /* ------------------------------------------------------------ Bedienoberflaeche rund um die Flaeche */
  const root = el('div'); root.id = 'konf-room'; root.hidden = true;
  const top = el('div', 'konf-top'), tabs = el('div', 'konf-tabs'), right = el('div', 'konf-right');
  const followB = button('konf-tg', 'Anzeigen, was die Vortragenden zeigen', () => { following = !following; if (!following) own = { ...st.view }; closeEditor(); sync(); dirty(); }, null, 'Folgen');
  const allB = button('konf-tg', 'Wenn du umschaltest, sehen es alle', () => { c.setForAll(!c.prefs.forAll); if (c.prefs.forAll && c.mayAct() && !following) go(own); }, null, 'Für alle zeigen');
  const sideB = button('konf-tg', 'Teilnehmer und Chat ein- oder ausblenden', () => { sideOpen = !sideOpen; localStorage.setItem('lk.konf.side', sideOpen ? '1' : '0'); sync(); }, null, 'Leute & Chat');
  right.append(followB, allB, sideB, button('konf-tg auf', 'Aufstehen (Esc oder Rechtsklick)', () => c.stand(), null, 'Aufstehen'));
  top.append(tabs, right);
  const boardBox = el('div', 'konf-board'), badge = el('div', 'konf-badge'); badge.hidden = true;
  boardBox.append(cv, badge, keys);
  const tools = el('div', 'konf-tools');
  const drawBar = el('div', 'konf-bar'), webBar = el('div', 'konf-bar web'), winBar = el('div', 'konf-bar'), lockBar = el('div', 'konf-bar info'), askBar = el('div', 'konf-bar ask');
  const toolB = TOOLS.map(([id, title, icon]) => { const b = button('konf-t', title, () => { commit(); tool = id; selected = null; laser = null; sync(); dirty(); }, icon); b.dataset.t = id; return b; });
  const inkB = INK.map((color, i) => { const b = button('konf-ink', INK_NAME[i], () => { ink = i; sync(); }); b.style.setProperty('--ink', color); return b; });
  const widthB = WIDTHS.map((w, i) => { const b = button('konf-w', ['Dünn', 'Mittel', 'Dick'][i], () => { width = i; sync(); }, `<i style="height:${w}px"></i>`); return b; });
  const file = el('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/gif,image/webp'; file.hidden = true;
  file.addEventListener('change', () => { for (const f of file.files) addImage(f); file.value = ''; });
  const sep = () => el('span', 'konf-sep');
  drawBar.append(...toolB, sep(), ...inkB, sep(), ...widthB, sep(),
    button('konf-t', 'Bild einfügen (auch mit Strg+V oder durch Hereinziehen)', () => file.click(), svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 18l5-5 3 3 3-3 3 3"/>')),
    button('konf-t', 'Eigenes letztes Element zurücknehmen (Strg+Z)', undo, svg('<path d="M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -3)"/>')),
    button('konf-t', 'Seite leeren …', () => { asking = true; sync(); }, svg('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>')), file);
  const askText = el('span');
  askBar.append(askText, button('konf-tg rot', 'Alles auf dieser Seite löschen', clearPage, null, 'Seite leeren'), button('konf-tg', 'Nichts löschen', () => { asking = false; sync(); }, null, 'Abbrechen'));
  const addr = el('input'); addr.type = 'text'; addr.placeholder = 'Adresse eingeben, z. B. de.wikipedia.org'; addr.autocomplete = 'off'; addr.spellcheck = false;
  addr.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); goUrl(); } else if (e.key === 'Escape') addr.blur(); });
  const webClose = button('konf-tg', 'Seite schließen', () => web({ action: 'close' }), null, 'Schließen');
  webBar.append(button('konf-t', 'Zurück', () => web({ action: 'nav', nav: 'back' }), svg('<path d="M15 5l-7 7 7 7"/>')), button('konf-t', 'Vor', () => web({ action: 'nav', nav: 'forward' }), svg('<path d="M9 5l7 7-7 7"/>')),
    button('konf-t', 'Neu laden', () => web({ action: 'nav', nav: 'reload' }), svg('<path d="M20 11a8 8 0 1 0-2.5 6M20 4v7h-7"/>')), addr, button('konf-tg haupt', 'Seite öffnen', goUrl, null, 'Öffnen'), webClose);
  const winText = el('span'), winHide = button('konf-tg', 'Dieses Fenster für Gäste verbergen oder zeigen', () => { const w = win(shown().window); if (w) c.act('hide', { window: w.id, hidden: !w.hidden }).then(() => c.refreshWindows(true)).catch(e => c.toast(e.message, 'err')); }, null, 'Verbergen');
  winBar.append(winText, winHide);
  const calBar = el('div', 'konf-bar kal'), calText = el('span'), calTitle = el('input'), calLen = el('select');
  calTitle.type = 'text'; calTitle.value = 'Folgetermin'; calTitle.maxLength = 80; calTitle.setAttribute('aria-label', 'Titel des Folgetermins');
  calTitle.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Enter') calTitle.blur(); });
  for (const m of [15, 30, 45, 60, 90, 120]) { const o = el('option', null, m + ' min'); o.value = m; o.selected = m === length; calLen.appendChild(o); }
  calLen.setAttribute('aria-label', 'Dauer'); calLen.addEventListener('change', () => { length = +calLen.value; const p = cal().proposal; if (p) propose(p.start); calLen.blur(); });
  const turn = d => () => calAct('cal_week', { week: clamp(cal().week + d, -1, 8) });
  const calBack = button('konf-t', 'Eine Woche zurück', turn(-1), svg('<path d="M15 5l-7 7 7 7"/>')), calOn = button('konf-t', 'Eine Woche weiter', turn(1), svg('<path d="M9 5l7 7-7 7"/>'));
  const calToday = button('konf-tg', 'Zur laufenden Woche', () => calAct('cal_week', { week: 0 }), null, 'Heute');
  const calOk = button('konf-tg haupt', 'Diesen Vorschlag als Folgetermin festlegen', () => { const p = cal().proposal; if (p) calAct('cal_confirm', { title: calTitle.value.trim(), start: p.start, minutes: p.minutes }); }, null, 'Bestätigen');
  const calNo = button('konf-tg', 'Vorschlag zurücknehmen', () => calAct('cal_propose', { start: null }), null, 'Verwerfen');
  const calPlan = el('span', 'konf-plan-slot');
  const calFile = button('konf-tg', 'Kalenderdatei des bestätigten Termins herunterladen', async () => {
    const k = cal().confirmed; if (!k) return;
    if (st.me && st.me.host) return c.calendarFile(k);
    try {
      const blob = new Blob([await c.room('cal_ics', {}, { binary: true })], { type: 'text/calendar' }), a = el('a'), url = URL.createObjectURL(blob);
      a.href = url; a.download = 'folgetermin.ics'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) { c.toast(e.message, 'err'); }
  }, null, 'Termin als Datei');
  calBar.append(calBack, calToday, calOn, calLen, calText, calTitle, calOk, calNo, calPlan, calFile);
  let planFor = null;
  function syncCalendar(v) {
    const host = st.me && st.me.host, may = c.mayAct(), k = cal().confirmed, p = cal().proposal, live = st.view.surface === 'kalender';
    calBack.disabled = !may || !live || cal().week <= -1; calOn.disabled = !may || !live || cal().week >= 8; calToday.disabled = !may || !live || cal().week === 0;
    calLen.hidden = !may || !live;
    calTitle.hidden = calOk.hidden = !(host && p && live); calNo.hidden = !(may && p && live); calFile.hidden = !k;
    calText.textContent = !live ? 'Nur du siehst den Kalender – „Für alle zeigen“ blendet ihn ein.' : p ? (host ? '' : `Vorschlag von ${p.by} – der Gastgeber bestätigt.`) : k ? 'Festgelegt.' : '';
    calText.hidden = !calText.textContent;
    const want = host && k ? k.id : null;
    if (want !== planFor) {
      planFor = want; calPlan.textContent = '';
      if (want) calPlan.append(c.planLink(k, 'In Outlook planen', 'office', 'konf-knopf'), c.planLink(k, 'Outlook.com', 'live', 'konf-leise'));
    }
    calPlan.hidden = !want;
    calFile.querySelector('span').textContent = host ? 'Kalenderdatei' : 'Termin als Datei';
  }
  tools.append(drawBar, webBar, winBar, lockBar, calBar, askBar);
  const side = el('aside', 'konf-side'), people = el('div', 'konf-people'), chat = c.chatView();
  side.append(el('h4', null, 'Im Raum'), people, el('h4', null, 'Chat'), chat);
  root.append(top, boardBox, tools, side);
  let sideOpen = innerWidth >= 900 && localStorage.getItem('lk.konf.side') !== '0', tabSig = '', peopleSig = '';

  function sync() {
    if (!seated) return;
    const v = shown(), may = c.mayAct(), w = v.surface === 'window' ? win(v.window) : null;
    const list = surfaces(), sig = list.map(t => t.label + t.surface + t.window + t.off).join('|') + '#' + list.findIndex(t => same(t, v)) + '#' + list.findIndex(t => same(t, st.view));
    if (sig !== tabSig) {
      tabSig = sig; tabs.textContent = '';
      for (const t of list) {
        const b = button('konf-tab' + (same(t, v) ? ' on' : '') + (same(t, st.view) ? ' live' : '') + (t.surface === 'window' ? ' fenster ' + t.kind : '') + (t.off ? ' off' : ''), same(t, st.view) ? 'Das sehen gerade alle' : t.label, () => go(t), null, t.label);
        tabs.appendChild(b);
        if (same(t, v)) requestAnimationFrame(() => b.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      }
    }
    followB.classList.toggle('on', following); allB.classList.toggle('on', c.prefs.forAll); allB.disabled = !may; sideB.classList.toggle('on', sideOpen);
    side.hidden = !sideOpen; root.classList.toggle('side', sideOpen);
    const board = v.surface === 'board', isWeb = v.surface === 'web', isCal = v.surface === 'kalender';
    calBar.hidden = !isCal; if (isCal) { syncCalendar(v); fetchWeek(); }
    drawBar.hidden = !(board && may && !asking); askBar.hidden = !(board && may && asking); webBar.hidden = !(isWeb && may); winBar.hidden = v.surface !== 'window'; lockBar.hidden = may || v.surface === 'window' || isCal;
    lockBar.textContent = st.paused ? 'Die Übertragung ist pausiert.' : st.locked ? 'Gerade zeichnet und bedient nur der Gastgeber – du schaust zu.' : 'Einen Moment, dein Platz wird reserviert …';
    askText.textContent = `Alles auf Whiteboard ${page() + 1} löschen, auch von anderen?`;
    toolB.forEach(b => b.classList.toggle('on', b.dataset.t === tool)); inkB.forEach((b, i) => b.classList.toggle('on', i === ink)); widthB.forEach((b, i) => b.classList.toggle('on', i === width));
    cv.style.cursor = !may || v.surface === 'window' ? 'default' : isWeb ? 'default' : { select: 'default', text: 'text', laser: 'none', eraser: 'cell' }[tool] || 'crosshair';
    if (isWeb) { if (document.activeElement !== addr) addr.value = st.web.url || ''; webClose.hidden = !st.web.open; }
    if (v.surface === 'window') {
      const hostSide = st.me && st.me.host;
      winText.textContent = !w ? 'Dieses Fenster gibt es nicht mehr.' : hostSide ? (w.hidden ? 'Nur du siehst dieses Fenster hier.' : 'Alle im Raum lesen mit. Bedient wird es in deinem Arbeitsplatz.') : 'Nur zum Ansehen – bedient wird dieses Fenster vom Gastgeber.';
      winHide.hidden = !(hostSide && w); if (w) winHide.querySelector('span').textContent = w.hidden ? 'Für Gäste zeigen' : 'Für Gäste verbergen';
    }
    const presenter = !following && !same(v, st.view) ? c.person(st.view.by) : null;
    badge.hidden = !(isWeb && may && document.activeElement === keys) && !presenter;
    badge.textContent = isWeb && document.activeElement === keys ? 'Tasten gehen in die Seite' : presenter ? `Du schaust selbst – ${presenter.name} zeigt gerade etwas anderes` : '';
    if (!isWeb) blurWeb();
    const rows = st.people.map(p => [p.id, p.name, p.seat, p.at, p.color].join(',')).join(';');
    if (rows !== peopleSig) { peopleSig = rows; people.textContent = ''; for (const p of st.people) people.appendChild(c.peopleRow(p)); }
    chat.sync();
  }

  /* ------------------------------------------------------------ Tasten auf dem Platz: A/D schalten um, Esc steht auf */
  const typingIn = t => t && t.matches && t.matches('input,textarea');
  window.addEventListener('keydown', e => {
    if (!seated) return;
    if (e.key === 'Escape') { if (typingIn(e.target) && e.target !== keys) return; e.preventDefault(); e.stopImmediatePropagation(); c.stand(); return; }
    if (e.target === keys) { e.stopImmediatePropagation(); if (c.mayAct()) webKey(e, true); return; }
    if (typingIn(e.target)) return;                             // Chat, Adresse, Notiz: die Karte nimmt solche Felder selbst aus
    e.stopImmediatePropagation();
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && c.mayAct()) { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.code === 'KeyD' || e.code === 'ArrowRight') { e.preventDefault(); step(1); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && c.mayAct()) { e.preventDefault(); del(selected); selected = null; }
    else if (e.code === 'Space') e.preventDefault();
  }, true);
  window.addEventListener('keyup', e => { if (seated && e.target === keys) { e.stopImmediatePropagation(); if (c.mayAct()) webKey(e, false); } }, true);
  window.addEventListener('paste', e => {
    if (!seated || shown().surface !== 'board' || typingIn(e.target) || !c.mayAct()) return;
    const files = [...(e.clipboardData && e.clipboardData.items || [])].filter(i => i.kind === 'file' && /^image\//.test(i.type)).map(i => i.getAsFile()).filter(Boolean);
    if (!files.length) return;
    e.preventDefault(); e.stopImmediatePropagation();
    files.forEach(f => addImage(f));
  }, true);
  root.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); root.classList.add('drop'); } });
  root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); });
  root.addEventListener('drop', e => {
    e.preventDefault(); root.classList.remove('drop');
    if (shown().surface !== 'board' || !c.mayAct()) return c.toast('Bilder gehören auf ein Whiteboard.', 'err');
    const files = [...e.dataTransfer.files].filter(f => /^image\//.test(f.type));
    if (!files.length) return c.toast('Nur Bilder (PNG, JPEG, GIF, WebP).', 'err');
    const r = cv.getBoundingClientRect(), at = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom ? point(e) : null;
    files.forEach(f => addImage(f, at));
  });
  root.addEventListener('contextmenu', e => { if (typingIn(e.target) && e.target !== keys) return; e.preventDefault(); e.stopPropagation(); c.stand(); });
  for (const ev of ['click', 'pointerdown', 'dblclick']) root.addEventListener(ev, e => e.stopPropagation());
  root.addEventListener('wheel', e => e.stopPropagation(), { passive: true });

  c.subscribe(() => {
    for (const [id, rev] of hidden) if (rev != null && (st.rev >= rev || !st.items.has(id))) hidden.delete(id);
    for (const [id, p] of patched) if (p.rev != null && st.rev >= p.rev) patched.delete(id);
    pending = pending.filter(q => !(q.id && (st.items.has(q.id) || st.rev >= q.rev)));
    if (!st.active) { pending = []; hidden.clear(); patched.clear(); mine.length = 0; images.clear(); shots.clear(); screens.clear(); following = true; }
    const key = JSON.stringify(wanted());
    if (key !== wantKey) { wantKey = key; if (shotAbort) shotAbort.abort(); }
    sync(); dirty();
  });
  media();
  dirty();

  return {
    canvas: cv, root,
    get version() { return version; },
    pointer: () => seated && tool === 'laser' && shown().surface === 'board' && same(shown(), st.view) ? laser : null,
    shown, go, step, surfaces, addImage,
    setTool: t => { tool = t; sync(); },
    near: v => { near = v; },
    seat(on) {
      if (seated === on) return;
      seated = on; root.hidden = !on;
      c.pillSlot(on ? right : null);                              // das Kennzeichen zieht mit in die obere Leiste
      if (on) { following = true; own = { ...st.view }; asking = false; tabSig = ''; peopleSig = ''; c.refreshWindows(true); }
      else { closeEditor(); blurWeb(); selected = null; laser = null; cur = null; moving = null; }
      sync(); dirty();
    },
    /* Platz rund um die Flaeche, in Seitenpixeln: oben Reiter, unten Werkzeuge, rechts Leute und Chat */
    margins(w) { const narrow = w < 900; return { top: (top.offsetHeight || 46) + 18, bottom: (tools.offsetHeight || 54) + 22, left: 14, right: sideOpen && !narrow ? (side.offsetWidth || 292) + 24 : 14 }; },
    place(r) {
      const s = boardBox.style, x = Math.round(r.x) + 'px', y = Math.round(r.y) + 'px', w = Math.round(r.w) + 'px', h = Math.round(r.h) + 'px';
      if (s.left !== x || s.top !== y || s.width !== w || s.height !== h) { s.left = x; s.top = y; s.width = w; s.height = h; closeEditor(); }
    },
    settled(on) { root.classList.toggle('da', on); },
  };
}
