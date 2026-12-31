/* Laborkarte 3D – Kino (nur Raumstation): ein Raumschiff, das bei Bedarf angeflogen kommt und an seiner Seite wie ein Raumdock ein grosses LCD
   ausklappt. Den Stream kann der Browser nicht selbst zeichnen: Die Meerkat-App legt das echte Moonlight-Fenster ueber die Seite, genau auf das
   Rechteck, das die Seite meldet (LKB.screen, docs/BRIDGE.md). Darum liegt das fertig ausgeklappte LCD still in der Ebene z = cz, die Kamera sitzt im
   Kino exakt frontal davor (das Rechteck ist dann achsenparallel), nichts von der Seite liegt darueber, und waehrend der Film laeuft wird die Szene
   nicht mehr neu gerechnet.
   Das Schiff gehoert zu dem Rechner, von dem gestreamt wird (oder fest zum Knoten mit "cinema": true in der Topologie), und ist zunaechst nicht da:
   Erst Wecken, Neustart in ein anderes System oder ein eigener Befehl an diesem Rechner (Ereignis lk:boot aus bridge.js) oder ein Stream rufen es;
   Herunterfahren schickt es wieder weg. */
import * as THREE from './vendor/three.module.min.js';
import { clamp, canvasTex } from './c3kit.js';
import { Parts, hullMat, glowMat, meshOf } from './c3st.js';

const V3 = THREE.Vector3;
const SW = 72, SH = 40.5, CY = 310;                  // LCD 16:9 in Welteinheiten, Hoehe seiner Mitte: so hoch, dass keine Station dahinter liegt
const FOV = 40;                                      // Blickwinkel auf dem Kinoplatz
const OUT = 305;                                     // Abstand des Schiffs von der Mitte der Station seines Rechners, nach aussen
const H1 = [.50, .55, .63], H2 = [.25, .29, .37], H3 = [.075, .09, .13], H4 = [.135, .16, .22], SOLAR = [.025, .055, .17], SOLAR2 = [.10, .19, .42];
const WIN = [2.3, 1.75, .95], AMBER = [2.4, 1.3, .38], RED = [2.0, .22, .2], LAMP = [2.6, 2.4, 2.0];
/* Anflug von hinten oben, am Ende genau laengs (+x); Abflug nach vorn und hoch. Werte relativ zum Liegeplatz. */
const ARRIVE = [new V3(-500, 330, -650), new V3(-280, 8, -4), new V3()], LEAVE = [new V3(), new V3(300, 0, 0), new V3(900, 260, -420)];
const smooth = v => { const u = clamp(v, 0, 1); return u * u * (3 - 2 * u); };
const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'PageUp', 'PageDown', 'Space', 'ControlLeft', 'ControlRight', 'KeyC', 'KeyV', 'KeyF', 'Home', 'KeyK', 'KeyG', 'BracketLeft']);
/* was ueber der Leinwand liegen koennte, ohne dass das Kino es ausblendet: dann lieber das Fenster kurz verstecken */
const OVER = ['#alerts:not(.closed)', '#banner:not([hidden])', '#panel:not(.closed)', '.banner3d', '#c3set:not([hidden])', '#c3kino-pick:not([hidden])'];

export function createKino(api) {
  const c3 = document.querySelector('#c3'), cv = document.querySelector('#c3cv');
  let cx = 0, cz = 0, hx = 0, hz = 0, scene = null;                 // scene: Meshes des aktuellen Aufbaus (nach jedem Neuaufbau neu)
  let stations = null, picked = null;                                // picked: der Rechner, der das Schiff zuletzt gerufen hat
  let cur = 'unknown', info = null, pending = 0, lostAt = 0;
  let seat = false, k = 0, fovOwn = false, holdCam = false, wasHold = false, dirty = false, dirtyAt = 0, lastTs = 0;
  let shown = false, sentKey = '', sentAt = 0, lastRect = null, inflight = false, queued = null, texKey = '', labelKey = '';

  /* ---------------------------------------------------------------- zu welchem Rechner das Schiff gehoert */
  const fixed = () => Object.keys(S.N).find(id => S.N[id].cinema) || null;
  const streamHosts = () => window.LKB ? LKB.streamHosts().map(h => h.node) : [];
  const hostId = () => fixed() || (picked && S.N[picked] ? picked : null) || streamHosts()[0] || null;

  const booted = Object.keys((window.LKB && LKB.booted) || {}).find(id => LKB.booted[id] && (fixed() ? id === fixed() : streamHosts().includes(id)));
  if (booted) picked = booted;
  let open = !!booted;                                                                              // gerufen oder nicht
  let up = open ? 1 : 0, dock = up, lit = up, away = open ? 0 : 1;                  // Anflug, Ausklappen, LCD an, Abflug (1 = weg), je 0..1
  const present = () => open || dock > 0 || away < 1;
  const ready = () => open && up === 1 && dock === 1 && lit === 1;
  const active = () => api.active() && !!scene;
  const eff = () => cur !== 'none' && cur !== 'unknown' ? cur : pending ? 'starting' : 'none';
  /* nur im Reiter von Meerkat setzt das Plugin das Moonlight-Fenster auf die Leinwand; sonst zeichnet die Seite das Bild auch auf dem Kinoplatz selbst */
  const inMeerkat = location.hash === '#meerkat' || sessionStorage.getItem('lk.host') === 'meerkat';
  const hold = () => inMeerkat && seat && k === 1 && ready() && eff() === 'live';

  /* ---------------------------------------------------------------- Bedienoberflaeche (liegt nie ueber der Leinwand) */
  const bar = document.createElement('div'); bar.id = 'c3kino-bar'; bar.hidden = true;
  bar.innerHTML = '<button class="c3b" data-k="leave">Platz verlassen</button><span></span><button class="c3b" data-k="stop">Stream beenden</button>';
  const pick = document.createElement('div'); pick.id = 'c3kino-pick'; pick.hidden = true;
  c3.append(bar, pick);
  bar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; b.blur();
    if (b.dataset.k === 'leave') leave();
    else { hide(); window.LKB && LKB.stop().catch(err => { bar.querySelector('span').textContent = 'Beenden hat nicht geklappt: ' + err.message; }); }
  });

  let unsubPick = null, pickHtml = '';
  function renderPick() {
    if (pick.hidden) return;
    const s = window.LKB && LKB.state(), hosts = s ? LKB.streamHosts() : [];
    const h = '<div class="kp-h"><b>Remote Desktop – Stream starten</b><button data-k="x" title="Schließen">✕</button></div>' + (!s ? '<p>Zum Streamen braucht es Meerkat mit dem Moonlight-Plugin.</p>'
      : !hosts.length ? '<p>Gerade bietet kein Rechner einen Stream an.</p>'
        : '<p>Von welchem Rechner?</p>' + hosts.map(q => `<button class="kp-host" data-k="host" data-node="${esc(q.node)}"><i class="dot ${q.online ? 'on' : 'off'}"></i><b>${esc(typeof nlabel === 'function' ? nlabel(q.node) : q.label)}</b><small>${q.online ? 'bereit' : 'ist aus'}</small></button>`).join(''));
    if (h !== pickHtml) { pickHtml = h; pick.innerHTML = h; }
  }
  function openPick() {
    if (document.pointerLockElement) document.exitPointerLock();
    api.dropKeys(); api.clearHover(); pick.hidden = false; pickHtml = '';
    if (!unsubPick && window.LKB) unsubPick = LKB.subscribe(renderPick);
    renderPick();
    if (window.LKB) LKB.refresh();
  }
  function closePick() { pick.hidden = true; if (unsubPick) { unsubPick(); unsubPick = null; } }
  pick.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    closePick();
    if (b.dataset.k !== 'host') return;
    holdCam = true; try { LKB.openStream(b.dataset.node); } finally { holdCam = false; }     // Ablauf laeuft im Seitenpanel, die Kamera bleibt beim Kino
  });

  /* ---------------------------------------------------------------- Platz nehmen und aufstehen */
  function classes(on) { c3.classList.toggle('kino-on', on); document.body.classList.toggle('kino-on', on); bar.hidden = !on; bar.style.top = ''; }
  function sit() {
    if (seat || !active() || api.vr()) return;
    closePick(); api.prepare(); seat = true; classes(true); api.kick();
  }
  function stand() {
    if (!seat) return;
    seat = false; hide(); classes(false); api.kick();
  }
  /* bewusst aufgestanden (Knopf, Escape): wer ueber den Knoten im Panel kam, sieht danach sonst wieder den Knoten und keine Leinwand mehr */
  function leave() {
    stand();
    if (eff() !== 'none') api.flyTo(station);
  }
  function click() {
    if (api.vr()) return;
    if (eff() !== 'none') return sit();
    if (api.camera().position.distanceTo(new V3(cx, CY, cz)) > 260) api.flyTo(station);
    openPick();
  }
  /* 3D-Ansicht oder Raumstation wird verlassen: Fenster sofort verstecken, Kamera zurueckgeben */
  function leaveView() {
    closePick(); stand();
    if (k || fovOwn) { k = 0; fov(api.cfg.fov); fovOwn = false; }
  }

  /* ---------------------------------------------------------------- Anflug, Ausklappen, Abflug */
  const _d = new V3(), _t = new V3(), _q = new V3();
  function pose(ts) {
    if (!scene) return;
    const { group } = scene;
    group.visible = present();
    let path = null, e = 0, level = 1;
    if (away > 0) { path = LEAVE; e = away ** 3; level = clamp(away * 3, 0, 1); }
    else if (up < 1) { path = ARRIVE; e = 1 - (1 - up) ** 3; level = 1 - smooth((up - .6) / .4); }
    if (!path) { group.position.set(cx, CY, cz); group.rotation.set(0, 0, 0); }
    else {
      const [a, b, c] = path, f = Math.min(e, .999);
      _q.set(0, 0, 0).addScaledVector(a, (1 - e) ** 2).addScaledVector(b, 2 * e * (1 - e)).addScaledVector(c, e * e);
      _d.copy(b).sub(a).multiplyScalar(2 * (1 - f)).addScaledVector(_t.copy(c).sub(b), 2 * f);
      group.position.set(cx + _q.x, CY + _q.y, cz + _q.z);
      const yaw = Math.atan2(-_d.z, _d.x), pitch = Math.atan2(_d.y, Math.hypot(_d.x, _d.z));
      group.rotation.set(yaw * .45 * level, yaw * level, pitch * level, 'YZX');
    }
    const thrust = away > 0 ? .5 + away * 1.6 : up < 1 ? 1.3 - up : .16;
    scene.flames.forEach((m, i) => { m.scale.x = thrust * (ts ? .92 + .08 * Math.sin(ts / 47 + i * 2) : 1); });
    for (const p of scene.proxies) {                           // was nicht da ist, laesst sich auch nicht anklicken
      const i = scene.pick.indexOf(p);
      if (open && i < 0) scene.pick.push(p); else if (!open && i >= 0) scene.pick.splice(i, 1);
    }
  }
  /* Tore auf, Geruest und LCD heraus, zuletzt die beiden Seitenfluegel des LCD aufklappen */
  function unfold() {
    if (!scene) return;
    const doors = smooth(dock / .34), frame = smooth((dock - .2) / .4), slide = smooth((dock - .26) / .34), wings = smooth((dock - .6) / .4);
    scene.doors.forEach((d, i) => { d.rotation.x = (i ? 1 : -1) * 1.95 * doors; });
    scene.gantry.position.z = -23 * (1 - frame);
    scene.display.position.z = -15 * (1 - slide);
    scene.wings.forEach((w, i) => { const a = Math.PI * (1 - wings); w.rotation.y = (i ? 1 : -1) * a; w.position.z = -2.4 * a / Math.PI; });
    const len = 22 + scene.display.position.z - 1.4;
    scene.struts.forEach(m => { m.scale.z = len; m.position.z = -22 + len / 2; });
  }
  function reveal(on) {
    if (on === open) return;
    if (!on) { closePick(); stand(); lit = 0; }
    else if (away > 0) { moor(); up = 0; dock = 0; lit = 0; away = 0; }                 // nur ein abwesendes Schiff wechselt den Liegeplatz
    open = on;
    if (api.still()) { up = 1; dock = lit = on ? 1 : 0; away = on ? 0 : 1; }
    dirty = true; unfold(); pose(); relabel(); api.relabel(); api.kick();
  }
  window.addEventListener('lk:boot', e => {
    const d = e.detail || {}, own = fixed();
    if (!d.up) { if (d.node === hostId() && eff() === 'none') reveal(false); return; }
    if (own ? d.node !== own : !(streamHosts().includes(d.node) || d.node === picked)) return;     // von dort laesst sich nichts streamen
    if (!present()) picked = d.node;
    const fresh = !open;
    reveal(true);
    /* beim Rufen den Blick so weit zuruecknehmen, dass Rechner und Schiff zu sehen sind (beim Heranfahren laege es im Ruecken) */
    if (fresh && active() && !api.vr() && !seat) api.glide(pair);
  });
  const pair = {
    kind: 'kino',
    view: cam => { const x = (hx + cx) / 2, z = (hz + cz) / 2 + 10; return cam === 'rts' ? { tx: x, ty: CY * .65, tz: z, yaw: 0, pitch: .24, dist: 540 } : { x, y: CY + 90, z: z + 470, yaw: 0, pitch: -.3 }; },
  };

  /* ---------------------------------------------------------------- Zustand von Meerkat */
  function onState(s) {
    const raw = s && s.screen ? s.screen.state || 'none' : null;
    if (raw === null) {                                        // Meerkat weg: kurze Aussetzer abwarten
      if (cur === 'unknown' || cur === 'none') return;
      lostAt ||= performance.now();
      if (performance.now() - lostAt < 5000) return;
    }
    lostAt = 0;
    const next = raw ?? 'none', scr = (s && s.screen) || null, waited = !!pending;
    if (next === 'none' && pending) return;                     // die Seite hat gerade gestartet, der Zustand kommt noch
    if (next === cur && (!scr || (info && scr.title === info.title && scr.text === info.text))) return;      // nichts Neues (kommt alle paar Sekunden)
    const started = cur === 'none' && next !== 'none', ended = next === 'none' && cur !== 'none' && cur !== 'unknown';
    if (next !== 'none') { pending = 0; reveal(true); }
    cur = next; info = scr;
    if (started && !waited && !document.hidden) sit();
    if (ended) stand();
    relabel(); api.kick();
  }
  window.addEventListener('lk:stream', e => {                  // die Seite selbst hat gerade erfolgreich gestartet
    if (!active()) return;
    const d = e.detail || {};
    if (!present() && d.node) picked = d.node;
    reveal(true);
    if (cur === 'none' || cur === 'unknown') { pending = performance.now(); info = { title: d.title || '', text: '' }; }
    sit(); relabel(); api.kick();
  });

  /* ---------------------------------------------------------------- Tastatur und Maus auf dem Kinoplatz */
  window.addEventListener('keydown', e => {
    if (!api.active() || (e.target && e.target.matches && e.target.matches('textarea,input[type=text]'))) return;      // wer tippt, bleibt sitzen
    if (!pick.hidden && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closePick(); return; }
    if (!seat) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); leave(); return; }
    if (MOVE.has(e.code) && !e.altKey && !e.metaKey && !(e.ctrlKey && !e.code.startsWith('Control'))) stand();          // Kamera bewegen heisst aufstehen; die Taste wirkt wie gewohnt
    else if (['KeyT', 'KeyL', 'KeyH', 'KeyM', 'F1'].includes(e.code) && !e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  let down = null;
  const onSeat = e => seat && api.active() && e.target === cv;
  window.addEventListener('pointerdown', e => {
    if (!pick.hidden && !pick.contains(e.target) && e.target === cv) closePick();
    if (!onSeat(e)) return;
    e.preventDefault(); e.stopImmediatePropagation(); down = { x: e.clientX, y: e.clientY, btn: e.button };
  }, true);
  window.addEventListener('pointermove', e => {
    if (!down || !onSeat(e)) return;
    if (!e.buttons) down = null; else if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) { down = null; stand(); }        // ziehen = Kamera bewegen
  }, true);
  window.addEventListener('pointerup', e => { const d = down; down = null; if (!onSeat(e)) return; e.stopImmediatePropagation(); if (d && d.btn === 2) stand(); }, true);
  window.addEventListener('dblclick', e => { if (onSeat(e)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('wheel', e => { if (!onSeat(e)) return; e.preventDefault(); e.stopImmediatePropagation(); stand(); }, { capture: true, passive: false });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stand(); });
  window.addEventListener('pagehide', () => hide());

  /* ---------------------------------------------------------------- Rechteck der Leinwand melden */
  function send(rect, visible) { queued = [rect, visible, !visible && watching()]; pump(); }                // immer nur eine Meldung unterwegs, damit "verstecken" nie ueberholt wird
  function pump() {
    if (inflight || !queued || !window.LKB) return;
    const [rect, visible, watch] = queued; queued = null; inflight = true;
    LKB.screen(rect, visible, watch).finally(() => { inflight = false; pump(); });
  }
  function hide() { if (!shown) return; shown = false; send(lastRect, false); }
  const _p = new V3();
  function screenRect() {
    const r = cv.getBoundingClientRect(), cam = api.camera();
    const at = (x, y) => { _p.set(cx + x, CY + y, cz).project(cam); return [r.left + (_p.x + 1) / 2 * r.width, r.top + (1 - _p.y) / 2 * r.height]; };
    const [x0, y0] = at(-SW / 2, SH / 2), [x1, y1] = at(SW / 2, -SH / 2), n = v => Math.round(v * 10) / 10;
    return { x: n(x0), y: n(y0), w: n(x1 - x0), h: n(y1 - y0), vw: innerWidth, vh: innerHeight };
  }
  const covered = r => OVER.some(q => { const e = document.querySelector(q); if (!e || !e.getClientRects().length) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.left < r.x + r.w && b.right > r.x && b.top < r.y + r.h && b.bottom > r.y; });
  function report() {
    let r = null;
    if (hold() && !document.hidden && api.active()) { r = screenRect(); if (covered(r)) r = null; }
    if (!r) return hide();
    const key = r.x + '|' + r.y + '|' + r.w + '|' + r.h + '|' + r.vw + '|' + r.vh, now = performance.now();
    if (shown && key === sentKey && now - sentAt < 900) return;
    shown = true; sentKey = key; sentAt = now; lastRect = r; send(r, true);
  }
  setInterval(() => {                                               // Lebenszeichen auch dann, wenn gerade keine Bilder kommen
    if (shown || seat) report();
    else if (lastRect && watching()) send(lastRect, false);         // von der Seite betrachtet: das Fenster bleibt unter der Seite liegen
  }, 500);

  /* ---------------------------------------------------------------- Zusehen von der Seite */
  /* Schaut die Kamera nicht frontal, liegt das Fenster von Moonlight unsichtbar unter der Seite; sein Bild kommt dann roh vom Kartendienst
     und wird als Flaeche der Szene gezeichnet, aus jedem Winkel. */
  const feed = document.createElement('canvas');
  let feedAt = 0, feedSeq = 0, fetching = false, token = null;
  const watching = () => !hold() && eff() === 'live' && open && api.active() && !document.hidden;
  async function session() {
    const r = await fetch('/api/canvas/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    token = r.ok ? (await r.json()).token || null : null;
  }
  async function grab() {
    if (fetching || !watching() || (inMeerkat && !lastRect)) return;
    fetching = true;
    try {
      if (!token) await session();
      const r = token && await fetch('/api/canvas/stream', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Canvas': token }, body: '{}' });
      if (r && r.status === 401) token = null;
      if (r && r.status === 200) {
        const buf = await r.arrayBuffer(), head = new DataView(buf), w = head.getUint32(0), h = head.getUint32(4);
        if (w && h && buf.byteLength === 8 + w * h * 4) {
          if (feed.width !== w || feed.height !== h) { feed.width = w; feed.height = h; }
          feed.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf, 8), w, h), 0, 0);
          feedAt = performance.now(); feedSeq++; drawScreen(feedAt); api.kick();
        }
      }
    } catch (e) { }
    fetching = false;
  }
  setInterval(grab, 66);                                             // bis 15 Bilder je Sekunde, nie mehr als eine Anfrage zugleich

  /* ---------------------------------------------------------------- Bild auf der Leinwand */
  function wrap(g, text, x, y, w, lh) {
    let line = '';
    for (const word of String(text).split(/\s+/)) { if (line && g.measureText(line + ' ' + word).width > w) { g.fillText(line, x, y); y += lh; line = word; } else line = line ? line + ' ' + word : word; }
    g.fillText(line, x, y);
  }
  function drawScreen(now) {
    const e = eff(), title = (info && info.title) || '', text = (info && info.text) || '';
    /* 'black' nur, wenn Meerkat nichts zu sagen hat: sonst (unter Windows etwa: eigenes Fenster) steht der Grund auf der Leinwand */
    const mode = e !== 'live' ? e : !seat ? 'away' : !(inMeerkat && k === 1 && ready()) ? 'soon' : text ? 'note' : 'black';
    const live = (mode === 'away' || mode === 'soon') && performance.now() - feedAt < 1500;          // ein frisches Bild des Streams
    const dots = !live && (mode === 'starting' || mode === 'soon') ? Math.floor(now / 400) % 4 : 0;
    const key = live ? 'feed|' + feedSeq : mode + '|' + dots + '|' + title + '|' + text;
    if (key === texKey) return; texKey = key; dirty = true;
    const t = scene.screen.material.map, g = t.image.getContext('2d'), W = t.image.width, H = t.image.height;
    if (mode === 'black') { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); t.needsUpdate = true; return; }
    if (live) { g.drawImage(feed, 0, 0, W, H); t.needsUpdate = true; return; }
    const bg = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * .7); bg.addColorStop(0, mode === 'failed' ? '#3a0f18' : '#14264a'); bg.addColorStop(1, '#03060d');
    g.fillStyle = bg; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle';
    const say = (s, y, px, col, bold = 600) => { g.font = `${bold} ${px}px system-ui,sans-serif`; g.fillStyle = col; wrap(g, s, W / 2, y, W - 160, px * 1.25); };
    if (mode === 'none') { say('REMOTE DESKTOP', H * .44, 104, '#8aa6e0', 800); say('Bereit · Klick: Stream wählen', H * .68, 46, '#54678f', 500); }
    else {
      if (title) say(title, H * .19, 76, '#ffc56b', 700);
      if (mode === 'failed') { say('Der Stream ist nicht gestartet', H * .42, 62, '#ff9aa8', 700); say(text || 'Kein Grund genannt.', H * .60, 38, '#e8c9cf', 400); }
      else if (mode === 'note') say(text, H * .50, 56, '#e8f0ff', 600);
      else if (mode === 'away') { say('▶ Der Stream läuft', H * .46, 100, '#e8f0ff', 800); say('Klick: Platz nehmen', H * .72, 76, '#8ab4ff', 700); }
      else { say((mode === 'soon' ? 'Gleich geht’s los' : 'Stream wird gestartet') + ' …', H * .46, 68, '#e8f0ff', 700); if (mode === 'starting' && text) say(text, H * .62, 38, '#9fb4d8', 400); for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(W / 2 + (i - 1) * 60, H * .80, i < dots ? 15 : 8, 0, 7); g.fillStyle = i < dots ? '#ffc56b' : '#34456b'; g.fill(); } }
    }
    t.needsUpdate = true;
  }

  /* ---------------------------------------------------------------- Aufbau */
  const station = {
    id: '#kino', kind: 'kino', name: 'Remote Desktop', R: 92, nodes: [], get cx() { return cx; }, get cz() { return cz; }, get hidden() { return !open; },
    html: () => { const e = eff(); return `<i class="dot ${e === 'live' ? 'on' : e === 'starting' ? 'warn' : e === 'failed' ? 'down' : 'off'}"></i><span><b>Remote Desktop</b><small>${{ live: 'Stream läuft', starting: 'startet …', failed: 'nicht gestartet', none: 'bereit' }[e] || e}</small></span>`; },
    anchor: out => out.set(cx, CY + SH / 2 + 38, cz),
    view: cam => cam === 'rts' ? { tx: cx, ty: CY, tz: cz, yaw: 0, pitch: .04, dist: 235 } : { x: cx, y: CY + 6, z: cz + 235, yaw: 0, pitch: -.02 },
  };
  function relabel() { const h = station.html(); if (h !== labelKey) { labelKey = h; api.relabel(); } }

  /* Liegeplatz: neben seinem Rechner, vom Stationsdeck aus nach aussen; ohne diesen ein freier Platz, in den keine Station hineinragt */
  function spot(st, id) {
    const s = id && st.stationOf(id);
    if (s) {
      const [x, z] = st.nodeXZ(id), d = Math.hypot(x - s.cx, z - s.cz) || 1, r = OUT * (s.scale || 1);
      return [Math.round(s.cx + (x - s.cx) / d * r), Math.round(s.cz + (z - s.cz) / d * r) - 20];
    }
    const free = [[0, 170], [0, -130], [0, 560], [0, -730]].find(([x, z]) => st.stations.every(s => Math.hypot(s.cx - x, s.cz - z) > s.R + 115));
    return free || [0, st.bounds[3] + 170];
  }
  function moor() {
    if (!stations) return;
    const id = hostId();
    [cx, cz] = spot(stations, id);
    [hx, hz] = id && stations.stationOf(id) ? stations.nodeXZ(id) : [cx, cz];
  }

  /* ein Stueck LCD von x0 bis x1, es zeigt den Ausschnitt u0..u1 des gemeinsamen Bildes; dahinter Gehaeuse, am Rand ein schmaler Rahmen */
  function panel(group, mat, x0, x1, u0, u1, side) {
    const geo = new THREE.PlaneGeometry(x1 - x0, SH), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) ? u1 : u0);
    geo.translate((x0 + x1) / 2, 0, 0);
    const face = new THREE.Mesh(geo, mat), B = new Parts(), G = new Parts(), w = x1 - x0, mx = (x0 + x1) / 2;
    B.box(w, SH + 1.6, 1, mx, 0, -.62, H3);
    for (const d of [-1, 1]) B.box(w, .8, .3, mx, d * (SH / 2 + .4), 0, H4);
    if (side) B.box(.8, SH + 1.6, .3, side < 0 ? x0 - .4 : x1 + .4, 0, 0, H4);
    else G.box(.9, .3, .1, mx, -SH / 2 - .4, .2, [.3, 1.8, .7]);                    // Betriebslampe
    group.add(face, meshOf(B, hullMat()));
    if (!G.empty) group.add(meshOf(G, glowMat()));
    return face;
  }

  /* Tor der Ladebucht; s = 1 oben, -1 unten. Drehachse an der Aussenkante. */
  function door(s) {
    const H = new Parts(), G = new Parts(), y = v => -s * v;
    H.box(80, 24, 1.6, 0, y(12), 0, H2);
    for (let x = -36; x <= 36; x += 12) H.box(2, 22, .5, x, y(12), .9, H4);
    H.box(80, 1.6, 2.4, 0, y(23.2), 0, H1);
    G.box(76, .5, .2, 0, y(20.6), 1.2, [1.5, .2, .18]);
    G.box(76, .35, .2, 0, y(5), -.95, AMBER);
    for (let x = -30; x <= 30; x += 15) { G.sph(.95, x, y(19), -1.1, LAMP, 10); H.box(3, 3, .7, x, y(19), -.95, H1); }
    const pivot = new THREE.Group(); pivot.position.set(0, CY + s * 24, -8); pivot.add(meshOf(H, hullMat()), meshOf(G, glowMat()));
    return pivot;
  }

  function build(g, city, st) {
    stations = st; moor();
    const group = new THREE.Group(); group.name = 'kino'; g.add(group);                 // Drehpunkt in der Mitte des LCD
    const ship = new THREE.Group(); ship.position.y = -CY; group.add(ship);
    const H = new Parts(), G = new Parts(), B1 = new Parts(), B2 = new Parts();

    /* Rumpf rings um die Ladebucht: Oberdeck, Kiel, Seitenwaende, Rueckwand */
    for (const s of [-1, 1]) {
      H.box(104, 8, 26, 0, CY + s * 28, -21, H4); H.box(90, 4, 20, 0, CY + s * 34, -23, H2);
      H.box(12, 48, 26, s * 46, CY, -21, H2);
      H.box(30, 1, 14, -30, CY + s * 38, -27, s > 0 ? SOLAR2 : SOLAR); H.box(1.4, 3, 1.4, -30, CY + s * 36.6, -27, H1);
      G.box(104, .3, .2, 0, CY + s * 24.6, -7.9, AMBER);
      for (let i = 0; i < 31; i++) {                                                    // Fensterreihen
        if ((i * 7 + s + 6) % 5) G.box(1.3, .8, .2, -48 + i * 3.2, CY + s * 27.2, -7.9, WIN);
        if ((i * 3 + s + 6) % 4 === 0) G.box(1.3, .8, .2, -48 + i * 3.2, CY + s * 30.2, -7.9, WIN);
      }
      for (let y = -18; y <= 18; y += 6) G.box(1.6, .7, .2, s * 49, CY + y, -7.9, WIN);
    }
    H.box(80, 48, 12, 0, CY, -28, H3);
    for (const x of [-30, -12, 12, 30]) H.box(1.2, 46, 1, x, CY, -21.6, H2);
    for (const y of [-20, 0, 20]) G.box(68, .35, .2, 0, CY + y, -21.9, [1.2, .65, .2]);

    /* Bug rechts (achtkantig zulaufend), Bruecke und Antenne oben */
    H.add(new THREE.CylinderGeometry(.12, 1, 1, 8, 1, false, Math.PI / 8), H4, 84, CY, -21, 0, 0, -Math.PI / 2, 32, 64, 13);
    H.add(new THREE.CylinderGeometry(.14, 1, 1, 8, 1, false, Math.PI / 8), H1, 88, CY - 3, -21, 0, 0, -Math.PI / 2, 12, 60, 15);
    H.box(8, 40, 15, 54, CY, -21, H2); G.sph(1.3, 118.5, CY - 3, -21, [1.2, 2.2, 3.0], 10);
    for (const s of [-1, 1]) {
      G.box(16, .5, .2, 66, CY + s * 14, -8.3, WIN);
      H.box(34, 2.4, 9, -52, CY + s * 42, -25, H4, 0, 0, -s * .5); H.box(22, 2.6, 9.4, -63, CY + s * 49.5, -25, H1, 0, 0, -s * .5);   // Heckflossen
      G.sph(.9, -72, CY + s * 55.5, -25, RED, 8);
    }
    H.dome(10, 28, CY + 36, -23, H1, 20, .65); G.band(9.3, CY + 38.2, 26, WIN, .8, .9, 28, -23, .3, 5);
    H.cyl(.3, .6, 18, -44, CY + 45, -23, H2, 8); G.sph(.9, -44, CY + 54.5, -23, RED, 8);
    H.cyl(3.4, 3.4, .6, -14, CY + 39, -23, H1, 16, .5); H.cyl(.4, .4, 4, -14, CY + 37, -23, H2, 8);

    /* Antrieb links: Block mit drei Duesen */
    H.box(16, 56, 22, -59, CY, -21, H2); H.box(6, 62, 16, -55, CY, -21, H4);
    const flameGeo = new THREE.ConeGeometry(5.2, 30, 14, 1, true); flameGeo.rotateZ(Math.PI / 2); flameGeo.translate(-15, 0, 0);
    const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(.3, .65, 1.6), transparent: true, opacity: .7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const flames = [-18, 0, 18].map(dy => {
      H.cyl(7.4, 5.6, 10, -72, CY + dy, -21, H1, 14, 0, 0, Math.PI / 2);
      G.cyl(5.8, 5.8, .6, -77.2, CY + dy, -21, [1.1, 2.0, 3.0], 14, 0, 0, Math.PI / 2);
      const f = new THREE.Mesh(flameGeo, flameMat); f.position.set(-77.6, CY + dy, -21); ship.add(f); return f;
    });
    for (const s of [-1, 1]) { B1.sph(1, -64, CY + s * 31.5, -12, RED, 8); B2.sph(1, 52, CY + s * 31.5, -9, [.25, 2.0, .6], 8); }

    /* Dockgeruest: schiebt sich rechts und links neben dem LCD nach vorn */
    const F = new Parts(), L = new Parts();
    for (const s of [-1, 1]) {
      F.box(1.2, 52, 1.2, s * 41, CY, 3, H1); F.box(1.2, 52, 1.2, s * 45.5, CY, -3, H2);
      for (let y = -22; y <= 22; y += 8.8) { F.box(5.4, .6, .6, s * 43.2, CY + y, 0, H2, s * .93); F.box(5.4, .6, .6, s * 43.2, CY + y + 4.4, 0, H2, -s * .93); L.sph(.75, s * 40.2, CY + y, 3.4, LAMP, 8); }
      F.box(92, 1.2, 1.2, 0, CY + s * 25.8, 3, H1); F.box(92, .8, .8, 0, CY + s * 25.8, -3, H2);
      for (let x = -40; x <= 40; x += 8) { F.box(.5, .5, 6, x, CY + s * 25.8, 0, H2); ((x / 8) & 1 ? B1 : B2).sph(.55, x + 4, CY + s * 26.7, 3.2, AMBER, 8); }
    }
    const gantry = new THREE.Group(); gantry.add(meshOf(F, hullMat()), meshOf(L, glowMat())); ship.add(gantry);

    /* Lichtlaeufer oben und unten: die am Geruest fahren mit ihm (eigene Gruppen waeren Aufwand ohne Gewinn, sie sitzen knapp vor der Bucht) */
    const bulbs = [meshOf(B1, glowMat()), meshOf(B2, glowMat())];
    ship.add(meshOf(H, hullMat()), meshOf(G, glowMat()));
    gantry.add(...bulbs);

    const doors = [door(1), door(-1)]; ship.add(...doors);

    const sign = new THREE.Mesh(new THREE.PlaneGeometry(46, 5.75), new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, map: canvasTex(1280, 160, (c, w, h) => {
      c.font = '800 112px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#ff9a2a'; c.shadowBlur = 24; c.fillStyle = '#ffc35c'; c.fillText('REMOTE DESKTOP', w / 2, h / 2 + 6, w - 40); c.shadowBlur = 6; c.fillStyle = '#fff0cc'; c.fillText('REMOTE DESKTOP', w / 2, h / 2 + 6, w - 40);
    }) }));
    sign.position.set(-24, CY + 29, -7.8); ship.add(sign);

    /* das LCD: Mittelteil und zwei Fluegel, zusammen ein Bild */
    const display = new THREE.Group(); ship.add(display);
    const lcd = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false, map: canvasTex(1280, 720, () => { }) });
    lcd.color.setScalar(lit);
    const mid = new THREE.Group(); mid.position.y = CY; display.add(mid);
    const screen = panel(mid, lcd, -SW / 4, SW / 4, .25, .75, 0);
    const wings = [-1, 1].map(s => {
      const pivot = new THREE.Group(), leaf = new THREE.Group(); leaf.position.x = s * SW / 4; leaf.position.y = CY; pivot.add(leaf); display.add(pivot);
      panel(leaf, lcd, s < 0 ? -SW / 4 : 0, s < 0 ? 0 : SW / 4, s < 0 ? 0 : .75, s < 0 ? .25 : 1, s);
      /* Drehachse an der Kante zum Mittelteil: Gruppe dorthin, Inhalt zurueck */
      pivot.position.x = s * SW / 4; leaf.position.x = 0;
      return pivot;
    });
    const rod = new THREE.BoxGeometry(1.6, 1.6, 1), rodMat = new THREE.MeshStandardMaterial({ color: 0x8c96a8, roughness: .45, metalness: .6 });
    const struts = [[-10, -13], [10, -13], [-10, 13], [10, 13]].map(([x, y]) => { const m = new THREE.Mesh(rod, rodMat); m.position.set(x, CY + y, -12); ship.add(m); return m; });

    group.traverse(o => { o.userData.wusel = null; o.userData.noBatch = true; });

    const proxy = new THREE.Mesh(new THREE.BoxGeometry(206, 76, 34), new THREE.MeshBasicMaterial({ visible: false }));
    proxy.position.set(0, CY, -15); ship.add(proxy); proxy.userData.pick = { type: 'kino', id: '#kino' }; city.pick.push(proxy);

    scene = { group, screen, lcd, doors, gantry, display, wings, struts, flames, bulbs, proxies: [proxy], pick: city.pick };
    texKey = ''; labelKey = ''; dirty = true;
    unfold(); pose(); drawScreen(performance.now());
  }
  function unbuild() { if (!scene) return; leaveView(); scene = null; }

  /* ---------------------------------------------------------------- Kamera: liegt wie bei den Leinwaenden ueber der normalen Kamera */
  function fov(f) { const cam = api.camera(); if (Math.abs(cam.fov - f) > 1e-4) { cam.fov = f; cam.updateProjectionMatrix(); } }
  const _f = new V3(), _from = new V3(), _to = new V3(), _ctrl = new V3(), _look = new V3(), _mid = new V3();
  function camera(dt) {
    const goal = seat ? 1 : 0;
    k = clamp(k + (goal ? dt / 1.7 : -dt / .8), 0, 1);
    if (!k) { if (fovOwn) { fov(api.cfg.fov); fovOwn = false; } return; }
    const cam = api.camera(), e = k * k * (3 - 2 * k);
    /* so nah, dass die Leinwand das Bild fuellt; rundum bleibt Rand, unten Platz fuer die Leiste */
    const hpx = cv.clientHeight || 1, fh = clamp(1 - 150 / hpx, .5, .8);
    let th = Math.tan(FOV * Math.PI / 360), d = Math.max(SH / (2 * th * fh), SW / (2 * th * cam.aspect * .92));
    if (d > 110) { th *= d / 110; d = 110; }                            // schmales Fenster: weiterer Winkel statt weiter weg
    _mid.set(cx, CY, cz); _to.set(cx, CY, cz + d);
    if (k < 1) {
      cam.getWorldDirection(_f); _from.copy(cam.position); _look.copy(_from).addScaledVector(_f, _from.distanceTo(_mid)).lerp(_mid, e); _ctrl.set(cx, CY + 14, cz + d + 70);
      cam.position.set(0, 0, 0).addScaledVector(_from, (1 - e) * (1 - e)).addScaledVector(_ctrl, 2 * (1 - e) * e).addScaledVector(_to, e * e);
      cam.lookAt(_look);
    } else { cam.position.copy(_to); cam.quaternion.identity(); }
    fov(api.cfg.fov + (Math.atan(th) * 360 / Math.PI - api.cfg.fov) * e); fovOwn = true;
    cam.updateMatrixWorld();
  }

  /* ---------------------------------------------------------------- pro Bild */
  function update(ts) {
    const dt = clamp((ts - lastTs) / 1000, 0, .1); lastTs = ts;
    if (!scene || !present()) return;
    let moved = false;
    if (up < 1) { up = clamp(up + dt / 5.5, 0, 1); moved = true; }                 // auch ein abbestelltes Schiff fliegt erst zu Ende an
    else if (open && dock < 1) { dock = clamp(dock + dt / 4.5, 0, 1); unfold(); moved = true; }
    else if (!open && dock > 0) { dock = clamp(dock - dt / 2.5, 0, 1); unfold(); moved = true; }
    else if (!open && away < 1) { away = clamp(away + dt / 4, 0, 1); moved = true; }
    else if (open && lit < 1) { lit = clamp(lit + dt / .9, 0, 1); moved = true; }
    scene.lcd.color.setScalar(open ? lit < .55 && Math.floor(lit * 14) % 2 ? lit * .3 : lit : 0);        // kurzes Flackern beim Einschalten
    if (moved || !api.still()) pose(ts);
    if (moved) dirty = true;
    if (pending && performance.now() - pending > 8000) { pending = 0; if (cur === 'none' || cur === 'unknown') stand(); relabel(); api.kick(); }
    drawScreen(performance.now());
    if (!api.still()) scene.bulbs.forEach((m, i) => m.material.emissiveIntensity = (Math.floor(ts / 600) + i) % 2 ? 1 : .35);
    if (seat && k === 1 && !bar.hidden) {
      const r = screenRect(), c = c3.getBoundingClientRect();
      const top = Math.round(Math.min(c.height - bar.offsetHeight - 6, r.y + r.h - c.top + Math.max(8, (c.bottom - r.y - r.h - bar.offsetHeight) / 2))) + 'px';
      if (bar.style.top !== top) bar.style.top = top;
      const t = (info && info.title) ? 'Remote Desktop · ' + info.title : 'Remote Desktop', s = bar.querySelector('span'); if (s.textContent !== t && !/^Beenden/.test(s.textContent)) s.textContent = t;
    }
    const h = hold(); if (h && !wasHold) dirty = true; wasHold = h;
    report();
  }

  function drawMap(g2, m) {
    if (!scene || !open) return;
    const x = cx * m.k + m.ox, y = (cz - 14) * m.k + m.oz, r = 70 * m.k;
    g2.save(); g2.fillStyle = '#f59e0b33'; g2.strokeStyle = '#f59e0bdd'; g2.lineWidth = 1.8; g2.beginPath(); g2.moveTo(x - r, y - r * .35); g2.lineTo(x + r * .5, y - r * .35); g2.lineTo(x + r, y); g2.lineTo(x + r * .5, y + r * .35); g2.lineTo(x - r, y + r * .35); g2.closePath(); g2.fill(); g2.stroke();
    g2.font = '600 17px system-ui,sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; const w = g2.measureText('Remote Desktop').width, ty = Math.min(259, y + r * .7 + 11);
    g2.fillStyle = 'rgba(8,13,24,.75)'; g2.fillRect(x - w / 2 - 4, ty - 10, w + 8, 20); g2.fillStyle = '#f59e0b'; g2.fillText('Remote Desktop', x, ty); g2.restore();
  }

  if (window.LKB) LKB.subscribe(onState);          // erst hier: der erste Aufruf kommt sofort und braucht alles oben

  return {
    build, unbuild, update, camera, click, stand, leaveView, drawMap, station,
    seated: () => seat, returning: () => !seat && k > 0,
    /* 3D-Ansicht wird nur noch gezeichnet, wenn noetig */
    hold,
    takeRender() { const now = performance.now(); if (!dirty && now - dirtyAt < 5000) return false; dirty = false; dirtyAt = now; return true; },
    invalidate() { dirty = true; },
    busy: () => !!scene && present() && (open ? !ready() : true) || !!scene && (seat ? k < 1 : k > 0),
    holdCam: () => holdCam,
    /* Umriss im Bild (Zeichenflaeche), damit nahe davor keine fremden Schilder auf der Leinwand liegen */
    box() {
      const cam = api.camera(); if (!scene || !open || cam.position.distanceTo(_mid.set(cx, CY, cz)) > 320) return null;
      const w = cv.clientWidth, h = cv.clientHeight, b = [1e9, 1e9, -1e9, -1e9];
      for (const [x, y] of [[-108, CY - 36], [118, CY - 6], [-72, CY + 56], [86, CY + 24], [-30, CY + 46], [30, CY + 46]]) { _p.set(cx + x, y, cz).project(cam); if (_p.z > 1) return null; const sx = (_p.x + 1) / 2 * w, sy = (1 - _p.y) / 2 * h; b[0] = Math.min(b[0], sx); b[1] = Math.min(b[1], sy); b[2] = Math.max(b[2], sx); b[3] = Math.max(b[3], sy); }
      return b;
    },
    tip: () => !pick.hidden ? '' : `<b>Remote Desktop</b><span class="st ${eff() === 'live' ? 'on' : ''}">${{ live: 'Stream läuft', starting: 'startet', failed: 'gescheitert' }[eff()] || 'bereit'}</span><p>Moonlight-Stream auf dem großen LCD des Remote-Desktop-Schiffs.</p><p class="act">Klick: ${eff() === 'none' ? 'Stream wählen' : 'Platz nehmen'}</p>`,
    dbg: { get state() { return { cur, eff: eff(), seat, k, gate: ready() ? 1 : 0, shown, open, up, dock, away, host: hostId(), pos: [cx, cz], y: CY }; }, get rect() { return scene && screenRect(); } },
  };
}
