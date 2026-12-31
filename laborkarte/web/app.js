'use strict';
/* Laborkarte – Oberflaeche. Reines JavaScript, keine Fremdbibliotheken (laeuft auch offline auf einem Bildschirm). */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { topo: null, N: {}, nodes: {}, jobs: {}, events: [], alerts: [], sel: null, open: new Set(JSON.parse(localStorage.getItem('lk.open') || '[]')),
  expSess: new Set(), v: { x: 0, y: 0, k: 1 }, kiosk: false, pos: JSON.parse(localStorage.getItem('lk.pos') || '{}'), tickAt: 0, hist: {}, jobDetail: null,
  lastSig: '', evOpen: new Set(), version: null, comp: {} };
const STATE_TXT = { on: 'läuft', warn: 'Warnung', down: 'gestört', off: 'schläft', unknown: 'unbekannt' };
const JSTATE_TXT = { run: 'arbeitet', wait: 'wartet', done: 'fertig' };
const world = $('#world'), view = $('#view');

/* ------------------------------------------------------------------ Formatierung */
const pad = n => String(n).padStart(2, '0');
const hms = t => { const d = new Date(t * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const fmtAge = s => s == null ? '–' : s < 5 ? 'jetzt' : s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;
const fmtDur = s => s == null ? '' : s < 1 ? `${Math.round(s * 1000)} ms` : s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${pad(Math.round(s % 60))} min`;
const fmtUp = s => { if (s == null) return '–'; const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
const fmtMB = mb => mb == null ? '–' : mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : `${Math.round(mb)} MB`;
const fmtRate = b => b == null ? '–' : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB/s` : b > 1e3 ? `${(b / 1e3).toFixed(0)} kB/s` : `${b} B/s`;
const fmtTok = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} k` : String(n || 0);
const pct = v => v == null ? '–' : `${Math.round(v)} %`;
const jobAge = j => j.age == null ? null : j.age + (Date.now() - S.tickAt) / 1000;
const nlabel = id => { const n = S.N[id]; return n ? (S.simple && n.friendly ? n.friendly.name : n.label) : id; };
const ncolor = id => (S.N[id] && S.N[id].color) || '#8ab4ff';
const shortModel = m => (m || '').replace('claude-', '').replace(/-\d{8}$/, '');

/* ------------------------------------------------------------------ Aufbau der Karte */
function dropNodes(T, out) {       // Knoten samt ihren Leitungen und leer gewordenen Bereichen weglassen
  const gone = new Set(T.nodes.filter(out).map(n => n.id));
  const nodes = T.nodes.filter(n => !gone.has(n.id)), used = new Set(nodes.map(n => n.zone));
  return Object.assign({}, T, { nodes, zones: T.zones.filter(z => used.has(z.id)), edges: T.edges.filter(e => !gone.has(e.a) && !gone.has(e.b)) });
}
const isModelApi = n => n.id === 'anthropic';          // die Modell-API („Claudes Gehirn“)
/* 2D: Claude Code laeuft auf dem Notebook und haelt Ruecksprache mit der Modell-API im Internet. Rechts stehen deshalb beide
   untereinander (die API haengt am Internet, darunter Claude Code), am Notebook steht, dass Claude dort laeuft. */
function claudeColumn(T) {
  const c = T.nodes.find(n => n.kind === 'claude'), api = T.nodes.find(isModelApi), net = T.nodes.find(n => n.id === 'internet'); if (!c || !api || !net) return T;
  const nodes = T.nodes.map(n => n === api ? Object.assign({}, n, { zone: c.zone, label: 'Anthropic-API', sub: 'hier denkt Claude · im Internet', friendly: Object.assign({}, n.friendly, { name: 'Anthropic-API', short: 'Hier denkt Claude nach – im Internet' }) })
    : n === c ? Object.assign({}, n, { friendly: Object.assign({}, n.friendly, { short: 'Läuft auf diesem Rechner' }) }) : n);
  const used = new Set(nodes.map(n => n.zone)), moved = id => id === c.id || id === api.id;
  return Object.assign({}, T, { nodes, zones: T.zones.filter(z => used.has(z.id)),
    edges: T.edges.filter(e => !moved(e.a) && !moved(e.b)).concat({ a: net.id, b: api.id, type: 'link' }, { a: api.id, b: c.id, type: 'link', label: 'Rücksprache', plain: 'Claude fragt nach' }) });
}
const claudeSection = () => `<div class="cc"><div class="cc-h">${icon('brain', 20)}<b>Claude Code</b><small id="cl-sub"></small></div><div class="stat" id="cl-stat"></div><div class="skey" id="cl-key"></div><div class="jobs" id="jobs"></div></div>`;
const posKey = id => (S.simple ? 's:' : '') + id;
function nodePos(id) { return (S.simple && S.N[id].spos) || S.N[id].pos; }        // nur Spalte und Reihenfolge; die Lage rechnet layout()
function build() {
  const T = S.topo; S.N = {}; T.nodes.forEach(n => S.N[n.id] = n);
  S.comp = {}; T.nodes.forEach(n => (n.components || []).forEach(c => S.comp[c.id] = Object.assign({ node: n.id }, c)));
  $('#ttl').textContent = '· ' + T.title;
  T.zones.forEach(z => { const d = document.createElement('div'); d.className = 'zone'; d.style.cssText = `left:${z.rect[0]}px;top:${z.rect[1]}px;width:${z.rect[2]}px;height:${z.rect[3]}px;--zc:${z.color}`; d.innerHTML = `<span>${esc(z.label)}</span>`; world.insertBefore(d, $('#edges')); });
  T.nodes.forEach(n => {
    const el = document.createElement('div'); el.dataset.id = n.id; el.id = 'n-' + n.id;
    el.className = `node ${n.small ? 'small' : ''} ${n.wide ? 'wide' : ''} st-${n.kind === 'claude' ? 'on' : 'unknown'}`;
    el.style.setProperty('--c', n.color || '#6b7a99');
    el.innerHTML = `<div class="n-head"><div class="n-ico">${icon(n.icon, 20)}</div><div class="n-t"><b>${esc(n.label)}</b><small>${esc(n.sub || '')}</small></div><span class="dot"></span>${n.small || n.kind === 'claude' ? '' : '<button class="chev" title="Aufklappen">▾</button>'}</div><div class="n-body"></div>${n.kind === 'claude' ? claudeSection() : ''}${n.id === S.home && T.nodes.some(q => q.kind === 'claude') ? `<div class="cc-here">${icon('brain', 17)}<span>Claude Code läuft hier</span></div>` : ''}<div class="n-more"></div>`;
    world.appendChild(el);
    if (S.open.has(n.id)) el.classList.add('open');
  });
  drawLinks();
}
/* ------------------------------------------------------------------ Kanten (Netz) */
const adj = {};
function routeOf(a, b) {
  if (a === b) return [a];
  if (!Object.keys(adj).length) S.topo.edges.filter(e => (e.type || 'link') === 'link').forEach(e => { (adj[e.a] ||= []).push(e.b); (adj[e.b] ||= []).push(e.a); });
  const prev = { [a]: null }, q = [a];
  while (q.length) { const x = q.shift(); for (const y of adj[x] || []) if (!(y in prev)) { prev[y] = x; if (y === b) { q.length = 0; break; } q.push(y); } }
  if (!(b in prev)) return [a, b];
  const out = [b]; while (prev[out[out.length - 1]] !== null) out.push(prev[out[out.length - 1]]); return out.reverse();
}
function edgeOf(u, v) { return S.topo.edges.find(e => (e.a === u && e.b === v) || (e.a === v && e.b === u)); }
function edgePts(u, v) {   // Punkte von u nach v, mit Knick ueber die Sammelschiene (bus), falls die Kante eine hat
  const A = anchor(u), B = anchor(v), e = edgeOf(u, v);
  if (e && e.drop && S.dropX) { const P = anchor(e.a), c = nodeRect(e.b), Q = c && c.x + c.w < S.dropX ? [c.x + c.w, anchor(e.b)[1]] : anchor(e.b), pts = [P, [S.dropX, P[1]], [S.dropX, Q[1]], Q]; return u === e.a ? pts : pts.reverse(); }   // zwischen den Bereichen hindurch
  const bus = e && e.bus && u !== S.home && v !== S.home && (S.busX ? S.busX[S.N[e.a].zone] : (S.simple && e.sbus) || e.bus); if (!e || !bus) return [A, B];
  const out = [A]; if (Math.abs(A[0] - bus) > 1) out.push([bus, A[1]]); if (Math.abs(B[0] - bus) > 1) out.push([bus, B[1]]); out.push(B); return out;
}
function drawLinks() {
  const g = $('#gLinks'); let h = '';
  S.topo.edges.forEach(e => {
    const pts = edgePts(e.a, e.b), svc = (e.type || 'link') !== 'link';
    h += `<polyline class="lk ${e.type === 'run' ? 'run' : svc ? 'svc' : ''}" data-e="${e.a}|${e.b}" points="${pts.map(p => p.join(',')).join(' ')}"/>`;
    if (e.label) { const [x1, y1] = pts[0], [x2, y2] = pts[pts.length - 1], a = nodeRect(e.a), b = nodeRect(e.b), ty = a && b && Math.abs(x1 - x2) < 2 ? (a.y + a.h + b.y) / 2 + 6 : (y1 + y2) / 2 - 6;      // untereinander: in die Luecke zwischen den Karten
      h += `<text class="lbl" x="${(x1 + x2) / 2}" y="${ty}">${esc(S.simple ? (e.plain || '') : e.label)}</text>`; }
  });
  g.innerHTML = h;
}
function paintLinks() {
  document.querySelectorAll('#gLinks .lk:not(.run)').forEach(l => {
    const [a, b] = l.dataset.e.split('|'), ok = id => (S.N[id] && S.N[id].kind === 'claude') || (S.nodes[id] && (S.nodes[id].state === 'on' || S.nodes[id].state === 'warn'));
    l.style.stroke = ok(a) && ok(b) ? '' : '#1c2840';
  });
}

/* ------------------------------------------------------------------ Teilchen (Datenfluss) */
const parts = []; const traffic = {}; let lastFrame = 0;
function pathFor(chain) {
  let ids = [S.home];
  chain.forEach(t => { const r = routeOf(ids[ids.length - 1], t); ids = ids.concat(r.slice(1)); });
  return ids;
}
function emit(ids, h, opt = {}) {
  if (parts.length > 70 || ids.length < 2) return;
  let pts = [anchor(ids[0])]; for (let i = 1; i < ids.length; i++) pts = pts.concat(edgePts(ids[i - 1], ids[i]).slice(1));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  el.setAttribute('r', opt.r || 5); el.setAttribute('class', 'ptc'); el.style.color = el.style.fill = h;
  $('#gParticles').appendChild(el);
  parts.push({ ids, pts, cum, d: 0, el, speed: opt.speed || 520, h, dest: ids[ids.length - 1] });
  for (let i = 1; i < ids.length; i++) traffic[[ids[i - 1], ids[i]].sort().join('|')] = performance.now();
}
function frame(t) {
  const dt = Math.min(0.05, (t - lastFrame) / 1000 || 0.016); lastFrame = t;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.d += p.speed * dt; const L = p.cum[p.cum.length - 1];
    if (p.d >= L) { p.el.remove(); parts.splice(i, 1); continue; }
    let k = 1; while (p.cum[k] < p.d) k++;
    const f = (p.d - p.cum[k - 1]) / (p.cum[k] - p.cum[k - 1] || 1);
    p.el.setAttribute('cx', p.pts[k - 1][0] + (p.pts[k][0] - p.pts[k - 1][0]) * f); p.el.setAttribute('cy', p.pts[k - 1][1] + (p.pts[k][1] - p.pts[k - 1][1]) * f);
  }
  document.querySelectorAll('#gLinks .lk:not(.run)').forEach(l => {
    const a = traffic[l.dataset.e.split('|').sort().join('|')];
    if (a && t - a < 1800) { const k = 1 - (t - a) / 1800; l.style.stroke = `hsl(215 95% ${40 + 25 * k}%)`; l.style.strokeWidth = 2 + 2 * k; } else if (a) { delete traffic[l.dataset.e.split('|').sort().join('|')]; l.style.strokeWidth = ''; paintLinks(); }
  });
  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ Zuweisungskanten (Auftrag -> Rechner) */
function boundary(rect, toward) {
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2, dx = toward[0] - cx, dy = toward[1] - cy;
  if (!dx && !dy) return [cx, cy];
  const s = Math.min(rect.w / 2 / Math.abs(dx || 1e-9), rect.h / 2 / Math.abs(dy || 1e-9));
  return [cx + dx * s, cy + dy * s];
}
function nodeRect(id) { const el = $('#n-' + id); return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null; }
function drawAssign() {
  const g = $('#gAssign'), box = $('#jobs'); if (!box) return;
  const wr = world.getBoundingClientRect(), br = box.getBoundingClientRect(), k = S.v.k, cr = nodeRect('claude') || nodeRect(S.home); let h = ''; const load = {};
  Object.values(S.jobs).forEach(j => {
    const targets = (j.targets || []).filter(t => t !== S.home && S.N[t]);
    if (!onDuty(j) || !targets.length) return;
    const row = box.querySelector(`.jrow[data-jid="${CSS.escape(j.id)}"]`); if (!row) return;
    const r = row.getBoundingClientRect(), first0 = nodeRect(targets[0]), left = first0 && first0.x + first0.w / 2 < cr.x; let sx = left ? cr.x : cr.x + cr.w, sy = (r.top + r.height / 2 - wr.top) / k;
    if (r.top + r.height / 2 < br.top || r.top + r.height / 2 > br.bottom) return;        // aus dem sichtbaren Teil der Liste gerollt
    const col = jcol(j); let prev = [sx, sy], first = true;
    targets.forEach((t, i) => {
      const tr = nodeRect(t); if (!tr) return;
      load[t] = (load[t] || 0) + 1; const off = (load[t] - 1) * 9 - 4;
      const to = [tr.x + tr.w / 2, tr.y + tr.h / 2 + off], a = first ? prev : boundary(nodeRect(targets[i - 1]) || tr, to), b = boundary(tr, a);
      const dx = Math.max(50, Math.abs(b[0] - a[0]) * .45), c1 = first ? [a[0] + (left ? -dx : dx), a[1]] : [a[0] + (b[0] - a[0]) * .4, a[1] - 40], c2 = first ? [b[0] + (left ? dx : -dx), b[1]] : [b[0] - (b[0] - a[0]) * .4, b[1] - 40];
      h += `<path class="asg ${first ? '' : 'hop'} ${j.state === 'wait' ? 'wait' : ''}" style="stroke:${col}" d="M${a[0]},${a[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${b[0]},${b[1]}"/>`;
      prev = b; first = false;
    });
  });
  g.innerHTML = h;
}

/* ------------------------------------------------------------------ Diagramme */
function spark(vals, color, max = 100, h = 46, w = 300) {
  const v = vals.filter(x => x != null); if (v.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}"><text x="6" y="${h / 2 + 4}" fill="#5d6e8c" font-size="11">noch keine Verlaufsdaten</text></svg>`;
  const m = max || Math.max(1, ...v) * 1.15, n = vals.length; let d = '', first = true;
  vals.forEach((x, i) => { if (x == null) { first = true; return; } const X = i / (n - 1) * w, Y = h - 3 - Math.min(1, x / m) * (h - 6); d += `${first ? 'M' : 'L'}${X.toFixed(1)},${Y.toFixed(1)} `; first = false; });
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d} L${w},${h} L0,${h} Z" fill="${color}" opacity=".13" stroke="none"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
const barHtml = (lab, val, txt, c) => `<div class="bar"><span>${lab}</span><i><u class="${val > 90 ? 'crit' : val > 75 ? 'hi' : ''}" style="width:${Math.max(0, Math.min(100, val || 0))}%;--bc:${c}"></u></i><b>${txt}</b></div>`;
const links = n => (n.links || []).map(l => `<a class="lnk" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">${icon('open', 13)}${esc(l.label)}</a>`).join('');

/* ------------------------------------------------------------------ Knoten aktualisieren */
function fmtWhen(e) { if (!e) return '–'; const d = new Date(e * 1000), now = new Date(), same = d.toDateString() === now.toDateString(); return (same ? '' : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()] + ' ') + `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function compInfo(c, s) {
  const i = (s.compinfo || {})[c.id]; if (!i) return '';
  if (i.status) return esc(i.status);
  if (i.next !== undefined) return `${i.res && i.res !== 'success' && i.res !== 'unknown' ? '<span style="color:var(--down)">✕ letzter Lauf fehlgeschlagen</span> · ' : i.last ? `✓ ${fmtAge(Date.now() / 1000 - i.last)} her · ` : ''}${i.next ? 'nächster ' + fmtWhen(i.next) : ''}`;
  return '';
}
function compRows(n, s) {
  const comps = n.components || [], compact = comps.length > 8; let h = '', grp = null;
  comps.forEach(c => {
    if (c.group && c.group !== grp) { grp = c.group; h += `<div class="sec" style="margin-top:6px">${esc(grp)}</div>`; }
    const st = (s.comp || {})[c.id], cls = s.state === 'off' || (c.optional && st === 'down') ? 'idle' : st || '';
    h += `<div class="comp ${cls} ${compact ? 'compact' : ''}" data-comp="${esc(c.id)}" title="${esc(c.note || '')}"><i class="cd"></i><div class="cb"><b>${esc(c.label)}${c.link ? ` <a class="lnk mini" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer" title="${esc(c.link)}">${icon('open', 12)}</a>` : ''}</b>${compInfo(c, s) ? `<span class="ci">${compInfo(c, s)}</span>` : ''}${compact ? '' : `<small>${esc(c.note || '')}</small>`}</div></div>`;
  });
  return h;
}
function jobsAt(id) { return Object.values(S.jobs).filter(j => j.state !== 'done' && workplaces(j).some(w => w.node === id)); }
function updNode(id) {
  const n = S.N[id], s = S.nodes[id]; if (!s || n.kind === 'claude') return;
  const el = $('#n-' + id), m = s.metrics || {}, d = s.detail || {};
  el.classList.remove('st-on', 'st-warn', 'st-down', 'st-off', 'st-unknown'); el.classList.add('st-' + s.state);
  let b = '';
  if (s.state === 'on' || s.state === 'warn') {
    if (d.os) b += `<div class="msg">System: <b>${esc(d.os)}</b></div>`;
    if (m.cpu != null) b += barHtml('CPU', m.cpu, pct(m.cpu), '#60a5fa');
    if (m.ram_total) b += barHtml('RAM', 100 * m.ram_used / m.ram_total, `${fmtMB(m.ram_used)}`, '#2dd4bf');
    if (m.gpu != null) b += barHtml('GPU', m.gpu, pct(m.gpu), '#c084fc');
    if (d.printer) { const p = d.printer; b += p.gcode_state === 'RUNNING' ? barHtml('Druck', p.percent, `${p.percent} %`, '#fb923c') + `<div class="msg">Schicht ${p.layer}/${p.layers} · noch ${Math.floor(p.remaining_min / 60)}:${pad(p.remaining_min % 60)} h · ${esc(p.file)}</div>` : ''; b += `<div class="msg">Düse ${p.nozzle}/${p.nozzle_target} °C · Bett ${p.bed}/${p.bed_target} °C</div>`; }
    if (m.cpu == null && !d.printer) b += `<div class="msg">${esc(s.msg || '')}</div>`;
    else if (s.msg && s.state === 'warn') b += `<div class="msg" style="color:var(--warn)">${esc(s.msg)}</div>`;
    if (n.kind === 'cloud' && m.disk_total) b += barHtml('Platte', 100 * m.disk_used / m.disk_total, `${fmtMB(m.disk_used)}`, '#94a3b8');
  } else b += `<div class="msg">${s.state === 'off' ? (n.kind === 'remote' ? `${esc(s.msg)} · zuletzt ${seenAgo(d.seen)}` : 'schläft / aus') : esc(s.msg || STATE_TXT[s.state])}</div>`;
  b += vdevHtml(id) + stationsHtml(id) + directHtml(id);
  setHtml($('.n-body', el), b);
  if (el.classList.contains('open')) renderMore(id);
}
function renderMore(id) {
  const n = S.N[id], s = S.nodes[id], m = s.metrics || {}, d = s.detail || {}, el = $('#n-' + id), more = $('.n-more', el); if (!more) return;
  const H = S.hist[id] || []; let h = '';
  const kv = [];
  if (m.load) kv.push(['Last', m.load.join(' · ')]); if (m.uptime != null) kv.push(['Laufzeit', fmtUp(m.uptime)]);
  if (m.temp != null) kv.push(['Temperatur', `${m.temp.toFixed(0)} °C`]); if (m.gpu_temp != null) kv.push(['GPU-Temp.', `${m.gpu_temp.toFixed(0)} °C`]);
  if (m.vram_total) kv.push(['VRAM', `${fmtMB(m.vram_used)} / ${fmtMB(m.vram_total)}`]);
  if (m.rx != null) kv.push(['Netz ↓ ↑', `${fmtRate(m.rx)} · ${fmtRate(m.tx)}`]);
  if (m.disk_total) kv.push(['Platte', `${fmtMB(m.disk_used)} / ${fmtMB(m.disk_total)}`]);
  if (m.users != null) kv.push(['Anmeldungen', m.users]); if (m.ms != null) kv.push(['Antwortzeit', `${Math.round(m.ms)} ms`]);
  if (d.probe && d.probe.cert_days != null) kv.push(['Zertifikat', `noch ${d.probe.cert_days} Tage`]);
  if (kv.length) h += `<div><div class="sec">Messwerte</div><div class="kv">${kv.map(([a, b]) => `<span>${a}</span><b>${esc(b)}</b>`).join('')}</div></div>`;
  if (H.length > 3) {
    h += `<div><div class="sec">Verlauf (letzte Minuten)</div>`;
    if (H.some(r => r[1] != null)) h += `<div class="msg">CPU</div>${spark(H.map(r => r[1]), '#60a5fa')}` + (H.some(r => r[2] != null) ? `<div class="msg">RAM</div>${spark(H.map(r => r[2]), '#2dd4bf')}` : '');
    else if (H.some(r => r[6] != null)) h += spark(H.map(r => r[6]), n.color, 0);
    h += '</div>';
  }
  if ((n.components || []).length) h += `<div><div class="sec">Komponenten</div><div class="comps">${compRows(n, s)}</div></div>`;
  if (d.procs && d.procs.length) h += `<div><div class="sec">Aktivste Prozesse</div><div class="procs">${d.procs.map(p => `<div><b>${p.cpu.toFixed(0)} %</b><span>${esc(p.name)}</span></div>`).join('')}</div></div>`;
  if (d.docker && d.docker.length) h += `<div><div class="sec">Container</div><div class="procs">${d.docker.slice(0, 8).map(p => `<div><b>▲</b><span>${esc(p.name)} · ${esc(p.status)}</span></div>`).join('')}${d.docker.length > 8 ? `<div><b></b><span>+ ${d.docker.length - 8} weitere (siehe Details)</span></div>` : ''}</div></div>`;
  if (n.links && n.links.length) h += `<div><div class="sec">Web-Zugänge</div><div class="lnks">${links(n)}</div></div>`;
  h += `<div class="lnks"><a class="lnk det" data-detail="${id}">Alle Details &amp; Verlauf →</a></div>`;
  if (more.dataset.sig !== h) { more.dataset.sig = h; more.innerHTML = h; }
}

/* ------------------------------------------------------------------ Claude-Karte */
function groupJobs() {
  const all = Object.values(S.jobs), sess = {};
  all.filter(j => j.kind === 'session').forEach(j => sess['s:' + j.sid] = { s: j, a: [] });
  all.filter(j => j.kind === 'agent').forEach(j => { (sess['s:' + j.sid] ||= { s: null, sid: j.sid, a: [] }).a.push(j); });
  const rank = j => (j.state === 'run' ? 0 : j.state === 'wait' ? 1 : 2);
  return Object.values(sess).sort((x, y) => Math.min(...[x.s, ...x.a].filter(Boolean).map(rank)) - Math.min(...[y.s, ...y.a].filter(Boolean).map(rank)) || ((x.s?.age ?? 9e9) - (y.s?.age ?? 9e9)));
}
const tagsOf = j => (j.targets || []).map((t, i) => `${i ? '<span class="arr">⇒</span>' : ''}<span class="tg" style="--tc:${ncolor(t)}">${esc(nlabel(t))}</span>`).join('') + (j.targets && j.targets.length && (j.comps || []).length ? `<span class="tg c" style="--tc:#94a3b8">${esc(S.comp[j.comps[0]] ? S.comp[j.comps[0]].label : '')}${j.comps.length > 1 ? ' +' + (j.comps.length - 1) : ''}</span>` : '');
function jrow(j, cls = '') {
  const age = jobAge(j), boss = j.kind === 'session', nested = isNested(j);
  const title = boss ? esc(j.label) : esc(j.name), small = boss ? (S.simple ? '' : `Sitzung ${esc(j.sid.slice(0, 4))}`) : esc(j.task);
  const doing = S.simple ? (j.state === 'done' ? 'ist fertig' : j.doing || '…') : (j.state === 'done' ? 'fertig' : j.current || '…');
  return `<div class="jrow ${j.state} ${cls} ${nested ? 'nested' : ''} ${S.sel && S.sel.id === j.id ? 'sel' : ''}" data-jid="${esc(j.id)}" style="--h:${jcol(j)}"><span class="jd">${markTag(j)}</span><div class="jn">${title}<small>${small}</small></div><div class="jt">${S.simple ? '' : tagsOf(j)}<span data-age="${esc(j.id)}">${fmtAge(age)}</span></div><div class="ja">${nested ? `<b>↳ von ${esc(senderName(j))}</b> · ` : ''}${esc(doing)}${j.pending ? ' · ⏳' : ''}</div></div>`;
}
function asTree(agents) {                    // Helfer eines Helfers direkt unter ihrem Auftraggeber
  const ids = new Set(agents.map(a => a.id)), kids = {}, out = [], seen = new Set();
  const order = (x, y) => (x.state === 'done') - (y.state === 'done') || x.name.localeCompare(y.name);
  agents.forEach(a => (kids[ids.has(a.parent) ? a.parent : ''] ||= []).push(a));
  const walk = k => (kids[k] || []).sort(order).forEach(a => { if (!seen.has(a.id)) { seen.add(a.id); out.push(a); walk(a.id); } });
  walk(''); return out;
}
function renderClaude() {
  const groups = groupJobs(), jobs = Object.values(S.jobs);
  const run = jobs.filter(j => j.state === 'run').length, ag = jobs.filter(j => j.kind === 'agent' && j.state !== 'done').length;
  const ns = jobs.filter(j => j.kind === 'session').length;
  if (S.simple) $('#cl-stat').innerHTML = `<span><b>${ns}</b> ${ns === 1 ? 'Auftrag' : 'Aufträge'}</span><span><b>${ag}</b> Helfer</span><span><b>${run}</b> ${run === 1 ? 'arbeitet' : 'arbeiten'} gerade</span>`; else
  $('#cl-stat').innerHTML = `<span><b>${jobs.filter(j => j.kind === 'session').length}</b> Sitzungen</span><span><b>${ag}</b> Agenten aktiv</span><span><b>${run}</b> arbeiten</span><span><b>${fmtTok(jobs.reduce((a, j) => a + j.tok_out, 0))}</b> Tokens Ausgabe</span>`;
  let h = '';
  groups.sort((x, y) => String((x.s || x.a[0]).mark).localeCompare(String((y.s || y.a[0]).mark)));
  const key = !groups.length ? '' : groups.map(g => { const j = g.s || g.a[0], n = g.a.filter(a => a.state !== 'done').length; return `<div class="sk" data-jid="${esc(g.s ? g.s.id : g.a[0].id)}" style="--h:${jcol(j)}">${markTag(j)}<span>${esc(g.s ? g.s.label : j.session_title)}</span><em>${n} ${S.simple ? 'Helfer' : n === 1 ? 'Agent' : 'Agenten'}</em></div>`; }).join('')
    + `<div class="sk-note">${S.simple ? 'Jede Figur ist ein Helfer an dem Gerät, an dem er arbeitet. Farbe und Buchstabe zeigen den Auftrag, darunter steht, wer ihn losgeschickt hat. Gestrichelt: nur Zwischenstation · Ⅱ: wartet.' : 'Farbe und Buchstabe = Sitzung · „↳ von …“ = Agent eines Agenten · gestrichelt = Zwischenstation · Ⅱ = wartet'}</div>`;
  setHtml($('#cl-key'), key);
  groups.forEach(g => {
    const sid = g.s ? g.s.id : 's:' + g.sid, open = S.expSess.has(sid) !== (g.a.some(a => a.state !== 'done') && !S.expSess.has('!' + sid));
    const head = g.s ? jrow(g.s) : `<div class="jrow wait" style="--h:${jcol(g.a[0])}"><span class="jd">${markTag(g.a[0])}</span><div class="jn">${esc(g.a[0].session_title || 'Sitzung ' + g.sid.slice(0, 4))}</div></div>`;
    h += `<div class="sess ${g.s && g.s.state === 'run' ? 'run' : ''}" style="--h:${jcol(g.s || g.a[0])}">${head}${g.a.length ? `<div style="padding:0 12px 4px"><button class="tog" data-sid="${esc(sid)}">${open ? '▾' : '▸'} ${g.a.length} ${S.simple ? (g.a.length > 1 ? 'Helfer' : 'Helfer') : 'Agent' + (g.a.length > 1 ? 'en' : '')} · ${g.a.filter(a => a.state === 'run').length} arbeiten</button></div>` : ''}${open && g.a.length ? `<div class="agents">${asTree(g.a).map(a => jrow(a)).join('')}</div>` : ''}</div>`;
  });
  if (!groups.length) h = (S.simple ? '<div class="empty">Gerade arbeitet niemand. Claude wartet auf den nächsten Auftrag.</div>' : '<div class="empty">Keine aktive Claude-Sitzung in den letzten 30 Minuten.</div>');
  const box = $('#jobs'), sig = h;
  if (S.lastSig !== sig) { const sc = box.scrollTop; box.innerHTML = h; box.scrollTop = sc; S.lastSig = sig; }
  requestAnimationFrame(drawAssign);
}
function tickAges() { document.querySelectorAll('[data-age]').forEach(e => { const j = S.jobs[e.dataset.age]; if (j) e.textContent = fmtAge(jobAge(j)); }); }

/* ------------------------------------------------------------------ Auftragsfluss (angedocktes Aufgabenfeld) */
S.evIdx = {}; S.tkFilter = 'all';
const NODE_ST = { on: 'ok', warn: 'warn', off: 'warn', down: 'err', unknown: 'info' };
function addTicker(e) {
  if (e.type === 'result') { const x = S.evIdx[e.id]; if (x) { x.st = e.err ? 'err' : 'ok'; x.dur = e.dur; x.res = e.err ? (e.result || '') : ''; renderTicker(); } return; }
  const j = S.jobs[e.job]; let who = e.job ? (j ? j.name : (e.name || (e.job.startsWith('s:') ? 'Claude' : 'Agent'))) : 'System', st = 'info', tx = '', targets = e.targets || [];
  const hue = j ? jcol(j) : e.job ? '#c4b5fd' : '#fbbf24';
  if (e.type === 'node' && !S.N[e.node]) return;
  if (e.type === 'node') { who = nlabel(e.node); st = NODE_ST[e.to] || 'info'; tx = `${STATE_TXT[e.from] || e.from} → <b>${STATE_TXT[e.to] || e.to}</b>${e.msg ? ' · ' + esc(e.msg) : ''}`; targets = []; }
  else if (e.type === 'xfer') { who = nlabel(e.node); st = 'run'; tx = esc(e.label); targets = []; }
  else if (e.kind === 'tool') { st = 'run'; tx = esc(e.text); }
  else if (e.kind === 'spawn') { tx = `startet Agent <b>${esc(e.to)}</b>: ${esc(e.text)}`; targets = []; }
  else if (e.kind === 'msg') { tx = `<span class="arr">✉ ${esc(e.to)}</span> ${esc(e.text.replace(/^an [^:]*:\s*/, ''))}`; targets = []; }
  else if (e.kind === 'done') { st = 'ok'; tx = 'ist fertig'; }
  else if (e.kind === 'prompt') { tx = `neuer Auftrag: ${esc(e.text.slice(0, 120))}`; }
  else if (e.kind === 'notify') { st = 'warn'; tx = esc(e.text); }
  else return;
  let px = '';
  const tg2 = targets.filter(t => t !== 'anthropic' && S.N[t]).map(t => esc(nlabel(t))).join(' → ');
  if (e.type === 'node') { who = nlabel(e.node); px = { on: 'ist jetzt bereit', warn: 'braucht Aufmerksamkeit', down: 'ist gestört', off: 'schläft jetzt', unknown: 'wird geprüft' }[e.to] || 'hat den Zustand gewechselt'; if (e.node && S.N[e.node] && ['cloud', 'network'].includes(S.N[e.node].kind) && e.to === 'on') px = 'ist wieder erreichbar'; }
  else if (e.type === 'xfer') px = esc(e.label);
  else if (e.kind === 'tool') px = esc(e.plain || 'arbeitet') + (tg2 ? ` <span class="arr">auf</span> <b>${tg2}</b>` : '');
  else if (e.kind === 'spawn') px = `beauftragt einen Helfer: <b>${esc(e.to)}</b>`;
  else if (e.kind === 'msg') px = `spricht sich mit <b>${esc(e.to)}</b> ab`;
  else px = esc(e.plain || '') || tx;
  const ent = { id: e.id || ('n' + Math.random()), t: e.t, who, hue, tx, px, st, job: e.job, targets, dur: null, res: '', kind: e.kind || e.type };
  S.evIdx[ent.id] = ent; S.events.push(ent);
  if (S.events.length > 400) { const o = S.events.shift(); delete S.evIdx[o.id]; }
  renderTicker();
}
const TK_ICON = { ok: '✓', run: '◔', warn: '!', err: '✕', info: '•' };
function renderTicker() {
  const L = $('#tkList'); if (!L) return; const now = Date.now() / 1000;
  S.events.forEach(e => { if (e.st === 'run' && now - e.t > 900) e.st = 'warn'; });
  const cnt = { ok: 0, run: 0, warn: 0, err: 0 }; S.events.forEach(e => { if (cnt[e.st] != null) cnt[e.st]++; });
  $('#tkN').innerHTML = S.simple ? `<span class="o">✓ ${cnt.ok} erledigt</span><span class="r">◔ ${cnt.run + cnt.warn} läuft</span><span class="e">✕ ${cnt.err} Problem${cnt.err === 1 ? '' : 'e'}</span>` : `<span class="o">✓ ${cnt.ok}</span><span class="r">◔ ${cnt.run + cnt.warn}</span><span class="e">✕ ${cnt.err}</span>`;
  document.querySelectorAll('.tk-f button').forEach(b => b.classList.toggle('on', b.dataset.f === S.tkFilter));
  const f = S.tkFilter, list = S.events.filter(e => f === 'all' || (f === 'run' && (e.st === 'run' || e.st === 'warn')) || (f === 'err' && (e.st === 'err' || e.st === 'warn'))).slice(-150).reverse();
  if (S.simple) L.innerHTML = list.length ? list.map(e => `<div class="tk ${e.st}" data-jid="${esc(e.job || '')}" style="--h:${e.hue}"><span class="ic">${TK_ICON[e.st]}</span><div class="bd"><span class="who2">${esc(e.who)}</span> <span class="tx">${e.px}${e.st === 'err' ? ' – <b>hat nicht geklappt</b>' : ''}</span></div><div class="meta"><span>${hms(e.t).slice(0, 5)}</span></div></div>`).join('') : '<div class="tkempty">Hier erscheint, was gerade passiert.</div>';
  else L.innerHTML = list.length ? list.map(e => `<div class="tk ${e.st}" data-jid="${esc(e.job || '')}" style="--h:${e.hue}"><span class="ic">${TK_ICON[e.st]}</span><div class="bd"><span class="who2">${esc(e.who)}</span> ${e.targets && e.targets.length ? `<span class="arr">→ ${e.targets.filter(t => t !== 'anthropic').map(t => esc(nlabel(t))).join(' ⇒ ')}</span> ` : ''}<span class="tx">${e.tx}</span>${e.res ? `<div class="tx" style="font:13px var(--mono);margin-top:3px">${esc(e.res.slice(0, 140))}</div>` : ''}</div><div class="meta"><span>${hms(e.t)}</span>${e.dur != null ? `<b>${fmtDur(e.dur)}</b>` : ''}</div></div>`).join('') : '<div class="tkempty">Noch keine Ereignisse in dieser Ansicht.</div>';
}

/* ------------------------------------------------------------------ Seitenpanel */
function select(sel) {
  S.sel = sel; S.jobDetail = null;
  document.querySelectorAll('.node.sel').forEach(e => e.classList.remove('sel'));
  if (sel && sel.type === 'node') $('#n-' + sel.id).classList.add('sel');
  $('#panel').classList.toggle('closed', !sel); document.body.classList.toggle('panel-open', !!sel && !S.kiosk);
  if (sel) refreshPanel(true);
  S.lastSig = ''; renderClaude();
}
async function refreshPanel(force) {
  const sel = S.sel; if (!sel) return;
  try {
    if (sel.type === 'job') { const r = await fetch('/api/job/' + encodeURIComponent(sel.id)); S.jobDetail = r.ok ? await r.json() : null; }
    else { const r = await fetch('/api/node/' + sel.id); const d = r.ok ? await r.json() : null; if (d) S.hist[sel.id] = d.history; }
  } catch (e) { return; }
  renderPanel();
}
// Solange eine Taste gedrueckt ist, baut sich die Inhaltsseite nicht neu auf: sonst verschwindet der Knopf unter dem Zeiger und der Klick geht verloren.
// (Am Fenster und in der Fangphase: die 3D-Ansicht haelt das Ereignis danach an. Dieses Skript laeuft vor ihr.)
let held = 0, owed = false;
function release() { setTimeout(() => { held = 0; if (owed) { owed = false; renderPanel(); } }, 0); }     // erst nach dem Klick
window.addEventListener('pointerdown', () => { held = Date.now(); }, true);
window.addEventListener('pointerup', release, true);
window.addEventListener('pointercancel', release, true);
window.addEventListener('blur', release);
function renderPanel() {
  const sel = S.sel; if (!sel) return;
  if (held && Date.now() - held < 5000 && $('#pBody').childElementCount && $('#pBody')._sel === sel.id) { owed = true; return; }
  $('#pBody')._sel = sel.id; const body = $('#pBody'), sc = $('#panel').scrollTop;
  body.innerHTML = sel.type === 'job' ? jobPanel() : nodePanel(sel.id); $('#panel').scrollTop = sc;
}
function nodePanel(id) {
  const n = S.N[id], s = S.nodes[id] || { state: 'unknown', metrics: {}, detail: {}, comp: {} }, m = s.metrics || {}, d = s.detail || {}, H = S.hist[id] || [];
  let h = `<h2><span class="n-ico" style="--c:${n.color};display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:color-mix(in srgb,${n.color} 16%,#0b1220);color:${n.color}">${icon(n.icon, 20)}</span>${esc(n.label)} <span class="st-${s.state}"><span class="dot" style="display:inline-block"></span></span></h2><div class="sub">${esc(n.sub || '')} · <b>${STATE_TXT[s.state]}</b>${s.msg ? ' · ' + esc(s.msg) : ''}</div>${n.role ? `<div class="sub">${esc(n.role)}</div>` : ''}`;
  if (n.links && n.links.length) h += `<div class="lnks">${links(n)}</div>`;
  const tiles = [];
  if (m.cpu != null) tiles.push(['CPU', pct(m.cpu), m.load ? `Last ${m.load[0]}` : '']);
  if (m.ram_total) tiles.push(['RAM', pct(100 * m.ram_used / m.ram_total), `${fmtMB(m.ram_used)} von ${fmtMB(m.ram_total)}`]);
  if (m.gpu != null) tiles.push(['GPU', pct(m.gpu), m.vram_total ? `VRAM ${fmtMB(m.vram_used)}` : '']);
  if (m.temp != null) tiles.push(['Temperatur', `${m.temp.toFixed(0)} °C`, m.gpu_temp != null ? `GPU ${m.gpu_temp.toFixed(0)} °C` : '']);
  if (m.rx != null) tiles.push(['Netz ↓', fmtRate(m.rx), `↑ ${fmtRate(m.tx)}`]);
  if (m.uptime != null) tiles.push(['Laufzeit', fmtUp(m.uptime), m.users != null ? `${m.users} Anmeldung(en)` : '']);
  if (m.disk_total) tiles.push(['Platte', pct(100 * m.disk_used / m.disk_total), `${fmtMB(m.disk_used)} von ${fmtMB(m.disk_total)}`]);
  if (m.ms != null) tiles.push(['Antwortzeit', `${Math.round(m.ms)} ms`, d.probe && d.probe.status ? `HTTP ${d.probe.status}` : '']);
  if (d.probe && d.probe.cert_days != null) tiles.push(['Zertifikat', `${d.probe.cert_days} Tage`, 'bis Ablauf']);
  if (d.printer) { const p = d.printer; tiles.push(['Druck', `${p.percent} %`, p.gcode_state], ['Düse / Bett', `${p.nozzle}° / ${p.bed}°`, `Ziel ${p.nozzle_target}° / ${p.bed_target}°`]); }
  if (tiles.length) h += `<h3>Messwerte</h3><div class="grid2">${tiles.map(t => `<div class="tile"><small>${t[0]}</small><b>${esc(t[1])}</b> <em>${esc(t[2])}</em></div>`).join('')}</div>`;
  if (H.length > 3) {
    if (H.some(r => r[1] != null)) h += `<h3>CPU-Verlauf</h3><div class="big">${spark(H.map(r => r[1]), n.color, 100, 92)}</div>`;
    if (H.some(r => r[2] != null)) h += `<h3>RAM-Verlauf</h3><div class="big">${spark(H.map(r => r[2]), '#94a3b8', 100, 92)}</div>`;
    if (H.some(r => r[3] != null && r[3] > 0)) h += `<h3>GPU-Verlauf</h3><div class="big">${spark(H.map(r => r[3]), '#e879f9', 100, 92)}</div>`;
    if (H.some(r => r[6] != null)) h += `<h3>Antwortzeit (ms)</h3><div class="big">${spark(H.map(r => r[6]), n.color, 0, 92)}</div>`;
  }
  if ((n.components || []).length) h += `<h3>Komponenten</h3><div class="comps">${compRows(n, s)}</div>`;
  const here = jobsAt(id);
  if (here.length) h += `<h3>Aufträge auf diesem Rechner</h3>${here.map(j => `<div class="jrow ${j.state}" data-jid="${esc(j.id)}" style="--h:${jcol(j)};margin-bottom:4px;background:#0b1322"><span class="jd">${markTag(j)}</span><div class="jn">${esc(j.kind === 'session' ? j.label : j.name)}<small>${esc(j.task)}</small></div><div class="jt">${fmtAge(jobAge(j))}</div><div class="ja"><b>${esc(senderText(j))}</b> · ${esc(j.current)}</div></div>`).join('')}`;
  if (d.procs && d.procs.length) h += `<h3>Aktivste Prozesse</h3><div class="procs">${d.procs.map(p => `<div><b>${p.cpu.toFixed(0)} %</b><span>${esc(p.name)}</span></div>`).join('')}</div>`;
  if (d.docker && d.docker.length) h += `<h3>Container</h3><div class="procs">${d.docker.map(p => `<div><b>▲</b><span>${esc(p.name)} · ${esc(p.status)}</span></div>`).join('')}</div>`;
  const evs = S.events.filter(e => (e.job && S.jobs[e.job] && (S.jobs[e.job].targets || []).includes(id))).slice(-12).reverse();
  if (evs.length) h += `<h3>Zuletzt hier</h3><div class="tl">${evs.map(e => `<div class="ev" data-jid="${esc(e.job)}" style="--h:${e.hue}"><time>${hms(e.t)}</time><span class="ei">●</span><div class="et"><b>${esc(e.who)}</b> ${e.tx}</div></div>`).join('')}</div>`;
  return h;
}
const EV_ICON = { tool: '▸', spawn: '✦', msg: '✉', api: '◌', say: '❝', prompt: '➤', done: '✓', notify: '🔔' };
function jobPanel() {
  const d = S.jobDetail, j = d || S.jobs[S.sel.id]; if (!j) return '<div class="sub">Dieser Auftrag ist nicht mehr sichtbar.</div>';
  const h0 = jcol(j), age = jobAge(S.jobs[j.id] || j);
  let h = `<h2 style="color:color-mix(in srgb,${h0} 80%,#fff)">${markTag(j)}${esc(j.kind === 'session' ? j.label : j.name)}</h2><div class="sub">${j.kind === 'session' ? `Claude-Sitzung ${esc(j.sid.slice(0, 8))}` : `Agent · ${esc(j.task)}`} · <b>${JSTATE_TXT[j.state]}</b> · zuletzt ${fmtAge(age)}</div>`;
  h += `<div class="grid2"><div class="tile"><small>Werkzeugaufrufe</small><b>${j.tools}</b> <em>${j.rate}/min</em></div><div class="tile"><small>Tokens</small><b>${fmtTok(j.tok_out)}</b> <em>aus · ${fmtTok(j.tok_in)} ein</em></div><div class="tile"><small>Modell</small><b style="font-size:13px">${esc(shortModel(j.model) || '–')}</b></div><div class="tile"><small>Dauer</small><b>${j.started ? fmtAge(Date.now() / 1000 - j.started) : '–'}</b></div></div>`;
  if (j.kind === 'agent') h += `<h3>Wer hat ihn losgeschickt?</h3>${chainHtml(S.jobs[j.id] || j)}`;
  h += `<h3>Läuft auf</h3><div class="route"><span class="rtag" data-nid="${esc(S.home)}" style="--tc:${ncolor(S.home)}">${esc(nlabel(S.home))}</span>${(j.targets || []).filter(t => t !== S.home).map(t => `<span class="arr">⇒</span><span class="rtag" data-nid="${esc(t)}" style="--tc:${ncolor(t)}">${esc(nlabel(t))}</span>`).join('')}</div>`;
  if ((j.comps || []).length) h += `<h3>Komponenten</h3><div class="route">${j.comps.filter(c => S.comp[c]).map(c => `<span class="rtag" data-nid="${esc(S.comp[c].node)}" style="--tc:${ncolor(S.comp[c].node)}">${esc(S.comp[c].label)}</span>`).join('')}</div>`;
  if (d && d.brief) h += `<h3>Auftrag</h3><div class="brief">${esc(d.brief)}</div>`; else if (j.task) h += `<h3>Auftrag</h3><div class="brief">${esc(j.task)}</div>`;
  if (d && d.pending_list && d.pending_list.length) h += `<h3>Läuft gerade</h3>${d.pending_list.map(p => `<div class="ev" style="--h:${h0}"><time>${p.since} s</time><span class="ei">⏳</span><div class="et">${esc(p.tool)}: ${esc(p.text)}</div></div>`).join('')}`;
  if (d && d.events) {
    const ev = d.events.filter(e => e.kind !== 'api'), now = Date.now() / 1000, bins = Array(30).fill(0);
    d.events.forEach(e => { const b = Math.floor((now - e.t) / 60); if (b >= 0 && b < 30) bins[29 - b]++; });
    h += `<h3>Aktivität (30 min, Ereignisse je Minute)</h3><div class="big">${spark(bins, h0, 0, 92)}</div>`;
    h += `<h3>Verlauf (${ev.length})</h3><div class="tl">${ev.slice(-120).reverse().map(e => {
      const open = S.evOpen.has(e.id), tg = (e.targets || []).filter(t => t !== 'anthropic').map(t => `<span class="tg">${esc(nlabel(t))}</span>`).join('');
      const txt = e.kind === 'prompt' || e.kind === 'say' ? esc(e.text) : esc(e.text);
      return `<div class="ev ${e.kind} ${e.err ? 'err' : ''}" data-ev="${esc(e.id)}" style="--h:${h0}"><time>${hms(e.t)}</time><span class="ei">${EV_ICON[e.kind] || '•'}</span><div class="et">${txt}${tg}${e.dur != null ? ` <span class="dur">${fmtDur(e.dur)}</span>` : ''}${open && (e.detail || e.result) ? `<small>${esc(e.detail || '')}${e.result ? '\n→ ' + esc(e.result) : ''}</small>` : ''}</div></div>`;
    }).join('')}</div>`;
  }
  return h;
}

/* ------------------------------------------------------------------ Kopfleiste, Alarme */
function renderBar() {
  const hosts = S.topo.nodes.filter(n => ['host', 'device'].includes(n.kind)), on = hosts.filter(n => ['on', 'warn'].includes((S.nodes[n.id] || {}).state)).length;
  const jobs = Object.values(S.jobs), run = jobs.filter(j => j.state === 'run').length, ag = jobs.filter(j => j.kind === 'agent' && j.state !== 'done').length;
  const cloud = S.topo.nodes.filter(n => n.kind === 'cloud'), cup = cloud.filter(n => (S.nodes[n.id] || {}).state === 'on').length;
  $('#chips').innerHTML = `<div class="chip"><b>${on}/${hosts.length}</b><span>Rechner &amp; Geräte</span></div><div class="chip"><b>${cup}/${cloud.length}</b><span>Dienste</span></div><div class="chip ${run ? 'run' : ''}"><b>${run}</b><span>arbeiten</span></div><div class="chip"><b>${ag}</b><span>Agenten</span></div>`;
  const al = S.alerts; $('#alertN').textContent = al.length || ''; $('#bAlerts').classList.toggle('on', !$('#alerts').classList.contains('closed'));
  $('#alerts').innerHTML = al.length ? al.map(a => `<div class="al ${a.severity}"><i></i><div><b>${esc(a.title)}</b><small>${esc(a.text)} · seit ${fmtAge(Date.now() / 1000 - a.since)}</small></div></div>`).join('') : '<div class="al none">Keine Alarme. Alles im grünen Bereich.</div>';
}
setInterval(() => { const d = new Date(); $('#clock').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; tickAges(); }, 1000);

/* ------------------------------------------------------------------ Zwei Ansichten zugleich (Meerkat-Reiter und Browser)
   Meerkat startet fuer seinen Reiter einen eigenen Browser mit derselben Seite. Solange die dort zu sehen ist, ruht eine andere Seite ohne Fokus:
   sie laege sonst unbemerkt dahinter und zeichnete weiter. Ihre Daten behaelt sie, mit dem Fokus laeuft sie sofort weiter. */
const inMeerkat = location.hash === '#meerkat' || sessionStorage.getItem('lk.host') === 'meerkat';
if (inMeerkat) {
  const say = () => fetch('/api/viewer', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1' }, body: JSON.stringify({ visible: !document.hidden }) }).catch(() => { });
  say(); setInterval(() => { if (!document.hidden) say(); }, 3000); document.addEventListener('visibilitychange', say);
}
window.lkResting = () => !!S.meerkat && !inMeerkat && !document.hasFocus() && !S.kiosk && !document.body.classList.contains('lk-rundflug');

/* ------------------------------------------------------------------ Datenstrom */
let es, lastMsg = 0;
/* laufende Uebertragungen (Sicherungen): aus der Topologie, was der Dienst gerade am Prozess sieht */
function uebertragungen(nodes) { return ((S.topo || {}).transfers || []).filter(x => (((nodes || S.nodes)[x.on] || {}).xfer || []).includes(x.id)); }
function onTick(t) {
  const liefen = uebertragungen().map(x => x.id), jetzt = uebertragungen(t.nodes);
  jetzt.filter(x => !liefen.includes(x.id)).forEach(x => addTicker({ type: 'xfer', t: Date.now() / 1000, node: x.on, label: x.label || x.id }));
  S.meerkat = !!t.meerkat; S.tickAt = Date.now(); S.nodes = t.nodes; S.alerts = t.alerts; S.jobs = {}; t.jobs.forEach(j => S.jobs[j.id] = j);
  Object.keys(S.N).forEach(updNode); renderClaude(); layout(); renderBar();
  Object.keys(S.nodes).forEach(id => { if (S.open.has(id) && !S.hist[id + '_t'] || (Date.now() - (S.hist[id + '_t'] || 0) > 6000 && S.open.has(id))) loadHist(id); });
  if (S.sel) { if (S.sel.type === 'job') refreshPanel(); else { if (Date.now() - (S.hist[S.sel.id + '_t'] || 0) > 5000) loadHist(S.sel.id).then(renderPanel); else renderPanel(); } }
}
async function loadHist(id) { S.hist[id + '_t'] = Date.now(); try { const r = await fetch('/api/node/' + id); if (r.ok) { S.hist[id] = (await r.json()).history; if (S.open.has(id)) renderMore(id); } } catch (e) { } }
function onEvent(e) {
  addTicker(e);
  if (e.type !== 'evt') return;
  const j = S.jobs[e.job], h = j ? jcol(j) : '#8ab4ff';
  if (e.kind === 'tool' || e.kind === 'spawn' || e.kind === 'msg') {
    const tg = (e.targets || []).filter(t => S.N[t]);
    if (tg.length) emit(pathFor(tg), h, { r: 7.5 });
  } else if (e.kind === 'api') {
    const now = performance.now(); S.apiAt = S.apiAt || {}; if (now - (S.apiAt[e.job] || 0) > 1400) { S.apiAt[e.job] = now; if (S.N.claude && S.N.anthropic) { emit(['claude', 'anthropic'], h, { r: 6, speed: 260 }); setTimeout(() => emit(['anthropic', 'claude'], '#d97757', { r: 6, speed: 260 }), 600); } }
  }
  if (e.job) { const row = document.querySelector(`#jobs [data-jid="${CSS.escape(e.job)}"]`); if (row) { row.animate([{ background: h + '59' }, { background: 'transparent' }], { duration: 900 }); } }
}
/* Vollbild ueber ein Neuladen retten (neuer Stand, F5): gemerkt wird es in diesem Reiter. Von selbst darf eine Seite nicht wieder ins
   Vollbild – das verlangt der Browser –, also beim ersten Klick oder Tastendruck; ein Hinweis sagt das. (F11 bleibt ohnehin erhalten.) */
const VB = 'lk.vollbild';
function vollbildMerken() { try { if (document.fullscreenElement === document.documentElement) sessionStorage.setItem(VB, '1'); } catch (e) { } }
window.addEventListener('pagehide', vollbildMerken);
function vollbildZurueck() {
  try { if (!sessionStorage.getItem(VB)) return; sessionStorage.removeItem(VB); } catch (e) { return; }
  const h = document.createElement('button'); h.type = 'button'; h.id = 'vbhint'; h.textContent = '⛶ Klick oder Taste: zurück ins Vollbild';
  h.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:99999;padding:10px 18px;border-radius:999px;border:1px solid #8ab4ff;background:#0b1424f2;color:#e8f0ff;font:600 16px system-ui,sans-serif;cursor:pointer';
  const weg = () => { clearTimeout(t); h.remove(); window.removeEventListener('pointerdown', go, true); window.removeEventListener('keydown', go, true); };
  const go = e => {
    if (e.key === 'Escape') return weg();
    if (['F5', 'F11', 'F12', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || document.fullscreenElement) return;
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(weg, () => { });
  };
  const t = setTimeout(weg, 60000);
  window.addEventListener('pointerdown', go, true); window.addEventListener('keydown', go, true);
  document.body.appendChild(h);
}
vollbildZurueck();

let neuVerbinden = null, verbindPause = 3000;
function connect() {
  clearTimeout(neuVerbinden); neuVerbinden = null;
  if ($('#konf-ende')) return;                              // Gast: die Sitzung ist vorbei
  if (typeof es !== 'undefined' && es) es.close();
  es = new EventSource('/api/stream');
  es.onmessage = m => {
    lastMsg = Date.now(); verbindPause = 3000; const d = JSON.parse(m.data);
    if (d.type === 'hello') {
      if (S.version && S.version !== d.version) { vollbildMerken(); return location.reload(); }
      S.version = d.version; if (!S.topo) { S.home = d.topology.home || 'nb'; S.topo = claudeColumn(d.topology); world.appendChild($('#ticker')); build(); applyKiosk(); }
      onTick(d.state); S.events = []; S.evIdx = {}; d.recent.forEach(e => { if (e.type === 'evt' || e.type === 'node' || e.type === 'result') addTicker(e); }); renderTicker();
    } else if (d.type === 'tick') onTick(d); else if (d.type === 'viewer') S.meerkat = d.meerkat; else onEvent(d);
    $('#conn').className = 'conn ok'; $('#conn span').textContent = 'live'; $('#banner').hidden = true;
  };
  es.onerror = () => {
    $('#conn').className = 'conn bad'; $('#conn span').textContent = 'getrennt';
    // Nach einer Fehlerantwort (z. B. 502 der Weiterleitung) gibt der Browser auf: dann selbst neu verbinden, mit wachsender Pause
    if (es.readyState === 2 && !neuVerbinden) { neuVerbinden = setTimeout(connect, verbindPause); verbindPause = Math.min(30000, verbindPause * 2); }
  };
}
setInterval(() => { if (lastMsg && Date.now() - lastMsg > 9000) { $('#banner').hidden = false; $('#conn').className = 'conn bad'; $('#conn span').textContent = 'keine Daten'; } }, 2000);

/* ------------------------------------------------------------------ Ansicht (Zoomen, Ziehen, Bildschirmmodus) */
function applyView() { world.style.transform = `translate(${S.v.x}px,${S.v.y}px) scale(${S.v.k})`; }
function fit() {
  if (!S.topo || !S.size) return; const W = S.size, vw = view.clientWidth, vh = view.clientHeight; S.userView = false;
  if (isNarrow()) { const k = Math.min(1.1, (vw - 12) / W[0]); S.v = { x: (vw - W[0] * k) / 2, y: 6, k }; }
  else { const k = Math.min((vw - EDGE * 2) / W[0], (vh - EDGE * 2) / W[1]); S.v = { x: (vw - W[0] * k) / 2, y: (vh - W[1] * k) / 2, k }; }
  applyView(); drawAssign();
}
view.addEventListener('wheel', e => {
  const sc = e.target.closest('#tkList,.jobs,.n-more');        // eine Liste mit mehr Inhalt, als sie zeigt, rollt selbst
  if (sc && !e.ctrlKey && sc.scrollHeight > sc.clientHeight + 2) return;
  if (!S.size) return; e.preventDefault(); S.userView = true;
  const dy = e.deltaY * (e.deltaMode === 1 ? 40 : 1);
  const r = view.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, k0 = S.v.k, k1 = Math.max(.15, Math.min(2.5, k0 * Math.exp(-dy * .0013)));
  S.v.x = mx - (mx - S.v.x) * k1 / k0; S.v.y = my - (my - S.v.y) * k1 / k0; S.v.k = k1; applyView();
}, { passive: false });
let drag = null;
view.addEventListener('contextmenu', e => e.preventDefault());       // die rechte Taste gehoert dem Verschieben
view.addEventListener('pointercancel', () => { drag = null; view.classList.remove('drag'); });
view.addEventListener('pointerdown', e => {
  if (e.button === 2) { e.preventDefault(); drag = { pan: true, right: true, sx: e.clientX, sy: e.clientY, x0: S.v.x, y0: S.v.y, moved: false }; return; }
  if (e.button !== 0 || e.target.closest('a,button,.jobs,.fig,.jrow,.tog,#ticker,.n-more')) return;
  const head = e.target.closest('.node .n-head');
  drag = head ? { node: head.closest('.node').dataset.id, sx: e.clientX, sy: e.clientY, p0: anchor(head.closest('.node').dataset.id).slice(), moved: false } : { pan: true, sx: e.clientX, sy: e.clientY, x0: S.v.x, y0: S.v.y, moved: false };
});
view.addEventListener('pointermove', e => {
  if (drag && !(e.buttons & (drag.right ? 2 : 1))) { drag = null; view.classList.remove('drag'); }      // Loslassen verpasst
  if (!drag) return; const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true; if (!drag.moved) return;
  if (!view.hasPointerCapture(e.pointerId)) view.setPointerCapture(e.pointerId);     // erst beim Ziehen: sonst landet der Klick auf der Flaeche statt auf der Karte
  if (drag.node && isNarrow()) return;
  if (drag.pan) { S.userView = true; S.v.x = drag.x0 + dx; S.v.y = drag.y0 + dy; applyView(); view.classList.add('drag'); }
  else { S.pos[posKey(drag.node)] = { fx: (drag.p0[0] + dx / S.v.k) / S.size[0], fy: (drag.p0[1] + dy / S.v.k) / S.size[1] }; layout(); }   // anteilig, passt zu jeder Fenstergroesse
});
view.addEventListener('pointerup', e => {
  if (!drag) return; const d = drag; drag = null; view.classList.remove('drag');
  if (d.moved) { if (d.node) localStorage.setItem('lk.pos', JSON.stringify(S.pos)); return; }
  if (d.pan && !d.right) select(null);
});
view.addEventListener('dblclick', e => { if (!e.target.closest('.node')) fit(); });
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('a.lnk[href]')) return;
  const det = t.closest('[data-detail]'); if (det) return select({ type: 'node', id: det.dataset.detail });
  const chev = t.closest('.chev'); if (chev) { const el = chev.closest('.node'), id = el.dataset.id; el.classList.toggle('open'); el.classList.contains('open') ? S.open.add(id) : S.open.delete(id); localStorage.setItem('lk.open', JSON.stringify([...S.open])); if (el.classList.contains('open')) { loadHist(id); updNode(id); } layout(); requestAnimationFrame(drawAssign); return; }
  const tog = t.closest('.tog'); if (tog) { const id = tog.dataset.sid, isOpen = tog.textContent.trim().startsWith('▾'); S.expSess.delete(id); S.expSess.delete('!' + id); isOpen ? S.expSess.add('!' + id) : S.expSess.add(id); S.lastSig = ''; renderClaude(); layout(); return; }
  const cp = !t.closest('[data-jid]') && t.closest('[data-comp]'), comp = cp && S.comp[cp.dataset.comp];
  if (comp) { select({ type: 'node', id: comp.node, comp: cp.dataset.comp }); $('#panel').scrollTop = 0; return; }
  const nid = t.closest('[data-nid]'); if (nid) return select({ type: 'node', id: nid.dataset.nid });
  const ev = t.closest('[data-ev]'); if (ev) { const id = ev.dataset.ev; S.evOpen.has(id) ? S.evOpen.delete(id) : S.evOpen.add(id); return renderPanel(); }
  const jid = t.closest('[data-jid]'); if (jid && jid.dataset.jid) return select({ type: 'job', id: jid.dataset.jid });
  const node = t.closest('.node'); if (node && !drag && node.dataset.id !== 'claude') return select({ type: 'node', id: node.dataset.id });
  if (t.closest('#pClose')) return select(null);
  if (t.closest('#bAlerts')) { $('#alerts').classList.toggle('closed'); renderBar(); return; }
  if (!t.closest('#alerts')) $('#alerts').classList.add('closed');
});
$('#bFit').onclick = fit; $('#bTicker').onclick = () => { $('#ticker').classList.toggle('hidden'); $('#bTicker').classList.toggle('on'); layout(); };
$('#bKiosk').onclick = () => toggleKiosk();
function applyKiosk() { document.body.classList.toggle('kiosk', S.kiosk); if (!S.kiosk) document.body.classList.remove('maus'); if (S.kiosk) { select(null); document.body.classList.remove('panel-open'); } setTimeout(() => { layout(); fit(); }, 50); }
function toggleKiosk() { S.kiosk = !S.kiosk; applyKiosk(); }
{ /* im Bildschirmmodus zeigt sich beim Bewegen der Maus der Weg zurueck */
  const aus = document.createElement('button'); aus.id = 'kioskAus'; aus.type = 'button'; aus.textContent = 'Bildschirmmodus beenden (G oder Esc)';
  aus.onclick = () => { aus.blur(); toggleKiosk(); }; document.body.appendChild(aus);
  let ruhe = 0;
  addEventListener('pointermove', () => { if (!S.kiosk) return; document.body.classList.add('maus'); clearTimeout(ruhe); ruhe = setTimeout(() => document.body.classList.remove('maus'), 3000); }, { passive: true });
}
document.addEventListener('keydown', e => {
  if (e.target.matches('input,textarea')) return;
  if (e.key === 'ü' || e.key === 'Ü') fit(); else if (e.key === 'g' || e.key === 'G') toggleKiosk(); else if (e.key === 't' || e.key === 'T') $('#bTicker').click(); else if (e.key === 'Escape') { if (S.kiosk) toggleKiosk(); else select(null); }
});
window.addEventListener('resize', () => { layout(); if (S.kiosk || !S.userView) fit(); });
new ResizeObserver(() => requestAnimationFrame(drawAssign)).observe($('#view'));

/* ------------------------------------------------------------------ Start */
document.addEventListener('click', e => { const b = e.target.closest('.tk-f button'); if (b) { S.tkFilter = b.dataset.f; renderTicker(); } }, true);
setInterval(renderTicker, 15000);
S.kiosk = /[?&]kiosk=1/.test(location.search);
requestAnimationFrame(frame);
/* Den Datenstrom erst starten, wenn alle Skripte (agents.js, simple.js ...) geladen sind; sonst kann die erste Nachricht vor ihnen eintreffen und den Aufbau abbrechen. */
if (document.readyState === 'complete') connect(); else addEventListener('load', connect);
