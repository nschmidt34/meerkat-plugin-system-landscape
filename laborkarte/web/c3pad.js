/* Laborkarte 3D – Gamepad. Fragt die Knoepfe einmal je Bild ab. Ohne Einmessen gilt die "Standard"-Belegung des Browsers; mancher
   Controller (z. B. ueber Bluetooth) kommt anders an: Taste J misst ihn ein, das Ergebnis bleibt je Geraet im Browser gespeichert.
   Der Browser zeigt ein Pad erst nach dem ersten Knopfdruck, und nur dem Fenster, das gerade den Fokus hat. */
const DEAD = .18;
/* Quelle: k 'a' Achse / 'b' Knopf, i Nummer, rest Ruhewert, to Wert bei vollem Ausschlag (Sticks: nach rechts bzw. unten) */
const axisSrc = i => ({ k: 'a', i, rest: 0, to: 1 }), btnSrc = i => ({ k: 'b', i, rest: 0, to: 1 });
const STANDARD = { mx: axisSrc(0), my: axisSrc(1), lx: axisSrc(2), ly: axisSrc(3), a: btnSrc(0), b: btnSrc(1), x: btnSrc(2), y: btnSrc(3),
  lb: btnSrc(4), rb: btnSrc(5), lt: btnSrc(6), rt: btnSrc(7), back: btnSrc(8), start: btnSrc(9), up: btnSrc(12), down: btnSrc(13), left: btnSrc(14), right: btnSrc(15) };
const STEPS = [
  ['rt', 'Rechten Abzug ganz durchziehen (den man dosieren kann) – vorwärts'], ['lt', 'Linken Abzug ganz durchziehen – rückwärts'],
  ['mx', 'Linken Stick ganz nach RECHTS'], ['my', 'Linken Stick ganz nach UNTEN'], ['lx', 'Rechten Stick ganz nach RECHTS'], ['ly', 'Rechten Stick ganz nach UNTEN'],
  ['rb', 'Rechte Taste über dem Abzug drücken (nur Klick) – hoch'], ['lb', 'Linke Taste über dem Abzug drücken – runter'],
  ['a', 'A drücken'], ['b', 'B drücken'], ['x', 'X drücken'], ['y', 'Y drücken'],
  ['up', 'Steuerkreuz nach OBEN'], ['down', 'Steuerkreuz nach UNTEN'], ['left', 'Steuerkreuz nach LINKS'], ['right', 'Steuerkreuz nach RECHTS'],
  ['start', 'Start (Menü-Taste) drücken'], ['back', 'Zurück (Ansicht-Taste) drücken'],
];

export function createPad(api) {
  let was = {}, used = false, firing = false, aim = null;
  const axis = v => Math.abs(v || 0) < DEAD ? 0 : Math.sign(v) * ((Math.abs(v) - DEAD) / (1 - DEAD)) ** 1.6;      // fein in der Mitte
  const store = g => 'lk.pad.' + g.id;
  let map = null, mapFor = '', cal = null;
  function device() {
    const all = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(p => p && p.connected);
    return all.find(p => p.mapping === 'standard') || all[0] || null;
  }
  function mapping(g) {
    if (mapFor !== g.id) { mapFor = g.id; map = null; try { map = JSON.parse(localStorage.getItem(store(g))); } catch (e) { } sync(g.id, map); }
    return map || (g.mapping === 'standard' ? STANDARD : {});
  }
  /* Dauerhaft liegt die Einmessung beim Dienst (gamepad.json); der Speicher des Browsers ist nur die schnelle Kopie. Gaeste einer
     Konferenz haben diesen Weg nicht, ihnen bleibt der Browser. */
  async function keep(id, neu) {
    try {
      const r = await fetch('/api/pad', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1' }, body: JSON.stringify(neu ? { id, map: neu } : { id }) });
      return r.ok ? (await r.json()).map : null;
    } catch (e) { return null; }
  }
  async function sync(id, local) {
    const stored = await keep(id);
    if (stored) { localStorage.setItem('lk.pad.' + id, JSON.stringify(stored)); if (mapFor === id) map = stored; }
    else if (local) keep(id, local);                    // schon eingemessen, aber noch nicht in der Datei
  }
  const raw = (g, src) => src.k === 'a' ? g.axes[src.i] || 0 : g.buttons[src.i] ? g.buttons[src.i].value || (g.buttons[src.i].pressed ? 1 : 0) : 0;
  /* Firefox meldet Abzuege (und manchmal den rechten Stick) bis zur ersten Beruehrung als 0, obwohl sie woanders ruhen: so lange gilt die Ruhelage */
  const touched = new Set();
  function live(g, src) {
    const v = raw(g, src), id = src.k + src.i;
    if (Math.abs(src.rest) < .2 || touched.has(id)) return v;
    if (v === 0) return src.rest;
    touched.add(id); return v;
  }
  const value = (g, src, lo) => src ? Math.max(lo, Math.min(1, (live(g, src) - src.rest) / ((src.to - src.rest) || 1))) : 0;
  const all = g => [...g.axes.map((v, i) => ({ k: 'a', i, v })), ...g.buttons.map((b, i) => ({ k: 'b', i, v: b.value || (b.pressed ? 1 : 0) }))];

  /* ---------------------------------------------------------------- Einmessen */
  const box = document.createElement('div'); box.id = 'c3padcal'; box.hidden = true;
  box.style.cssText = 'position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);width:min(560px,86%);padding:22px 26px;background:#0b1220f2;border:1px solid #3b82f6;border-radius:14px;color:#fff;font:19px/1.4 system-ui;text-align:center;z-index:40';
  const say = (head, text, note) => { box.textContent = ''; for (const [t, css] of [[head, 'font-size:14px;opacity:.6'], [text, 'margin:.5em 0;font-weight:600'], [note, 'font-size:14px;opacity:.7']]) { const d = document.createElement('div'); d.style.cssText = css; d.textContent = t; box.appendChild(d); } };
  function calibrate(on) {
    cal = on ? { n: -1, rest: null, since: performance.now(), got: null, map: {} } : null;
    box.hidden = !on;
    if (on) { document.querySelector('#c3').appendChild(box); stop(); cross(false); say('Gamepad einmessen', 'Einmal beide Sticks kreisen und beide Abzüge ziehen, dann loslassen', 'Esc bricht ab'); }
  }
  function next() { cal.n++; cal.got = null; cal.last = undefined; }
  function measure(g) {
    const now = performance.now(), list = all(g);
    if (cal.n < 0) {                                    // erst alles einmal bewegen, dann die Ruhewerte nehmen
      cal.first ||= list;
      const differs = (x, y, by) => x.some((q, j) => y[j] && Math.abs(q.v - y[j].v) > by);
      if (differs(list, cal.first, .3)) cal.moved = true;
      if (!cal.prev || differs(list, cal.prev, .08)) { cal.prev = list; cal.still = now; }
      say('Gamepad einmessen', cal.moved ? 'Jetzt alles loslassen …' : 'Einmal beide Sticks kreisen und beide Abzüge ziehen, dann loslassen', 'Esc bricht ab');
      if (cal.moved && now - cal.still > 1500) { cal.rest = list; cal.still = 0; next(); }
      return;
    }
    if (cal.n >= STEPS.length) {
      localStorage.setItem(store(g), JSON.stringify(cal.map)); map = cal.map; mapFor = g.id; keep(g.id, cal.map); const text = ['rt', 'lt', 'lx', 'ly'].map(k => k.toUpperCase() + '=' + (cal.map[k] ? (cal.map[k].k === 'a' ? 'Achse ' : 'Knopf ') + cal.map[k].i : '–')).join('  ');
      say('Fertig', 'Gamepad ist eingemessen.', text); cal = null; setTimeout(() => { if (!cal) box.hidden = true; }, 4000); return;
    }
    const [key, label] = STEPS[cal.n];
    const moved = list.map((q, j) => { const rest = cal.rest[j] ? cal.rest[j].v : 0; return { ...q, rest, d: Math.abs(q.v - rest) }; });
    /* Weiter geht es beim Loslassen: sobald sich der Wert deutlich vom Hoechstausschlag entfernt hat und steht. Wo er dann steht, ist
       sein Ruhewert (mancher Abzug meldet vor der ersten Beruehrung einen anderen als danach). Ein Stick kann als Knopf mit
       Ruhewert 0,5 ankommen, deshalb reicht schon ein halber Weg. */
    for (const q of moved) {
      const id = q.k + q.i, seen = cal.got && cal.got[id];
      if (q.d > .3 && (!seen || q.d > seen.d)) (cal.got ||= {})[id] = { k: q.k, i: q.i, rest: q.rest, to: q.v, d: q.d };
    }
    if (cal.got) {
      const { d, ...src } = Object.values(cal.got).reduce((m, q) => q.d > m.d ? q : m);
      const v = (list.find(q => q.k === src.k && q.i === src.i) || { v: src.rest }).v;
      if (cal.last === undefined || Math.abs(v - cal.last) > .08) { cal.last = v; cal.still = now; }
      const released = Math.abs(v - src.to) > d * .4;
      if (released && now - cal.still > 300) { cal.map[key] = { ...src, rest: v }; cal.rest = list; next(); return; }
      if (!released && now - cal.still > 4000) { cal.rest = list; cal.got = null; cal.last = undefined; }      // bleibt stehen: das ist eine neue Ruhelage
    }
    const live = moved.filter(q => q.d > .12).map(q => `${q.k === 'a' ? 'Achse' : 'Knopf'} ${q.i}: ${q.v.toFixed(1)} (Ruhe ${q.rest.toFixed(1)})`).join(' · ');
    say(`Schritt ${cal.n + 1} von ${STEPS.length}`, label, (cal.got ? 'erkannt – loslassen' : 'Leertaste überspringt, Esc bricht ab') + (live ? ' — ' + live : ''));
  }
  window.addEventListener('keydown', e => {
    const t = e.target && e.target.closest && e.target.closest('input[type=text],textarea,select');
    if (t || e.ctrlKey || e.altKey || e.metaKey || !api.active()) return;
    const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.code === 'KeyJ' && !e.shiftKey && !e.repeat) { take(); calibrate(!cal); }
    else if (cal && e.code === 'Escape') { take(); calibrate(false); }
    else if (cal && e.code === 'Space') { take(); if (cal.n >= 0) next(); }
  }, true);
  const panel = () => { const p = document.querySelector('#panel'); return p && !p.classList.contains('closed') ? p : null; };
  /* Die Inhaltsseite zeichnet sich laufend neu: die Wahl wird an Art und Beschriftung wiedererkannt, nicht am Element */
  let chosen = null;
  const buttons = () => { const own = api.buttons(); if (own) return own; const p = panel(); return p ? [...p.querySelectorAll('#pBody button, #pBody a[href], #pBody summary')].filter(b => !b.disabled && b.offsetParent !== null) : []; };
  const sign = b => [b.tagName, b.dataset.lkb, b.dataset.node, b.dataset.key, b.dataset.i, b.dataset.go, b.dataset.act, b.dataset.comp, b.dataset.screen, b.id, b.textContent.trim()].join('|');
  const current = list => chosen ? list.find(b => sign(b) === chosen) || null : null;
  function mark(b) { if (b && document.activeElement !== b) b.focus({ preventScroll: true, focusVisible: true }); }
  function step(dir) {                                  // Steuerkreuz: durch die Knoepfe der Inhaltsseite
    const list = buttons(); if (!list.length) return;
    const i = list.indexOf(current(list));
    const next = list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length];
    chosen = sign(next); mark(next); next.scrollIntoView({ block: 'nearest' });
  }
  /* Zeiger fuer Fenster und Sessel: rechter Stick bewegt ihn, A drueckt dort (gehalten: ziehen, z. B. am Whiteboard) */
  let at = null, dot = null, held = null, then = 0;
  const fire = (type, el) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, buttons: type.endsWith('up') || type === 'click' ? 0 : 1, pointerId: 1, isPrimary: true }));
  function hidePointer() { if (dot) dot.hidden = true; at = null; held = null; }
  function pointer(o, s, now, hit) {
    const t = performance.now(), dt = Math.min(.05, (t - (then || t)) / 1000); then = t;
    if (!at) at = { x: innerWidth / 2, y: innerHeight / 2 };
    if (!dot) { dot = document.createElement('div'); dot.id = 'c3paddot'; dot.style.cssText = 'position:fixed;width:16px;height:16px;margin:-10px;border:2px solid #fff;border-radius:50%;background:#3b82f6aa;box-shadow:0 0 0 1px #000a;pointer-events:none;z-index:2147483647'; }
    if (dot.parentNode !== (document.fullscreenElement || document.body)) (document.fullscreenElement || document.body).appendChild(dot);
    at.x = Math.max(0, Math.min(innerWidth - 1, at.x + s.lx * dt * 1100)); at.y = Math.max(0, Math.min(innerHeight - 1, at.y + s.ly * dt * 1100));
    dot.hidden = false; dot.style.left = at.x + 'px'; dot.style.top = at.y + 'px';
    const under = document.elementFromPoint(at.x, at.y) || document.body;
    if (hit('a')) {
      const chosenEl = !s.lx && !s.ly && o.el && current(buttons());      // mit dem Steuerkreuz gewaehlt
      if (chosenEl && document.activeElement === chosenEl) chosenEl.click();
      else { held = under; fire('pointerdown', under); fire('mousedown', under); }
    } else if (held && now.a && (s.lx || s.ly)) { fire('pointermove', held); fire('mousemove', held); }
    else if (held && !now.a) {
      fire('pointerup', held); fire('mouseup', held);
      if (under === held || held.contains(under)) { if (held.matches('input, textarea')) held.focus(); fire('click', under); }
      held = null;
    }
    if (s.lx || s.ly) chosen = null;
    if (s.my && o.el) { const box = under.closest('.konf-b, #konf-panel, #c3kino-pick') || o.el; box.scrollTop += s.my * dt * 700; }
    if (hit('up') || hit('left')) step(-1);
    if (hit('down') || hit('right')) step(1);
    if (hit('b') || (!o.el && Math.abs(s.my) > .8)) { chosen = null; hidePointer(); o.back(); }      // wie mit der Tastatur: bewegen heisst aufstehen
  }
  function cross(on) {                                  // Zielpunkt in der Mitte: was A auswaehlt
    if (on && !aim) {
      aim = document.createElement('div'); aim.id = 'c3padaim';
      aim.style.cssText = 'position:absolute;left:50%;top:50%;width:10px;height:10px;margin:-7px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #0008;pointer-events:none;z-index:5';
      document.querySelector('#c3').appendChild(aim);
    }
    if (aim) aim.hidden = !on;
  }
  function stop() { if (firing) { firing = false; api.shooter.release(); } }
  const off = () => { used = false; chosen = null; stop(); cross(false); hidePointer(); };

  /* einmal je Bild; dt in Sekunden. Liefert die Achsen fuer die Kamera oder null */
  function poll() {
    const g = device();
    if (cal) { if (g) measure(g); else say('Gamepad einmessen', 'Kein Gamepad – einschalten und eine Taste drücken', 'Esc bricht ab'); was = {}; return null; }
    if (!g || !document.hasFocus() || document.hidden) { was = {}; off(); return null; }
    const m = mapping(g), now = {};
    for (const k of ['a', 'b', 'x', 'y', 'lb', 'rb', 'back', 'start', 'up', 'down', 'left', 'right']) now[k] = value(g, m[k], 0) > .35;
    const hit = k => now[k] && !was[k];
    const s = { mx: axis(value(g, m.mx, -1)), my: axis(value(g, m.my, -1)), lx: axis(value(g, m.lx, -1)), ly: axis(value(g, m.ly, -1)),
      lt: value(g, m.lt, 0), rt: value(g, m.rt, 0), lb: now.lb, rb: now.rb };
    const moving = !!(s.mx || s.my || s.lx || s.ly || s.lt > .05 || s.rt > .05 || Object.values(now).some(Boolean));
    if (moving) used = true;
    if (api.ws.isOpen()) { stop(); cross(false); chosen = null; api.ws.pad({ ...s, now, hit }); was = now; return { moving }; }      // Arbeitsplatz: eigene Belegung
    const o = api.overlay();
    if (o) { stop(); cross(false); pointer(o, s, now, hit); was = now; return { moving, overlay: true }; }
    if (at) hidePointer();
    const armed = api.shooter.armed();
    const sel = current(buttons());
    if (sel) mark(sel); else if (!buttons().length) chosen = null;
    if (hit('a')) { if (sel) sel.click(); else api.select(); }
    if (hit('b')) { chosen = null; api.back(); }
    if (hit('y')) api.toggleCam();
    if (hit('start')) api.overview();
    if (hit('back')) api.map();
    if (hit('up') || hit('left')) step(-1);
    if (hit('down') || hit('right')) step(1);
    if (armed) {                                        // Schiess-Modus: RT schiesst, X wechselt die Waffe
      if (hit('x')) api.shooter.swap();
      if (s.rt > .35 && !firing) { firing = true; api.shooter.trigger(); } else if (s.rt <= .35) stop();
      s.rt = 0;
    } else { stop(); if (hit('x')) api.labels(); }
    was = now;
    cross(used && !armed);
    s.moving = moving;
    return s;
  }
  return { poll, off, active: () => used, mouseTookOver: () => { if (used) off(); } };
}
