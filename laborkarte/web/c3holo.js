/* Leinwaende in der 3D-Stadt. Die Inhaltsseite (#panel) und geoeffnete Webseiten stehen weltfest in der Szene, in Freiflug und Strategie.
   Die Inhaltsseite bleibt dabei lesbar: in der Strategie wird sie ins Bild zurueckgeholt, wenn sie ueber den Rand ragen wuerde.
   Freiflug: bedient wird mit dem Fadenkreuz; Strategie und Fokus: mit dem Mauszeiger. Rechtsklick ist immer "zurueck", eine Stufe pro Klick:
   Tippen beenden, Fokus verlassen, sonst Leinwand schliessen. Webseiten laufen in einem kopflosen Browser beim Dienst (/api/canvas/, nur auf diesem Rechner).
   Shells (ab Werk an, "shell": false in config.json schaltet sie ab) sind Leinwaende derselben Art, siehe lk/shell.py. */
import * as THREE from './vendor/three.module.min.js';
import { ensure as consent } from './consent.js';

const PW = 564, PH = 720, BAR = 50, VW = 1024, VH = 640, MAXWEB = 4;
const CLICKABLE = 'a,button,summary,label,[data-jid],[data-nid],[data-ev],[data-detail],.tog';
const svg = d => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const I = {
  back: svg('M15 5l-7 7 7 7'), reload: svg('M20 11a8 8 0 1 0-2.5 6M20 4v7h-7'), kbd: svg('M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8'),
  focus: svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'), ext: svg('M14 4h6v6M20 4l-9 9M19 14v6H4V5h6'), close: svg('M6 6l12 12M18 6L6 18'),
};

export function createHolo(api) {
  const $ = s => document.querySelector(s);
  const c3 = $('#c3'), cv = $('#c3cv');
  const layer = document.createElement('div'); layer.id = 'c3holo';
  layer.innerHTML = '<div id="c3fbg"></div><div id="c3fhint">Rechtsklick oder Esc: zurück in die Stadt</div>';
  c3.insertBefore(layer, $('#c3hud'));
  const bg = layer.querySelector('#c3fbg'), fhint = layer.querySelector('#c3fhint');
  const panel = $('#panel');
  let home = null;                    // Platz von #panel in der 2D-Oberflaeche
  let content = null;                 // Leinwand mit der Inhaltsseite
  const webs = [];                    // Leinwaende mit Webseiten
  let serial = 0, selKey = '', clicking = 0;
  const kick = () => api.kick && api.kick();
  const hears = () => live() && !(api.covered && api.covered());      // liegt der 3D-Arbeitsplatz darueber, gehoeren Maus und Tasten ihm
  let typing = null, focus = null, over = null, aimEl = null, drag = null, right = null;
  let sess = null, sessP = null, polling = false;

  const live = () => api.active() && !api.vr() && !S.kiosk && !window.__lkEgg;
  const locked = () => api.locked();
  const all = () => (content ? [content, ...webs] : webs);
  const byEl = el => { const e = el && el.closest && el.closest('#c3holo .c3h'); return e ? all().find(h => h.el === e) || null : null; };
  const centre = () => { const r = cv.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  function hitAt(x, y) {
    for (const el of document.elementsFromPoint(x, y)) { const h = byEl(el); if (h) return { h, el }; }
    return null;
  }

  /* ------------------------------------------------------------ Platz im Raum */
  function place(h, ndcX, ndcY, maxW, maxH, near = 1) {
    const cam = api.camera(), th = Math.tan(cam.fov * Math.PI / 360), tw = th * cam.aspect;
    const d = api.depth() * near;
    h.s = Math.min(2 * d * th * maxH / h.h, 2 * d * tw * maxW / h.w);
    let x = typeof ndcX === 'function' ? ndcX(h.w * h.s / (2 * d * tw)) : ndcX;
    h.pos = new THREE.Vector3(x * d * tw, ndcY * d * th, -d).applyQuaternion(cam.quaternion).add(cam.position);
    h.quat = cam.quaternion.clone();
    h.model = new THREE.Matrix4().compose(h.pos, h.quat, new THREE.Vector3(1, 1, 1));
    h.inv = h.model.clone().invert();
    h.placed = true; h.order = ++serial; h.aspect = cam.aspect;
  }
  function placeContent() {
    if (api.cam() === 'free') place(content, half => Math.min(.99 - half, .07 + half), 0, .46, .8);
    else place(content, half => .97 - half, -.04, .42, .78);
  }
  function placeWeb(h) {
    const n = webs.indexOf(h), beside = content && content.placed && content.shown;
    if (beside) {                                            // Inhalt rueckt einmal nach rechts, die Webseite oeffnet links daneben
      const o = content.order; placeContent(); content.order = o;   // Verschieben ist kein Oeffnen
      place(h, half => Math.max(-.99 + half, .04 - half), -.02 - n * .07, .52, .8, .92 - n * .03);
    } else place(h, n * .05, -n * .07, .64, .8, .92 - n * .03);
  }
  function local(h, x, y) {                                  // Bildschirmpunkt -> Pixel auf der Leinwand (Strahl gegen Ebene)
    const cam = api.camera(), r = cv.getBoundingClientRect();
    const o = cam.position.clone(), d = new THREE.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, .5).unproject(cam).sub(o).normalize();
    o.applyMatrix4(h.inv); d.transformDirection(h.inv);
    if (Math.abs(d.z) < 1e-6) return null;
    const t = -o.z / d.z; if (t < 0) return null;
    return [(o.x + d.x * t) / h.s + h.w / 2, h.h / 2 - (o.y + d.y * t) / h.s];
  }
  function pagePoint(h, x, y) {
    const p = local(h, x, y); if (!p) return null;
    return { x: Math.round(Math.max(0, Math.min(VW - 1, p[0]))), y: Math.round(Math.max(0, Math.min(VH - 1, p[1] - BAR))), inside: p[1] >= BAR };
  }

  /* ------------------------------------------------------------ Inhaltsseite */
  const fbtn = document.createElement('button');
  fbtn.id = 'pFocus'; fbtn.className = 'ib'; fbtn.title = 'Groß zeigen'; fbtn.innerHTML = I.focus;
  function attachPanel() {
    if (panel.parentElement !== layer) {
      home = [panel.parentElement, panel.nextSibling];
      layer.appendChild(panel); panel.classList.add('c3h'); panel.insertBefore(fbtn, panel.firstChild);
      document.body.classList.add('c3-holo');
    }
    if (!content) content = { kind: 'content', el: panel, w: PW, h: PH, placed: false, shown: false };
    session();
  }
  function detachPanel() {
    if (panel.parentElement === layer) {
      fbtn.remove(); panel.classList.remove('c3h'); panel.style.cssText = '';
      const [p, next] = home; p.insertBefore(panel, next && next.parentNode === p ? next : null);
      document.body.classList.remove('c3-holo');
    }
    if (content && focus && focus.h === content) dropFocus();
    content = null; selKey = '';
  }
  function onSelect(sel, fromScene) {
    const key = sel ? JSON.stringify(sel) : '';
    if (!sel) { detachPanel(); return; }
    if (!live()) return;
    const fresh = !content || !content.placed, moved = key !== selKey && !clicking && !(focus && focus.h === content);
    attachPanel(); selKey = key;
    if (fresh || moved) { content.placed = false; content.since = performance.now(); content.wait = !fromScene; }
  }

  /* ------------------------------------------------------------ Webseiten */
  const GUEST = !!document.querySelector('meta[name=lk-guest]');     // Gaeste einer Konferenz: keine Leinwaende, keine Shells
  function session() {
    if (GUEST) return Promise.resolve();
    if (sess || sessP) return sessP;
    sessP = fetch('/api/canvas/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(r => r.ok ? r.json() : null).then(d => { sess = d && d.available ? d : null; }, () => { }).finally(() => { sessP = null; });
    return sessP;
  }
  async function call(op, body, retry = true) {
    if (!sess) await session();
    if (!sess) throw new Error('nicht verfügbar');
    const r = await fetch('/api/canvas/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Canvas': sess.token }, body: JSON.stringify(body) });
    if (r.status === 401 && retry) { sess = null; return call(op, body, false); }
    if (!r.ok) { let m = r.status; try { m = (await r.json()).error || m; } catch (e) { } throw new Error(m); }
    return op === 'frames' ? r.arrayBuffer() : r.json();
  }
  async function openWeb(url) {
    while (webs.length >= MAXWEB) closeWeb(webs[0]);
    const el = document.createElement('div'); el.className = 'c3h c3web';
    el.innerHTML = `<div class="wb"><button data-a="back" title="Zurück">${I.back}</button><button data-a="reload" title="Neu laden">${I.reload}</button><span class="u"></span><em>Tippen · Rechtsklick beendet</em><button data-a="kbd" title="Tippen">${I.kbd}</button><button data-a="focus" title="Groß zeigen">${I.focus}</button><button data-a="ext" title="Im Browser öffnen">${I.ext}</button><button data-a="close" title="Schließen">${I.close}</button></div><canvas width="${VW}" height="${VH}"></canvas><div class="msg">Seite wird geladen …</div>`;
    layer.appendChild(el);
    const h = { kind: 'web', el, w: VW, h: VH + BAR, url, id: null, seq: 0, last: 0, q: [], busy: false, placed: false, shown: false, g: el.querySelector('canvas').getContext('2d') };
    el.querySelector('.u').textContent = url.replace(/^https?:\/\//, '');
    webs.push(h); placeWeb(h);
    try {
      const d = await call('open', { url });
      if (!webs.includes(h)) { call('close', { id: d.id }).catch(() => { }); return; }
      h.id = d.id; pump();
    } catch (e) {
      el.querySelector('.msg').textContent = 'Diese Seite lässt sich hier nicht zeigen (' + e.message + '). Der Pfeil oben öffnet sie im Browser.';
    }
  }
  function closeWeb(h) {
    const i = webs.indexOf(h); if (i < 0) return;
    webs.splice(i, 1); h.el.remove();
    if (typing === h) typing = null;
    if (focus && focus.h === h) dropFocus();
    if (over === h) over = null;
    if (drag && drag.h === h) drag = null;
    if (h.id) (h.term ? shellCall : call)('close', { id: h.id }).catch(() => { });
  }
  function close(h) { if (h.kind === 'web') closeWeb(h); else api.deselect(); }

  async function pump() {                                    // eine einzige Abholschleife fuer alle Web-Leinwaende
    if (polling) return; polling = true;
    const td = new TextDecoder();
    while (webs.some(h => h.id && !h.term)) {
      const now = performance.now(), want = {}, keep = [];
      for (const h of webs) {
        if (!h.id || h.term) continue;                       // Shells holen ihr Raster selbst
        const hot = h === over || h === typing || (focus && focus.h === h) || h.seq === 0;
        if (live() && !document.hidden && !(window.lkResting && window.lkResting()) && (h.shown || h.seq === 0) && (hot || now - h.last > 450)) { want[h.id] = h.got || 0; h.last = now; }
        else keep.push(h.id);
      }
      const idle = !Object.keys(want).length;
      if (idle && now - (pump.kept || 0) < 4000) { await new Promise(r => setTimeout(r, 120)); continue; }
      pump.kept = now;
      try {
        const buf = await call('frames', { want, keep, wait: idle ? 0 : .35 });
        const n = new DataView(buf).getUint32(0), head = JSON.parse(td.decode(new Uint8Array(buf, 4, n)));
        let off = 4 + n;
        for (const f of head.frames) {
          const h = webs.find(q => !q.term && q.id === f.id), bytes = new Uint8Array(buf, off, f.len); off += f.len;
          if (!h) continue;
          h.got = f.seq;                                     // naechstes Bild schon holen, waehrend dieses dekodiert wird
          createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })).then(bmp => {
            if (f.seq > h.seq) { h.g.drawImage(bmp, 0, 0, VW, VH); h.seq = f.seq; h.el.classList.add('ready'); }
            bmp.close();
          }, () => { });
        }
        for (const id of head.gone) { const h = webs.find(q => !q.term && q.id === id); if (h) closeWeb(h); }
        for (const h of webs) { const i = !h.term && head.info[h.id]; if (i && i.url && i.url !== h.url) { h.url = i.url; h.el.querySelector('.u').textContent = i.url.replace(/^https?:\/\//, ''); } }
      } catch (e) { await new Promise(r => setTimeout(r, 800)); }
    }
    polling = false;
  }
  /* ------------------------------------------------------------ Shells (lk/shell.py): eine Leinwand wie bei Webseiten, gezeichnet aus dem Raster */
  let shells = null;                                         // {token, nodes, cols, rows} oder null
  async function shellSession() {
    if (GUEST || location.hostname !== '127.0.0.1') return;          // nur dort bedient der Dienst Shells
    try {
      const r = await fetch('/api/shell/session', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1' }, body: '{}' });
      shells = r.ok ? await r.json() : null;
    } catch (e) { shells = null; }
  }
  async function shellCall(op, body, retry = true) {
    if (!shells) await shellSession();
    if (!shells) throw new Error('nicht verfügbar');
    const r = await fetch('/api/shell/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1', 'X-LK-Shell': shells.token }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && retry) { await shellSession(); return shellCall(op, body, false); }      // der Dienst wurde neu gestartet: neuer Schluessel, derselbe Aufruf noch einmal
    if (r.status === 428) shells.consent = false;              // die Zustimmung wurde zurueckgenommen: naechstes Mal wieder fragen
    if (!r.ok) throw new Error(d.error || r.status);
    return d;
  }
  function drawShell(h, d) {
    const g = h.g, cw = (VW - 32) / shells.cols, lh = (VH - 24) / shells.rows;
    g.fillStyle = '#0a101c'; g.fillRect(0, 0, VW, VH);
    g.textBaseline = 'middle';
    d.rows.forEach((runs, y) => {
      let x = 0;
      for (const [text, fg, bg, bold] of runs) {
        const n = [...text].length, px = 16 + x * cw, py = 12 + y * lh;
        if (bg) { g.fillStyle = bg; g.fillRect(px, py, n * cw + .5, lh + .5); }
        g.fillStyle = fg || '#d5deee'; g.font = `${bold ? 'bold ' : ''}20px "DejaVu Sans Mono", "Hack", ui-monospace, monospace`;
        let i = 0;
        for (const ch of text) { if (ch !== ' ') g.fillText(ch, px + i * cw, py + lh / 2 + 1); i++; }
        x += n;
      }
    });
    if (d.cursor && d.alive) { g.fillStyle = '#6ee7a8'; g.globalAlpha = .75; g.fillRect(16 + d.cursor[0] * cw, 12 + d.cursor[1] * lh, cw, lh); g.globalAlpha = 1; }
  }
  async function watchShell(h) {
    let seq = 0, errors = 0;
    while (webs.includes(h)) {
      try {
        const d = await shellCall('screen', { id: h.id, seq, wait: document.hidden ? 0 : 8 });
        errors = 0; seq = d.seq;
        if (d.rows) { drawShell(h, d); h.seq = seq; h.screen = d.rows.map(r => r.map(q => q[0]).join('')).join('\n'); h.el.classList.add('ready'); kick(); }
        if (!d.alive) { if (focus && focus.h === h) leaveFocus(); setTimeout(() => closeWeb(h), 900); return; }          // erst zurueckfahren, dann weg
        if (document.hidden) await new Promise(r => setTimeout(r, 1500));
      } catch (e) {
        if (++errors > 3) { closeWeb(h); return; }
        await new Promise(r => setTimeout(r, 700));
      }
    }
  }
  const hasShell = node => live() && !!shells && shells.nodes.includes(node);
  async function openShell(node, label) {
    const running = () => { const old = webs.find(q => q.term && q.node === node); if (old) { old.order = ++serial; startTyping(old); } return !!old; };
    if (running()) return;
    if (!shells || !shells.consent) {                          // beim ersten Mal die Sicherheitsabfrage, vorher startet der Dienst nichts
      if (!await consent(() => { typing = null; api.dropKeys(); })) return;
      await shellSession();
      if (running()) return;
    }
    while (webs.length >= MAXWEB) closeWeb(webs[0]);
    const el = document.createElement('div'); el.className = 'c3h c3web c3term';
    el.innerHTML = `<div class="wb"><span class="u"></span><em>Tippen · Rechtsklick beendet</em><button data-a="focus" title="Groß zeigen">${I.focus}</button><button data-a="close" title="Shell beenden">${I.close}</button></div><canvas width="${VW}" height="${VH}"></canvas><div class="msg">Verbindung wird aufgebaut …</div>`;
    layer.appendChild(el);
    const h = { kind: 'web', term: true, node, el, w: VW, h: VH + BAR, url: '', id: null, seq: 0, last: 0, q: [], text: '', busy: false, placed: false, shown: false, g: el.querySelector('canvas').getContext('2d') };
    el.querySelector('.u').textContent = 'Shell · ' + label;
    webs.push(h); placeWeb(h); startTyping(h); kick();
    try {
      const d = await shellCall('open', { node });
      if (!webs.includes(h)) { shellCall('close', { id: d.id }).catch(() => { }); return; }
      h.id = d.id; flush(h); watchShell(h);
    } catch (e) {
      el.querySelector('.msg').textContent = 'Hier lässt sich keine Shell öffnen (' + e.message + ').';
    }
  }
  const KEYS = { Enter: '\r', Backspace: '\x7f', Tab: '\t', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D', Home: '\x1b[H', End: '\x1b[F', Delete: '\x1b[3~', PageUp: '\x1b[5~', PageDown: '\x1b[6~', Insert: '\x1b[2~' };
  function keyBytes(ev) {
    if (ev.t === 'text') return ev.text;
    if (ev.t !== 'key' || !ev.down) return '';
    if (KEYS[ev.key]) return KEYS[ev.key];
    if ([...ev.key].length !== 1) return '';
    const ctrl = ev.mods & 2, alt = ev.mods & 1;
    if (ctrl && !alt && /^[a-z@\[\\\]^_ ]$/i.test(ev.key)) return String.fromCharCode(ev.key.toUpperCase().charCodeAt(0) & 31);
    return alt && !ctrl ? '\x1b' + ev.key : ev.key;                 // AltGr meldet Strg+Alt: das Zeichen selbst
  }
  async function flush(h) {
    if (h.busy || !h.id) return;
    h.busy = true;
    while (h.text && webs.includes(h)) {
      const data = h.text.slice(0, 8000); h.text = h.text.slice(data.length);
      try { await shellCall('input', { id: h.id, data }); } catch (e) { h.text = ''; }
    }
    h.busy = false;
  }

  function send(h, ev) {                                     // Eingaben bleiben in Reihenfolge; Mausbewegungen duerfen zusammenfallen
    if (h.term) { h.text += keyBytes(ev); flush(h); return; }
    if (!h.id) return;
    const last = h.q[h.q.length - 1];
    if (ev.t === 'move' && last && last.t === 'move') h.q[h.q.length - 1] = ev;
    else if (ev.t === 'wheel' && last && last.t === 'wheel') { last.dy += ev.dy; last.dx += ev.dx; }
    else h.q.push(ev);
    if (h.busy) return;
    h.busy = true;
    (async () => {
      while (h.q.length && webs.includes(h)) {
        const batch = h.q.splice(0, 120);
        try {
          const r = await call('input', { id: h.id, events: batch });
          if (r.editable === true && webs.includes(h)) startTyping(h);
          else if (r.editable === false && typing === h && !(focus && focus.h === h)) typing = null;
        } catch (e) { h.q.length = 0; }
      }
      h.busy = false;
    })();
  }
  function startTyping(h) { typing = h; api.dropKeys(); }

  /* ------------------------------------------------------------ Fokus */
  function enterFocus(h) {
    if (!h.placed) return;
    const was = focus ? focus.relock : locked();
    focus = { h, t: focus ? focus.t : 0, dir: 1, relock: was, at: performance.now() };
    if (h.kind === 'web') startTyping(h);
    api.dropKeys();
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function leaveFocus() {
    if (!focus || focus.dir < 0) return;
    focus.dir = -1; typing = focus.h.term ? focus.h : null;
    if (focus.relock && api.cam() === 'free') api.relock();
  }
  function dropFocus() { focus = null; typing = null; }
  function applyFocus(now) {
    const dt = Math.min(.05, (now - focus.at) / 1000); focus.at = now;
    focus.t = Math.max(0, Math.min(1, focus.t + focus.dir * dt / .42));
    if (focus.t === 0 && focus.dir < 0) { focus = null; return; }
    const cam = api.camera(), h = focus.h, k = focus.t * focus.t * (3 - 2 * focus.t);
    const th = Math.tan(cam.fov * Math.PI / 360), d = Math.max(h.h * h.s / (2 * th * .94), h.w * h.s / (2 * th * cam.aspect * .97));
    const to = new THREE.Vector3(0, 0, d).applyQuaternion(h.quat).add(h.pos);
    cam.position.lerp(to, k); cam.quaternion.slerp(h.quat, k); cam.updateMatrixWorld();
  }

  /* ------------------------------------------------------------ Rechtsklick: immer eine Stufe zurueck */
  function back(h) {
    if (focus && focus.dir > 0) { leaveFocus(); return true; }
    if (typing) { typing = null; return true; }
    if (focus) return true;
    if (!h) h = all().filter(q => q.placed).sort((a, b) => b.order - a.order)[0] || null;
    if (!h) return false;
    close(h);
    if (api.cam() === 'free' && !locked()) api.relock();
    return true;
  }

  /* ------------------------------------------------------------ Bedienung */
  function barAction(h, a) {
    if (a === 'close') closeWeb(h);
    else if (a === 'focus') (focus && focus.h === h && focus.dir > 0 ? leaveFocus() : enterFocus(h));
    else if (a === 'kbd') { if (typing === h) typing = null; else startTyping(h); }
    else if (a === 'ext') { if (/^https?:\/\//i.test(h.url)) window.open(h.url, '_blank', 'noopener,noreferrer'); }
    else if (h.id) call('nav', { id: h.id, action: a }).catch(() => { });
  }
  function webDown(h, el, x, y) {
    const b = el.closest('button[data-a]');
    if (b) { barAction(h, b.dataset.a); return; }
    if (el.closest('.wb')) { if (!(focus && focus.h === h && focus.dir > 0)) enterFocus(h); return; }     // Titelleiste: gross zeigen
    const p = pagePoint(h, x, y); if (!p || !p.inside) return;
    if (h.term) { h.order = ++serial; startTyping(h); return; }
    if (typing && typing !== h) typing = null;
    h.order = ++serial; drag = { h };
    send(h, { t: 'move', x: p.x, y: p.y }); send(h, { t: 'down', x: p.x, y: p.y });
  }
  function contentClick(el) {                                // Klick mit dem Fadenkreuz auf die Inhaltsseite
    const t = el.closest(CLICKABLE) || el;
    if (t.click) t.click(); else t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }

  window.addEventListener('pointerdown', e => {
    if (!hears()) return;
    const L = locked(), [cx, cy] = L ? centre() : [e.clientX, e.clientY];
    const hit = L ? hitAt(cx, cy) : (() => { const h = byEl(e.target); return h ? { h, el: e.target } : null; })();
    if (e.button === 2) {
      if (L) { if (back(hit && hit.h)) { e.preventDefault(); e.stopImmediatePropagation(); api.clearHover(); } return; }
      if (hit || e.target === cv || e.target === bg || focus) { right = { x: e.clientX, y: e.clientY, h: hit && hit.h, moved: 0 }; if (hit || focus) e.stopImmediatePropagation(); }
      return;
    }
    if (e.button !== 0) return;
    if (!hit) { if (e.target === cv && !focus) typing = null; if (focus && L) e.stopImmediatePropagation(); return; }
    if (hit.h.kind === 'web') {
      e.preventDefault(); e.stopImmediatePropagation();
      webDown(hit.h, hit.el, cx, cy);
    } else if (hit.el.closest('#pFocus')) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (focus && focus.h === hit.h && focus.dir > 0) leaveFocus(); else enterFocus(hit.h);
    } else {
      e.stopImmediatePropagation();
      if (typing) typing = null;
      if (L) { e.preventDefault(); contentClick(hit.el); }
    }
  }, true);
  window.addEventListener('pointermove', e => {
    if (right && !locked()) right.moved = Math.max(right.moved, Math.abs(e.clientX - right.x) + Math.abs(e.clientY - right.y));
  }, true);
  window.addEventListener('pointerup', e => {
    if (e.button === 0 && drag) {
      const h = drag.h; drag = null;
      const [x, y] = locked() ? centre() : [e.clientX, e.clientY], p = pagePoint(h, x, y) || { x: 0, y: 0 };
      send(h, { t: 'up', x: p.x, y: p.y });
    }
    if (e.button === 2 && right) {
      const r = right; right = null;
      if (live() && !locked() && r.moved < 6) { back(r.h && all().includes(r.h) ? r.h : null); api.clearHover(); }
    }
  }, true);
  window.addEventListener('contextmenu', e => { if (hears()) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener('click', e => {
    if (!hears()) return;
    const h = byEl(e.target); if (!h || h.kind !== 'content') return;
    clicking++; setTimeout(() => clicking--, 60);             // Auswahl aus der Leinwand heraus: weder wegfliegen noch umstellen
    const a = e.target.closest('a[href]');
    if (a && sess && /^https?:\/\//i.test(a.href) && !e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); openWeb(a.href); }
  }, true);
  window.addEventListener('wheel', e => {
    if (!hears()) return;
    const L = locked(), [x, y] = L ? centre() : [e.clientX, e.clientY];
    const hit = L ? hitAt(x, y) : (() => { const h = byEl(e.target); return h ? { h, el: e.target } : null; })();
    if (!hit) { if (focus) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    const dy = e.deltaY * (e.deltaMode === 1 ? 40 : 1), dx = e.deltaX * (e.deltaMode === 1 ? 40 : 1);
    e.stopImmediatePropagation();
    if (hit.h.kind === 'web') {
      e.preventDefault();
      const p = pagePoint(hit.h, x, y); if (p) send(hit.h, { t: 'wheel', x: p.x, y: p.y, dx, dy });
    } else if (L) {
      e.preventDefault();
      let n = hit.el;
      while (n && n !== panel && !(n.scrollHeight > n.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      (n || panel).scrollTop += dy;
    }
  }, { capture: true, passive: false });
  const mods = e => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
  function onKey(e, down) {
    if (!hears()) return;
    if (focus && focus.dir > 0 && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (down) leaveFocus(); return; }
    if (typing) {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); typing = null; return; }
      e.stopImmediatePropagation();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;      // kommt als "paste"
      e.preventDefault();
      send(typing, { t: 'key', down, key: e.key, code: e.code, kc: e.keyCode & 255, mods: mods(e) });
      return;
    }
    if (focus && down) e.stopImmediatePropagation();         // im Fokus gehoeren die Tasten nicht der Stadt
  }
  window.addEventListener('keydown', e => onKey(e, true), true);
  window.addEventListener('keyup', e => { if (typing || (focus && e.key === 'Escape')) onKey(e, false); }, true);
  window.addEventListener('paste', e => {
    if (!hears() || !typing) return;
    const t = e.clipboardData && e.clipboardData.getData('text'); e.preventDefault(); e.stopImmediatePropagation();
    if (t) send(typing, { t: 'text', text: t.slice(0, 20000) });
  }, true);
  let wasLocked = false;
  document.addEventListener('pointerlockchange', () => {
    const L = !!document.pointerLockElement;
    if (wasLocked && !L && !(focus && focus.dir > 0)) typing = null;       // Esc oder Tab hat die Maus freigegeben
    wasLocked = L;
  });
  let mx = -1, my = -1, moveAt = 0, lastMove = '', calmN = 0;
  const camWas = new THREE.Matrix4();
  function calm() {                                          // wird eine Webseite bedient und die Kamera steht, reicht fuer die Stadt jedes dritte Bild
    const cam = api.camera(), still = !focus && (typing || (over && over.kind === 'web')) && cam.matrixWorld.equals(camWas);
    camWas.copy(cam.matrixWorld);
    if (!still) { calmN = 0; return false; }
    return ++calmN % 3 !== 0;
  }
  window.addEventListener('pointermove', e => { mx = e.clientX; my = e.clientY; }, true);

  /* ------------------------------------------------------------ pro Bild */
  const M = new THREE.Matrix4(), T = new THREE.Matrix4(), Vp = new THREE.Matrix4(), v = new THREE.Vector3();
  const hudBar = $('.c3bar');
  /* M bildet die Leinwand auf den Bildschirm ab. Ragt sie ueber den Rand oder unter die Knopfleiste, wird das fertige Bild
     verschoben und notfalls verkleinert; k blendet das beim Vergroessern aus. */
  function keepInside(h, W, H, k) {
    const e = M.elements, xs = [], ys = [];
    for (const [x, y] of [[0, 0], [h.w, 0], [0, h.h], [h.w, h.h]]) {
      const ww = e[3] * x + e[7] * y + e[15]; if (ww <= 0) return;
      xs.push((e[0] * x + e[4] * y + e[12]) / ww); ys.push((e[1] * x + e[5] * y + e[13]) / ww);
    }
    const x0 = Math.min(...xs), y0 = Math.min(...ys), bw = Math.max(...xs) - x0, bh = Math.max(...ys) - y0;
    const left = 8, right = W - 8, top = (hudBar ? hudBar.offsetTop + hudBar.offsetHeight : 0) + 8, bottom = H - 8;
    if (x0 >= left && y0 >= top && x0 + bw <= right && y0 + bh <= bottom) return;
    const s = Math.max(.05, Math.min(1, (right - left) / bw, (bottom - top) / bh));
    const tx = Math.max(left, Math.min(right - s * bw, x0)) - s * x0, ty = Math.max(top, Math.min(bottom - s * bh, y0)) - s * y0;
    const sk = 1 + (s - 1) * k;
    M.premultiply(T.set(sk, 0, 0, tx * k, 0, sk, 0, ty * k, 0, 0, 1, 0, 0, 0, 0, 1));
  }
  function rehang(now, wait) { content.placed = false; content.wait = wait; content.since = now; }
  function setAim(el) {
    if (el === aimEl) return;
    if (aimEl) aimEl.classList.remove('c3aim');
    aimEl = el; if (el) el.classList.add('c3aim');
  }
  function update(now) {
    if (!live()) { sync(); return; }
    if (S.sel && !content) { onSelect(S.sel, false); }
    if (!S.sel && content) detachPanel();
    if (content && content.placed && !(focus && focus.h === content)) {
      if (api.flying()) rehang(now, true);                                                     // die Kamera faehrt woandershin: danach neu aufhaengen
      else if (Math.abs(api.camera().aspect - content.aspect) > .001) rehang(now, false);      // Fenster hat eine andere Form
    }
    if (content && !content.placed && (!content.wait || api.settled() || now - content.since > 2500)) placeContent();
    if (focus) applyFocus(now);
    const cam = api.camera(); cam.updateMatrixWorld();
    const W = c3.clientWidth, H = c3.clientHeight;
    Vp.set(W / 2, 0, 0, W / 2, 0, -H / 2, 0, H / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    const list = all();
    for (const h of list) {
      let show = h.placed && !(focus && focus.h !== h && focus.t > .6);
      if (show) {
        v.copy(cam.position).applyMatrix4(h.inv);
        if (v.z <= .05) show = false;                                        // Rueckseite
        else {
          let front = 0;
          for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { v.set(a * h.w * h.s / 2, b * h.h * h.s / 2, 0).applyMatrix4(h.model).applyMatrix4(cam.matrixWorldInverse); if (v.z < -cam.near) front++; }
          if (!front) show = false;
        }
      }
      if (!show && h === content && h.placed && !focus && api.cam() !== 'free') rehang(now, true);     // Strategie: nie hinter der Kamera verlieren
      if (show !== h.shown) { h.shown = show; h.el.style.visibility = show ? 'visible' : 'hidden'; }
      else if (!h.el.style.visibility) h.el.style.visibility = show ? 'visible' : 'hidden';
      if (!show) continue;
      M.copy(Vp).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse).multiply(h.model)
        .multiply(T.makeScale(h.s, -h.s, h.s)).multiply(T.makeTranslation(-h.w / 2, -h.h / 2, 0));
      if (h === content && api.cam() !== 'free') keepInside(h, W, H, focus && focus.h === h ? 1 - focus.t : 1);
      const q = M.elements; q[2] = 0; q[6] = 0; q[10] = 1; q[14] = 0;
      const css = 'matrix3d(' + Array.from(q, x => Math.abs(x) < 1e-10 ? 0 : +x.toPrecision(9)).join(',') + ')';
      if (css !== h.css || !h.el.style.transform) { h.css = css; h.el.style.transform = css; }
      h.dist = cam.position.distanceTo(h.pos);
    }
    list.filter(h => h.shown).sort((a, b) => b.dist - a.dist).forEach((h, i) => { const z = String(i + 2); if (h.el.style.zIndex !== z) h.el.style.zIndex = z; });
    // worauf zeigt Fadenkreuz oder Maus?
    let hit = null, px = mx, py = my;
    if (list.length) {
      if (locked()) { [px, py] = centre(); hit = hitAt(px, py); }
      else if (mx >= 0) hit = hitAt(mx, my);
    }
    over = hit ? hit.h : null;
    setAim(hit ? (hit.h.kind === 'content' ? hit.el.closest(CLICKABLE) : hit.el.closest('button[data-a]')) : null);
    const webAt = drag ? drag.h : over && over.kind === 'web' && !hit.el.closest('.wb') ? over : null;
    if (webAt && now - moveAt > 45) {
      const p = pagePoint(webAt, px, py), key = p && webAt.id + ':' + p.x + ':' + p.y;
      if (p && key !== lastMove) { moveAt = now; lastMove = key; send(webAt, { t: 'move', x: p.x, y: p.y, held: !!drag }); }
    }
    for (const h of webs) { h.el.classList.toggle('over', h === over); h.el.classList.toggle('typing', h === typing); }
    const f = focus ? focus.t : 0;
    bg.style.opacity = f ? String(f) : '0'; bg.style.display = f ? 'block' : 'none';
    fhint.style.display = focus && focus.dir > 0 && f === 1 ? 'block' : 'none';
    c3.classList.toggle('c3-focus', !!focus);
    layer.classList.toggle('on', !!list.length);
  }
  function sync() {                                          // 2D, VR, Kiosk, Intro: alles aus dem Weg
    if (live()) return;
    if (panel.parentElement === layer) detachPanel();
    if (focus) dropFocus();
    typing = null; drag = null; right = null; over = null; setAim(null);
    for (const h of webs) { h.shown = false; h.el.style.visibility = 'hidden'; }
    c3.classList.remove('c3-focus'); bg.style.display = 'none'; fhint.style.display = 'none';
  }

  /* die Kamera ist woandershin gefahren: die Tafel neu vor sie haengen, sobald sie steht */
  function again() { if (content && content.placed && !(focus && focus.h === content)) { content.placed = false; content.since = performance.now(); content.wait = true; } }

  session();
  shellSession();
  return {
    update, sync, onSelect, again, openWeb, openShell, hasShell, calm,
    untype: () => { typing = null; drag = null; right = null; },
    any: () => all().length > 0,
    over: () => !!over || !!drag || !!focus,
    on: live,
    clicking: () => clicking > 0,
    focusing: () => !!focus,
    typingNow: () => !!typing,
    frozen: () => !!focus && focus.t === 1 && focus.dir > 0,
    dbg: { get webs() { return webs; }, get content() { return content; }, get typing() { return typing; }, get focus() { return focus; }, get over() { return over; }, get sess() { return !!sess; }, local, pagePoint },
  };
}
