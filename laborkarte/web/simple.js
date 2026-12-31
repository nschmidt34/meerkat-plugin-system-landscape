'use strict';
/* Einfache Ansicht: Alltagssprache, Symbole statt Zahlen. Die technische Ansicht bleibt per Umschalter erhalten. */
S.simple = (() => { const q = new URLSearchParams(location.search).get('mode'); if (q) return q !== 'tech'; return localStorage.getItem('lk.mode') !== 'tech'; })();

const FNAME = id => (S.N[id] && S.N[id].friendly) || { name: nlabel(id), what: '' };
const ago = sec => sec < 3600 ? `vor ${Math.max(1, Math.round(sec / 60))} Min.` : sec < 86400 ? `vor ${Math.round(sec / 3600)} Std.` : `vor ${Math.round(sec / 86400)} Tg.`;
const SYM = { on: '✓', warn: '!', down: '✕', off: '☾', unknown: '…' };
const isCloud = n => n.kind === 'cloud' || n.kind === 'network';

const workHere = id => figuresAt(id).all.map(e => e.j);                    // alle, die gerade auf diesem Knoten arbeiten
function statusWord(n, s, busy) {
  if (s.state === 'down') return isCloud(n) ? 'Nicht erreichbar' : 'Gestört';
  if (s.state === 'warn') return 'Achtung';
  if (s.state === 'off') return n.kind === 'remote' ? 'Nicht verbunden' : 'Schläft';
  if (s.state === 'unknown') return 'Wird geprüft …';
  if (busy) return 'Arbeitet gerade';
  if (n.id === 'vm') return 'Läuft rund um die Uhr';
  if (n.kind === 'remote') return 'Verbunden';
  return isCloud(n) ? 'Erreichbar' : 'Bereit';
}
function loadLevel(m) { const v = Math.max(m.cpu ?? 0, m.gpu ?? 0); return v < 15 ? [1, 'ruhig'] : v < 50 ? [2, 'aktiv'] : v < 85 ? [3, 'stark gefordert'] : [4, 'am Limit']; }
function gauge(m) {
  if (m.cpu == null && m.gpu == null) return '';
  const [lv, w] = loadLevel(m);
  return `<div class="s-gauge l${lv}"><span>Auslastung</span><i><u></u><u></u><u></u><u></u></i><b>${w}</b></div>`;
}
function groupsOf(n) {
  const out = []; (n.components || []).forEach(c => { if (!c.sg) return; let g = out.find(x => x.name === c.sg); if (!g) out.push(g = { name: c.sg, comps: [] }); g.comps.push(c); });
  return out;
}
function groupState(g, s) {
  const st = g.comps.filter(c => !c.optional).map(c => (s.comp || {})[c.id]);
  if (st.some(x => x === 'down')) return 'down';
  if (st.length && st.every(x => x === 'up')) return 'up';
  return 'unknown';
}
function groupExtra(g, s) {
  const bad = g.comps.filter(c => !c.optional && (s.comp || {})[c.id] === 'down').length;
  if (bad) return `<em class="bad">${bad} ${bad > 1 ? 'Störungen' : 'Störung'}</em>`;
  if (g.name === 'Sicherungen') { const i = (s.compinfo || {})['vm.borg']; if (i && i.last) return `<em>zuletzt ${ago(Date.now() / 1000 - i.last)}</em>`; }
  return '';
}
function whoLine(j, id) {
  const here = id ? workplaces(j).filter(w => w.node === id) : [], cs = here.flatMap(w => w.comps).map(c => compName(S.comp[c]));
  return `<div class="s-who" data-jid="${esc(j.id)}" style="--h:${jcol(j)}">${figure(j, here.length > 0 && here[0].via)}<span>${esc(j.doing || 'arbeitet')}${cs.length ? ' · ' + esc(cs.join(', ')) : ''}${here.length && here[0].via ? ' (hier nur Zwischenstation)' : ''}</span></div>`;
}

function updNodeSimple(id) {
  const n = S.N[id], s = S.nodes[id]; if (!s || n.kind === 'claude') return;
  const el = $('#n-' + id), m = s.metrics || {}, d = s.detail || {}, f = figuresAt(id), busy = f.all.some(e => !e.via && e.j.state === 'run' && (id !== S.home || e.j.kind === 'agent'));
  el.classList.remove('st-on', 'st-warn', 'st-down', 'st-off', 'st-unknown'); el.classList.add('st-' + s.state); el.classList.toggle('busy', busy);
  let b = '';
  const p = d.printer;
  if (p && p.gcode_state === 'RUNNING' && s.state !== 'off') {
    const left = p.remaining_min; b += `<div class="s-st on"><b>🖨</b>Druckt gerade</div><div class="s-prog"><i><u style="width:${p.percent}%"></u></i><b>${p.percent} %</b></div><div class="s-note">noch ${left >= 60 ? Math.floor(left / 60) + ' Std. ' : ''}${left % 60} Min.</div>`;
  } else {
    b += `<div class="s-st ${s.state}"><b>${SYM[s.state]}</b>${statusWord(n, s, busy)}</div>`;
    if (s.state === 'on' || s.state === 'warn') b += gauge(m);
    if (n.kind === 'remote' && s.state === 'off') b += `<div class="s-note">zuletzt gemeldet ${seenAgo(d.seen)}</div>`;
  }
  b += vdevHtml(id);
  const grouped = id === 'vm' || (n.components || []).some(c => c.sg && c.sg !== 'Dienste' && c.sg !== 'Bauteile');
  if (grouped) {
    const groups = groupsOf(n).filter(g => g.name !== 'Dienste' && g.name !== 'Bauteile');
    b += `<div class="s-grps">${groups.map(g => {
      const st = groupState(g, s);
      return `<div class="s-grp ${st}"><b>${st === 'up' ? '✓' : st === 'down' ? '!' : '–'}</b><span>${esc(g.name)}</span>${groupExtra(g, s)}</div>${stationsHtml(id, g.comps)}`;
    }).join('')}</div>${stationsHtml(id, (n.components || []).filter(c => !groups.some(g => g.comps.includes(c))))}`;
  } else {
    const bad = (n.components || []).filter(c => !c.optional && (s.comp || {})[c.id] === 'down');
    if (s.state === 'on' && bad.length) b += bad.slice(0, 3).map(c => `<div class="s-grp down"><b>!</b><span>${esc(c.pl || c.label)} läuft nicht</span></div>`).join('');
    b += stationsHtml(id);
  }
  b += directHtml(id);
  setHtml($('.n-body', el), b);
}
const _updNode = updNode; updNode = id => S.simple ? updNodeSimple(id) : _updNode(id);

/* ------------------------------------------------------------------ Seitenpanel */
function compPlainRows(n, s) {
  const groups = groupsOf(n); if (!groups.length) return '';
  return groups.map(g => `<h3>${esc(g.name === 'Dienste' ? 'Was hier läuft' : g.name)}</h3><div class="comps">${g.comps.map(c => {
    const st = (s.comp || {})[c.id], cls = s.state === 'off' || (c.optional && st === 'down') ? 'idle' : st || '';
    const i = (s.compinfo || {})[c.id]; let info = '';
    if (i && i.next !== undefined) info = `${i.res && i.res !== 'success' && i.res !== 'unknown' ? '<span style="color:var(--down)">letzter Lauf fehlgeschlagen</span> · ' : i.last ? `zuletzt ${ago(Date.now() / 1000 - i.last)} · ` : ''}${i.next ? 'nächster Lauf ' + fmtWhen(i.next) : ''}`;
    else if (i && i.status) info = /^Up/.test(i.status) ? 'läuft' : 'läuft nicht';
    else if (cls === 'up') info = 'läuft'; else if (cls === 'down') info = c.optional ? 'aus' : 'läuft nicht';
    return `<div class="comp ${cls}" data-comp="${esc(c.id)}"><i class="cd"></i><div class="cb"><b>${esc(c.pl || c.label)}${c.link ? ` <a class="lnk mini" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer" title="Im Browser öffnen">${icon('open', 12)}</a>` : ''}</b>${info ? `<span class="ci">${info}</span>` : ''}</div></div>`;
  }).join('')}</div>`).join('');
}
function simpleNodePanel(id, techFn) {
  const n = S.N[id], s = S.nodes[id] || { state: 'unknown', metrics: {}, detail: {}, comp: {} }, f = FNAME(id), m = s.metrics || {}, here = workHere(id), busy = here.length > 0;
  let h = `<h2><span class="n-ico" style="--c:${n.color};display:grid;place-items:center;width:44px;height:44px;border-radius:14px;background:color-mix(in srgb,${n.color} 16%,#0b1220);color:${n.color}">${icon(n.icon, 26)}</span>${esc(f.name)}</h2><div class="sub">${esc(f.what)}</div>`;
  const sent = { on: busy ? 'Hier wird gerade gearbeitet.' : isCloud(n) ? 'Der Dienst ist erreichbar und antwortet.' : 'Der Rechner ist an und bereit.', warn: 'Hier gibt es einen Hinweis. Die technischen Angaben unten zeigen, was genau.', down: isCloud(n) ? 'Der Dienst antwortet nicht.' : 'Der Rechner antwortet nicht.', off: n.kind === 'device' ? 'Das Gerät ist aus.' : 'Der Rechner schläft und wird bei Bedarf automatisch geweckt.', unknown: 'Der Zustand wird gerade geprüft.' }[s.state];
  const remote = n.kind === 'remote' && { on: 'Der Rechner am zweiten Standort meldet sich.', off: `Der Rechner am zweiten Standort ist aus oder offline. Zuletzt gemeldet ${seenAgo((s.detail || {}).seen)}.` }[s.state];
  h += `<div class="s-big ${s.state}"><b>${SYM[s.state]}</b><div><strong>${statusWord(n, s, busy)}</strong><span>${remote || sent}</span></div></div>`;
  const vd = (s.detail || {}).vdev; if (vd && vd.length) h += `<h3>Virtuelle Testgeräte</h3><div class="comps">${vd.map(x => `<div class="comp ${x.state === 'up' ? 'up' : x.state === 'silent' ? 'down' : 'idle'}"><i class="cd"></i><div class="cb"><b>${esc(x.name)}</b><span class="ci">${VD_WORD[x.state]} · zuletzt gemeldet ${seenAgo(x.seen)}</span></div></div>`).join('')}</div>`;
  if ((s.state === 'on' || s.state === 'warn') && (m.cpu != null || m.gpu != null)) h += gauge(m);
  if (m.uptime != null && s.state === 'on') h += `<div class="s-note">Läuft seit ${fmtUp(m.uptime)} ohne Neustart.</div>`;
  if (m.ms != null && isCloud(n) && s.state === 'on') h += `<div class="s-note">Antwortet ${m.ms < 300 ? 'schnell' : m.ms < 1000 ? 'normal' : 'langsam'}.</div>`;
  if (n.links && n.links.length) h += `<h3>Im Browser öffnen</h3><div class="lnks">${links(n)}</div>`;
  if (here.length) h += `<h3>Wer arbeitet hier?</h3><div class="s-list">${here.map(j => whoLine(j, id)).join('')}</div>`;
  h += compPlainRows(n, s);
  h += `<details class="tech" ${S.techOpen ? 'open' : ''}><summary>Technische Angaben</summary>${techFn(id)}</details>`;
  return h;
}
const _nodePanel = nodePanel; nodePanel = id => S.simple ? simpleNodePanel(id, _nodePanel) : _nodePanel(id);

function simpleJobPanel(techFn) {
  const d = S.jobDetail, j = d || S.jobs[S.sel.id]; if (!j) return techFn();
  const live = S.jobs[j.id] || j, h0 = jcol(j), tg = (live.targets || []).filter(t => S.N[t]);
  const st = { run: 'arbeitet gerade', wait: 'wartet', done: 'ist fertig' }[live.state];
  let h = `<h2 style="color:color-mix(in srgb,${h0} 80%,#fff)">${markTag(j)} ${esc(jname(j))}</h2><div class="sub">${j.kind === 'session' ? esc(j.label || '') : 'Helfer, losgeschickt von ' + esc(senderName(live))}</div>`;
  const now = live.current && !/^(schreibt|neuer Auftrag)$/.test(live.current) ? live.current : '';
  h += `<div class="s-big ${live.state === 'run' ? 'on' : live.state === 'wait' ? 'warn' : 'off'}"><b>${live.state === 'done' ? '✓' : live.state === 'wait' ? '…' : '◔'}</b><div><strong>${st}</strong><span>${esc(live.doing || '')}${tg.length ? ' auf ' + esc(tg.map(nlabel).join(' → ')) : ''}</span>${now ? `<span class="s-now">„${esc(now)}“</span>` : ''}</div></div>`;
  const task = (d && d.brief) || j.task; if (task) h += `<h3>${j.kind === 'session' ? 'Worum geht es?' : 'Vorhaben'}</h3><div class="brief">${esc(task)}</div>`;
  if (j.kind === 'agent') h += `<h3>Wer hat ihn losgeschickt?</h3>${chainHtml(live)}`;
  h += `<h3>Wo passiert das?</h3><div class="route"><span class="rtag" data-nid="${esc(S.home)}" style="--tc:${ncolor(S.home)}">${esc(nlabel(S.home))}</span>${tg.filter(t => t !== S.home).map(t => `<span class="arr">→</span><span class="rtag" data-nid="${esc(t)}" style="--tc:${ncolor(t)}">${esc(nlabel(t))}</span>`).join('')}</div>`;
  if ((live.comps || []).length) h += `<div class="s-note" style="margin-top:8px">Genauer: ${live.comps.filter(c => S.comp[c]).map(c => esc(S.comp[c].pl || S.comp[c].label)).join(', ')}</div>`;
  if (d && d.events) {
    const ev = d.events.filter(e => e.kind !== 'api' && e.plain).slice(-14).reverse();
    h += `<h3>Was zuletzt geschah</h3><div class="tl">${ev.map(e => { const t = (e.targets || []).filter(x => x !== 'anthropic' && S.N[x]).map(x => nlabel(x)).join(' → '); return `<div class="ev ${e.err ? 'err' : ''}" style="--h:${h0}"><time>${hms(e.t).slice(0, 5)}</time><span class="ei">${e.err ? '✕' : '●'}</span><div class="et">${esc(e.plain)}${t ? ` <span class="tg">${esc(t)}</span>` : ''}${e.err ? ' – <b>hat nicht geklappt</b>' : ''}${e.kind === 'tool' && e.text ? `<span class="s-now">„${esc(e.text)}“</span>` : ''}</div></div>`; }).join('')}</div>`;
  }
  h += `<details class="tech" ${S.techOpen ? 'open' : ''}><summary>Technische Angaben</summary>${techFn()}</details>`;
  return h;
}
const _jobPanel = jobPanel; jobPanel = () => S.simple ? simpleJobPanel(_jobPanel) : _jobPanel();

/* ------------------------------------------------------------------ Kopfleiste */
const _renderBar = renderBar;
renderBar = function () {
  _renderBar();
  if (!S.simple) return;
  const jobs = Object.values(S.jobs), run = jobs.filter(j => j.kind === 'agent' && j.state === 'run').length, sess = jobs.filter(j => j.kind === 'session' && j.state === 'run').length;
  const bad = S.alerts.filter(a => a.severity === 'error' || a.severity === 'warn' || a.severity === 'warning').length;
  const offen = !bad && Object.values(S.nodes || {}).some(n => n.state === 'unknown' && !n.msg);     // nur noch nie Geprueftes
  $('#chips').innerHTML = `<div class="chip lg ${bad ? 'bad' : offen ? '' : 'good'}"><b>${bad ? '!' : offen ? '…' : '✓'}</b><span>${bad ? `${bad} ${bad > 1 ? 'Hinweise' : 'Hinweis'} – bitte ansehen` : offen ? 'Wird geprüft …' : 'Alles in Ordnung'}</span></div>`
    + `<div class="chip lg ${run + sess ? 'run' : ''}"><b>${run + sess ? '◔' : '•'}</b><span>${run + sess ? `Claude arbeitet${run ? ` mit ${run} ${run > 1 ? 'Helfern' : 'Helfer'}` : ''}` : 'Claude ruht gerade'}</span></div>`;
};

/* ------------------------------------------------------------------ Umschalter und statische Beschriftungen */
function applyMode() {
  document.body.classList.toggle('simple', S.simple);
  document.querySelectorAll('#mode button').forEach(b => b.classList.toggle('on', (b.dataset.m === 'simple') === S.simple));
  if (!S.topo) return;
  document.querySelectorAll('.zone').forEach((z, i) => { const zz = S.topo.zones[i]; if (zz) z.firstElementChild.textContent = S.simple ? (zz.plain || zz.label) : zz.label; });
  S.topo.nodes.forEach(n => {
    const el = $('#n-' + n.id); if (!el) return;
    const t = $('.n-t', el), f = n.friendly;
    if (t) t.innerHTML = S.simple && f ? `<b>${esc(n.kind === 'claude' ? n.label : f.name)}</b><small>${esc(n.id === S.home ? 'Hier arbeitest du – und Claude' : f.short || f.what)}</small>` : `<b>${esc(n.label)}</b><small>${esc((n.sub || '') + (n.id === S.home ? ' · Claude Code' : ''))}</small>`;
  });
  $('#cl-sub').textContent = S.simple ? 'Aufträge & Helfer' : 'Sitzungen & Agenten';
  $('#ticker .tk-h b').textContent = S.simple ? 'Was gerade passiert' : 'Auftragsfluss';
  const fb = document.querySelectorAll('.tk-f button'); if (fb.length === 3) { fb[0].textContent = 'Alles'; fb[1].textContent = S.simple ? 'Läuft gerade' : 'Laufend & Hinweise'; fb[2].textContent = 'Probleme'; }
  Object.keys(S.N).forEach(updNode); renderClaude(); renderTicker(); renderBar(); if (S.sel) renderPanel();
  S.size = null; S.userView = false; layout(); fit(); requestAnimationFrame(() => { drawAssign(); });
}
const _build = build; build = function () { _build(); applyMode(); };
document.addEventListener('click', e => { const b = e.target.closest('#mode button'); if (!b) return; S.simple = b.dataset.m === 'simple'; localStorage.setItem('lk.mode', S.simple ? 'simple' : 'tech'); applyMode(); }, true);
document.body.classList.toggle('simple', S.simple);

document.addEventListener('toggle', e => { if (e.target.matches && e.target.matches('details.tech')) S.techOpen = e.target.open; }, true);

/* ------------------------------------------------------------------ Seite eines Bauteils (flache Karte und Stadt) */
const COMP_DETAIL = {};
function loadComp(id) {
  const d = COMP_DETAIL[id] || (COMP_DETAIL[id] = { at: 0 });
  if (Date.now() - d.at < 9000) return;
  d.at = Date.now();
  fetch('/api/comp/' + encodeURIComponent(id)).then(r => r.ok ? r.json() : null).then(j => { if (j) { d.data = j; renderPanel(); } }).catch(() => { });
}
function compPage(c) {
  const n = S.N[c.node], s = S.nodes[c.node] || { state: 'unknown', comp: {}, compinfo: {} }, f = figuresAt(c.node).comps[c.id] || [];
  loadComp(c.id);
  const d = (COMP_DETAIL[c.id] || {}).data, st = (s.comp || {})[c.id], idle = s.state === 'off' || (c.optional && st === 'down');
  const state = idle ? 'off' : st === 'up' ? 'on' : st === 'down' ? 'down' : 'unknown';
  const txt = idle ? (s.state === 'off' ? 'Gerät ist aus' : 'bei Bedarf, gerade aus') : st === 'up' ? 'läuft' : st === 'down' ? 'läuft nicht' : 'nicht gemessen';
  const name = S.simple ? c.pl || c.label : c.label;
  let h = `<h2><span class="n-ico" style="--c:${n.color};display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:color-mix(in srgb,${n.color} 16%,#0b1220);color:${n.color}">${icon(c.icon || n.icon, 20)}</span>${esc(name)} <span class="st-${state}"><span class="dot" style="display:inline-block"></span></span></h2>`;
  h += `<div class="sub"><b>${txt}</b>${name !== c.label ? ' · ' + esc(c.label) : ''}${c.note ? ' · ' + esc(c.note) : ''}</div>`;
  if (c.what) h += `<p style="margin:10px 0">${esc(c.what)}</p>`;
  if (c.link) h += `<div class="lnks"><a class="lnk" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer" title="${esc(c.link)}">${icon('open', 13)}Web-Zugang öffnen</a></div>`;
  if (f.length) h += `<div class="figs" style="margin:8px 0">${f.map(e => figure(e.j, e.via)).join('')}</div>`;
  if (!d) h += '<div class="sub">Frage nach …</div>';
  else {
    if (d.rows.length) h += `<h3>Zu diesem Bauteil</h3><div class="grid2">${d.rows.map(r => `<div class="tile"${String(r[1]).length > 18 ? ' style="grid-column:1/-1"' : ''}><small>${esc(r[0])}</small><b style="font-size:14px;overflow-wrap:anywhere">${esc(r[1])}</b></div>`).join('')}</div>`;
    h += `<div class="sub" style="margin-top:6px">${esc(d.source)}</div>`;
  }
  h += `<h3>Gehört zu</h3><div class="route"><span class="rtag" data-nid="${esc(c.node)}" style="--tc:${n.color};cursor:pointer">${esc(nlabel(c.node))}</span></div>`;
  return h;
}
const _compPanel = nodePanel;
nodePanel = id => { const c = S.sel && S.sel.type === 'node' && S.sel.id === id && S.sel.comp && S.comp[S.sel.comp]; return c ? compPage(c) : _compPanel(id); };
