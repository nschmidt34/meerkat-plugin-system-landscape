/* Auftragsverfolgung zum 3D-Arbeitsplatz: die Kamera fliegt mit dem Auftrag von diesem Rechner zum Ziel und zurueck.
   Unterwegs eine leuchtende Bahn mit einem Paket, links eine schmale Liste der Schritte. Befehle und Antworten stehen bewusst nirgends
   ueber der Szene. `host` kommt aus city3d.js, `desk` ist das Fenster, aus dem der Auftrag kam. */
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
  t.stop = true; t.unhook(); t.host.end();
  t.things.forEach(o => { t.host.remove(o); o.traverse(q => { q.geometry && q.geometry.dispose(); q.material && q.material.dispose(); }); });
  t.panel.remove();
  for (const [n, f] of t.hands) removeEventListener(n, f, true);
  document.body.classList.remove('lk-trace');
}

function setup(host, input, who) {
  hideTrail();
  const hue = HUE[input.kind] || HUE.claude, t = { host, hue, stop: false, things: [], goal: null, packet: null, follow: input.follow };
  t.panel = el('div'); t.panel.id = 'wstrail';
  const head = el('div', 'h'), x = el('button', null, '✕'); head.append(el('b', null, who ? who + ' verfolgt einen Auftrag' : input.follow ? 'Auftrag wird verfolgt' : 'Deine Eingabe in der Infrastruktur'), x);
  x.addEventListener('click', hideTrail);
  t.list = el('ol'); t.foot = el('div', 'f', '');
  t.again = el('button', 'go', 'Wieder mitfliegen'); t.again.hidden = true;
  t.back = el('button', 'go', who ? 'Mit in den Arbeitsplatz' : 'Zurück an den Arbeitsplatz');
  t.panel.append(head, t.list, t.foot, t.again, t.back);
  t.panel.style.setProperty('--hue', hue); document.body.appendChild(t.panel);
  /* wer selbst schwenkt, zieht oder zoomt, behaelt die Kamera; ein blosser Klick aendert nichts */
  const own = () => { if (!t.follow) return; t.follow = false; t.again.hidden = false; }, out = e => !t.panel.contains(e.target);
  let down = null;
  t.hands = [['pointerdown', e => { down = out(e) ? [e.clientX, e.clientY] : null; }], ['pointerup', () => { down = null; }],
    ['pointermove', e => { if (down && e.buttons && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 12) own(); }],
    ['wheel', e => { if (out(e)) own(); }], ['keydown', e => { if (/^(Key[WASDQEV]|Arrow)/.test(e.code)) own(); }]];
  for (const [n, f] of t.hands) addEventListener(n, f, true);
  t.again.addEventListener('click', () => { t.follow = true; t.again.hidden = true; host.begin(); });
  if (t.follow) host.begin();
  t.unhook = host.hook(dt => frame(t, dt));
  document.body.classList.add('lk-trace');                                          // keine Maus-Hinweise ueber der Karte
  return T = t;
}

/* je Bild: Kamera nachfuehren, Paket bewegen */
function frame(t, dt) {
  const { host } = t;
  if (t.packet) {
    const p = t.packet; p.u = Math.min(1, p.u + dt / p.secs);
    const at = p.curve.getPointAt(ease(p.u));
    p.ball.position.copy(at); p.ball.scale.setScalar(7 + Math.sin(p.u * 40) * .8);
    p.tube.geometry.setDrawRange(0, Math.floor(ease(p.u) * p.tube.geometry.index.count / 3) * 3);
    if (t.follow) t.goal = { tx: at.x, ty: at.y, tz: at.z, dist: p.dist, pitch: .62 };
    if (p.u >= 1) { t.packet = null; t.host.remove(p.ball); p.done(); }
  }
  if (t.goal && t.follow) host.look(t.goal, 1 - Math.exp(-dt * 3.2));
  host.kick();
}

/* das Paket von a nach b schicken; die Bahn bleibt stehen */
function fly(t, a, b, secs = 2.6) {
  const { THREE } = t.host, pts = t.host.route(a, b);
  if (!pts || pts.length < 2) return sleep(300);
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal');
  const mat = o => new THREE.MeshBasicMaterial({ color: t.hue, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending });
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, .7, 8, false), mat(.8));
  tube.geometry.setDrawRange(0, 0);
  const ball = new THREE.Group(); ball.add(new THREE.Mesh(new THREE.SphereGeometry(.22, 18, 14), mat(1)), new THREE.Mesh(new THREE.SphereGeometry(.5, 18, 14), mat(.28)));
  t.host.add(tube); t.host.add(ball); t.things.push(tube, ball);
  return new Promise(done => { t.packet = { curve, tube, ball, u: 0, secs: t.host.still() ? .01 : secs, dist: 95, done }; });
}
/* am Ziel stehenbleiben: Kamera nah heran */
function arrive(t, node, comp) {
  const at = t.host.pos(node, comp) || t.host.pos(node); if (!at) return;
  if (t.follow) t.goal = { tx: at.x, ty: at.y0 + (at.y - at.y0) * .5, tz: at.z, dist: comp ? 90 : 120, pitch: .6 };
}
function step(t, text) {
  t.list.appendChild(el('li')).appendChild(el('b', null, text));
  t.list.scrollTop = t.list.scrollHeight;
}

/* Gaeste einer Konferenz sehen die Verfolgung des Gastgebers mit (ui.guest ist dessen Name) */
const mine = ui => ui.guest ? 'Rechner von ' + ui.guest : 'Dein Rechner';
const waiting = ui => ui.guest ? 'läuft noch … Vielleicht wartet Claude auf eine Bestätigung.' : 'läuft noch … Wartet Claude auf eine Bestätigung? Dann zurück an den Arbeitsplatz.';

/* ------------------------------------------------------------ Kommandozeile */
const screenText = desk => (desk.rows || []).map(r => r.map(q => q[0]).join('').trimEnd());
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
  step(t, ui.guest ? ui.guest + ' tippt hier' : 'Du tippst hier');
  arrive(t, home);
  await sleep(1300); if (t.stop) return;
  if (node !== home) {
    step(t, 'Unterwegs zu ' + name);
    for (let i = 0; i < path.length && !t.stop; i++) await fly(t, i ? path[i - 1] : home, path[i]);
    if (t.stop) return;
  }
  step(t, name + ' führt den Befehl aus');
  arrive(t, node, comp);
  let seq = desk.seq, since = Date.now(); const begun = Date.now();
  while (!t.stop && Date.now() - begun < 10 * 60e3) {                          // fertig, wenn das Bild drei Sekunden stillsteht
    await ui.fetch(desk);
    if (desk.seq !== seq) { seq = desk.seq; since = Date.now(); }
    if (Date.now() - since > 2500 && Date.now() - begun > 3000) break;
    t.foot.textContent = 'läuft …';
    await sleep(500);
  }
  if (t.stop) return;
  step(t, name + ' hat geantwortet');
  await sleep(2500); if (t.stop) return;
  if (node !== home) { await fly(t, node, home, 2.2); if (t.stop) return; step(t, 'Die Antwort ist wieder da'); }
  arrive(t, home);
  await sleep(2000);
}

/* ------------------------------------------------------------ Claude: die Ereignisse seiner Sitzung, eines nach dem anderen */
async function claudeFlight(t, input, ui) {
  const home = ui.local, CLAUDE = '#claude', main = 's:' + input.session;
  step(t, ui.guest ? ui.guest + ' fragt Claude' : 'Du fragst Claude');
  arrive(t, home);
  await sleep(1200); if (t.stop) return;
  await fly(t, home, CLAUDE, 2.4); if (t.stop) return;
  step(t, 'Claude denkt nach');
  arrive(t, CLAUDE);
  let here = CLAUDE, quiet = Date.now();
  const begun = Date.now(), told = new Set(), seen = new Set();
  const read = async id => { try { const r = await fetch('/api/job/' + encodeURIComponent(id)); if (r.ok) return ((await r.json()).events || []).filter(e => e.t >= input.t - 3); } catch (e) { } return []; };
  /* wohin ein Schritt geht: das letzte genannte Ziel ausser diesem Rechner (ssh nas 'ssh gpubox …' -> gpubox) */
  const goal = e => (e.targets || []).filter(q => q !== 'anthropic' && q !== home && ui.pos(q)).pop() || home;
  while (!t.stop && Date.now() - begun < 10 * 60e3) {
    const events = await read(main);
    /* auch was die Helfer dieser Sitzung anfassen: Claude gibt die Arbeit oft weiter */
    const kids = typeof S !== 'undefined' && S.jobs ? Object.values(S.jobs).filter(j => j.parent === main).map(j => j.id) : [];
    const theirs = (await Promise.all(kids.map(read))).flat().filter(e => goal(e) !== home);
    if (t.stop) return;
    const work = events.concat(theirs).filter(e => (e.kind === 'tool' || e.kind === 'spawn' || e.kind === 'msg') && !seen.has(e.id)).sort((a, b) => a.t - b.t);
    if (work.length) {
      /* im Rueckstand zaehlen die Schritte, die wirklich irgendwohin gehen */
      while (work.length > 3 && goal(work[0]) === home) seen.add(work.shift().id);
      const e = work[0], node = goal(e), comp = (e.comps || []).find(c => c.startsWith(node + '.'));
      seen.add(e.id);
      const name = node === home ? mine(ui) : ui.label(node);
      if (here !== node) { await fly(t, here, node, 2.4); if (t.stop) return; here = node; step(t, name + ' arbeitet'); }
      arrive(t, node, comp);
      await sleep(1800); quiet = Date.now(); t.foot.textContent = 'läuft …';
      continue;
    }
    const last = events.filter(e => e.kind === 'say' && e.end && !told.has(e.id)).pop();
    if (last) {
      told.add(last.id);
      if (here !== home) { await fly(t, here, home, 2.4); if (t.stop) return; }
      step(t, 'Claude antwortet');
      arrive(t, home);
      await sleep(3000);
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
