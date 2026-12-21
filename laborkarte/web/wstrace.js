/* Auftragsverfolgung zum 3D-Arbeitsplatz: die Kamera fliegt mit dem Auftrag von diesem Rechner zum Ziel und zurueck.
   Unterwegs eine leuchtende Bahn mit einem beschrifteten Paket, am Ziel eine grosse Karte mit dem Befehl und der echten Antwort,
   links die Liste der Schritte. `host` kommt aus city3d.js, `desk` ist das Fenster, aus dem der Auftrag kam. */
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clip = (s, n) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ease = u => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
const HUE = { claude: '#ffb38a', shell: '#6ee7a8' };

let T = null;                                                // die laufende Verfolgung
let nr = Math.floor(Date.now() / 1000) % 1e9;                // laufende Nummer: eine neue Verfolgung erkennen Gaeste auch nach dem Neuladen
/* was Gaeste einer Konferenz brauchen, um dieselbe Verfolgung zu zeigen (workspace.js meldet es weiter) */
export const running = () => T && T.input ? { n: T.n, kind: T.input.kind, text: String(T.input.text).slice(0, 4000), session: T.input.session || null, t: T.input.t, slot: T.input.desk.slot, local: T.local || '', follow: !!T.input.follow } : null;

export function hideTrail() {
  if (!T) return;
  const t = T; T = null;
  t.stop = true; t.unhook();
  t.things.forEach(o => { t.host.remove(o); o.traverse(q => { q.geometry && q.geometry.dispose(); q.material && q.material.dispose(); }); });
  [t.panel, t.card, t.tag].forEach(e => e.remove());
  removeEventListener('pointerdown', t.hands, true); removeEventListener('wheel', t.hands, true);
  document.body.classList.remove('lk-trace');
}

function setup(host, input, who) {
  hideTrail();
  const hue = HUE[input.kind] || HUE.claude, t = { host, hue, stop: false, things: [], view: null, goal: null, anchor: null, packet: null, follow: input.follow, ring: null };
  t.panel = el('div'); t.panel.id = 'wstrail';
  const head = el('div', 'h'), x = el('button', null, '✕'); head.append(el('b', null, who ? who + ' verfolgt einen Auftrag' : input.follow ? 'Auftrag wird verfolgt' : 'Deine Eingabe in der Infrastruktur'), x);
  x.addEventListener('click', hideTrail);
  t.list = el('ol'); t.foot = el('div', 'f', '');
  t.back = el('button', 'go', who ? 'Mit in den Arbeitsplatz' : 'Zurück an den Arbeitsplatz');
  t.panel.append(head, el('p', 'ask', '„' + clip(input.text, 160) + '“'), t.list, t.foot, t.back);
  t.card = el('div'); t.card.id = 'wscard'; t.card.hidden = true;
  t.tag = el('div'); t.tag.id = 'wstag'; t.tag.hidden = true;
  [t.panel, t.card, t.tag].forEach(e => { e.style.setProperty('--hue', hue); document.body.appendChild(e); });
  t.hands = e => { if (!t.panel.contains(e.target)) t.follow = false; };            // wer selbst dreht oder zoomt, behaelt die Kamera
  addEventListener('pointerdown', t.hands, true); addEventListener('wheel', t.hands, true);
  t.unhook = host.hook(dt => frame(t, dt));
  document.body.classList.add('lk-trace');                                          // keine Maus-Hinweise ueber der Karte
  return T = t;
}

/* je Bild: Kamera nachfuehren, Paket bewegen, Karte und Schild an ihrem Ort halten */
function frame(t, dt) {
  const { host } = t;
  if (t.packet) {
    const p = t.packet; p.u = Math.min(1, p.u + dt / p.secs);
    const at = p.curve.getPointAt(ease(p.u));
    p.ball.position.copy(at); p.ball.scale.setScalar(7 + Math.sin(p.u * 40) * .8);
    p.tube.geometry.setDrawRange(0, Math.floor(ease(p.u) * p.tube.geometry.index.count / 3) * 3);
    t.anchor = [at.x, at.y, at.z];
    if (t.follow) t.goal = { tx: at.x, ty: at.y, tz: at.z, dist: p.dist, pitch: .62 };
    if (p.u >= 1) { t.packet = null; t.host.remove(p.ball); p.done(); }
  }
  if (t.ring) { const k = (performance.now() / 900) % 1; t.ring.scale.setScalar(t.ring.userData.r * (1 + k * .5)); t.ring.material.opacity = .75 * (1 - k); }
  if (t.goal && t.follow) host.look(t.goal, 1 - Math.exp(-dt * 3.2));
  const show = (node, pos, dy) => {
    if (node.hidden || !pos) return;
    const s = host.project([pos[0], pos[1] + dy, pos[2]]), w = node.offsetWidth, h = node.offsetHeight;
    const left = t.panel.offsetWidth + 28;
    node.style.left = Math.round(Math.max(left, Math.min(innerWidth - w - 14, s.x - w / 2))) + 'px';
    node.style.top = Math.round(Math.max(70, Math.min(innerHeight - h - 14, s.y - h - 18))) + 'px';
  };
  show(t.tag, t.anchor, 3);
  show(t.card, t.place, 2);
  host.kick();
}

/* das Paket von a nach b schicken; die Bahn bleibt stehen */
function fly(t, a, b, label, secs = 2.6) {
  const { THREE } = t.host, pts = t.host.route(a, b);
  t.card.hidden = true; ring(t, null);
  if (!pts || pts.length < 2) return sleep(300);
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal');
  const mat = o => new THREE.MeshBasicMaterial({ color: t.hue, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending });
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, .7, 8, false), mat(.8));
  tube.geometry.setDrawRange(0, 0);
  const ball = new THREE.Group(); ball.add(new THREE.Mesh(new THREE.SphereGeometry(.22, 18, 14), mat(1)), new THREE.Mesh(new THREE.SphereGeometry(.5, 18, 14), mat(.28)));
  t.host.add(tube); t.host.add(ball); t.things.push(tube, ball);
  t.tag.textContent = clip(label, 70); t.tag.hidden = false;
  return new Promise(done => { t.packet = { curve, tube, ball, u: 0, secs: t.host.still() ? .01 : secs, dist: 95, done: () => { t.tag.hidden = true; done(); } }; });
}
function ring(t, at, r) {
  const { THREE } = t.host;
  if (!t.ring) {
    t.ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.14, 64), new THREE.MeshBasicMaterial({ color: t.hue, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    t.ring.rotation.x = -Math.PI / 2; t.ring.userData.r = 1; t.host.add(t.ring); t.things.push(t.ring);
  }
  t.ring.visible = !!at;
  if (at) { t.ring.position.set(at.x, at.y0 + .9, at.z); t.ring.userData.r = r || at.r; }
}
/* am Ziel stehenbleiben: Ring, Kamera nah heran, Karte */
function arrive(t, node, comp, title, lines) {
  const at = t.host.pos(node, comp) || t.host.pos(node); if (!at) return;
  ring(t, at);
  t.place = [at.x, at.y, at.z];
  if (t.follow) t.goal = { tx: at.x, ty: at.y0 + (at.y - at.y0) * .5, tz: at.z, dist: comp ? 52 : 72, pitch: .55 };
  card(t, title, lines);
}
/* Zeilen: {k: 'cmd' | 'out' | 'say' | 'dim', t: Text} */
function card(t, title, lines) {
  t.card.textContent = '';
  t.card.appendChild(el('b', null, title));
  for (const l of lines) if (l.t) t.card.appendChild(el(l.k === 'cmd' || l.k === 'out' ? 'pre' : 'p', l.k, l.t));
  t.card.hidden = false;
}
function step(t, text, what) {
  const li = el('li'); li.append(el('b', null, text), el('small', null, clip(what, 140)));
  t.list.appendChild(li); t.list.scrollTop = t.list.scrollHeight;
  return li;
}

/* Gaeste einer Konferenz sehen die Verfolgung des Gastgebers mit (ui.guest ist dessen Name) */
const mine = ui => ui.guest ? 'Rechner von ' + ui.guest : 'Dein Rechner';
const waiting = ui => ui.guest ? 'läuft noch … Vielleicht wartet Claude auf eine Bestätigung.' : 'läuft noch … Wartet Claude auf eine Bestätigung? Dann zurück an den Arbeitsplatz.';

/* ------------------------------------------------------------ Kommandozeile: was auf dem Bildschirm nach dem Befehl steht */
const screenText = desk => (desk.rows || []).map(r => r.map(q => q[0]).join('').trimEnd());
function output(desk, command) {
  const rows = screenText(desk); let from = -1;
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].includes(command)) { from = i; break; }
  const out = rows.slice(from + 1).filter(Boolean);
  if (out.length && /[$#>%]\s*$/.test(out[out.length - 1])) out.pop();        // die neue Eingabezeile gehoert nicht zur Antwort
  return out.slice(-8).map(l => clip(l, 92)).join('\n');
}
/* wohin der Befehl geht: Rechner, die er nennt; sonst der aus der Eingabeaufforderung (man ist schon per ssh dort) */
async function destination(input, ui) {
  const away = r => (r.targets || []).filter(q => q !== ui.local && q !== 'anthropic' && ui.pos(q));
  let route = await ui.route(input.text), path = away(route);
  if (!path.length) {
    await ui.fetch(input.desk);
    const line = screenText(input.desk).filter(l => l.includes(input.text)).pop() || '', host = line.match(/@([\w-]+)[:\s]/);
    if (host) { route = await ui.route('ssh ' + host[1]); path = away(route); }
  }
  return { path, comp: path.length ? (route.comps || []).find(c => c.startsWith(path[path.length - 1] + '.')) : null };
}
async function shellFlight(t, input, ui) {
  const home = ui.local, desk = input.desk, { path, comp } = await destination(input, ui);
  if (t.stop) return;
  const node = path.length ? path[path.length - 1] : home, name = node === home ? mine(ui) : ui.label(node);
  step(t, ui.guest ? ui.guest + ' tippt hier' : 'Du tippst hier', input.text);
  arrive(t, home, null, mine(ui), [{ k: 'cmd', t: input.text }]);
  await sleep(1300); if (t.stop) return;
  if (node !== home) {
    step(t, 'Unterwegs zu ' + name, path.length > 1 ? 'über ' + path.slice(0, -1).map(ui.label).join(', ') : 'über das Netz');
    for (let i = 0; i < path.length && !t.stop; i++) await fly(t, i ? path[i - 1] : home, path[i], input.text);
    if (t.stop) return;
  }
  const li = step(t, name + ' führt den Befehl aus', '');
  arrive(t, node, comp, name, [{ k: 'cmd', t: '$ ' + input.text }, { k: 'dim', t: 'läuft …' }]);
  let seq = desk.seq, since = Date.now(); const begun = Date.now();
  while (!t.stop && Date.now() - begun < 10 * 60e3) {                          // fertig, wenn das Bild drei Sekunden stillsteht
    await ui.fetch(desk);
    if (desk.seq !== seq) { seq = desk.seq; since = Date.now(); }
    if (Date.now() - since > 2500 && Date.now() - begun > 3000) break;
    const now = output(desk, input.text); if (now) card(t, name, [{ k: 'cmd', t: '$ ' + input.text }, { k: 'out', t: now }]);
    t.foot.textContent = 'läuft …';
    await sleep(500);
  }
  if (t.stop) return;
  const out = output(desk, input.text) || '(keine Ausgabe)';
  li.querySelector('small').textContent = 'fertig';
  card(t, name + ' antwortet', [{ k: 'cmd', t: '$ ' + input.text }, { k: 'out', t: out }]);
  step(t, name + ' hat geantwortet', clip(out.split('\n').pop(), 120));
  await sleep(4200); if (t.stop) return;
  if (node !== home) { await fly(t, node, home, 'Antwort', 2.2); if (t.stop) return; step(t, 'Die Antwort ist wieder da', ''); }
  arrive(t, home, null, ui.guest ? 'Antwort bei ' + ui.guest : 'Antwort auf deinem Rechner', [{ k: 'out', t: out }]);
  await sleep(2500);
}

/* ------------------------------------------------------------ Claude: die Ereignisse seiner Sitzung, eines nach dem anderen */
async function claudeFlight(t, input, ui) {
  const home = ui.local, CLAUDE = '#claude';
  step(t, ui.guest ? ui.guest + ' fragt Claude' : 'Du fragst Claude', input.text);
  arrive(t, home, null, mine(ui), [{ k: 'say', t: '„' + clip(input.text, 220) + '“' }]);
  await sleep(1200); if (t.stop) return;
  await fly(t, home, CLAUDE, input.text, 2.4); if (t.stop) return;
  step(t, 'Claude denkt nach', 'in der Cloud von Anthropic');
  arrive(t, CLAUDE, null, 'Claude denkt nach', [{ k: 'say', t: '„' + clip(input.text, 220) + '“' }]);
  let here = CLAUDE, shown = 0, quiet = Date.now();
  const begun = Date.now(), told = new Set();
  while (!t.stop && Date.now() - begun < 10 * 60e3) {
    let events = [];
    try { const r = await fetch('/api/job/' + encodeURIComponent('s:' + input.session)); if (r.ok) events = (await r.json()).events || []; } catch (e) { }
    if (t.stop) return;
    events = events.filter(e => e.t >= input.t - 3);
    const work = events.filter(e => e.kind === 'tool' || e.kind === 'spawn' || e.kind === 'msg');
    if (shown < work.length) {
      const e = work[shown++], node = (e.targets || []).find(q => q !== 'anthropic' && ui.pos(q)) || home, comp = (e.comps || []).find(c => c.startsWith(node + '.'));
      const name = node === home ? mine(ui) : ui.label(node), what = e.plain || 'arbeitet';
      if (here !== node) { await fly(t, here, node, what, 2.4); if (t.stop) return; here = node; }
      step(t, name + ': ' + what, e.text);
      arrive(t, node, comp, name, [{ k: 'say', t: e.text || what }, { k: 'cmd', t: clip(e.detail, 190) }, { k: 'dim', t: 'läuft …' }]);
      let done = e;                                          // auf das Ergebnis dieses Schritts warten, dann lesbar stehen lassen
      for (let i = 0; i < 240 && !t.stop && done.result === undefined && done.dur === undefined; i++) {
        await sleep(700);
        try { const r = await fetch('/api/job/' + encodeURIComponent('s:' + input.session)); if (r.ok) done = ((await r.json()).events || []).find(q => q.id === e.id) || done; } catch (x) { }
        if (i === 40) t.foot.textContent = waiting(ui);
      }
      if (t.stop) return;
      card(t, name, [{ k: 'say', t: e.text || what }, { k: 'cmd', t: clip(e.detail, 190) }, { k: 'out', t: clip(done.result, 320) }]);
      await sleep(3600); quiet = Date.now();
      continue;
    }
    const last = events.filter(e => e.kind === 'say' && e.end && !told.has(e.id)).pop();
    if (last) {
      told.add(last.id);
      if (here !== home) { await fly(t, here, home, 'Antwort', 2.4); if (t.stop) return; }
      step(t, 'Claude antwortet', last.text);
      arrive(t, home, null, 'Claude antwortet', [{ k: 'say', t: clip(last.text, 420) }]);
      await sleep(4500);
      return;
    }
    t.foot.textContent = Date.now() - quiet > 30000 ? waiting(ui) : 'läuft …';
    await sleep(800);
  }
}

/* ------------------------------------------------------------ Einstieg */
/* ui: { local, label(node), pos(node), fetch(desk), route(text), home(desk), isOpen(), guest: Name des Gastgebers bei Gaesten } */
export async function showTrail(host, input, ui) {
  const t = setup(host, input, ui.guest);
  t.input = input; t.local = ui.local; t.n = ++nr;
  t.back.addEventListener('click', () => ui.home(input.desk));
  try {
    await (input.kind === 'shell' ? shellFlight : claudeFlight)(t, input, ui);
  } catch (e) { console.warn('Verfolgung', e); t.foot.textContent = 'Die Verfolgung ist abgebrochen.'; }
  if (t.stop) return;
  t.foot.textContent = input.kind === 'shell' ? '✓ Die Antwort steht in der Kommandozeile.' : '✓ Fertig – die Rückmeldung steht in der Claude-Shell.';
  t.panel.classList.add('done');
  if (input.follow && !ui.guest) {                           // von selbst zurueck, mit dem Ergebnis (Gaeste folgen dem Gastgeber)
    for (let i = 3; i > 0 && !t.stop; i--) { t.foot.textContent = `✓ Fertig. Zurück an den Arbeitsplatz in ${i} …`; await sleep(1000); }
    if (!t.stop && !ui.isOpen()) ui.home(input.desk);
  }
}
