'use strict';
/* Figuren: wer arbeitet wo, und wer hat ihn losgeschickt. Dazu die Anordnung der Karten (nichts darf sich ueberdecken).
   Jede Claude-Sitzung hat eine Farbe UND einen Kennbuchstaben (vom Server, "mark"); ihre Agenten tragen beides. */
const SESSION_COLORS = ['#5aa2ff', '#ff9f45', '#f472d0', '#2dd4cf', '#e3d54a', '#b49bff'];
const MARK_ORDER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const jcol = j => SESSION_COLORS[Math.max(0, MARK_ORDER.indexOf((j && j.mark) || 'A')) % SESSION_COLORS.length];
const markTag = j => `<i class="mk" style="--h:${jcol(j)}">${esc(j.mark || '?')}</i>`;
const isNested = j => j.kind === 'agent' && String(j.parent || '').startsWith('a:');
const jname = j => j.kind === 'session' ? `Claude ${j.mark || ''}`.trim() : j.name;
const senderName = j => isNested(j) ? (j.parent_name || 'Helfer') : `Claude ${j.mark || ''}`.trim();
const senderText = j => j.kind === 'session' ? (S.simple ? 'dein Auftrag' : 'Hauptsitzung') : `${isNested(j) ? '↳ ' : ''}von ${senderName(j)}`;
const compName = c => S.simple ? (c.pl || c.label) : c.label;

/* ------------------------------------------------------------------ Arbeitsorte */
function workplaces(j) {                     // letzter Rechner der Kette = dort wird gearbeitet, davor nur Zwischenstationen
  const t = (j.targets || []).filter((x, i, a) => S.N[x] && a.indexOf(x) === i);
  if (!t.length) return [{ node: S.home, comps: [], via: false }];     // ohne anderes Ziel arbeitet er auf dem Notebook
  return t.map((x, i) => { const comps = (j.comps || []).filter(c => S.comp[c] && S.comp[c].node === x); return { node: x, comps, via: i < t.length - 1 && !comps.length }; });
}
const onDuty = j => j.kind === 'agent' ? j.state !== 'done' : j.state === 'run';
const bySender = (a, b) => (a.j.mark || '').localeCompare(b.j.mark || '') || (a.j.kind === 'agent') - (b.j.kind === 'agent') || a.j.name.localeCompare(b.j.name);
function figuresAt(id) {
  const out = { direct: [], comps: {}, all: [] };
  Object.values(S.jobs).filter(onDuty).forEach(j => workplaces(j).filter(w => w.node === id).forEach(w => {
    const e = { j, via: w.via }; out.all.push(e);
    if (w.comps.length) w.comps.forEach(c => (out.comps[c] ||= []).push(e)); else out.direct.push(e);
  }));
  out.direct.sort(bySender); out.all.sort(bySender); Object.values(out.comps).forEach(l => l.sort(bySender));
  return out;
}

/* ------------------------------------------------------------------ Figur */
const FIG_PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="4.8"/><path d="M3 22.5c0-5.4 4-8.4 9-8.4s9 3 9 8.4z"/></svg>';
const FIG_BOSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5l2.6 7.9 7.9 2.6-7.9 2.6-2.6 7.9-2.6-7.9L1.5 12l7.9-2.6z"/></svg>';
function figure(j, via) {
  const boss = j.kind === 'session';
  const tip = `${jname(j)} – ${boss ? (j.session_title || j.label) : 'losgeschickt von ' + senderName(j) + ' (' + (j.session_title || '') + ')'}${j.state === 'wait' ? ' – wartet gerade' : ''}${via ? ' – hier nur Zwischenstation' : ''}`;
  return `<span class="fig ${j.state} ${boss ? 'boss' : ''} ${isNested(j) ? 'nested' : ''} ${via ? 'via' : ''}" data-jid="${esc(j.id)}" style="--h:${jcol(j)}" title="${esc(tip)}"><span class="fg-av">${boss ? FIG_BOSS : FIG_PERSON}${markTag(j)}${j.state === 'wait' ? '<u>Ⅱ</u>' : ''}</span><span class="fg-t"><b>${esc(jname(j))}</b><small>${esc(senderText(j))}</small></span></span>`;
}
const MAX_FIGS = 12;                          // je Stelle; was darueber hinausgeht, zeigt die Sammelmarke (Klick: alle)
const figs = (list, node) => {
  if (!list.length) return '';
  const cut = node && list.length > MAX_FIGS ? MAX_FIGS - 1 : list.length;
  return `<div class="figs">${list.slice(0, cut).map(e => figure(e.j, e.via)).join('')}${cut < list.length ? `<span class="fig more" data-nid="${esc(node)}">+ ${list.length - cut} weitere</span>` : ''}</div>`;
};
const station = (c, list, node) => `<div class="stn" data-comp="${esc(c.id)}"><div class="stn-h">${esc(compName(c))}</div>${figs(list, node)}</div>`;
function stationsHtml(id, comps) {           // erst je Bauteil, dann alle, die am Rechner selbst arbeiten
  const f = figuresAt(id), list = comps || (S.N[id].components || []);
  return list.filter(c => f.comps[c.id]).map(c => station(c, f.comps[c.id], id)).join('');
}
function directHtml(id) {
  const f = figuresAt(id); if (!f.direct.length) return '';
  return Object.keys(f.comps).length ? `<div class="stn plain"><div class="stn-h">${S.simple ? 'direkt am Gerät' : 'direkt am Rechner'}</div>${figs(f.direct, id)}</div>` : figs(f.direct, id);
}

/* ------------------------------------------------------------------ virtuelle Testgeraete */
const VD_WORD = { up: 'läuft', off: 'aus', silent: 'meldet sich nicht', unknown: 'wird geprüft' };
function vdevHtml(id) {
  const list = ((S.nodes[id] || {}).detail || {}).vdev; if (!list || !list.length) return '';
  return `<div class="vd"><div class="vd-h">${list.length > 1 ? 'Virtuelle Testgeräte' : 'Virtuelles Testgerät'}</div><div class="vd-l">${list.map(d => `<span class="vdc ${d.state}">${icon('board', 18)}<span><b>${esc(d.name)}</b><small>${VD_WORD[d.state] || ''}</small></span></span>`).join('')}</div></div>`;
}
const seenAgo = t => { if (!t) return 'noch nie'; const s = Date.now() / 1000 - t; return s < 3600 ? `vor ${Math.max(1, Math.round(s / 60))} Min.` : s < 86400 ? `vor ${Math.round(s / 3600)} Std.` : `vor ${Math.round(s / 86400)} Tagen`; };

/* ------------------------------------------------------------------ Herkunftskette (Seitenpanel) */
function chainOf(j) {
  const out = [j]; const seen = new Set([j.id]); let x = j;
  while (x.kind === 'agent') {
    const p = S.jobs[x.parent] || S.jobs['s:' + x.sid];
    if (isNested(x) && !S.jobs[x.parent]) { out.unshift({ ghost: x.parent_name || 'Helfer', mark: x.mark }); const s = S.jobs['s:' + x.sid]; if (s) out.unshift(s); break; }
    if (!p || seen.has(p.id)) break;
    seen.add(p.id); out.unshift(p); x = p;
  }
  return out;
}
function chainHtml(j) {
  return `<div class="route chain"><span class="rtag you">Du</span>${chainOf(j).map(x => `<span class="arr">→</span>${x.ghost ? `<span class="rtag" style="--tc:${jcol(x)}">${esc(x.ghost)} (fertig)</span>` : `<span class="rtag ${x.id === j.id ? 'me' : ''}" data-jid="${esc(x.id)}" style="--tc:${jcol(x)}">${markTag(x)} ${esc(jname(x))}</span>`}`).join('')}</div><div class="s-note">Auftrag ${esc(j.mark || '?')}: ${esc(j.session_title || j.label || '')}</div>`;
}

/* ------------------------------------------------------------------ Anordnung */
const NARROW_BELOW = 1200, NARROW_W = 880, GAP = 22, EDGE = 8;      // EDGE: Rand ums Fenster in Bildschirmpunkten
const isNarrow = () => view.clientWidth < NARROW_BELOW;
const baseW = n => n.kind === 'claude' || n.id === 'anthropic' ? 600 : S.simple ? (n.small ? 320 : 380) : n.small ? 220 : 350;
const headH = n => n.small ? 40 : 84;
const anchor = id => (S.lay && S.lay[id]) || nodePos(id);
function cardItem(n) {
  const el = $('#n-' + n.id), more = el.classList.contains('open') && $('.n-more', el);
  return { n, el, w: n.wide ? el.offsetWidth : baseW(n), h: el.offsetHeight - (more ? more.offsetHeight : 0) };     // aufgeklappte Karten legen sich bewusst darueber
}
function putCard(it, x, top) {
  it.el.style.left = x + 'px'; it.el.style.top = top + 'px'; S.lay[it.n.id] = [x + it.w / 2, top + headH(it.n)];
}
/* Breites Fenster: die Welt bekommt genau das Seitenverhaeltnis des Fensters. Erst wird der kleinste Platzbedarf gemessen,
   dann der Rest als Abstand und Rahmenbreite verteilt – Karten und Schrift werden dabei nie verzerrt.
   Claude Code steht in einem eigenen Bereich, darunter "Was gerade passiert". Diese Spalte reicht
   bis zum unteren Rand; ein zweiter Standort belegt nur die Ecke rechts daneben, der Bereich darueber wird zum L. */
function layoutWide() {
  const LINKGAP = 66, TOP = 18, HEAD = 36, FOOT = 14, PAD = 20, COLGAP = 40, ZGAP = 18, SIDE = 4, TICKER_MIN = 220, JOBS_MIN = 150;
  const tk = $('#ticker'), ticker = !tk.classList.contains('hidden'), cc = $('#n-claude'), jobs = $('#jobs');
  cc.style.width = ''; jobs.style.maxHeight = JOBS_MIN + 'px';
  const zones = S.topo.zones.filter(z => !z.under).map(z => {
    const items = S.topo.nodes.filter(n => n.zone === z.id).map(cardItem).sort((a, b) => nodePos(a.n.id)[1] - nodePos(b.n.id)[1]);
    const side = items.find(a => a.n.kind === 'claude'), above = side && items.find(a => a.n.id === 'anthropic'), head = items.filter(a => a.n.kind === 'network'), rest = items.filter(a => a !== side && a !== above && !head.includes(a));
    const xs = rest.map(a => nodePos(a.n.id)[0]), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cols = rest.length ? [rest.filter(a => nodePos(a.n.id)[0] <= mid), rest.filter(a => nodePos(a.n.id)[0] > mid)].filter(c => c.length) : [];
    const colW = cols.map(c => Math.max(...c.map(a => a.w)));
    const headH0 = head.reduce((s, a) => s + a.h + GAP, 0), colH = Math.max(0, ...cols.map(c => c.reduce((s, a) => s + a.h + GAP, -GAP)));
    const devW = Math.max(0, ...head.map(a => a.w), colW.reduce((s, x) => s + x + COLGAP, -COLGAP));
    const sideH = side ? side.h + (above ? above.h + LINKGAP : 0) + (ticker ? GAP + TICKER_MIN : 0) : 0;
    const w = PAD * 2 + devW + (side ? side.w + (devW ? COLGAP : 0) : 0), h = HEAD + Math.max(headH0 + colH, sideH) + FOOT;
    return { id: z.id, side, above, head, cols, colW, devW, w, h };
  });
  zones.sort((a, b) => !!a.side - !!b.side);                       // Claude Code samt „Was gerade passiert“ steht rechts
  const subs = S.topo.zones.filter(z => z.under).map(z => {       // zweite Standorte stehen unter ihrem Bereich
    const items = S.topo.nodes.filter(n => n.zone === z.id).map(cardItem);
    return { id: z.id, under: z.under, items, w: PAD * 2 + items.reduce((s, a) => s + a.w + COLGAP, -COLGAP), h: HEAD + Math.max(0, ...items.map(a => a.h)) + FOOT };
  });
  zones.forEach(z => {
    const s = subs.find(x => x.under === z.id); if (!s) return;
    z.sub = s;
    if (!z.side) { z.h += s.h + GAP + 6; z.w = Math.max(z.w, s.w); return; }
    z.h = Math.max(z.h, HEAD + z.head.reduce((v, a) => v + a.h + GAP, 0) + Math.max(0, ...z.cols.map(c => c.reduce((v, a) => v + a.h + GAP, -GAP))) + FOOT + s.h + GAP + 6);
    z.w = Math.max(z.w, PAD * 2 + z.side.w + ZGAP + s.w);
  });
  const minW = SIDE * 2 + zones.reduce((s, z) => s + z.w + ZGAP, -ZGAP), minH = TOP + Math.max(...zones.map(z => z.h)) + SIDE;
  const aspect = Math.max(1, view.clientWidth - EDGE * 2) / Math.max(1, view.clientHeight - EDGE * 2);
  const W = Math.round(Math.max(minW, minH * aspect)), H = Math.round(Math.max(minH, minW / aspect));
  const extra = W - minW, bottom = H - SIDE, share = z => zones.length < 2 ? 1 : z.side ? .2 : .8 / (zones.length - 1);
  S.busX = {}; S.dropX = null;
  let x = SIDE;
  const byId = {};
  zones.forEach(z => {
    const width = z.w + extra * share(z);
    let left = x + PAD, y = TOP + HEAD, spare = width - z.w;
    const zBottom = z.sub ? bottom - z.sub.h - GAP - 6 : bottom;
    byId[z.id] = [x, TOP, width, zBottom - TOP];
    const wider = z.side ? Math.min(spare, 140) : 0, cw = z.side ? z.side.w + wider : 0; spare -= wider;
    if (z.side && !z.devW) { left += spare / 2; spare = 0; }          // Spalte ohne Geraete daneben: mittig
    if (z.sub) {                                                      // zweiter Standort: rechts neben der Notebook-Spalte
      const top = zBottom + GAP + 6, s = z.sub, strip = z.side ? PAD * 2 + cw : 0, sx = x + (strip ? strip + ZGAP : 0), sw = x + width - sx;
      byId[s.id] = [sx, top, sw, bottom - top];
      if (strip) byId[z.id] = [x, TOP, width, bottom - TOP, [strip, zBottom - TOP]];     // [..., Ausschnitt unten rechts]
      let cx2 = sx + (sw - s.items.reduce((v, a) => v + a.w + COLGAP, -COLGAP)) / 2;
      s.items.forEach(a => { putCard(a, cx2, top + HEAD - 8); cx2 += a.w + COLGAP; });
      S.dropX = x + width + ZGAP / 2;
    }
    if (z.side) {
      cc.style.width = cw + 'px';
      let ah = 0;                                                    // ueber Claude Code die Modell-API, dazwischen die Leitung
      if (z.above) { z.above.el.style.width = cw + 'px'; z.above.w = cw; ah = z.above.el.offsetHeight + LINKGAP; putCard(z.above, left, y); }
      const free = Math.max(0, (ticker ? zBottom - GAP - TICKER_MIN : bottom) - FOOT - y - ah - cc.offsetHeight);      // Platz ueber das Mindestmass hinaus
      jobs.style.maxHeight = JOBS_MIN + free * (ticker ? .6 : 1) + 'px';
      z.side.w = cw; z.side.h = cc.offsetHeight; putCard(z.side, left, y + ah);
      const ty = y + ah + z.side.h + GAP;
      Object.assign(tk.style, { left: left + 'px', top: ty + 'px', width: cw + 'px', height: Math.max(TICKER_MIN, bottom - FOOT - ty) + 'px' });
      left += cw + COLGAP;
    }
    const cx = left + (z.devW + spare) / 2, gapX = COLGAP + spare / 2;           // Spalten etwa auf ein und drei Viertel
    z.head.forEach(a => { putCard(a, cx - a.w / 2, y); y += a.h + GAP; });
    let colX = cx - (z.colW.reduce((s, w) => s + w + gapX, -gapX)) / 2;
    S.busX[z.id] = z.colW.length > 1 ? colX + z.colW[0] + gapX / 2 : cx;
    z.cols.forEach((col, c) => {
      const free = zBottom - FOOT - y - col.reduce((s, a) => s + a.h, 0), gap = col.length > 1 ? Math.max(GAP, free / (col.length - 1)) : 0;
      let top = y;
      col.forEach(a => { putCard(a, colX + (z.colW[c] - a.w) / 2, top); top += a.h + gap; });
      colX += z.colW[c] + gapX;
    });
    x += width + ZGAP;
  });
  S.topo.nodes.forEach(n => {                     // von Hand verschobene Karten bleiben, wo man sie hingelegt hat
    const p = S.pos[posKey(n.id)]; if (!p || p.fx == null) return;
    const it = cardItem(n); if (n.kind === 'claude' || n.id === 'anthropic') it.w = it.el.offsetWidth;
    putCard(it, p.fx * W - it.w / 2, p.fy * H - headH(n));
  });
  return { size: [W, H], zones: S.topo.zones.map(z => byId[z.id]) };
}
function layoutNarrow() {                                        // schmales Fenster: Bereiche untereinander, zwei Spalten
  let y = 34; const zones = []; S.busX = null;
  $('#n-claude').style.width = ''; if ($('#n-anthropic')) $('#n-anthropic').style.width = ''; $('#jobs').style.maxHeight = ''; Object.assign($('#ticker').style, { width: '', height: '' });
  S.topo.zones.forEach(z => {
    const items = S.topo.nodes.filter(n => n.zone === z.id).map(cardItem).sort((a, b) => nodePos(a.n.id)[1] - nodePos(b.n.id)[1]);
    const top = y; y += 40;
    const full = [...items.filter(a => a.n.id === 'anthropic'), ...items.filter(a => a.n.kind === 'claude'), ...items.filter(a => a.n.kind === 'network' || a.n.wide)];     // volle Breite
    full.forEach(a => { putCard(a, (NARROW_W - a.w) / 2, y); y += a.h + GAP; });
    const rest = items.filter(a => !full.includes(a));
    if (rest.length) {
      const xs = rest.map(a => nodePos(a.n.id)[0]), mid = (Math.min(...xs) + Math.max(...xs)) / 2, col = [y, y];
      rest.forEach(a => { const c = nodePos(a.n.id)[0] > mid ? 1 : 0; putCard(a, (c ? 650 : 230) - a.w / 2, col[c]); col[c] += a.h + GAP; });
      y = Math.max(...col);
    }
    zones.push([14, top, NARROW_W - 28, y - top + 4]); y += 56;
  });
  const tk = $('#ticker'); tk.style.left = (NARROW_W - 600) / 2 + 'px'; tk.style.top = y - 20 + 'px';
  return { size: [NARROW_W, y + tk.offsetHeight + 10], zones };
}
/* Bereich mit Ausschnitt unten rechts (r[4] = [Breite links, Hoehe oben]): ein Rechteck-Rahmen kann das nicht, daher als Pfad. */
function shapeZone(el, r) {
  const cut = r[4]; let svg = el.querySelector('svg'); el.classList.toggle('ell', !!cut);
  if (!cut) { if (svg) svg.remove(); return; }
  const [, , w, h] = r, [nx, ny] = cut, R = 40.8, gid = 'zg-' + [...el.parentNode.querySelectorAll('.zone')].indexOf(el);
  if (!svg) {
    el.insertAdjacentHTML('beforeend', `<svg><linearGradient id="${gid}" x1="0" y1="0" x2=".35" y2="1"><stop offset="0"/><stop offset="1"/></linearGradient><path fill="url(#${gid})"/></svg>`);
    svg = el.querySelector('svg');
  }
  svg.setAttribute('width', w); svg.setAttribute('height', h);
  svg.querySelector('path').setAttribute('d', `M${R},0H${w - R}A${R},${R} 0 0 1 ${w},${R}V${ny - R}A${R},${R} 0 0 1 ${w - R},${ny}H${nx + R}A${R},${R} 0 0 0 ${nx},${ny + R}V${h - R}A${R},${R} 0 0 1 ${nx - R},${h}H${R}A${R},${R} 0 0 1 0,${h - R}V${R}A${R},${R} 0 0 1 ${R},0Z`);
}
function hideCoveredLabels() {                // Leitungsbeschriftungen, die halb unter einer Karte laegen, ganz weglassen
  const cards = [...document.querySelectorAll('.node')].map(e => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight]);
  document.querySelectorAll('#gLinks .lbl').forEach(t => { const b = t.getBBox(); if (cards.some(c => b.x < c[2] && c[0] < b.x + b.width && b.y < c[3] && c[1] < b.y + b.height)) t.remove(); });
}
function setHtml(el, h) { if (el && el._h !== h) { el._h = h; el.innerHTML = h; } }     // nur bei Aenderung neu aufbauen (Figuren bleiben ruhig)
function layout() {
  if (!S.topo) return;
  const narrow = isNarrow(), changed = narrow !== document.body.classList.contains('narrow');
  document.body.classList.toggle('narrow', narrow); S.lay = {};
  const L = narrow ? layoutNarrow() : layoutWide();
  document.querySelectorAll('.zone').forEach((el, i) => { const r = L.zones[i]; if (r) { Object.assign(el.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' }); shapeZone(el, r); } });
  const resized = !S.size || Math.abs(S.size[0] - L.size[0]) > 2 || Math.abs(S.size[1] - L.size[1]) > 2;
  S.size = L.size;
  if (resized) { world.style.width = L.size[0] + 'px'; world.style.height = L.size[1] + 'px'; $('#edges').setAttribute('viewBox', `0 0 ${L.size[0]} ${L.size[1]}`); }
  drawLinks(); paintLinks(); hideCoveredLabels();
  if (changed) S.userView = false;
  if ((resized || changed) && (!S.userView || S.kiosk)) fit(); else drawAssign();
}
