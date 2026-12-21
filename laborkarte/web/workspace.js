/* 3D-Arbeitsplatz (unter Linux an; "workspace": false in config.json schaltet ihn ab): ein Rundkreis aus Bildschirmen, in dem man steht. Oben Claude Code, unten die Kommandozeilen der Rechner.
   A/D (oder Pfeile) dreht, W/S wechselt die Reihe, Klick oder Enter bestaetigt. Beim Tippen gehen alle Tasten ins Fenster; Rechtsklick ist "zurueck".
   Dritte Reihe: Browser-Fenster (wsweb.js). Alles laeuft auf diesem Rechner; auf andere geht man in der Szene. Echte Sitzungen (lk/shell.py), nur ueber 127.0.0.1.
   Ohne Claude Code auf diesem Rechner fehlt die obere Reihe. Nach dem Aussteigen zeigt die Karte,
   was die letzte Eingabe ausgeloest hat (wstrace.js). */
import * as web from './wsweb.js';
import { ensure as consent } from './consent.js';
import { showTrail, hideTrail } from './wstrace.js';
const N = 6, ROWS = 3, STEP = 360 / N, PW = 1000, PH = 640, CW = 1600, CH = 960, RADIUS = 920, ROWGAP = 720;
const HEAD = { 'Content-Type': 'application/json', 'X-LK-Page': '1' };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let info = null, host = null;          // info: Antwort von /api/shell/session, host: Funktionen der 3D-Stadt
let root = null, stage = null, ring = null, hint = null, input = null;
let open = false, typing = false, row = 0, col = 0, turn = 0, timer = 0;
const desks = [[], [], []];            // [Reihe][Platz]: Claude, Kommandozeilen, Browser
let lastInput = null;                  // letzte abgeschickte Eingabe an Claude: {session, text, t, desk}

export const isOpen = () => open;
export const available = () => !!(info && info.workspace && info.local);
export const homeNode = () => info && info.local;
export const hasClaude = () => !!(info && info.claude);
const top = () => hasClaude() ? 0 : 1;                        // erste Reihe, die es gibt

export async function probe(api) {
  host = api;
  if (location.hostname !== '127.0.0.1') return false;        // nur dort bedient der Dienst Shells
  info = await session();
  return available();
}
async function session() {
  try { const r = await fetch('/api/shell/session', { method: 'POST', headers: HEAD, body: '{}' }); return r.ok ? await r.json() : null; } catch (e) { return null; }
}
async function call(op, body, signal, retry = true) {
  const r = await fetch('/api/shell/' + op, { method: 'POST', headers: { ...HEAD, 'X-LK-Shell': info.token }, body: JSON.stringify(body), signal });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && retry) { info = await session() || info; return call(op, body, signal, false); }
  if (!r.ok) throw Object.assign(new Error(d.error || String(r.status)), { status: r.status });
  return d;
}

const tracked = () => { try { const v = JSON.parse(localStorage.getItem('lk.ws.track') || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
const remember = d => localStorage.setItem('lk.ws.track', JSON.stringify([...tracked().filter(s => s !== d.slot), ...(d.check.checked ? [d.slot] : [])]));

/* ------------------------------------------------------------ Aufbau */
function build() {
  if (root) return;
  root = el('div'); root.id = 'ws'; root.hidden = true;
  const sky = el('div', 'ws-sky'); root.appendChild(sky);
  stage = el('div', 'ws-stage'); root.appendChild(stage);
  ring = el('div', 'ws-ring'); stage.appendChild(ring);
  const floor = el('div', 'ws-floor'); ring.appendChild(floor);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < N; c++) {
    const node = r >= top() ? info.local : null;                    // alle Fenster gehoeren zu diesem Rechner; auf andere geht man in der Szene
    const d = { row: r, col: c, slot: r * N + c, kind: ['claude', 'shell', 'web'][r], node, id: null, seq: 0, back: 0, cursor: null, rows: null, busy: false, queue: '', abort: null, alive: false };
    d.title = `${['Claude', 'Kommandozeile', 'Browser'][r]} ${c + 1}`;
    d.el = el('div', `ws-desk ws-${d.kind}${node ? '' : ' ws-none'}`);
    const bar = el('div', 'ws-bar'); bar.append(el('i'), el('b', null, d.title), el('span'));
    d.state = bar.lastChild;
    const box = el('label', 'ws-track'), check = el('input'); check.type = 'checkbox';
    box.title = 'Auftrag nach dem Abschicken auf der Karte begleiten und mit dem Ergebnis zurückkehren (Taste T)';
    box.append(check, el('span', null, 'Verfolgen')); bar.appendChild(box);
    d.check = check; check.checked = tracked().includes(d.slot);
    box.addEventListener('click', e => { e.stopPropagation(); if (typing) setTimeout(() => input.focus(), 0); });
    check.addEventListener('change', () => remember(d));
    d.cv = el('canvas'); d.cv.width = CW; d.cv.height = CH; d.g = d.cv.getContext('2d');
    d.el.append(bar, d.cv);
    d.el.addEventListener('click', e => { if (d.kind === 'web') return; e.stopPropagation(); if (!typing) choose(d); else input.focus(); });
    if (d.kind === 'web') web.setup(d);
    ring.appendChild(d.el); desks[r][c] = d; idle(d);
  }
  web.bind({ desks: () => desks[2], front: () => desks[row][col], open: () => open });
  hint = el('div', 'ws-hint'); root.appendChild(hint);
  input = el('textarea', 'ws-input'); input.setAttribute('autocomplete', 'off'); input.spellcheck = false; root.appendChild(input);
  root.addEventListener('contextmenu', e => e.preventDefault());
  root.addEventListener('mousedown', e => {
    if (e.button === 2) { e.preventDefault(); back(); return; }
    const d = desks[row][col]; if (e.button === 0 && typing && d.kind === 'web') { e.preventDefault(); web.mouse(d, e, 'down'); input.focus(); }
  });
  root.addEventListener('mouseup', e => { const d = desks[row][col]; if (e.button === 0 && typing && d.kind === 'web') web.mouse(d, e, 'up'); });
  root.addEventListener('mousemove', e => { const d = desks[row][col]; if (typing && d.kind === 'web') web.mouse(d, e, 'move'); });
  root.addEventListener('click', click);
  root.addEventListener('wheel', e => { e.preventDefault(); const d = desks[row][col]; if (d.kind === 'web') { if (d.web) web.wheel(d, e); return; } if (d.id) { d.back = Math.max(0, d.back + (e.deltaY < 0 ? 3 : -3)); poll(true); } }, { passive: false });
  document.body.appendChild(root);
  addEventListener('resize', () => open && place());
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', e => { const d = open && typing && desks[row][col]; if (d && d.kind === 'web') { e.stopImmediatePropagation(); web.key(d, e, false); } }, true);
  input.addEventListener('input', () => { const d = desks[row][col]; if (typing && input.value) { if (d.kind === 'web') web.text(d, input.value); else send(d, input.value); } input.value = ''; });
  input.addEventListener('paste', e => {
    const t = e.clipboardData && e.clipboardData.getData('text'); e.preventDefault();
    const d = desks[row][col];
    if (typing && t && d.kind === 'web') web.text(d, t);
    else if (typing && t) send(d, d.kind === 'claude' ? `\x1b[200~${t.slice(0, 20000)}\x1b[201~` : t.slice(0, 20000), t);
  });
}
/* Chrome trifft die Fenster im Rundkreis mit dem Zeiger nicht (sie liegen hinter der Buehne), der Klick landet hier.
   Gemeint ist, was am Schirm an dieser Stelle zu sehen ist: der Haken „Verfolgen“, ein Nachbarfenster oder sonst das vordere. */
function click(e) {
  const inside = q => { const r = q.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
  const front = desks[row][col];
  if (front.kind === 'web') { if (web.bar(front, e)) { if (!typing) { typing = true; place(); web.pump(); poll(true); } input.focus(); return; } }
  else if (inside(front.check.parentElement)) { front.check.checked = !front.check.checked; remember(front); if (typing) input.focus(); return; }
  if (typing) { input.focus(); return; }
  const side = !inside(front.el) && [-1, 1].map(k => desks[row][(col + k + N) % N]).find(d => d.node && inside(d.el));
  choose(side || front);
}
function idle(d) {
  if (d.kind === 'web') { web.idle(d); return; }
  const g = d.g; g.fillStyle = '#0a101c'; g.fillRect(0, 0, CW, CH);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = d.kind === 'claude' ? '#ffb38a' : '#6ee7a8'; g.font = 'bold 110px system-ui, sans-serif';
  g.fillText(d.kind === 'claude' ? '✳' : '>_', CW / 2, CH / 2 - 110);
  g.fillStyle = '#e8eefc'; g.font = 'bold 56px system-ui, sans-serif'; g.fillText(d.title, CW / 2, CH / 2 + 30);
  g.fillStyle = '#8ea0c4'; g.font = '36px system-ui, sans-serif';
  if (d.node) g.fillText(d.kind === 'claude' ? 'Klick: Claude Code starten' : 'Klick: Kommandozeile öffnen', CW / 2, CH / 2 + 110);
  g.textAlign = 'left';
}
function draw(d) {
  const g = d.g, cols = d.cols || 118, lines = d.lines || 34, cw = (CW - 32) / cols, lh = (CH - 24) / lines;
  g.fillStyle = '#0a101c'; g.fillRect(0, 0, CW, CH); g.textBaseline = 'middle'; g.textAlign = 'left';
  d.rows.forEach((runs, y) => {
    let x = 0;
    for (const [text, fg, bg, bold] of runs) {
      const chars = [...text], px = 16 + x * cw, py = 12 + y * lh;
      if (bg) { g.fillStyle = bg; g.fillRect(px, py, chars.length * cw + .5, lh + .5); }
      g.fillStyle = fg || '#d5deee'; g.font = `${bold ? 'bold ' : ''}22px "DejaVu Sans Mono", "Hack", ui-monospace, monospace`;
      chars.forEach((ch, i) => { if (ch !== ' ') g.fillText(ch, px + i * cw, py + lh / 2 + 1); });
      x += chars.length;
    }
  });
  if (d.cursor && d.alive) { g.fillStyle = '#6ee7a8'; g.globalAlpha = .7; g.fillRect(16 + d.cursor[0] * cw, 12 + d.cursor[1] * lh, cw, lh); g.globalAlpha = 1; }
}

/* ------------------------------------------------------------ Blick: man steht in der Mitte und dreht sich */
function place() {
  const W = innerWidth, H = innerHeight, P = Math.round(Math.min(W * .55, H * 1.1));
  // beim Tippen naeher heran, bis das Fenster fast die Hoehe fuellt
  const near = typing ? Math.max(0, RADIUS - Math.max(PH * P / (H * .86), PW * P / (W * .94))) : 0;
  stage.style.perspective = P + 'px';
  ring.style.transform = `translateZ(${P + near}px) rotateY(${turn * STEP}deg) translateY(${-row * ROWGAP}px)`;
  desks.forEach(line => line.forEach(d => {
    d.el.style.transform = `translate(-50%, -50%) translateY(${d.row * ROWGAP}px) rotateY(${-d.col * STEP}deg) translateZ(${-RADIUS}px)`;
    const off = Math.abs((((d.col - col) % N) + N + N / 2) % N - N / 2);
    d.el.style.opacity = off > 1 || Math.abs(d.row - row) > 1 ? 0 : d.row !== row ? (typing ? 0 : .28) : off === 0 ? 1 : typing ? .12 : .75;
    d.el.style.pointerEvents = off <= 1 ? 'auto' : 'none';
    d.el.classList.toggle('on', d.row === row && d.col === col);
    const here = typing && d === desks[row][col];
    d.state.textContent = d.kind === 'web' ? (d.web ? (here ? 'du bedienst' : 'offen') : '') : d.id ? (d.alive ? (here ? 'du tippst' : 'läuft') : 'beendet') : '';
  }));
  hint.textContent = typing ? (desks[row][col].kind === 'web' ? 'Maus und Tasten gehen in die Seite  ·  Strg+L: Adresse  ·  Rechtsklick: zurück in den Rundkreis' : 'Tippen geht ins Fenster  ·  Rechtsklick: zurück in den Rundkreis')
    : `A / D  drehen   ·   W / S  Reihe: ${hasClaude() ? 'Claude, ' : ''}Kommandozeile, Browser   ·   Klick oder Enter  bestätigen   ·   T  verfolgen   ·   Rechtsklick  aussteigen`;
  root.classList.toggle('typing', typing);
}
function go(dx, dy) {
  if (dx) { turn += dx; col = ((turn % N) + N) % N; }
  if (dy) row = Math.max(top(), Math.min(ROWS - 1, row + dy));
  typing = false; place(); poll(true);
}
function choose(d) {
  if (d.row !== row || d.col !== col) {
    let delta = (((d.col - col) % N) + N) % N; if (delta > N / 2) delta -= N;
    turn += delta; col = d.col; row = d.row; place(); poll(true); return;
  }
  if (!d.node) return;
  if (d.kind === 'web') { typing = true; web.start(d); web.pump(); }
  else { if (!d.id || !d.alive) start(d); typing = true; }
  place(); input.focus(); poll(true);
}
function back() {
  if (typing) { typing = false; place(); return; }
  leave();
}
async function start(d) {
  if (d.busy) return;
  d.busy = true; d.state.textContent = 'startet …';
  try {
    const r = await call('open', { node: d.node, kind: d.kind, slot: d.slot });
    adopt(d, r); place(); poll(true);
  } catch (e) { d.state.textContent = e.message; }
  d.busy = false;
}
function adopt(d, r) { d.id = r.id; d.cols = r.cols; d.lines = r.rows; d.claude = r.claude_session || null; d.alive = true; d.seq = 0; d.back = 0; d.node = r.node; }

/* ------------------------------------------------------------ Bild holen: das Fenster vorn wartet auf Neues, die anderen werden gelegentlich nachgesehen */
let pollNo = 0;
async function fetchScreen(d, wait) {
  if (!d.id) return;
  if (d.abort) d.abort.abort();
  const ac = d.abort = new AbortController();
  try {
    const r = await call('screen', { id: d.id, seq: d.back !== d.shown ? 0 : d.seq, wait, back: d.back }, ac.signal);
    d.seq = r.seq; d.alive = r.alive;
    if (r.rows) { d.rows = r.rows; d.cursor = r.cursor; d.back = d.shown = r.back || 0; draw(d); }
  } catch (e) { if (e.status === 404) { d.id = null; d.alive = false; idle(d); } }
  finally { if (d.abort === ac) d.abort = null; }
}
function poll(now) {
  clearTimeout(timer); const no = ++pollNo;
  desks.flat().forEach(d => { if (d.abort) d.abort.abort(); });
  const loop = async () => {
    if (no !== pollNo) return;
    const front = desks[row][col], rest = desks.flat().filter(d => d.id && d !== front);      // Browser holen ihre Bilder selbst (d.id bleibt leer)
    if (open) {
      for (const d of rest) { if (no !== pollNo) return; await fetchScreen(d, 0); }
      if (no !== pollNo) return;
      await fetchScreen(front, front.id ? 2 : 0);
      if (no === pollNo) timer = setTimeout(loop, front.id ? 40 : 600);
    } else {                                                   // Seite offen, Arbeitsplatz zu: die Sitzungen am Leben halten
      for (const d of desks.flat().filter(q => q.id)) { if (no !== pollNo) return; await fetchScreen(d, 0); }
      if (no === pollNo) timer = setTimeout(loop, 30000);
    }
  };
  timer = setTimeout(loop, now ? 0 : 500);
}

/* ------------------------------------------------------------ Tasten */
const KEYS = { Enter: '\r', Backspace: '\x7f', Tab: '\t', Escape: '\x1b', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D', Home: '\x1b[H', End: '\x1b[F', Delete: '\x1b[3~', PageUp: '\x1b[5~', PageDown: '\x1b[6~', Insert: '\x1b[2~' };
function onKey(e) {
  if (!open) return;
  e.stopImmediatePropagation();                                // die Stadt dahinter bekommt nichts davon
  if (!typing) {
    const k = e.code;
    if (k === 'KeyA' || k === 'ArrowLeft') go(-1, 0); else if (k === 'KeyD' || k === 'ArrowRight') go(1, 0);
    else if (k === 'KeyW' || k === 'ArrowUp') go(0, -1); else if (k === 'KeyS' || k === 'ArrowDown') go(0, 1);
    else if (k === 'Enter' || k === 'Space') choose(desks[row][col]); else if (k === 'Escape') leave();
    else if (k === 'KeyT') { const q = desks[row][col]; if (q.kind !== 'web') { q.check.checked = !q.check.checked; remember(q); } } else return;
    e.preventDefault(); return;
  }
  const d = desks[row][col];
  if (d.kind === 'web') { web.key(d, e, true); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;        // Einfuegen: kommt als "paste" an
  let data = '';
  if (e.key === 'Enter' && e.shiftKey) data = '\x1b\r';
  else if (e.key === 'Tab' && e.shiftKey) data = '\x1b[Z';
  else if (KEYS[e.key]) data = KEYS[e.key];
  else if ([...e.key].length === 1) {
    const ctrl = e.ctrlKey, alt = e.altKey;
    if (ctrl && !alt && /^[a-z@\[\\\]^_ ]$/i.test(e.key)) data = String.fromCharCode(e.key.toUpperCase().charCodeAt(0) & 31);
    else data = alt && !ctrl && !e.getModifierState('AltGraph') ? '\x1b' + e.key : e.key;
  } else return;                                               // Umschalt, Tottasten: die Zeichen kommen ueber "input"
  e.preventDefault(); send(d, data);
}
const typed = new Map();
function send(d, data, plain) {
  if (!d.id) return;
  d.back = 0; d.queue += data;
  let s = typed.get(d) || '';                                  // mitschreiben, was abgeschickt wird: daraus beginnt die Spur
  if (plain) s += plain;
  else if (data === '\r') {
    const text = s.trim(); s = '';
    if (text.length > 1 && !(d.kind === 'claude' && text.startsWith('/'))) {
      const sent = { session: d.claude, kind: d.kind, node: d.node, text, t: Date.now() / 1000, desk: d, follow: d.check.checked };
      lastInput = sent;
      if (sent.follow) setTimeout(() => { if (open && lastInput === sent) leave(); }, 1600);      // man sieht die Eingabe noch ankommen
    }
  }
  else if (data === '\x7f') s = s.slice(0, -1);
  else if (data === '\x1b' || data === '\x03') s = '';
  else if (data.charCodeAt(0) >= 32) s += data;
  typed.set(d, s);
  flush(d);
}
async function flush(d) {
  if (d.sending) return;
  d.sending = true;
  while (d.queue && d.id) {
    const data = d.queue.slice(0, 8000); d.queue = d.queue.slice(data.length);
    try { await call('input', { id: d.id, data }); } catch (e) { d.queue = ''; }
  }
  d.sending = false;
}

/* ------------------------------------------------------------ Ein- und Aussteigen */
export async function enter(at) {
  if (open) return;
  info = await session() || info;
  if (!available()) return;
  if (!info.consent) {                                         // beim ersten Betreten: die Sicherheitsabfrage
    if (!await consent(host.dropKeys)) return;
    info = await session() || info;
    if (open || !info.consent) return;
  }
  hideTrail(); build(); open = true;
  for (const s of info.places || []) { const d = desks[Math.floor(s.slot / N)] && desks[Math.floor(s.slot / N)][s.slot % N]; if (d && d.node && !d.id) adopt(d, s); }
  if (at) { row = at.row; turn = col = at.col; }
  row = Math.max(top(), row);
  typing = false; root.hidden = false; root.classList.remove('in'); host.dropKeys(); web.pump();
  if (document.pointerLockElement) document.exitPointerLock();
  place(); void root.offsetWidth; root.classList.add('in'); input.focus(); poll(true);
}
export function leave() {
  if (!open) return;
  open = false; typing = false; root.classList.remove('in');
  setTimeout(() => { if (!open) root.hidden = true; }, 450);
  input.blur(); poll(false);
  if (lastInput && (lastInput.session || lastInput.kind === 'shell')) { trace(lastInput); lastInput = null; }
}

/* ------------------------------------------------------------ Spur: was die Eingabe ausgeloest hat (wstrace.js) */
/* zurueck an das Fenster, aus dem der Auftrag kam; das Ergebnis leuchtet kurz auf */
async function home(desk) {
  await enter(desk);
  if (!open) return;
  choose(desks[row][col]);
  desk.el.classList.add('result'); setTimeout(() => desk.el.classList.remove('result'), 4000);
}
const trace = input_ => showTrail(host.trace, input_, { local: info.local, label: host.label, pos: host.trace.pos, fetch: d => fetchScreen(d, 0), route: text => call('route', { text }).catch(() => ({ targets: [] })), home, isOpen: () => open });
