'use strict';
/* Steuern ueber Meerkat (docs/BRIDGE.md): Knoepfe im Seitenpanel fuer das, was die Plugins gerade anbieten.
   Laeuft Meerkat nicht, ist hier nichts zu sehen - ausser "Shell oeffnen" in 3D, wenn die Shell in der Szene eingeschaltet ist. window.LKB ist auch die Schnittstelle fuer das Kino (c3kino.js). */
(() => {
  if (document.querySelector('meta[name=lk-guest]')) return;     // Gaeste einer Konferenz steuern nichts
  const L = window.LKB = {};
  const flows = {};                 // Knoten -> laufender Ablauf (ueberlebt das Neuzeichnen des Panels)
  const subs = new Set();
  let st = null, timer = 0, sig = '';

  const KIND = { wake: ['Aufwecken', '⏻'], shutdown: ['Herunterfahren …', '⏼'], 'restart-into': ['Neu starten in …', '⟳'], stream: ['Stream ansehen …', '▶'], 'stream-window': ['Stream ansehen …', '▶'] };
  const ORDER = ['wake', 'stream-window', 'stream', 'restart-into', 'shutdown'];
  const kind = key => String(key).slice(String(key).lastIndexOf('/') + 1);

  async function post(op, body, extra) {
    const r = await fetch('/api/bridge/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1', ...extra }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Fehler ' + r.status), { status: r.status });
    return d;
  }
  async function refresh() {
    clearTimeout(timer);
    let never = false;                // Demo, Zugriff von einem anderen Rechner: selten nachfragen genuegt
    try { const d = await post('state', {}); st = d.available ? d : null; } catch (e) { st = null; never = e.status === 403 || e.status === 404; }
    const now = JSON.stringify(st && [st.nodes, st.screen]);
    if (now !== sig) { sig = now; redraw(); }
    subs.forEach(f => { try { f(st); } catch (e) { console.error(e); } });
    clearTimeout(timer);
    timer = setTimeout(refresh, never ? 60000 : document.hidden ? 8000 : st && st.screen.state !== 'none' ? 1000 : 3000);
  }
  L.refresh = refresh;
  L.state = () => st;
  L.subscribe = f => { subs.add(f); f(st); return () => subs.delete(f); };
  L.call = async (op, body = {}) => {
    if (op === 'stream-stop') early = null;                      // bewusst beendet: nicht neu starten
    if (!st) throw new Error('Meerkat antwortet nicht');
    return post('call', { op, ...body }, { 'X-LK-Token': st.token });
  };
  L.screen = (rect, visible, watch) => L.call('screen', { rect, visible, watch }).catch(() => { });
  L.stop = () => L.call('stream-stop').then(r => { refresh(); return r; });

  /* Rechner, die gerade einen Stream anbieten: [{node, label, action, online}] */
  L.streamHosts = () => !st ? [] : Object.entries(st.nodes).map(([node, n]) => {
    const a = n.actions.find(x => kind(x.key) === 'stream-window') || n.actions.find(x => kind(x.key) === 'stream');
    return a ? { node, label: (S.N[node] && S.N[node].label) || node, action: a.key, online: n.online } : null;
  }).filter(Boolean);
  L.openStream = node => {
    const h = L.streamHosts().find(x => x.node === node);
    if (!h) return;
    select({ type: 'node', id: node });
    start(node, h.action, KIND.stream[0]);
  };

  /* Die Leinwand gibt es nur in der 3D-Raumstation. Anderswo laeuft der Stream wie gewohnt im Moonlight-Reiter. */
  const inStation = () => document.body.classList.contains('v3d') && !!(window.lk3d && window.lk3d.cfg.setting === 'station');
  function fitting(node, action) {
    if (kind(action) !== 'stream-window' || inStation()) return action;
    const tab = st && st.nodes[node] && st.nodes[node].actions.find(x => kind(x.key) === 'stream');
    return tab ? tab.key : action;
  }

  /* ---------------------------------------------------------------- Ablauf: waehlen -> nachfragen -> ausfuehren */
  function set(node, flow) { if (flow) flows[node] = flow; else delete flows[node]; redraw(); }
  const failed = (node, e) => set(node, { phase: 'done', ok: false, text: e.message });
  async function step(node, flow, work) {
    if (flows[node] && flows[node].phase === 'busy') return;
    set(node, { ...flow, phase: 'busy' });
    try { await work(); } catch (e) { failed(node, e); refresh(); }
  }
  function start(node, action, title) {
    action = fitting(node, action);
    const a = st && st.nodes[node] && st.nodes[node].actions.find(x => x.key === action);
    if (!a) return;
    if (!a.chooser) return ask(node, { action, title, choice: null });
    step(node, { action, title, text: 'Wird geladen …' }, async () => {
      const r = await L.call('choices', { node, action });
      set(node, { phase: r.choices && r.choices.length ? 'choose' : 'done', ok: r.ok, action, title, text: [r.message, r.details].filter(Boolean).join(' – '), choices: r.choices });
    });
  }
  function ask(node, flow) {
    step(node, { ...flow, text: 'Einen Moment …' }, async () => {
      const r = await L.call('confirm', { node, action: flow.action, choice: flow.choice });
      if (!r.ok) return set(node, { phase: 'done', ok: false, text: r.message || 'nicht möglich' });
      if (r.confirm) return set(node, { ...flow, phase: 'confirm', confirm: r.confirm });
      set(node, null);
      run(node, flow);
    });
  }
  /* Der erste Stream nach dem Hochfahren bleibt manchmal ohne Bild: Moonlight gibt dann nach rund 20 s auf. Endet ein hier gestarteter Stream
     so frueh, ohne dass jemand „Stream beenden“ gedrueckt hat, wird er genau einmal neu gestartet. */
  const EARLY = 40000;
  let early = null;                   // {node, flow, since, seen, gone}
  L.subscribe(s => {
    if (!early || !s) return;
    const now = Date.now(), e = early;
    if (s.screen.state !== 'none') { e.seen = true; e.gone = 0; if (now - e.since > EARLY) early = null; return; }
    if (e.seen) e.gone ||= now;
    if ((e.gone || now) - e.since > EARLY) { early = null; return; }
    if (!e.gone || now - e.gone < 1500) return;
    early = null;
    run(e.node, e.flow, true);
  });
  /* Wecken, Neustart in ein anderes System oder ein eigener Befehl (up) bzw. Herunterfahren: danach richtet sich, ob das Kino da ist (c3kino.js) */
  L.booted = {};
  function boot(node, up) { L.booted[node] = up; window.dispatchEvent(new CustomEvent('lk:boot', { detail: { node, up } })); }
  function run(node, flow, again) {
    step(node, { ...flow, text: flow.title.replace(' …', '') + ' läuft …' }, async () => {
      const r = await L.call('run', { node, action: flow.action, choice: flow.choice });
      set(node, { phase: 'done', ok: r.ok, text: [r.message, r.details].filter(Boolean).join(' – ') || (r.ok ? 'Erledigt.' : 'Hat nicht geklappt.') });
      if (r.ok && ['wake', 'restart-into', 'shutdown'].includes(kind(flow.action))) boot(node, kind(flow.action) !== 'shutdown');
      if (r.ok && kind(flow.action) === 'stream-window') early = again ? null : { node, flow, since: Date.now(), seen: false, gone: 0 };
      if (r.ok && kind(flow.action) === 'stream-window') window.dispatchEvent(new CustomEvent('lk:stream', { detail: { node, title: flow.choice ? flow.choice.title : '' } }));
      refresh();
    });
  }
  function simple(node, op, body, title) {
    step(node, { title, text: title + ' …' }, async () => {
      const r = await L.call(op, { node, ...body });
      set(node, { phase: 'done', ok: r.ok, text: r.message || (r.ok ? 'Erledigt.' : 'Hat nicht geklappt.') });
      if (r.ok && op === 'menu') boot(node, true);
    });
  }

  /* ---------------------------------------------------------------- Darstellung */
  const btn = (node, what, label, ico, extra = '') => `<button class="lkb-b" data-lkb="${what}" data-node="${esc(node)}" ${extra}><i>${ico}</i>${esc(label)}</button>`;
  /* die Shell als Leinwand in der 3D-Stadt (c3holo.js): nur eingeschaltet und in der 3D-Ansicht */
  const sceneShell = node => { const holo = window.lk3d && window.lk3d.holo; return holo && holo.hasShell(node) ? holo : null; };
  const flat = () => !document.body.classList.contains('v3d');
  const ownShell = node => flat() && !!(window.LKSH && window.LKSH.has(node));      // Fenster ueber der flachen Karte (shell2d.js)
  function section(node) {
    const n = st && st.nodes[node], scene = sceneShell(node) || ownShell(node);
    if (!n) return scene ? `<h3>Steuern</h3><div class="lkb-row">${btn(node, 'term', 'Shell öffnen', '⌨')}</div>` : '';
    const by = k => n.actions.find(a => kind(a.key) === k);
    const shown = ORDER.filter(k => by(k) && !(k === 'wake' && n.online) && !(k === 'stream' && by('stream-window'))).map(by)
      .concat(n.actions.filter(a => !KIND[kind(a.key)]));
    let h = shown.map(a => { const [label, ico] = KIND[kind(a.key)] || [a.title, '•']; return btn(node, 'act', label, ico, `data-key="${esc(a.key)}" data-title="${esc(label)}"`); }).join('');
    if (scene || (n.terminal && n.online)) h += btn(node, 'term', 'Shell öffnen', '⌨');
    if (flat() && n.server) h += btn(node, 'server', 'Server-Reiter öffnen', '▤');
    h += n.menu.map(m => btn(node, 'menu', m.title, '★', `data-i="${esc(m.i)}" data-title="${esc(m.title)}" data-ask="${m.ask ? 1 : ''}"`)).join('');
    if (st.screen.state !== 'none' && (by('stream') || by('stream-window'))) h += btn(node, 'stop', 'Stream beenden', '■');
    const f = flows[node];
    let p = '';
    if (f && f.phase === 'busy') p = `<div class="lkb-msg busy">${esc(f.text)}</div>`;
    else if (f && f.phase === 'choose') p = `<div class="lkb-msg">${esc(f.text === 'Which app do you want to stream?' ? 'Was möchtest du streamen?' : f.text || 'Bitte wählen')}<div class="lkb-row">${f.choices.map((c, i) => btn(node, 'pick', c.title + (c.hint ? ` (${c.hint})` : ''), '›', `data-i="${i}"`)).join('')}${btn(node, 'cancel', 'Abbrechen', '✕')}</div></div>`;
    else if (f && f.phase === 'confirm') p = `<div class="lkb-msg warn"><b>${esc(f.confirm.title || f.title)}</b><div>${esc(f.confirm.message || '')}</div><div class="lkb-row">${btn(node, 'yes', f.confirm.button || 'Ja', '✓')}${btn(node, 'cancel', 'Abbrechen', '✕')}</div></div>`;
    else if (f && f.phase === 'done') p = `<div class="lkb-msg ${f.ok ? 'ok' : 'err'}">${esc(f.text)}<div class="lkb-row">${btn(node, 'cancel', 'Schließen', '✕')}</div></div>`;
    return h || p ? `<h3>Steuern</h3><div class="lkb-row">${h}</div>${p}` : '';
  }
  function inject() {
    const sel = S.sel, body = document.querySelector('#pBody');
    if (!sel || sel.type !== 'node' || !body || body.querySelector(':scope > .lkb')) return;      // das Panel blieb stehen (Taste gedrueckt)
    const html = section(sel.id);
    if (!html) return;
    const d = document.createElement('div'); d.className = 'lkb'; d.innerHTML = html;
    body.insertBefore(d, body.querySelector(':scope > h3'));
  }
  function redraw() { if (S.sel && S.sel.type === 'node' && S.N[S.sel.id]) renderPanel(); }
  const _renderPanel = renderPanel; renderPanel = () => { _renderPanel(); inject(); };

  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-lkb]');
    if (!b) return;
    const node = b.dataset.node, what = b.dataset.lkb, f = flows[node];
    if (what === 'act') start(node, b.dataset.key, b.dataset.title);
    else if (what === 'pick' && f && f.phase === 'choose') { const c = f.choices[+b.dataset.i]; ask(node, { action: f.action, title: f.title, choice: { id: c.id, title: c.title } }); }
    else if (what === 'yes' && f && f.phase === 'confirm') { const g = { ...f }; set(node, null); g.menu != null ? simple(node, 'menu', { i: g.menu }, g.title) : run(node, g); }
    else if (what === 'cancel') set(node, null);
    else if (what === 'term') {                                  // in der 3D-Stadt steht die Shell als Leinwand in der Szene, sonst oeffnet Meerkat ein Terminal
      const holo = sceneShell(node);
      if (ownShell(node)) window.LKSH.open(node, nlabel(node));
      else if (holo) holo.openShell(node, nlabel(node));              // derselbe Name wie auf der Inhaltsseite
      else simple(node, 'terminal', {}, 'Shell öffnen');
    }
    else if (what === 'server') simple(node, 'server', {}, 'Server-Reiter öffnen');
    else if (what === 'stop') simple(node, 'stream-stop', {}, 'Stream beenden');
    else if (what === 'menu') {
      const i = +b.dataset.i, title = b.dataset.title;
      if (b.dataset.ask) set(node, { phase: 'confirm', menu: i, title, confirm: { title, message: `„${title}“ jetzt ausführen?`, button: 'Ausführen' } });
      else simple(node, 'menu', { i }, title);
    }
  });
  /* Im Reiter von Meerkat (Adresse mit #meerkat) wuerde ein Link nur im eigenen, leeren Browserprofil der Karte aufgehen:
     das Plugin oeffnet ihn stattdessen im gewohnten Browser. */
  if (location.hash === '#meerkat') sessionStorage.setItem('lk.host', 'meerkat');
  document.addEventListener('click', e => {
    if (sessionStorage.getItem('lk.host') !== 'meerkat' || !st || !flat()) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !/^https?:$/.test(a.protocol) || a.origin === location.origin) return;
    e.preventDefault(); e.stopPropagation();
    L.call('open', { url: a.href }).then(r => { if (!r.ok) window.open(a.href, '_blank', 'noopener,noreferrer'); }, () => window.open(a.href, '_blank', 'noopener,noreferrer'));
  }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
})();
