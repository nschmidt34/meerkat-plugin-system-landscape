/* Laborkarte 3D – Rundflug: wortlos und in einem Zug ueber alle Geraete und Bauteile, ueber den Ueberblick ohne Halt wieder von vorn.
   Waehrenddessen ist die Bedienoberflaeche ausgeblendet; die festen Schilder in der Szene und die Namen der Helfer bleiben. Er laeuft, bis Klick, Taste oder Gamepad-Knopf ihn beenden.
   Ein Wechsel ins Terminal und zurueck beendet ihn nicht. */
(() => {
  'use strict';
  const RASTER = 10;                                          // Stuetzpunkte je Sekunde
  const FELDER = ['tx', 'ty', 'tz', 'yaw', 'pitch', 'dist'];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const winkel = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  let flug = null, abhaengen = 0;

  const bereit = () => window.lk3d && lk3d.st && lk3d.city && document.body.classList.contains('v3d');

  /* Internet-Knoten: an einem Ausfahrtschild vorbei und dann einmal rund ueber alle Ausfahrtschilder, ohne irgendwo zu halten */
  function nahIxp(w, s, punkt) {
    const von = w[w.length - 1].yaw, passt = t => Math.abs(winkel(von, t.w));
    const t = s.schilder.reduce((a, b) => passt(b) < passt(a) ? b : a);      // die Tafel, zu der man am wenigsten drehen muss
    punkt(s.cx, s.cz, { yaw: von, ty: 18, pitch: .42, dist: 105 });
    punkt(t.x, t.z, { yaw: t.w, ty: t.y - .6, pitch: .14, dist: 30 });
    const lauf = e => (e.w - t.w + Math.PI * 6) % (Math.PI * 2);
    const reihe = (s.ausfahrten || []).slice().sort((a, b) => lauf(a) - lauf(b));
    for (const e of reihe) punkt(e.x, e.z, { yaw: e.w, ty: e.y - 1, pitch: .26, dist: 31, dauer: 1.6 });
    const zuletzt = reihe.length ? reihe[reihe.length - 1].w : t.w;
    punkt(s.cx, s.cz, { yaw: zuletzt, ty: 10, pitch: .5, dist: 120 });
  }
  /* Rundplattform: einmal im Kreis; jedes Schild kommt dabei rechts von der Mitte aufrecht vorbei (Schrift laeuft von innen nach aussen) */
  function kreis(w, teile, blick, punkt) {
    const m = teile[0].weg[2], mx = m[0], mz = m[1], um = c => Math.atan2(c.x - mx, c.z - mz);
    const ab = blick + Math.PI / 2, lauf = c => (um(c) - ab + Math.PI * 4) % (Math.PI * 2);
    const reihe = teile.slice().sort((a, b) => lauf(a) - lauf(b));
    const vor = c => { const p = c.lbl.tafel.userData.punkt; return [(c.x + p.x * 2) / 3, (c.z + p.z * 2) / 3, { yaw: um(c) - Math.PI / 2, ty: 1, pitch: 1.08, dist: 64 }]; };
    punkt(mx, mz, { yaw: um(reihe[0]) - Math.PI / 2, ty: 1, pitch: .95, dist: 150 });
    const [x0, z0, o0] = vor(reihe[0]); punkt(x0, z0, o0); punkt(x0, z0, Object.assign({ dauer: 1.6 }, o0));
    for (const c of reihe.slice(1)) { const [x, z, o] = vor(c); punkt(x, z, Object.assign({ dauer: 1.15 }, o)); }
    const [x1, z1, o1] = vor(reihe[reihe.length - 1]); punkt(x1, z1, Object.assign({ dauer: 1.6 }, o1));
    punkt(mx, mz, { yaw: o1.yaw, ty: 1, pitch: .95, dist: 150 });
  }

  /* Wegpunkte: je Station erst die ganze Plattform, dann reihum jedes Geraet und dessen Bauteile */
  function wegpunkte() {
    const st = lk3d.st, city = lk3d.city, w = [];
    const ueber = () => st.overview('rts', lk3d.camera.fov, lk3d.camera.aspect);
    const punkt = (tx, tz, o) => w.push(Object.assign({ tx, tz, ty: 2, yaw: 0, pitch: .62, dist: 90 }, o));
    w.push(ueber());
    let vorher = null;
    for (const s of st.stations) {
      const nodes = Object.values(city.nodes).filter(o => st.stationOf(o.id) === s);
      const teile = Object.values(city.comps).filter(c => city.nodes[c.node] && st.stationOf(c.node) === s);
      if (s.kind !== 'claude' && !nodes.length) continue;
      if (vorher) {                                           // Ueberfahrt: hoch hinaus und wieder hinunter
        const weit = Math.hypot(s.cx - vorher.cx, s.cz - vorher.cz);
        punkt((s.cx + vorher.cx) / 2, (s.cz + vorher.cz) / 2, { dist: Math.max(240, weit * .75), pitch: .72 });
      }
      const ganz = st.viewOf(s, 'rts');
      w.push(Object.assign({}, ganz, { dist: ganz.dist * .85 }));
      const winkelVon = (x, z, m) => Math.atan2(x - m.x, z - m.z), mitte = { x: s.cx, z: s.cz };
      const abstand = o => Math.hypot(o.x - s.cx, o.z - s.cz);
      const innen = nodes.filter(o => abstand(o) < s.R * .18), aussen = nodes.filter(o => abstand(o) >= s.R * .18);
      /* reihum, beginnend auf der Seite, von der die Kamera kommt */
      const von = vorher ? winkelVon(vorher.cx, vorher.cz, mitte) : 0, dreh = a => (a - von + Math.PI * 4) % (Math.PI * 2);
      aussen.sort((a, b) => dreh(winkelVon(a.x, a.z, mitte)) - dreh(winkelVon(b.x, b.z, mitte)));
      if (s.schilder && s.schilder.length) nahIxp(w, s, punkt);
      for (const o of innen.concat(aussen)) {
        const a = abstand(o) < s.R * .18 ? 0 : winkelVon(o.x, o.z, mitte), gross = Math.max(o.w, o.d);
        punkt(o.x, o.z, { yaw: a, ty: Math.min(8, o.h * .4), dist: clamp(gross * 2.4 + 45, 70, 130) });
        const eigene = teile.filter(c => c.node === o.id);
        if (!eigene.length) continue;
        if (eigene.every(c => c.rund && c.weg && c.lbl && c.lbl.tafel)) { kreis(w, eigene, a, punkt); continue; }
        const start = a, rum = c => (winkelVon(c.x, c.z, o) - start + Math.PI * 4) % (Math.PI * 2);
        eigene.sort((p, q) => rum(p) - rum(q));
        for (const c of eigene) punkt(c.x, c.z, { yaw: winkelVon(c.x, c.z, o), ty: 4, pitch: .66, dist: 68 });
        punkt(o.x, o.z, { yaw: winkelVon(eigene[eigene.length - 1].x, eigene[eigene.length - 1].z, o), dist: 110, pitch: .7 });
      }
      vorher = s;
    }
    w.push(ueber());
    return w;
  }

  /* Zeitplan: gleichmaessig fuers Auge (weit weg = schneller), danach geglaettet, damit nirgends ein Knick bleibt */
  function abtasten(w) {
    const zeit = [0];
    for (let i = 1; i < w.length; i++) {
      const a = w[i - 1], b = w[i], weg = Math.hypot(b.tx - a.tx, b.ty - a.ty, b.tz - a.tz);
      zeit.push(zeit[i - 1] + Math.max(b.dauer || .6, weg / ((a.dist + b.dist) / 2 * .42), Math.abs(b.yaw - a.yaw) / .42, Math.abs(Math.log(b.dist / a.dist)) / .55));
    }
    const dauer = zeit[zeit.length - 1], n = Math.ceil(dauer * RASTER), p = [];
    for (let k = 0, i = 1; k < n; k++) {                       // ohne den Endpunkt: der ist der Anfang des naechsten Stuecks
      const t = k / n * dauer;
      while (i < w.length - 1 && zeit[i] < t) i++;
      const u = clamp((t - zeit[i - 1]) / (zeit[i] - zeit[i - 1] || 1), 0, 1), q = {};
      for (const f of FELDER) q[f] = w[i - 1][f] + (w[i][f] - w[i - 1][f]) * u;
      p.push(q);
    }
    return p;
  }
  /* punkte: erst die Anfahrt zum Ueberblick, dann die Runde; von "ende" geht es ohne Naht bei "anfang" weiter (dieselbe Stelle) */
  function plane(jetzt) {
    const w = [jetzt, ...wegpunkte()];
    for (let i = 1; i < w.length; i++) w[i] = Object.assign({}, w[i], { yaw: w[i - 1].yaw + winkel(w[i - 1].yaw, w[i].yaw) });
    const anfahrt = abtasten(w.slice(0, 2)), ring = abtasten(w.slice(1)), n = ring.length;
    const drall = w[w.length - 1].yaw - w[1].yaw;             // nach einer Runde ganze Umdrehungen weiter
    const halb = Math.round(1.1 * RASTER), rand = halb * 3 + 2;          // so weit reicht das dreifache Glaetten
    const anfang = anfahrt.length + rand, ende = anfang + n;
    let p = anfahrt.slice();
    for (let k = 0; p.length <= ende + rand; k++) p.push(Object.assign({}, ring[k % n], { yaw: ring[k % n].yaw + drall * Math.floor(k / n) }));
    for (let lauf = 0; lauf < 3; lauf++) p = p.map((_, k) => {
      const r = Math.min(halb, k, p.length - 1 - k), q = {};            // am Anfang schmaler: der Start bleibt genau
      for (const f of FELDER) { let s = 0; for (let j = k - r; j <= k + r; j++) s += p[j][f]; q[f] = s / (2 * r + 1); }
      return q;
    });
    return { punkte: p.slice(0, ende + 1), anfang, ende, dauer: n / RASTER };
  }

  const lage = () => { const q = {}; for (const f of FELDER) q[f] = lk3d.rts[f]; return q; };
  function setze(q) { Object.assign(lk3d.goal, q); Object.assign(lk3d.rts, q); if (lk3d.kick) lk3d.kick(); }
  const weich = 3;                                            // Sekunden zum Anfahren
  const gefahren = t => t < weich ? t * t / (2 * weich) : t - weich / 2;
  function stelle(t, plan) {                                  // Zeit -> Stelle in der Liste, nach der Anfahrt immer im Kreis
    const x = gefahren(t) * RASTER;
    return x <= plan.ende ? x : plan.anfang + (x - plan.anfang) % (plan.ende - plan.anfang);
  }

  let zurueck = -1e9;                                         // seit wann das Fenster wieder vorn ist
  addEventListener('focus', e => { if (e.target === window) zurueck = performance.now(); });
  function knopfGedrueckt() { return [...(navigator.getGamepads ? navigator.getGamepads() : [])].some(g => g && g.buttons.some(b => b.pressed)); }
  function bild(ts) {
    if (!flug) return;
    if (!bereit()) return stop();
    flug.t += Math.min(.1, (ts - (flug.letzt ?? ts)) / 1000); flug.letzt = ts;      // nach einer Pause (Fenster verdeckt) weiter, wo man war
    const x = stelle(flug.t, flug);
    const i = Math.min(flug.punkte.length - 2, Math.floor(x)), u = x - i, q = {};
    for (const f of FELDER) q[f] = flug.punkte[i][f] + (flug.punkte[i + 1][f] - flug.punkte[i][f]) * u;
    setze(q);
    if (!knopfGedrueckt()) flug.los = true; else if (flug.los) return stop();
    requestAnimationFrame(bild);
  }

  /* Zeiger: zu sehen, solange die Maus bewegt wird, nach 3 Sekunden Ruhe ausgeblendet */
  const RUHE = 3000;
  let mausUhr = 0, mausWo = '';
  const mausWeg = weg => document.documentElement.classList.toggle('lk-maus-weg', weg);
  function mausDa() { clearTimeout(mausUhr); mausWeg(false); mausUhr = setTimeout(() => mausWeg(true), RUHE); }
  addEventListener('pointermove', e => {
    const wo = e.screenX + ',' + e.screenY;
    if (wo === mausWo) return;                                 // manche Browser melden Bewegung, wo sich nur das Bild darunter bewegt
    mausWo = wo;
    if (flug) mausDa();
  }, true);

  /* jede Eingabe beendet den Flug und loest sonst nichts aus - ausser dem Wechsel zwischen Fenstern */
  const beenden = e => {
    if (!flug) return;
    if (e.type === 'keydown') {
      if (['Alt', 'AltGraph', 'Control', 'Meta', 'Shift', 'CapsLock', 'PrintScreen'].includes(e.key) || e.ctrlKey || e.altKey || e.metaKey) return e.stopImmediatePropagation();      // Fenster wechseln, Browser-Befehle
    }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'keydown' || (e.type === 'pointerdown' && performance.now() - zurueck > 300)) stop();      // nicht der Klick, der nur ins Fenster zurueckholt
  };
  const EINGABEN = ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'wheel'];
  addEventListener('keydown', beenden, true);                 // Tasten von Anfang an: sonst greifen spaeter geladene (Springen: X) vorher zu

  function start() {
    if (flug || !bereit()) return false;
    const vorher = { cam: lk3d.cfg.cam, spin: lk3d.cfg.spin };
    if (vorher.cam !== 'rts') lk3d.setCam('rts');
    if (typeof select === 'function') select(null);
    lk3d.cfg.spin = false;
    document.body.classList.add('lk-rundflug');
    dispatchEvent(new Event('resize'));
    if (document.pointerLockElement) document.exitPointerLock();   // aus dem Freiflug: sonst bliebe der Zeiger gefangen und unsichtbar
    mausDa();
    const von = lage();
    flug = Object.assign(plane(von), { vorher, t: 0, letzt: null, los: false });
    clearTimeout(abhaengen);                                    // ein eben beendeter Flug haengt sonst gleich die Eingaben ab
    for (const e of EINGABEN) addEventListener(e, beenden, { capture: true, passive: false });
    requestAnimationFrame(bild);
    return true;
  }
  function stop() {
    if (!flug) return;
    const { vorher } = flug;
    flug = null;
    clearTimeout(mausUhr); mausWeg(false);
    abhaengen = setTimeout(() => { for (const e of EINGABEN) removeEventListener(e, beenden, { capture: true }); }, 350);   // der Rest des Klicks gehoert noch dazu
    document.body.classList.remove('lk-rundflug');
    dispatchEvent(new Event('resize'));
    if (window.lk3d) { lk3d.cfg.spin = vorher.spin; if (vorher.cam !== 'rts') lk3d.setCam(vorher.cam); }
  }
  addEventListener('pagehide', stop);

  const stil = document.createElement('link'); stil.rel = 'stylesheet'; stil.href = 'rundflug.css'; document.head.appendChild(stil);
  /* die Leiste der 3D-Ansicht baut city3d.js erst beim Start */
  setInterval(() => {
    const vor = document.getElementById('c3ov');
    if (!vor || document.getElementById('c3flug')) return;
    const b = document.createElement('button'); b.className = 'c3b'; b.id = 'c3flug'; b.title = 'Ruhiger Flug über alles in Dauerschleife (Klick oder Taste beendet ihn)';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-7-7 17-2.5-7.5z"/></svg><span>Rundflug</span>';
    b.addEventListener('click', () => { b.blur(); start(); });
    vor.after(b);
  }, 500);
  window.lkRundflug = { start, stop, laeuft: () => !!flug, springe: t => { if (flug) flug.t = t; }, plan: () => bereit() ? plane(lage()) : null };
})();
