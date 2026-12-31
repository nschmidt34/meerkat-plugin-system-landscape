/* Laborkarte 3D – Autobahnen der Raumstation. Alles, was zwei Stellen verbindet, faehrt ueber die Mitte seines Bereichs: vom Knoten radial zum Kreisverkehr
   um die Mitte (Heimnetz-Router bzw. Internet-Knoten), dort herum, und radial wieder hinaus; in einen anderen Bereich durch eine Luecke zwischen zwei Knoten und
   ueber eine Bruecke. Jede Verbindung und jeder Auftragsfluss (ein "Benutzer") bekommt auf jedem Stueck, das er befaehrt, eine eigene Spur. */
import * as THREE from './vendor/three.module.min.js';
import { clamp, hash } from './c3kit.js';

const Col = THREE.Color, TAU = Math.PI * 2;
const LANE = 1.5, MAXW = 22;                        // Spurbreite, groesste Fahrbahnbreite (darueber werden die Spuren schmaler)
const Y_ROAD = .53, Y_MARK = .57, Y_LANE = .6;
const ASPHALT = [.028, .034, .05], EDGE = [.34, .46, .72], DASH = [.22, .27, .38];
const lanesOf = n => Math.max(2, n);                                             // jede Strasse ist mindestens zweispurig
const laneW = n => Math.min(LANE, MAXW / lanesOf(n));
const laneAt = (i, n) => (i - (lanesOf(n) - 1) / 2) * laneW(n);                // seitlicher Versatz der Spur i von n
const IXP_R = 39.5, IXP_LANES = 14;                                   // Autobahnring um den Internet-Knoten: Radius und feste Mindestzahl Spuren
const IXP_SP = 6, IXP_GW = 8;                                         // so breit sind dort die Zufahrten zu den Knoten und zu den Bruecken mindestens
const WHITE = [.8, .84, .92], RAIL = [1.5, 1.05, .25];
const norm = a => ((a % TAU) + TAU) % TAU;
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));          // kuerzeste Drehung von a nach b

/* L: Knoten -> {st, x, z}; ST: Stationen (ST[0] ist Claude Code); hub: Kennung der Claude-Station.
   tap (gleiches Kabelsegment): {von, zu, ziele, t} – die Bereiche in `ziele` haengen nicht an `zu`, sondern zweigen auf der Bruecke von `von`
   nach `zu` ab, beim Anteil t von `von` aus gesehen. */
export function createHighway(L, ST, hub, tap = null) {
  const station = id => id === hub ? ST[0] : L[id] && L[id].st;
  const central = id => id === hub || !!(L[id] && L[id].mid) || Math.hypot(L[id].x - L[id].st.cx, L[id].z - L[id].st.cz) < 1;
  const ringR = s => s.ixp ? IXP_R : ({ ring: s.hub ? 31 : 58 * (s.scale || 1), cluster: 26, claude: 48, post: 24 })[s.kind];
  const stubR = s => s.ixp ? 16 : ({ ring: s.hub ? 14 : 30, cluster: 13, claude: 36, post: 12 })[s.kind];       // so weit reicht die Zufahrt an einen Knoten in der Mitte
  const rimR = s => ({ ring: 134 * (s.scale || 1), cluster: (s.Rc || 140) + 34, claude: 74, post: s.R - 20 })[s.kind];
  const nodeA = id => Math.atan2(L[id].x - L[id].st.cx, L[id].z - L[id].st.cz);
  const at = (s, a, r, o = 0, y = Y_LANE) => [s.cx + Math.sin(a) * r + Math.cos(a) * o, y, s.cz + Math.cos(a) * r - Math.sin(a) * o];

  /* Ausfahrten: je Nachbarbereich eine eigene Luecke zwischen zwei Knoten, moeglichst in dessen Richtung */
  const gates = new Map();
  function gate(s, t) {
    let g = gates.get(s);
    if (!g) {
      gates.set(s, g = new Map());
      const as = Object.keys(L).filter(id => L[id].st === s && !central(id)).map(id => norm(nodeA(id))).sort((a, b) => a - b);
      const gaps = as.map((a, i) => norm(a + (norm(as[(i + 1) % as.length] - a) || TAU) / 2)), used = new Set();
      for (const o of ST) {
        if (o === s) continue;
        const want = Math.atan2(o.cx - s.cx, o.cz - s.cz);
        let best = null; gaps.forEach((a, i) => { if (!used.has(i) && (best === null || Math.abs(turn(a, want)) < Math.abs(turn(gaps[best], want)))) best = i; });
        if (best === null) g.set(o, want); else { used.add(best); g.set(o, gaps[best]); }
      }
    }
    return g.get(t);
  }

  /* ---------------------------------------------------------------- Weg als Folge von Stuecken */
  const spoke = (id, a) => {
    const s = station(id), mid = central(id), key = 'sp:' + id + (mid ? ':' + Math.round(norm(a) * 12) : '');
    return { t: 'sp', key, s, a: mid ? a : nodeA(id), end: mid ? stubR(s) : Math.max(ringR(s) + 8, Math.hypot(L[id].x - s.cx, L[id].z - s.cz) - 9) };
  };
  /* der Abzweig: von S (von oder zu) ueber die gemeinsame Bruecke bis zum Verteiler, dort hinunter zum Ziel-Bereich T */
  const tapBr = () => { const first = ST.indexOf(tap.von) < ST.indexOf(tap.zu), A = first ? tap.von : tap.zu, B = first ? tap.zu : tap.von; return { A, B, ga: gate(A, B), gb: gate(B, A), pT: first ? tap.t : 1 - tap.t }; };
  const alleMittig = s => Object.keys(L).every(id => L[id].st !== s || central(id));
  function tapGate(T) {                                 // Winkel, unter dem die Ausfahrt am Ziel ankommt
    const b = tapBr(), p = bridgePts(b, 0, Y_LANE, b.pT, b.pT)[0];
    return alleMittig(T) ? Math.atan2(p[0] - T.cx, p[2] - T.cz) : gate(T, tap.von);
  }
  function tapAb(aS, S, nT, T) {                        // vom Ring von S (Winkel aS) ueber die gemeinsame Bruecke zum Knoten nT in T
    const b = tapBr(), fromA = S === b.A, other = fromA ? b.B : b.A, gS = gate(S, other), gT = tapGate(T), key = 'br:' + ST.indexOf(b.A) + '-' + ST.indexOf(b.B), zw = 'zw:' + ST.indexOf(T);
    const aT = central(nT) ? gT : nodeA(nT), br = { A: b.A, B: b.B, ga: b.ga, gb: b.gb };
    return [{ t: 'rg', s: S, a: aS, da: turn(aS, gS) },
      { t: 'gw', key, s: S, a: gS, flip: fromA ? 1 : -1, dir: 'out' },
      { t: 'br', key, ...br, back: !fromA, von: fromA ? 0 : b.pT, bis: fromA ? b.pT : 1 },
      { t: 'zw', key: zw, s: T, a: gT, br, pT: b.pT, zurueck: false },
      { t: 'gw', key: 'zg:' + ST.indexOf(T), s: T, a: gT, flip: 1, dir: 'in' },
      { t: 'rg', s: T, a: gT, da: turn(gT, aT) }, { ...spoke(nT, aT), dir: 'out' }];
  }
  function tapLegs(nS, S, nT, T) {
    const aS = central(nS) ? gate(S, S === tapBr().A ? tapBr().B : tapBr().A) : nodeA(nS);
    return [{ ...spoke(nS, aS), dir: 'in' }, ...tapAb(aS, S, nT, T)];
  }
  const rueck = list => list.slice().reverse().map(g => g.t === 'rg' ? { ...g, a: g.a + g.da, da: -g.da } : g.t === 'br' ? { ...g, back: !g.back }
    : g.t === 'zw' ? { ...g, zurueck: !g.zurueck } : { ...g, dir: g.dir === 'in' ? 'out' : 'in' });
  /* vom Verteiler auf der Bruecke in Fahrtrichtung weiter und in einem Bogen hinunter zum Rand des Ziels */
  function zwPts(g, oBr, o, y) {
    const b = g.br, P = bridgePts(b, oBr, y, g.pT, g.pT)[0], R = at(g.s, g.a, rimR(g.s), o, y), first = ST.indexOf(tap.von) < ST.indexOf(tap.zu);
    const p = at(b.A, b.ga, rimR(b.A), 0, y), q = at(b.B, b.gb, rimR(b.B), 0, y), l = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1, sgn = first ? 1 : -1;
    const tx = (q[0] - p[0]) / l * sgn, tz = (q[2] - p[2]) / l * sgn, d = Math.hypot(R[0] - P[0], R[2] - P[2]) * .42;
    const c1 = [P[0] + tx * d, P[1], P[2] + tz * d], c2 = [R[0] + Math.sin(g.a) * d, y, R[2] + Math.cos(g.a) * d], out = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24, u = 1 - t; out.push([0, 1, 2].map(k => u * u * u * P[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * R[k])); }
    return out;
  }
  /* Claude Code haengt am Internet-Knoten: alles von und zu dieser Station laeuft ueber ihn */
  const knoten = ST.find(s => s.ixp);
  const bruecke = (s, t) => {
    const first = ST.indexOf(s) < ST.indexOf(t), A = first ? s : t, B = first ? t : s, key = 'br:' + ST.indexOf(A) + '-' + ST.indexOf(B);
    return [{ t: 'gw', key, s, a: gate(s, t), flip: first ? 1 : -1, dir: 'out' }, { t: 'br', key, A, B, ga: gate(A, B), gb: gate(B, A), back: !first },
      { t: 'gw', key, s: t, a: gate(t, s), flip: first ? -1 : 1, dir: 'in' }];
  };
  /* vom Ring des Bereichs s (Winkel a) weiter zum Knoten v */
  function weiter(s, a, v) {
    const sv = station(v);
    if (tap && tap.ziele.has(sv) && (s === tap.von || s === tap.zu)) return tapAb(a, s, v, sv);
    const av = central(v) ? (sv === s ? a : gate(sv, s)) : nodeA(v);
    if (sv === s) return [{ t: 'rg', s, a, da: turn(a, av) }, { ...spoke(v, av), dir: 'out' }];
    return [{ t: 'rg', s, a, da: turn(a, gate(s, sv)) }, ...bruecke(s, sv), { t: 'rg', s: sv, a: gate(sv, s), da: turn(gate(sv, s), av) }, { ...spoke(v, av), dir: 'out' }];
  }
  function legs(u, v) {
    const su = station(u), sv = station(v);
    if (!su || !sv || u === v) return [];
    if (knoten && su !== sv && su !== knoten && sv !== knoten) {
      if (sv === ST[0]) return rueck(legs(v, u));
      if (su === ST[0]) {
        const gC = gate(su, knoten), au = central(u) ? gC : nodeA(u);
        return [{ ...spoke(u, au), dir: 'in' }, { t: 'rg', s: su, a: au, da: turn(au, gC) }, ...bruecke(su, knoten), ...weiter(knoten, gate(knoten, su), v)];
      }
    }
    if (tap && su !== sv) {
      const haupt = s => s === tap.von || s === tap.zu;
      if (tap.ziele.has(sv) && haupt(su)) return tapLegs(u, su, v, sv);
      if (tap.ziele.has(su) && haupt(sv)) return rueck(tapLegs(v, sv, u, su));
    }
    const au = central(u) ? (su === sv ? (central(v) ? 0 : nodeA(v)) : gate(su, sv)) : nodeA(u);
    return [{ ...spoke(u, au), dir: 'in' }, ...weiter(su, au, v)];
  }
  const chainLegs = chain => chain.slice(1).flatMap((v, i) => legs(chain[i], v));

  /* ---------------------------------------------------------------- Spuren verteilen */
  function assign(users) {
    const corr = new Map(), rings = new Map();
    const list = users.map(u => ({ u, legs: chainLegs(u.chain) })).filter(q => q.legs.length);
    for (const q of list) for (const g of q.legs) {
      if (g.t === 'rg') {
        if (Math.abs(g.da) < .01) continue;
        const r = rings.get(g.s) || rings.set(g.s, []).get(g.s), from = norm(g.da < 0 ? g.a + g.da : g.a) - .05, len = Math.abs(g.da) + .1;
        const hit = (x, y) => norm(y.from - x.from) < x.len || norm(x.from - y.from) < y.len, me = { from, len, user: q.u.id };
        let c = 0; while (r.some(o => o.lane === c && hit(o, me))) c++;
        me.lane = c; g.lane = c; r.push(me);
      } else {
        let c = corr.get(g.key); if (!c) corr.set(g.key, c = { users: [], leg: g, end: 0 });
        if (!c.users.includes(q.u.id)) c.users.push(q.u.id);
        if (g.t === 'sp') c.end = g.end;
      }
    }
    const ringN = new Map([...rings].map(([s, r]) => [s, 1 + Math.max(...r.map(o => o.lane))]));
    for (const s of ST) if (s.ixp) { const n = Math.max(IXP_LANES, ringN.get(s) || 0); ringN.set(s, n + n % 2); }   // immer da, gerade Spurzahl: Mittelstreifen
    return { list, corr, ringN };
  }

  /* ---------------------------------------------------------------- Linienzug einer Spur */
  function bridgePts(g, o, y, von = 0, bis = 1) {
    const p = at(g.A, g.ga, rimR(g.A), o, y), q = at(g.B, g.gb, rimR(g.B), -o, y), d = Math.hypot(q[0] - p[0], q[2] - p[2]), hgt = Math.min(90, d * .2), out = [];
    for (let i = 0; i <= 28; i++) { const t = von + (bis - von) * i / 28; out.push([p[0] + (q[0] - p[0]) * t, y + hgt * Math.sin(Math.PI * t), p[2] + (q[2] - p[2]) * t]); }
    return out;
  }
  function round(pts) {                                // Ecken an Ein- und Ausfahrten ausrunden
    if (pts.length < 3) return pts;
    const out = [pts[0]], mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], p = pts[i], b = pts[i + 1], l1 = Math.hypot(p[0] - a[0], p[2] - a[2]), l2 = Math.hypot(b[0] - p[0], b[2] - p[2]);
      const cos = ((p[0] - a[0]) * (b[0] - p[0]) + (p[2] - a[2]) * (b[2] - p[2])) / (l1 * l2 || 1);
      if (cos > .85 || l1 < .05 || l2 < .05) { out.push(p); continue; }
      const s = mix(p, a, Math.min(.5, 5 / l1)), e = mix(p, b, Math.min(.5, 5 / l2));
      for (let k = 0; k <= 5; k++) { const t = k / 5; out.push(mix(mix(s, p, t), mix(p, e, t), t)); }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  /* legsList eines Benutzers -> Punkte [x,y,z]; lane(leg) liefert den seitlichen Versatz (0 = Mitte) */
  function line(list, lane, y = Y_LANE) {
    const pts = [], push = p => { const l = pts[pts.length - 1]; if (!l || Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2]) > .05) pts.push(p); };
    let R = 0;
    list.forEach((g, i) => {
      if (g.t === 'br') { const b = bridgePts(g, lane(g), y, g.von, g.bis); (g.back ? b.reverse() : b).forEach(push); return; }
      if (g.t === 'zw') { const z = zwPts(g, lane(list[g.zurueck ? i + 1 : i - 1]), lane(g), y); (g.zurueck ? z.reverse() : z).forEach(push); return; }
      if (g.t === 'rg') {
        R = ringR(g.s) + lane(g);
        const prev = list[i - 1], next = list[i + 1], o0 = lane(prev) * (prev.flip || 1), o1 = lane(next) * (next.flip || 1);
        const a0 = g.a + Math.asin(clamp(o0 / R, -.8, .8)), a1 = g.a + g.da + Math.asin(clamp(o1 / R, -.8, .8)), d = turn(a0, a1), n = Math.max(1, Math.ceil(Math.abs(d) / .09));
        for (let k = 0; k <= n; k++) push(at(g.s, a0 + d * k / n, R, 0, y));
        return;
      }
      const o = lane(g) * (g.flip || 1), ringLeg = g.dir === 'in' ? list[i + 1] : list[i - 1], rr = ringR(g.s) + (ringLeg && ringLeg.t === 'rg' ? lane(ringLeg) : 0);
      const inner = at(g.s, g.a, Math.sqrt(Math.max(1, rr * rr - o * o)), o, y), outer = at(g.s, g.a, g.t === 'gw' ? rimR(g.s) : g.end, o, y);
      if (g.dir === 'in') { push(outer); push(inner); } else { push(inner); push(outer); }
    });
    return round(pts);
  }
  /* Weg ohne Spurversatz, fuer alles, was keine eigene Spur hat */
  const center = chain => { const l = chainLegs(chain); return l.length ? line(l, () => 0) : []; };

  /* ---------------------------------------------------------------- Meshes */
  function strip(buf, pts, off, half, color, y) {
    const o = buf.pos.length / 3;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[2] - a[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const cx = p[0] - dz * off, cz = p[2] + dx * off, h = p[1] + y - Y_LANE;
      buf.pos.push(cx + dz * half, h, cz - dx * half, cx - dz * half, h, cz + dx * half); buf.col.push(...color, ...color);
      if (i) { const k = o + (i - 1) * 2; buf.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    });
  }
  const dense = (pts, step) => {                       // gleichmaessig unterteilen (fuer gestrichelte Linien und den Lauf der Pfeile)
    const out = [pts[0]], cum = [0];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.ceil(d / step));
      for (let k = 1; k <= n; k++) { out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[2] + (b[2] - a[2]) * k / n]); cum.push(cum[cum.length - 1] + d / n); }
    }
    return { pts: out, cum, len: cum[cum.length - 1] };
  };
  function dashes(buf, pts, off) {
    const d = dense(pts, 1.6);
    for (let i = 0; i + 1 < d.pts.length; i += 2) strip(buf, [d.pts[i], d.pts[i + 1]], off, .07, DASH, Y_MARK);
  }
  /* Autobahnring: Standstreifen, breite weisse Raender, lange weisse Spurstriche, in der Mitte Doppellinie mit Leitplanke */
  function motorway(buf, pts, n, w, half) {
    strip(buf.road, pts, 0, half + 1.6, ASPHALT, Y_ROAD);
    for (const d of [-1, 1]) { strip(buf.mark, pts, d * (half - .2), .2, WHITE, Y_MARK); strip(buf.mark, pts, d * (half + 1.5), .12, EDGE, Y_MARK); strip(buf.mark, pts, d * .32, .09, WHITE, Y_MARK + .02); }
    strip(buf.mark, pts, 0, .1, RAIL, Y_MARK + .03);
    const d = dense(pts, 1.4);
    for (let i = 1; i < n; i++) if (i !== n / 2) for (let k = 0; k + 2 < d.pts.length; k += 5) strip(buf.mark, [d.pts[k], d.pts[k + 1], d.pts[k + 2]], (i - n / 2) * w, .08, WHITE, Y_MARK);
  }
  /* Verkehr auf dem Autobahnring (nur Zier): Rechtsverkehr, vorn helle Scheinwerfer, hinten rote Ruecklichter; dazu die Pfosten der Leitplanke */
  function motorwayCars(s, n) {
    const R = ringR(s), w = laneW(n), perLane = 5, count = n * perLane, posts = 72;
    const geo = new THREE.BoxGeometry(.62, .5, 2.1).toNonIndexed(), pos = geo.getAttribute('position'), col = [];
    for (let i = 0; i < pos.count; i++) col.push(...(pos.getZ(i) > 1 && geo.getAttribute('normal').getZ(i) > .5 ? [2.6, 2.5, 2.1] : geo.getAttribute('normal').getZ(i) < -.5 ? [2.4, .12, .08] : [.2, .25, .38]));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = fleet(geo, count + posts), obj = new THREE.Object3D(), white = new Col(1, 1, 1);
    for (let p = 0; p < posts; p++) { const [x, , z] = at(s, p / posts * TAU, R); obj.position.set(x, Y_LANE + .45, z); obj.rotation.set(0, p / posts * TAU + Math.PI / 2, 0); obj.scale.set(.35, 1.6, .12); obj.updateMatrix(); m.setMatrixAt(count + p, obj.matrix); }
    for (let i = 0; i < count + posts; i++) m.setColorAt(i, white);
    obj.scale.set(1, 1, 1);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.userData.noBatch = true;
    const drive = t => {
      for (let k = 0; k < count; k++) {
        const lane = k % n, i = (k / n) | 0, out = lane >= n / 2, r = R + laneAt(lane, n), dir = out ? 1 : -1;      // aussen gegen, innen mit dem Uhrzeigersinn
        const a = i / perLane * TAU + (hash('car' + k) % 100) / 100 * (TAU / perLane * .5) + dir * t * (14 + (out ? lane - n / 2 : n / 2 - 1 - lane) * 1.6) / r;
        const [x, , z] = at(s, a, r); obj.position.set(x, Y_LANE + .35, z); obj.rotation.set(0, a + dir * Math.PI / 2, 0); obj.scale.setScalar(Math.min(1, w / LANE)); obj.updateMatrix(); m.setMatrixAt(k, obj.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
    };
    drive(0);
    return { mesh: m, drive, s };
  }
  /* Fahrbahn entlang einer Mittellinie mit n Spuren */
  function road(buf, pts, users, closedSide = true) {
    const n = lanesOf(users), w = laneW(users), half = n * w / 2 + .5;
    strip(buf.road, pts, 0, half, ASPHALT, Y_ROAD);
    if (closedSide) for (const s of [-1, 1]) strip(buf.mark, pts, s * (half - .1), .11, EDGE, Y_MARK);
    for (let i = 1; i < n; i++) dashes(buf.mark, pts, (i - n / 2) * w);
  }
  function trichter(buf, s, a, r0, r1, h0, h1) {
    const o = buf.road.pos.length / 3, p = [at(s, a, r0, -h0), at(s, a, r0, h0), at(s, a, r1, -h1), at(s, a, r1, h1)];
    for (const q of p) { buf.road.pos.push(q[0], Y_ROAD - .005, q[2]); buf.road.col.push(...ASPHALT); }
    buf.road.idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    for (const k of [-1, 1]) strip(buf.mark, [at(s, a, r0, k * (h0 - .1)), at(s, a, r1, k * (h1 - .1))], 0, .11, EDGE, Y_MARK);
  }
  const mesh = (b, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    if (b.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setIndex(b.idx);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.userData.noBatch = true; m.userData.wusel = null; return m;
  };
  const empty = () => ({ pos: [], col: [], idx: [] });

  /* die durchlaufenden Spuren, ihr Schein und die Schiffe darauf */
  const flowMat = map => new THREE.MeshBasicMaterial({ vertexColors: true, map, transparent: true, alphaTest: .02, side: THREE.DoubleSide });
  const underMat = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .45, depthWrite: false, side: THREE.DoubleSide });
  const fleet = (geo, n) => new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }), n);
  /* je ein winziges Stueck davon: solange noch kein Auftrag unterwegs ist, haelt es die Shader uebersetzt (city3d.js, addSpares) */
  function spares(dash, shipGeo) {
    const b = { pos: [0, 0, 0, 1, 0, 0, 0, 0, 1], col: [1, 1, 1, 1, 1, 1, 1, 1, 1], uv: [0, 0, 1, 0, 0, 1], idx: [0, 1, 2] };
    const tex = dash.clone(); tex.needsUpdate = true;
    const ships = fleet(shipGeo, 1); ships.setColorAt(0, new Col(1, 1, 1));
    return [mesh(b, flowMat(tex)), mesh(b, underMat()), ships];
  }

  /* Verlaengerung auf eine Rundplattform: durch den Server, ueber den Steg zur Mitte der Platte, je Ziel bis ans Ende seiner Speiche.
     Mehrere Auftraege zum selben Server fahren nebeneinander (nr von n). Liegt etwas hoeher als die Fahrbahn, ueber Speichen und Nabe. */
  function aufPlatte(p, nr, n) {
    const Y = 1.02, [mx, mz] = p.mitte, [rand, fuss, m] = p.weg;
    const dx = m[0] - rand[0], dz = m[1] - rand[1], len = Math.hypot(dx, dz) || 1, o = (nr - (n - 1) / 2) * Math.min(1.1, 2.4 / n);
    const seit = ([x, z]) => [x + dz / len * o, Y, z - dx / len * o];
    const stamm = [seit([mx, mz]), seit(rand), seit(fuss), seit(m)];
    const zweige = p.ziele.map(([x, z]) => { const l = Math.hypot(x - m[0], z - m[1]) || 1, k = Math.max(0, l - 3.5) / l; return [seit(m), [m[0] + (x - m[0]) * k, Y, m[1] + (z - m[1]) * k]]; });
    return { stamm, zweige };
  }

  /* users: [{id, chain:[Knoten…], color:[r,g,b] oder hex, flow: bool, tint: THREE.Color (nur feste Verbindungen)}] */
  let paths = new Map(), chains = new Map(), zweige = [];
  function build(group, users, dash, shipGeo, aus) {
    const { list, corr, ringN } = assign(users);
    const offset = id => g => {
      if (g.t === 'rg') { const n = ringN.get(g.s) || 1; return g.lane === undefined ? 0 : laneAt(g.lane, n); }
      const c = corr.get(g.key); return c ? laneAt(c.users.indexOf(id), c.users.length) : 0;
    };
    const buf = { road: empty(), mark: empty() }, flat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    /* der Ring um den Internet-Knoten ist eigene Meshes: er gehoert zum Knoten, nicht zum uebrigen Strassennetz */
    const zumKnoten = s => 'knoten:' + Object.keys(L).find(id => L[id].ixp && L[id].st === s);
    for (const [s, n] of ringN) {                      // Kreisverkehr
      const R = ringR(s), pts = Array.from({ length: 97 }, (_, i) => at(s, i / 96 * TAU, R)), w = laneW(n), half = lanesOf(n) * w / 2 + .5;
      if (s.ixp) {
        const ring = { road: empty(), mark: empty() }; motorway(ring, pts, n, w, half);
        for (const m of [mesh(ring.road, flat), mesh(ring.mark, flat)]) { m.userData.teil = zumKnoten(s); group.add(m); }
        continue;
      }
      strip(buf.road, pts, 0, half, ASPHALT, Y_ROAD);
      for (const d of [-1, 1]) strip(buf.mark, pts, d * (half - .1), .11, EDGE, Y_MARK);
      for (let i = 1; i < lanesOf(n); i++) dashes(buf.mark, pts, (i - lanesOf(n) / 2) * w);
    }
    zweige = [];
    const zufahrten = [];                              // je Knoten die Stuecke seiner Zufahrt in den Markierungen: dunkel, solange er aus ist
    for (const c of corr.values()) {
      const g = c.leg, n = c.users.length, R = ringR(g.s || g.A), von = buf.mark.col.length / 3;
      if (g.t === 'sp' || g.t === 'gw') {
        const edge = lanesOf(ringN.get(g.s) || 1) * laneW(ringN.get(g.s) || 1) / 2, end = g.t === 'gw' ? rimR(g.s) : c.end;
        const from = end < R ? R - edge : R + edge, p = [at(g.s, g.a, from), at(g.s, g.a, end)];
        /* am Internet-Knoten breiter als noetig; gleiche Paritaet wie die Auftraege, damit deren Spuren zwischen den Strichen bleiben */
        let b = n; if (g.s.ixp) { b = Math.max(g.t === 'gw' ? IXP_GW : IXP_SP, n); if (n > 2 && n % 2) b |= 1; }
        const half = lanesOf(b) * laneW(b) / 2 + .5, bis = g.t === 'gw' && b > n ? end - 24 : end, q = [p[0], at(g.s, g.a, bis)];
        strip(buf.road, [at(g.s, g.a, R), q[1]], 0, half, ASPHALT, Y_ROAD - .005);
        road(buf, q, b);
        if (bis !== end) trichter(buf, g.s, g.a, bis, end, half, lanesOf(n) * laneW(n) / 2 + .5);      // vor der Bruecke wieder auf deren Breite
      }
      if (g.t === 'br') road(buf, bridgePts(g, 0, Y_LANE), n);
      if (g.t === 'zw') { const z = zwPts(g, 0, 0, Y_LANE); road(buf, z, n); zweige.push(z); }
      if (g.t === 'sp') zufahrten.push({ id: g.key.split(':')[1], von, bis: buf.mark.col.length / 3, dunkel: false });
    }
    const marken = mesh(buf.mark, flat), farben = buf.mark.col.slice();
    group.add(mesh(buf.road, flat), marken);

    paths = new Map(); chains = new Map();
    const fixed = empty(), flow = { ...empty(), uv: [] }, spans = [], lanes = [];
    const col = new Col();
    const dorthin = new Map(), belegt = new Map();                 // je Server: wie viele Auftraege auf seine Platte fuehren
    for (const q of list) for (const p of q.u.platten || []) dorthin.set(p.node, (dorthin.get(p.node) || 0) + 1);
    for (const q of list) {
      let pts = line(q.legs, offset(q.u.id)); paths.set(q.u.id, pts); chains.set(q.u.id, q.u.chain);
      const abzweige = [];
      for (const p of q.u.platten || []) {
        const nr = belegt.get(p.node) || 0; belegt.set(p.node, nr + 1);
        const { stamm, zweige } = aufPlatte(p, nr, dorthin.get(p.node));
        if (p.ende) { pts = [...pts, ...stamm, ...(zweige[0] ? zweige[0].slice(1) : [])]; abzweige.push(...zweige.slice(1)); }
        else abzweige.push(stamm, ...zweige);
      }
      let widest = 1; for (const g of q.legs) widest = Math.max(widest, g.t === 'rg' ? ringN.get(g.s) || 1 : (corr.get(g.key) || { users: [1] }).users.length);
      const half = laneW(widest) * (q.u.flow ? .36 : .26);
      if (!q.u.flow) { const o = fixed.pos.length / 3; strip(fixed, pts, 0, half, [.2, .3, .5], Y_LANE); spans.push([o, fixed.pos.length / 3 - o, q.u]); continue; }
      const d = dense(pts, 6); col.set(q.u.color);
      strip(flow, d.pts, 0, half, [col.r, col.g, col.b], Y_LANE + .02);
      d.cum.forEach(c => flow.uv.push(c / 7, 0, c / 7, 1));
      for (const z of abzweige) { const a = dense(z, 6); strip(flow, a.pts, 0, half, [col.r, col.g, col.b], Y_LANE + .02); a.cum.forEach(c => flow.uv.push(c / 7, 0, c / 7, 1)); }
      lanes.push({ pts: d.pts, cum: d.cum, len: d.len, hex: q.u.color, phase: hash(q.u.id) % 97, n: clamp(Math.floor(d.len / 170) + 1, 1, 4) });
    }
    const fm = mesh(fixed, flat); group.add(fm);
    let tex = null, ships = null;
    if (lanes.length) {
      tex = dash.clone(); tex.needsUpdate = true; tex.wrapS = THREE.RepeatWrapping;
      group.add(mesh(flow, flowMat(tex)));
      const solid = mesh({ pos: flow.pos.slice(), col: flow.col, idx: flow.idx }, underMat()); solid.position.y = -.01; group.add(solid);
      ships = fleet(shipGeo, lanes.reduce((a, l) => a + l.n, 0));
      ships.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ships.frustumCulled = false; ships.userData.noBatch = true; group.add(ships);
      let k = 0; for (const l of lanes) { col.set(l.hex).lerp(new Col(1, 1, 1), .25).multiplyScalar(1.6); for (let i = 0; i < l.n; i++) ships.setColorAt(k++, col); }
    }
    function paint() {                                 // feste Verbindungen leuchten bei Verkehr auf (Farbe kommt von aussen in u.tint)
      const a = fm.geometry.attributes.color; let dirty = false;
      for (const s of spans) {
        const [o, n, u] = s, c = u.tint, key = c.getHex(); if (s[3] === key) continue; s[3] = key; dirty = true;
        const m = u.color; for (let i = o; i < o + n; i++) a.setXYZ(i, c.r * m[0], c.g * m[1], c.b * m[2]);
      }
      if (dirty) a.needsUpdate = true;
      if (!aus) return;
      const b = marken.geometry.attributes.color; let neu = false;
      for (const z of zufahrten) {
        const d = !!aus(z.id); if (d === z.dunkel) continue; z.dunkel = d; neu = true;
        for (let i = z.von * 3; i < z.bis * 3; i++) b.array[i] = farben[i] * (d ? .12 : 1);
      }
      if (neu) b.needsUpdate = true;
    }
    const rings = [...ringN].filter(([s]) => s.ixp).map(([s, n]) => motorwayCars(s, n));
    for (const r of rings) { r.mesh.userData.teil = zumKnoten(r.s); group.add(r.mesh); }
    const obj = new THREE.Object3D(), look = new THREE.Vector3(); let last = null, seen = null;
    return (t, dt) => {
      paint();
      if (t !== seen) { seen = t; for (const r of rings) if (!aus || !aus(r.mesh.userData.teil.slice(7))) r.drive(t); }
      if (!ships) return;
      tex.offset.x -= dt * 1.6; if (t === last) return; last = t;
      let k = 0;
      for (const l of lanes) for (let q = 0; q < l.n; q++) {
        const d = (t * 24 + l.phase + q * l.len / l.n) % l.len; let i = 1; while (i < l.cum.length - 1 && l.cum[i] < d) i++;
        const f = clamp((d - l.cum[i - 1]) / (l.cum[i] - l.cum[i - 1] || 1), 0, 1), a = l.pts[i - 1], b = l.pts[i];
        obj.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f + .1, a[2] + (b[2] - a[2]) * f);
        obj.lookAt(look.set(obj.position.x + b[0] - a[0], obj.position.y + b[1] - a[1], obj.position.z + b[2] - a[2]));
        obj.scale.setScalar(.34 + Math.min(.3, Math.max(0, obj.position.y - 1) * .008)); obj.updateMatrix(); ships.setMatrixAt(k++, obj.matrix);
      }
      ships.instanceMatrix.needsUpdate = true;
    };
  }

  const tore = s => ST.filter(o => o !== s).map(o => gate(s, o));            // Winkel der Bruecken-Ausfahrten eines Bereichs
  return { build, center, spares, tore, zweige: () => zweige, path: id => paths.get(id), all: () => [...paths].map(([id, pts]) => ({ id, chain: chains.get(id), pts })) };
}
