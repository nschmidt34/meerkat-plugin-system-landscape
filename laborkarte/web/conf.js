/* Konferenz (Mehrbenutzer, docs/CONFERENCE.md): Sitzung des Gastgebers, Raum-Schnittstelle, Bedienfeld, Warteraum, Chat und das Mitfliegen der Gaeste.
   Gastgeber und Gast nutzen denselben Raum; sie unterscheiden sich nur in Basispfad und Koepfen. Was jemand getippt hat (Namen, Chat, Titel),
   kommt ausschliesslich als textContent oder auf eine Zeichenflaeche. Die Leinwand des Raums steht in confboard.js, der Raum in der Szene in c3konf.js,
   die Bedienung des Gastgebers mitten in der Szene in confhud.js. */
import { createBoard } from './confboard.js';
import { createHud } from './confhud.js';
import { createTour } from './conftour.js';
import { createTermin } from './conftermin.js';
import { showTrail, hideTrail, running } from './wstrace.js';

export const GUEST = !!document.querySelector('meta[name=lk-guest]');
if (GUEST) document.body.classList.add('lk-guest');
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (text, on, cls) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', e => { e.stopPropagation(); on(b); }); return b; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const saved = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };

/* Stand des Raums, wie ihn die letzte Antwort von "poll" beschreibt */
export const st = {
  available: false, active: false, token: null, links: null, relay: null,
  rev: -1, me: null, people: [], view: { surface: 'board', page: 0, window: null, by: null }, web: { url: '', open: false },
  items: new Map(), chat: [], lobby: [], paused: false, locked: false, hostWs: null, windows: [], closed: [], ended: '', seat: null,
  tour: null, termine: [], soon: null,
};
export const prefs = { follow: true, forAll: GUEST ? false : saved('lk.konf.forall', true) };
export const setFollow = v => { prefs.follow = !!v; emit(); if (scene && scene.ws) scene.ws.guestSync(); };

const subs = new Set();
export const subscribe = f => { subs.add(f); return () => subs.delete(f); };
const emit = () => subs.forEach(f => { try { f(); } catch (e) { console.error(e); } });

export const person = id => st.people.find(p => p.id === id) || null;
export const others = () => st.people.filter(p => !st.me || p.id !== st.me.id);
export const hostPerson = () => st.people.find(p => p.host) || null;
/* Zeichnen, Umschalten und der Browser brauchen einen Platz; der Gastgeber darf immer, gesperrt nur er */
export const mayAct = () => !!st.me && (st.me.host || (!st.locked && !st.paused && st.seat != null));

/* die Buehne in der Szene (c3konf.js): Aufstellung und Waffen zum Warm-up */
let stage = null;
export const setStage = s => { stage = s; };
export const tourGuide = () => tour.guide();

/* ------------------------------------------------------------ Verbindung zur 3D-Szene (city3d.js meldet sich an) */
let scene = null;                     // { pose(), trace, ws, cam(mode), label(id), flyRoom(), ensureRoom(), holoTyping() }
export function attach(api) { scene = api; if (st.available) addButtons(); emit(); }
const where = () => scene && scene.ws.isOpen() ? 'workspace' : st.seat != null ? 'room' : 'map';
const view3d = () => !!(scene && document.body.classList.contains('v3d'));
async function ensure3d() {
  if (view3d()) return true;
  const b = document.querySelector('#vmode button[data-v="3d"]'); if (b) b.click();
  for (let i = 0; i < 120 && !view3d(); i++) await sleep(100);
  return view3d();
}

/* ------------------------------------------------------------ Raum-Schnittstelle */
const base = GUEST ? '/api/room/' : '/api/conf/room/';
const auth = () => GUEST ? { 'X-LK-Page': '1' } : { 'X-LK-Page': '1', 'X-LK-Conf': st.token || '' };
async function fail(r) { const d = await r.json().catch(() => ({})); throw Object.assign(new Error(d.error || 'Fehler ' + r.status), { status: r.status }); }
export async function room(op, body = {}, opt = {}) {
  const r = await fetch(base + op, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth() }, body: JSON.stringify(body), signal: opt.signal });
  if (!r.ok) await fail(r);
  return opt.binary ? r.arrayBuffer() : r.json();
}
export async function act(op, extra) { const r = await room('op', { op, ...extra }); poke(); return r; }
export async function upload(blob) {
  const r = await fetch(base + 'upload', { method: 'POST', headers: { 'Content-Type': blob.type, ...auth() }, body: blob });
  if (!r.ok) await fail(r);
  return (await r.json()).id;
}
export async function picture(id) {
  const r = await fetch(base + 'image/' + encodeURIComponent(id), { headers: auth() });
  if (!r.ok) await fail(r);
  const bmp = await createImageBitmap(await r.blob());
  if (bmp.width > 8192 || bmp.height > 8192 || bmp.width * bmp.height > 40e6) { bmp.close(); throw new Error('Das Bild ist zu groß'); }   // wie im Dienst, falls der sich irrt
  return bmp;
}
/* Bilder von Browser-Fenstern, dasselbe Format wie lk/canvas.py: 4 Byte Laenge, JSON-Kopf, die JPEGs hintereinander */
export async function frames(want, wait = .4) {
  const buf = await room('frames', { want, wait }, { binary: true });
  const n = new DataView(buf).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  let off = 4 + n;
  for (const f of head.frames || []) { f.bytes = new Uint8Array(buf, off, f.len); off += f.len; }
  return { frames: head.frames || [], gone: head.gone || [], info: head.info || {} };
}

/* ------------------------------------------------------------ Holen: eine Schleife, solange eine Sitzung laeuft */
let gen = 0, abort = null, again = false;
const PAGE = Math.random().toString(36).slice(2, 12);      // welche von mehreren offenen Seiten hier spricht
export function poke() { if (abort) { again = true; abort.abort(); } }      // etwas hat sich hier getan: die wartende Anfrage neu stellen
function hostWsState() {
  const s = scene && scene.ws.state();
  return s && (s.open || s.trace || Object.keys(s.windows).length) ? s : null;      // die Plaetze auch bei zugeklapptem Arbeitsplatz: Gaeste koennen ihn selbst betreten
}
async function loop(no) {
  let errors = 0;
  while (no === gen) {
    const hot = board.pointer() || others().some(p => p.pointer);             // Laserzeiger: fluessig statt wartend
    const lead = tour.guiding() && st.tour.count > 0;                          // jemand folgt mir: die Lage oft melden
    const wait = st.rev < 0 || hot || lead ? 0 : st.people.length > 1 ? .4 : 1.5;
    const at = where(), pos = view3d() && !(tour.guiding() && !scene.inStation()) ? scene.pose() : null;      // gefuehrt wird nur in der Raumstation
    const body = { rev: st.rev, wait, page: PAGE, front: document.hasFocus(), pos, pointer: board.pointer(), at, follow: tour.followed(), ws: GUEST ? (at === 'workspace' ? { open: true } : null) : hostWsState() };
    again = false;
    try {
      abort = new AbortController();
      const r = await room('poll', body, { signal: abort.signal });
      abort = null;
      if (no !== gen) return;
      apply(r); errors = 0;
    } catch (e) {
      abort = null;
      if (no !== gen) return;
      if (e.name === 'AbortError' && again) { await sleep(20); continue; }
      if (await lost(e, ++errors)) return;
      await sleep(Math.min(3000, 400 * errors));
      continue;
    }
    await sleep(lead ? 130 : hot ? 90 : 70);
  }
}
/* Fehler beim Holen: true, wenn die Sitzung fuer uns vorbei ist */
async function lost(e, errors) {
  if (!GUEST) {
    if (e.status === 401 || e.status === 403 || e.status === 404 || e.status === 409 || e.status === 410) { await session(); if (!st.active) return true; }
    return false;
  }
  if (e.status === 401 || e.status === 403 || e.status === 404 || e.status === 410) {
    let me = null;
    try { const r = await fetch('/api/me'); me = r.ok ? await r.json() : { state: 'ended' }; } catch (x) { me = null; }
    if (me && me.state !== 'admitted') { end(me.state === 'denied' ? 'denied' : 'ended'); return true; }
  }
  if (errors >= 6) { end('lost'); return true; }
  return false;
}
function apply(r) {
  const before = st.chat.length, fresh = [];
  if (r.full) {
    st.items = new Map((r.items || []).map(i => [i.id, i])); st.chat = r.chat || [];
  } else for (const e of r.events || []) {
    if (e.t === 'add') st.items.set(e.item.id, e.item);
    else if (e.t === 'update') st.items.set(e.item.id, Object.assign({}, st.items.get(e.item.id), e.item));
    else if (e.t === 'del') st.items.delete(e.id);
    else if (e.t === 'clear') { for (const [id, i] of st.items) if ((i.page || 0) === e.page) st.items.delete(id); }
    else if (e.t === 'chat') { st.chat.push(e.msg); fresh.push(e.msg); }
  }
  if (st.chat.length > 200) st.chat.splice(0, st.chat.length - 200);
  st.rev = r.rev; st.me = r.me || st.me; st.people = r.people || []; st.lobby = r.lobby || [];
  st.paused = !!r.paused; st.locked = !!r.locked; st.hostWs = r.host_ws || null; st.tour = r.tour || null;
  st.cal = r.cal || null;
  termin.update(r.termin);
  if (r.view) st.view = r.view;
  if (r.web) st.web = r.web;
  if (!seatBusy && st.me) st.seat = st.me.seat ?? null;
  document.body.classList.toggle('lk-paused', GUEST && st.paused);
  if (before || r.full) for (const m of fresh) if (st.me && m.by !== st.me.id && st.seat == null && panel.hidden) toast(m.name + ': ' + m.text, 'chat');
  emit();
  follow();
  tour.sync();
  if (shotSink && st.me) shotSink(r.shots || []);
}
/* fuer c3shoot.js: eingehende Schuesse, und ob jemand gerade in der Szene ist (nicht im Arbeitsplatz, tippt nicht in eine Leinwand) */
let shotSink = null;
export const onShots = f => { shotSink = f; };
export const inScene = () => !!scene && !scene.ws.isOpen() && !scene.holoTyping();
export const sceneCam = mode => { if (scene) scene.cam(mode); };
/* vor allen anderen Tasten dieser Seite (auch vor denen des Konferenzplatzes, die nichts durchlassen) */
let keyHook = null;
export const onKey = f => { keyHook = f; };
window.addEventListener('keydown', e => { if (keyHook) keyHook(e); }, true);

/* ------------------------------------------------------------ Platz nehmen */
let seatBusy = false;
export async function sit(n) {
  if (seatBusy || !st.active || st.seat === n) return;
  if (!view3d()) await ensure3d();
  const old = st.seat; seatBusy = true; st.seat = n; emit();
  try { await act('seat', { seat: n }); }
  catch (e) { st.seat = old; toast(e.message, 'err'); emit(); }
  seatBusy = false;
}
/* irgendein freier Platz, vom Dienst in einem Zug vergeben (beim Beamen fragen alle gleichzeitig) -> Platz oder null */
export async function sitAny() {
  if (st.seat != null) return st.seat;
  if (seatBusy || !st.active) return null;
  seatBusy = true;
  try { st.seat = (await act('seat', { seat: 'any' })).seat ?? null; emit(); }
  catch (e) { toast(e.message, 'err'); }
  seatBusy = false;
  return st.seat;
}
export async function stand() {
  if (st.seat == null || seatBusy) return;
  seatBusy = true; st.seat = null; emit();
  try { await act('stand', {}); } catch (e) { }
  seatBusy = false;
}
export const freeSeat = () => { const taken = new Set(others().map(p => p.seat)); for (const i of [4, 5, 3, 6, 2, 7, 1, 8, 0, 9]) if (!taken.has(i)) return i; return null; };
export async function takeSeat() {
  if (!await ensure3d()) return toast('Der Konferenzraum steht in der 3D-Ansicht.', 'err');
  const n = st.seat ?? freeSeat();
  if (n == null) return toast('Alle Plätze sind besetzt.', 'err');
  close(); if (scene.ws.isOpen()) scene.ws.leave();
  scene.ensureRoom();                                   // den Raum gibt es nur in der Raumstation
  await sit(n);
}
export async function flyRoom() { if (await ensure3d()) { close(); if (scene.ws.isOpen()) scene.ws.leave(); stand(); scene.flyRoom(); } }

/* ------------------------------------------------------------ Die Fenster des Gastgebers: Liste, solange sie jemand sieht */
let winAt = 0;
export async function refreshWindows(force) {
  if (!st.active || (GUEST && st.paused) || (!force && performance.now() - winAt < 2000)) return;
  winAt = performance.now();
  try { const d = await room('windows', {}); st.windows = d.windows || []; st.closed = d.closed || []; emit(); if (scene) scene.ws.guestSync(); } catch (e) { }
}
setInterval(() => {
  if (!st.active || document.hidden || st.paused) return;
  if (st.seat != null || !panel.hidden || (GUEST && scene && scene.ws.isOpen()) || st.view.surface === 'window') refreshWindows();
}, 2500);

/* ------------------------------------------------------------ Gaeste: dem Gastgeber folgen (Arbeitsplatz und Auftragsverfolgung) */
let traceSeen = null, flying = null, offerBox = null;
export const guestWorkspace = {
  info: () => ({ workspace: true, local: S.home, claude: true, consent: true, places: [] }),
  windows: () => st.windows, host: () => st.paused ? null : st.hostWs, paused: () => st.paused, follow: () => prefs.follow, setFollow,
  refresh: () => refreshWindows(), screen: (id, seq, wait, signal) => room('screen', { id, seq, wait }, { signal }), frames, poke,
  hostName: () => (hostPerson() || {}).name || 'Gastgeber',
};
function offer(t) {
  dropOffer();
  offerBox = toast((guestWorkspace.hostName()) + ' verfolgt einen Auftrag', 'offer', [['Mitfliegen', () => { dropOffer(); flyAlong(t); }], ['Nicht jetzt', dropOffer]], 0);
}
function dropOffer() { if (offerBox) { offerBox.remove(); offerBox = null; } }
async function flyAlong(t) {
  if (st.seat != null) await stand();
  if (!await ensure3d() || !scene) return;
  const ws = scene.ws;
  flying = { n: t.n, back: ws.isOpen() };
  if (ws.isOpen()) ws.leave();
  scene.cam('rts');
  await refreshWindows(true);
  const desk = ws.guestDesk(t.slot ?? (t.kind === 'claude' ? 0 : 6));
  close();
  showTrail(scene.trace, { kind: t.kind, text: t.text, session: t.session, t: t.t, desk, follow: true }, {
    local: t.local || S.home, label: scene.label, pos: scene.trace.pos, fetch: d => ws.fetchScreen(d, 0),
    route: text => room('route', { text }).catch(() => ({ targets: [] })), home: d => { flying = null; hideTrail(); ws.enter(d); },
    isOpen: () => ws.isOpen(), guest: guestWorkspace.hostName(),
  });
}
function follow() {
  if (!GUEST) return;
  const h = guestWorkspace.host(), t = h && h.trace;
  if (t && t.n !== traceSeen) {
    traceSeen = t.n; flying = null;
    if (tour.following()) { }                           // wer einer Fuehrung folgt, bleibt bei ihr
    else if (prefs.follow && st.seat == null) flyAlong(t); else offer(t);
  }
  if (!t) {
    traceSeen = null;                     // kommt dieselbe Verfolgung wieder (Pause, zweite Seite des Gastgebers), fliegt der Gast wieder mit
    dropOffer();
    if (flying) {
      const back = flying.back || (h && h.open), shown = running();
      flying = null;
      if (shown) { hideTrail(); if (back && prefs.follow && st.seat == null && scene) scene.ws.enter(); }
    }
  }
  if (scene) scene.ws.guestSync();
}

/* ------------------------------------------------------------ Meldungen */
let toasts = null;
export function toast(text, kind = '', actions = [], ms = 6000) {
  if (!toasts) { toasts = el('div'); toasts.id = 'konf-toasts'; document.body.appendChild(toasts); }
  const t = el('div', 'konf-toast ' + kind); t.appendChild(el('span', null, text));
  for (const [label, fn] of actions) t.appendChild(btn(label, fn));
  toasts.appendChild(t);
  if (ms) setTimeout(() => t.remove(), ms);
  while (toasts.children.length > 4) (toasts.querySelector('.konf-toast:not(.lobby):not(.frage)') || toasts.firstChild).remove();
  return t;
}

/* ------------------------------------------------------------ Chat (im Bedienfeld und im Raum) */
export function chatView() {
  const box = el('div', 'konf-chat'), log = el('div', 'konf-log'), form = el('form'), input = el('input');
  input.type = 'text'; input.maxLength = 500; input.placeholder = 'Nachricht an alle …'; input.autocomplete = 'off';
  const send = el('button', null, 'Senden'); send.type = 'submit';
  form.append(input, send); box.append(log, form);
  form.addEventListener('submit', async e => {
    e.preventDefault(); const text = input.value.trim(); if (!text) return;
    input.value = '';
    try { await act('chat', { text }); } catch (x) { input.value = text; toast(x.message, 'err'); }
  });
  input.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); input.blur(); } });
  let sig = '';
  box.sync = () => {
    const last = st.chat[st.chat.length - 1], s = st.chat.length + '|' + (last ? last.at + last.text : '');
    if (s === sig) return; sig = s;
    log.textContent = '';
    if (!st.chat.length) log.appendChild(el('p', 'leer', 'Noch keine Nachrichten.'));
    for (const m of st.chat.slice(-100)) {
      const line = el('p'), who = el('b', null, m.name), p = person(m.by);
      if (p) who.style.color = p.color;
      line.append(who, el('span', null, m.text)); log.appendChild(line);
    }
    log.scrollTop = log.scrollHeight;
  };
  return box;
}
export const whereText = p => p.seat != null ? 'Platz ' + (p.seat + 1) : p.at === 'workspace' ? 'im Arbeitsplatz' : 'unterwegs';
export function peopleRow(p, extra) {
  const row = el('div', 'konf-row'), dot = el('i'); dot.style.background = p.color;
  if (!extra && !GUEST && !p.host) extra = [btn('Rauswerfen', () => hud.askKick(p.id), 'klein rot')];
  const name = el('b', null, p.name), tag = el('small', null, [p.host && p.name !== 'Gastgeber' ? 'Gastgeber' : '', st.me && p.id === st.me.id ? 'du' : whereText(p)].filter(Boolean).join(' · '));
  row.append(dot, name, tag); if (extra) row.append(...extra);
  return row;
}

/* ------------------------------------------------------------ Knopf, Kennzeichen, Bedienfeld */
const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0M16 4.6a3.2 3.2 0 0 1 0 6.3M17.5 14.3A6 6 0 0 1 21 20"/></svg>';
const panel = el('aside'); panel.id = 'konf-panel'; panel.hidden = true;
const pill = el('button'); pill.id = 'konf-pill'; pill.hidden = true; pill.type = 'button';
let buttons = [];
export function open() {
  if (!st.available && !GUEST) return;
  hud.close(); panel.hidden = false; render(); if (document.pointerLockElement) document.exitPointerLock();
  if (!GUEST) session(); refreshWindows(true);
}
export function close() { panel.hidden = true; hud.close(); }
const toggle = () => panel.hidden ? open() : (panel.hidden = true);
/* Fuer die Szene: darf hier jemand eine Sitzung fuehren? */
export const hosting = () => !GUEST && st.available;
export const openMenu = () => hud.open();
export const askKick = pid => hud.askKick(pid);
/* Knopf in der Szene und Kennzeichen: der Gastgeber bleibt dabei in der Szene */
const sceneToggle = () => !GUEST && view3d() && !scene.ws.isOpen() ? (panel.hidden = true, hud.toggle()) : toggle();

function addButtons() {
  const bar = document.querySelector('#bar'), c3 = document.querySelector('.c3bar');
  if (bar && !document.querySelector('#bKonf')) {
    const b = el('button', 'ib'); b.id = 'bKonf'; b.title = 'Konferenz'; b.innerHTML = ICON;
    b.addEventListener('click', e => { e.stopPropagation(); toggle(); });
    bar.appendChild(b); buttons.push(b);
  }
  if (c3 && !document.querySelector('#konfbtn')) {
    const b = el('button', 'c3b'); b.id = 'konfbtn'; b.title = 'Konferenz: andere einladen, gemeinsam an einer Leinwand arbeiten'; b.innerHTML = ICON + '<span>Konferenz</span>';
    b.addEventListener('click', () => { b.blur(); sceneToggle(); });
    if (!GUEST) { b.title = 'Konferenz: Gäste einladen und verwalten (G)'; b.appendChild(el('kbd', null, 'G')); }
    c3.insertBefore(b, document.querySelector('#c3fs')); buttons.push(b);
    render();
  }
}

/* ein Abschnitt wird nur neu gebaut, wenn sich sein Inhalt geaendert hat: sonst verlieren Knoepfe und Felder den Fokus */
function part(box, key, build) { if (box.dataset.sig !== key) { box.dataset.sig = key; box.textContent = ''; build(box); } }
let parts = null, ending = 0, renewing = 0, starting = false, startError = '';
/* die Abschnitte von Bedienfeld und Fenster in der Szene (confhud.js zeigt nur einen Teil davon) */
function sections() {
  const p = { start: el('section'), links: el('section'), lobby: el('section'), me: el('section'), people: el('section'), opts: el('section'), wins: el('section'), chat: el('section'), stop: el('section'), termine: el('section') };
  p.chatView = chatView();
  p.chat.append(el('h4', null, 'Chat'), p.chatView);
  return p;
}
function frame() {
  panel.textContent = '';
  const head = el('div', 'konf-h'); head.append(el('b', null, 'Konferenz'), btn('✕', () => { panel.hidden = true; }, 'x'));
  const body = el('div', 'konf-b');
  panel.append(head, body);
  parts = sections();
  body.append(parts.start, parts.lobby, parts.me, parts.links, parts.people, parts.wins, parts.opts, parts.chat, parts.stop, parts.termine);
}
function render() {
  renderPill();
  buttons.forEach(b => b.classList.toggle('live', st.active));
  if (!panel.hidden) { if (!parts) frame(); fill(parts); }
  hud.render();
}
function fill(parts) {
  const on = st.active;
  for (const k of ['links', 'lobby', 'me', 'people', 'opts', 'wins', 'chat', 'stop']) parts[k].hidden = !on;
  parts.start.hidden = on;
  parts.termine.hidden = GUEST;                           // Termine gehen auch ohne laufende Sitzung
  if (!GUEST) termin.fill(parts.termine);
  if (!on) return part(parts.start, 'start|' + startError + starting, startForm);
  parts.start.dataset.sig = '';
  const owner = !GUEST;                                  // nicht "host": so heisst unten die Anfrage an den Dienst
  parts.links.hidden = parts.lobby.hidden = parts.opts.hidden = parts.wins.hidden = parts.stop.hidden = !owner;
  parts.me.hidden = false;

  part(parts.me, ['me', GUEST, st.paused, st.seat != null, prefs.follow, guestWorkspace.hostName(), tour.key()].join('|'), box => {
    if (GUEST) box.appendChild(el('p', 'konf-lead', 'Du bist zu Gast bei ' + guestWorkspace.hostName() + '. Du kannst dich umsehen und im Konferenzraum mitarbeiten; an den Rechnern ändern kannst du nichts.'));
    if (GUEST && st.paused) box.appendChild(el('p', 'konf-warn', 'Die Übertragung ist gerade pausiert.'));
    const row = el('div', 'konf-btns');
    row.append(btn(st.seat != null ? 'Aufstehen' : 'Platz nehmen', () => { st.seat != null ? stand() : takeSeat(); }, 'haupt'), btn('Zum Konferenzraum', flyRoom));
    if (GUEST) row.append(btn('Arbeitsplatz ansehen', async () => { if (await ensure3d()) { close(); await stand(); scene.ws.enter(); } }));
    row.append(...tour.buttons());
    box.appendChild(row);
    if (GUEST) {
      const lab = el('label', 'konf-chk'), c = el('input'); c.type = 'checkbox'; c.checked = prefs.follow;
      c.addEventListener('change', () => setFollow(c.checked)); lab.append(c, el('span', null, 'Gastgeber folgen (Arbeitsplatz und Verfolgungen)')); box.appendChild(lab);
    }
  });
  const rows = st.people.map(p => [p.id, p.name, p.color, p.seat, p.at, p.host].join(','));
  part(parts.people, 'p|' + rows.join(';') + (st.me && st.me.id), box => {
    box.appendChild(el('h4', null, `Dabei (${st.people.length})`));
    for (const p of st.people) box.appendChild(peopleRow(p));
  });
  parts.chatView.sync();
  if (!owner) return;

  const l = st.links || {}, links = [['Im Heimnetz', l.lan], ['Von außerhalb (Internet)', l.public]].filter(q => q[1] && q[1].length);
  const relay = st.relay || {};
  part(parts.links, 'l|' + JSON.stringify([links, relay.state, relay.error, renewing > performance.now(), st.termine.length > 0]), box => {
    box.appendChild(el('h4', null, 'Einladungslink'));
    if (!links.length) box.appendChild(el('p', 'leer', 'Noch kein Link.'));
    for (const [name, value] of links) for (const url of [].concat(value)) {
      const lab = el('div', 'konf-link'), field = el('input'); field.type = 'text'; field.readOnly = true; field.value = url; field.setAttribute('aria-label', 'Einladungslink ' + name);
      field.addEventListener('focus', () => field.select());
      lab.append(el('small', null, name), field, btn('Kopieren', b => copy(field, b)));
      box.appendChild(lab);
    }
    if (relay.state && relay.state !== 'off' && relay.state !== 'none') {
      const good = /^(ok|up|on|running|open|connected)$/i.test(relay.state);
      box.appendChild(el('p', good ? 'konf-gut' : 'konf-warn', good ? 'Der Zugang von außen steht.' : relay.error ? 'Zugang von außen: ' + relay.error : 'Zugang von außen: ' + relay.state));
    }
    box.appendChild(el('p', 'leer', 'Jeder mit dem Link landet erst im Warteraum – du lässt jede Person einzeln rein.'));
    const sure = renewing > performance.now();
    box.appendChild(btn(sure ? 'Wirklich? Der alte Link gilt dann nicht mehr.' : 'Neuer Link', () => {
      if (!sure) { renewing = performance.now() + 4000; emit(); setTimeout(emit, 4100); return; }
      renewing = 0; host('newlink', {}, true).then(session).then(emit).catch(e => toast(e.message, 'err'));
    }, 'klein'));
    box.appendChild(el('p', 'leer', 'Ein neuer Link hebt auch auf, dass Ausgeloggte und Abgelehnte draußen bleiben. Wer schon drin ist, bleibt.' + (st.termine.length || st.invite ? ' Die Links in schon abgelegten Terminen gelten dann nicht mehr.' : '')));
  });
  part(parts.lobby, 'w|' + st.lobby.map(q => q.id + q.name).join(';'), box => {
    if (!st.lobby.length) return;
    box.appendChild(el('h4', null, `Warteraum (${st.lobby.length})`));
    for (const q of st.lobby) {
      const row = el('div', 'konf-row warten'); row.append(el('b', null, q.name),
        btn('Reinlassen', () => admit(q.id, true), 'klein haupt'), btn('Ablehnen', () => admit(q.id, false), 'klein'));
      box.appendChild(row);
    }
  });
  parts.lobby.hidden = !st.lobby.length;
  part(parts.wins, 'f|' + st.windows.map(w => [w.id, w.title, w.hidden].join(',')).join(';') + '|' + st.closed.map(w => w.id + w.title).join(';'), box => {
    box.appendChild(el('h4', null, 'Deine Fenster'));
    box.appendChild(el('p', 'leer', st.windows.length ? 'Gäste lesen alles darin mit, außer du verbirgst ein Fenster.' : 'Gerade ist kein Terminal und kein Browser-Fenster offen.'));
    for (const w of st.windows) {
      const row = el('div', 'konf-row' + (w.hidden ? ' verborgen' : ''));
      row.append(el('b', null, w.title || w.id), el('small', null, w.hidden ? 'für Gäste verborgen' : 'sichtbar'),
        btn(w.hidden ? 'Zeigen' : 'Verbergen', () => act('hide', { window: w.id, hidden: !w.hidden }).then(() => refreshWindows(true)).catch(e => toast(e.message, 'err')), 'klein'));
      box.appendChild(row);
    }
    for (const w of st.closed) {                                // verborgen und gerade nicht offen: der Platz bleibt verborgen
      const row = el('div', 'konf-row verborgen');
      row.append(el('b', null, w.title || w.id), el('small', null, 'geschlossen, bleibt verborgen'),
        btn('Zeigen', () => act('hide', { window: w.id, hidden: false }).then(() => refreshWindows(true)).catch(e => toast(e.message, 'err')), 'klein'));
      box.appendChild(row);
    }
    if (st.windows.some(w => w.hidden && w.kind !== 'web') || st.closed.some(w => w.kind !== 'web'))
      box.appendChild(el('p', 'leer', 'Solange ein Terminal verborgen ist, sehen Gäste nur die Claude-Sitzungen aus sichtbaren Claude-Fenstern.'));
  });
  part(parts.opts, ['o', st.paused, st.locked].join('|'), box => {
    for (const [on_, label, fn] of [[st.paused, 'Übertragung pausieren (Gäste sehen keine Fenster und keine neuen Zustände)', v => act('pause', { on: v })], [st.locked, 'Nur ich darf zeichnen, umschalten und den Browser bedienen', v => act('lock', { on: v })]]) {
      const lab = el('label', 'konf-chk'), c = el('input'); c.type = 'checkbox'; c.checked = on_;
      c.addEventListener('change', () => fn(c.checked).catch(e => { toast(e.message, 'err'); c.checked = !c.checked; }));
      lab.append(c, el('span', null, label)); box.appendChild(lab);
    }
  });
  part(parts.stop, 's|' + (ending > performance.now()), box => {
    const sure = ending > performance.now();
    box.appendChild(btn(sure ? 'Wirklich beenden? Alle Gäste fliegen raus.' : 'Sitzung beenden', () => {
      if (!sure) { ending = performance.now() + 4000; emit(); setTimeout(emit, 4100); return; }
      stop();
    }, 'rot breit'));
  });
}
function startForm(box) {
  box.appendChild(el('p', 'konf-lead', 'Lade andere per Link in deine Szene ein: umsehen, im Konferenzraum Platz nehmen und gemeinsam an einer Leinwand arbeiten.'));
  const warn = el('div', 'konf-warnbox');
  warn.append(el('b', null, '⚠ Gäste lesen mit'), el('p', null, 'Sie sehen alles, was du siehst – auch deine offenen Terminals, Claude-Fenster und Browser-Fenster, samt Passwörtern oder Privatem darin. Tippen oder klicken können sie dort nicht.'));
  const lab = el('label', 'konf-name'), name = el('input'); name.type = 'text'; name.maxLength = 24; name.value = saved('lk.konf.name', 'Gastgeber'); name.autocomplete = 'off';
  lab.append(el('small', null, 'Dein Name im Raum'), name);
  const go = btn(starting ? 'Startet …' : 'Verstanden, Sitzung starten', () => start(name.value.trim() || 'Gastgeber'), 'haupt breit');
  go.disabled = starting;
  box.append(warn, lab, go);
  if (startError) box.appendChild(el('p', 'konf-warn', startError));
}
/* das Kennzeichen sitzt in der Kopfleiste; im Arbeitsplatz und im Vollbild, wo es die nicht gibt, schwebt es oben in der Mitte.
   Auf dem Platz ohne Kopfleiste gehoert es in die obere Leiste des Raums (confboard.js): schwebend laege es dort ueber den Reitern. */
let seatSlot = null;                                       // auf dem Platz: die Knopfgruppe oben rechts, davor setzt es sich
function dockPill() {
  const grow = document.querySelector('#bar .grow'), dock = !!grow && grow.parentElement.clientHeight > 0 && !(scene && scene.ws.isOpen()), slot = dock ? null : seatSlot;
  if (dock) { if (pill.nextSibling !== grow) grow.before(pill); } else if (slot) { if (pill.nextSibling !== slot) slot.before(pill); } else if (pill.parentElement !== document.body) document.body.appendChild(pill);
  pill.classList.toggle('frei', !dock && !slot);
  const bar = !dock && !slot && view3d() && !scene.ws.isOpen() && innerWidth >= 900 && document.querySelector('.c3bar'), top = bar ? bar.offsetTop + bar.offsetHeight + 6 + 'px' : '';
  if (pill.style.top !== top) pill.style.top = top;                  // im Vollbild steht oben die Knopfleiste der Szene
  document.body.classList.toggle('konf-leiste', !!top && st.active);
}
function renderPill() {
  dockPill();
  const guests = st.people.filter(p => !p.host), watching = guests.filter(p => p.at === 'workspace').length;
  pill.hidden = !st.active || !!st.ended || (GUEST && !!scene && scene.ws.isOpen());
  if (pill.hidden) return;
  pill.classList.toggle('pause', st.paused); pill.classList.toggle('wartet', !GUEST && st.lobby.length > 0);
  /* neben den Reitern des Raums ist wenig Platz: dort nur das Wichtigste, Wartende zuerst */
  const n = guests.length, w = st.lobby.length, short = !!seatSlot && pill.nextSibling === seatSlot && (GUEST ? (st.paused ? 'Pause' : 'Zu Gast')
    : w ? `${w} ${w === 1 ? 'wartet' : 'warten'}` : st.paused ? 'Pause' : watching ? (watching === 1 ? '1 sieht zu' : watching + ' sehen zu') : n ? `${n} ${n === 1 ? 'Gast' : 'Gäste'}` : 'niemand da');
  const text = short || (GUEST ? (st.paused ? 'Übertragung pausiert' : guestWorkspace.hostName() === 'Gastgeber' ? 'Zu Gast' : `Zu Gast bei ${guestWorkspace.hostName()}`)
    : [st.paused ? 'Konferenz pausiert' : watching || st.lobby.length ? 'Konferenz' : 'Konferenz läuft', guests.length ? `${guests.length} ${guests.length === 1 ? 'Gast' : 'Gäste'}` : 'noch niemand da', watching ? (watching === 1 ? '1 sieht zu' : watching + ' sehen zu') : '', st.lobby.length ? `${st.lobby.length} im Warteraum` : ''].filter(Boolean).join(' · '));
  if (pill.textContent !== text) pill.textContent = text;
}
function copy(field, button) {
  const done = () => { button.textContent = 'Kopiert ✓'; setTimeout(() => button.textContent = 'Kopieren', 1800); };
  const old = () => { field.focus(); field.select(); if (document.execCommand('copy')) done(); };
  if (navigator.clipboard) navigator.clipboard.writeText(field.value).then(done, old); else old();
}
const admit = (pid, ok) => act('admit', { pid, ok }).then(() => { st.lobby = st.lobby.filter(q => q.id !== pid); emit(); }).catch(e => toast(e.message, 'err'));
let lobbyBox = null, lobbySig = '', lobbyShown = null;
function lobbyNotice() {
  if (GUEST) return;
  const q = panel.hidden ? st.lobby[0] : null, how = scene && scene.ws.isOpen() ? 'Alt+Umschalt+' : view3d() ? '' : null, more = st.lobby.length - 1;
  const sig = q ? [q.id, how, more].join('|') : '';
  if (sig === lobbySig) return; lobbySig = sig;
  if (lobbyBox) { lobbyBox.remove(); lobbyBox = null; }
  if (!q) { lobbyShown = null; return; }
  if (!lobbyShown || lobbyShown.id !== q.id) lobbyShown = { id: q.id, at: performance.now() };
  lobbyBox = toast(q.name + ' möchte rein' + (more > 0 ? ` (und ${more} weitere)` : ''), 'lobby', [['Reinlassen', () => admit(q.id, true)], ['Ablehnen', () => admit(q.id, false)]], 0);
  if (how != null) lobbyBox.querySelectorAll('button').forEach((b, i) => b.appendChild(el('kbd', null, how + (i ? 'N' : 'J'))));
}

/* ------------------------------------------------------------ Sitzung des Gastgebers */
async function host(op, body, token) {
  const r = await fetch('/api/conf/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1', ...(token ? { 'X-LK-Conf': st.token || '' } : {}) }, body: JSON.stringify(body) });
  if (!r.ok) await fail(r);
  return r.json();
}
async function session() {
  if (GUEST || location.hostname !== '127.0.0.1') return;          // nur dort bedient der Dienst den Gastgeber
  let d = null;
  try { d = await host('session', {}); } catch (e) { if (e.status !== 403 && e.status !== 404) return; }      // Dienst kurz weg: Stand behalten
  st.available = !!(d && d.available);
  if (d) { st.token = d.token; st.links = d.links || null; st.relay = d.relay || null; st.termine = d.termine || []; st.soon = d.soon || null; st.kalender = d.kalender || null; st.invite = d.link || null; }
  if (st.available) addButtons();
  calendarTrouble();
  const on = !!(d && d.active);
  if (on && !st.active) { begin(); if (d.auto) opened(d.auto); } else if (!on && st.active) halt();
  emit();
}
/* der eingetragene Kalender laesst sich nicht lesen: einmal laut sagen, sonst wuerden Termine still ausbleiben */
let trouble = '';
function calendarTrouble() {
  const error = st.kalender && st.kalender.error || '';
  if (error && error !== trouble) {
    const box = toast(`Dein Kalender ließ sich nicht lesen: ${error}. ${st.kalender.read_at ? 'Es gilt der letzte gelesene Stand.' : 'Aus ihm öffnet sich nichts.'}`, 'err', [['In Ordnung', () => box.remove()]], 0);
  }
  trouble = error;
}
/* die Karte hat zu einem Termin selbst geoeffnet: die Warnung des Startfensters kam dann nie, also hier */
function opened(title) {
  const box = toast(`Die Karte hat die Konferenz für „${title}“ geöffnet. Gäste sehen, was du siehst – rein kommt nur, wen du reinlässt.`, 'offer',
    [['In Ordnung', () => box.remove()], ['Beenden', () => { box.remove(); stop(); }]], 0);
}
async function start(name) {
  localStorage.setItem('lk.konf.name', JSON.stringify(name));
  starting = true; startError = ''; emit();
  try { await host('start', { name }, true); await session(); if (hud.isOpen() && scene) scene.ensureRoom(); }      // aus der Szene gestartet: der Raum steht in der Raumstation
  catch (e) { startError = 'Die Sitzung ließ sich nicht starten: ' + e.message; }
  starting = false; emit();
}
async function stop() {
  try { await host('stop', {}, true); } catch (e) { toast(e.message, 'err'); }
  ending = 0; await session();
}
function begin() {
  st.active = true; st.ended = ''; st.rev = -1; st.items = new Map(); st.chat = []; st.people = []; st.lobby = []; st.me = null; st.seat = null; st.paused = false; st.locked = false;
  st.view = { surface: 'board', page: 0, window: null, by: null };
  loop(++gen); emit();
}
function halt() {
  gen++; if (abort) abort.abort();
  st.active = false; st.seat = null; st.people = []; st.lobby = []; st.windows = []; st.closed = []; st.hostWs = null; st.items = new Map(); st.chat = [];
  st.tour = null; tour.reset(); termin.update(null);
  document.body.classList.remove('lk-paused'); emit();
}
function end(why) {                                        // nur Gaeste: die Sitzung ist fuer uns vorbei
  halt(); st.ended = why; hideTrail(); close();
  if (scene && scene.ws.isOpen()) scene.ws.leave();
  if (typeof es !== 'undefined' && es) es.close();
  const box = el('div'); box.id = 'konf-ende'; const card = el('div', 'card');
  card.append(el('h2', null, why === 'denied' ? 'Du wurdest ausgeloggt' : why === 'lost' ? 'Die Verbindung ist weg' : 'Die Sitzung ist beendet'),
    el('p', null, why === 'denied' ? 'Der Gastgeber hat dich aus der Sitzung ausgeloggt. Bis bald!' : why === 'lost' ? 'Der Gastgeber ist gerade nicht erreichbar.' : 'Der Gastgeber hat die Konferenz beendet.'),
    btn(why === 'lost' ? 'Neu versuchen' : 'Zurück zur Anmeldung', () => location.reload(), 'haupt'));
  box.appendChild(card); document.body.appendChild(box);
}

/* die Kalenderdatei: wie host(), aber der Inhalt ist kein JSON */
async function hostFile(op, body) {
  const r = await fetch('/api/conf/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1', 'X-LK-Conf': st.token || '' }, body: JSON.stringify(body) });
  if (!r.ok) await fail(r);
  return r.blob();
}

/* ------------------------------------------------------------ Start */
const tour = createTour({ st, GUEST, el, btn, toast, person, act, poke, close: () => close(), ensure3d, stand, sitAny, scene: () => scene });
const termin = createTermin({ st, GUEST, el, btn, toast, hostName: () => saved('lk.konf.name', 'Gastgeber'), open: () => open(), close: () => close(), ensure3d, sitAny, takeSeat, host, hostFile, session, scene: () => scene,
  stage: () => stage, leaveTour: () => tour.leave(), over: () => !!st.ended });
/* vor der Leinwand: die Tasten des Gastgebers (G, J, N) muessen als erste dran sein */
const hud = createHud({ st, GUEST, el, btn, toast, person, sections, fill, admit: (pid, ok) => admit(pid, ok), kick: pid => act('kick', { pid }),
  kickNote: 'Die Verbindung wird sofort getrennt. Wieder rein kommt diese Person erst, wenn du einen neuen Link erzeugst.', openPanel: () => open(), refresh: () => { session(); refreshWindows(true); },
  knocking: () => lobbyBox && lobbyBox.isConnected ? lobbyShown : null, view3d, inWorkspace: () => !!scene && scene.ws.isOpen(), holoTyping: () => !!scene && scene.holoTyping() });
export const board = createBoard({ st, prefs, room, act, upload, picture, frames, subscribe, emit, mayAct, others, person, poke, toast, stand, refreshWindows, chatView, peopleRow, hostName: () => guestWorkspace.hostName(), GUEST,
  calendarFile: k => termin.download(k), planLink: (k, label, which, cls) => termin.planLink(k, label, which, cls),
  pillSlot: at => { seatSlot = at; renderPill(); },
  setForAll: v => { prefs.forAll = !!v; if (!GUEST) localStorage.setItem('lk.konf.forall', JSON.stringify(prefs.forAll)); emit(); } });
document.body.append(panel, pill);
pill.addEventListener('click', e => { e.stopPropagation(); sceneToggle(); });
document.addEventListener('fullscreenchange', () => requestAnimationFrame(renderPill));      // mit der Kopfleiste kommt und geht sein Platz
panel.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); });      // Tippen im Bedienfeld steuert nicht die Karte
for (const ev of ['click', 'pointerdown', 'wheel', 'dblclick', 'contextmenu']) panel.addEventListener(ev, e => e.stopPropagation());
subscribe(() => { render(); lobbyNotice(); });
if (GUEST) { st.available = true; st.active = true; addButtons(); loop(++gen); }
else {
  session();
  let beat = 0;
  setInterval(() => { if (st.available && !document.hidden && (!st.active || !panel.hidden || ++beat % 6 === 0)) session(); }, 5000);
}
window.lkConf = { st, prefs, open, close, sit, stand, board, takeSeat, flyRoom, setFollow, tour };
