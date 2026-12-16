/* "Das Becken" - ein 64k-Intro fuer die Laborkarte. Bild (three.js + eigene Shader) und Musik entstehen hier im Browser. Keine Dateien, kein Netz.
83 Takte bei 140 BPM. Ein Becken mit Wasser, eine Kamera, die nie absetzt: 1996 als Drahtgitter, 2003 in Pixeln, 2026 in echt.
Dann ohne Schwerkraft auf den Kopf, mit Schwerkraft nach unten, Spruehnebel, Regenbogen. Am Ende Wuerfel. */
import * as THREE from '../vendor/three.module.min.js';

const BPM = 140, B = 60 / BPM, BAR = 4 * B, BARS = 83, DUR = BARS * BAR + 1.5, SR = 32000, SEND = 151;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, TAU = Math.PI * 2, hz = m => 440 * Math.pow(2, (m - 69) / 12);
const sm = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a + (b - a) * k;
const idle = () => new Promise(r => setTimeout(r));

/* Die Zeitpunkte, an denen alles haengt (Sekunden) */
const T = { y2003: 6, prompt: 11, modern: 16, off: 40, flip: 52, flipEnd: 66, on: 80, bow: 104, lens: 121.3, two: 126, end: 141.5 };
const beatOn = b => (b >= 7 && b < 19) || (b >= 25 && b < 31) || (b >= 37 && b < 49) || (b >= 53 && b < 57) || (b >= 59 && b < 64) || (b >= 66 && b < 79);
/* Szenenzeit aus Musikzeit: [Takt, Szenensekunde], monoton und weich. Daraus entstehen Zeitlupe und Zeitraffer. */
const warp = (() => {
const P = [[0, 0], [3, 6], [5, 11], [7, 16], [19, 40], [25, 52], [31, 66], [36.45, 79.5], [37, 80], [37.9, 83.3], [41.3, 87.6], [42, 89.2], [43.6, 94.5], [49, 99], [57, 110.5], [59.5, 115], [64, 121.3], [66, 126], [79, 141.5], [83, 149.3], [DUR / BAR, SEND]].map(([b, v]) => [b * BAR, v]);
const n = P.length, d = [], m = [];
for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
for (let i = 0; i < n; i++) m.push(!i ? d[0] : i === n - 1 ? d[n - 2] : 2 / (1 / d[i - 1] + 1 / d[i]));
return t => {
let i = 0; while (i < n - 2 && P[i + 1][0] < t) i++;
const h = P[i + 1][0] - P[i][0], u = clamp((t - P[i][0]) / h, 0, 1), u2 = u * u, u3 = u2 * u;
return (2 * u3 - 3 * u2 + 1) * P[i][1] + (u3 - 2 * u2 + u) * m[i] * h + (-2 * u3 + 3 * u2) * P[i + 1][1] + (u3 - u2) * m[i + 1] * h;
};
})();
const EX = warp(42 * BAR) - T.on;   // hier zerplatzt der Rest
/* Lichter, die ins Wasser schlagen */
const IMP = [9, 11, 13, 14, 15, 16, 16.5, 17, 17.5, 18, 18.5].map((b, k) => ({ t: b * BAR, s: warp(b * BAR), i: k % 6, x: Math.sin(k * 2.4 + 1) * 2.7, z: Math.cos(k * 3.7) * 1.6 }));

/* ================================================================ Musik: 140 BPM, a-Moll, alles errechnet */
export async function synth(progress = () => { }) {
const N = Math.ceil(DUR * SR), L = new Float32Array(N), R = new Float32Array(N), SL = new Float32Array(N), SR_ = new Float32Array(N), D = new Float32Array(N), V = new Float32Array(N);
let seed = 2004;
const rnd = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1;
const at = b => b * BAR, S16 = B / 4, kicks = [];
const add = (t, len, pan, fn, dly = 0, rev = 0, sc = 0) => {
const s = t * SR | 0, n = Math.min(len * SR | 0, N - s), gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4), ol = sc ? SL : L, or_ = sc ? SR_ : R;
for (let i = 0; i < n; i++) {
const v = fn(i / SR, i), j = s + i;
ol[j] += v * gl; or_[j] += v * gr; if (dly) D[j] += v * dly; if (rev) V[j] += v * rev;
}
};
const kick = (t, g) => { kicks.push(t); add(t, .4, 0, x => g * Math.tanh(1.7 * (Math.sin(TAU * (47 * x + 3.4 * (1 - Math.exp(-x * 38)))) * Math.exp(-x * 7.5) + rnd() * .35 * Math.exp(-x * 700))) * Math.min(1, x * 2000)); };
const clap = (t, g) => { let a = 0, c = 0; add(t, .3, .06, x => { const r = rnd(); a += .5 * (r - a); c += .12 * (a - c); const e = x < .03 ? Math.exp(-(x % .01) * 260) : Math.exp(-(x - .03) * 19); return g * ((a - c) * e * 2.6 + .25 * Math.sin(TAU * 190 * x) * Math.exp(-x * 28)); }, 0, .3); };
const hat = (t, g, dec, pan) => { let p = 0, q = 0; add(t, dec * 5, pan, x => { const r = rnd(), h = r - p; p = r; q += .72 * (h - q); return g * q * Math.exp(-x / dec); }, 0, .05); };
const crash = (t, g, rev = false) => { let p = 0, q = 0; add(rev ? t - 1.6 : t, rev ? 1.6 : 2.6, -.1, x => { const r = rnd(), h = r - .6 * p; p = r; q += .5 * (h - q); return g * q * (rev ? Math.pow(x / 1.6, 3) : Math.exp(-x * 1.7)); }, 0, .35); };
const tom = (t, f, g, pan) => add(t, .35, pan, x => g * Math.sin(TAU * (f * x + f * .04 * (1 - Math.exp(-x * 25)))) * Math.exp(-x * 10) * Math.min(1, x * 900), 0, .25);
const impact = (t, g) => { let a = 0; add(t, 3, 0, x => { a += .06 * (rnd() - a); return g * (Math.tanh(1.4 * Math.sin(TAU * (31 * x + 3 * (1 - Math.exp(-x * 7)))) * Math.exp(-x * 1.6)) + a * 2.2 * Math.exp(-x * 2.6)) * Math.min(1, x * 400); }, 0, .3); };
const riser = (t, len, g) => { let a = 0, c = 0, ph = 0; add(t, len, 0, x => { const u = x / len, k = .012 + .5 * u * u * u, r = rnd(); a += k * (r - a); c += k * .2 * (a - c); ph += (180 + 900 * u * u) / SR; return g * u * u * ((a - c) * 1.6 + .12 * Math.sin(TAU * ph)) * Math.min(1, (len - x) * 120); }, 0, .35); };
const down = (t, len, g) => { let a = 0, c = 0; add(t, len, 0, x => { const u = 1 - x / len, k = .012 + .5 * u * u * u, r = rnd(); a += k * (r - a); c += k * .2 * (a - c); return g * (a - c) * u * u * 1.6; }, 0, .4); };
const bass = (t, len, m, g, open = 1) => { let a = 0, c = 0, ph = 0; const f = hz(m) / SR; add(t, len, 0, x => { ph = (ph + f) % 1; const k = (.02 + .17 * Math.exp(-x * 17)) * open; a += k * (ph * 2 - 1 - a - .9 * (a - c)); c += k * (a - c); return g * Math.tanh(c * 2.1 + .75 * Math.sin(TAU * f * x * SR)) * Math.min(1, x * 500, (len - x) * 90); }, 0, 0, 1); };
// Supersaw: fuenf verstimmte Saegen je Ton, links und rechts anders verteilt
const saw = (t, len, notes, g, o0, o1, att = 4, rel = 5, dly = 0, rev = .25) => {
for (const side of [-1, 1]) {
const ph = [], inc = [];
notes.forEach((m, k) => { for (let v = 0; v < 3; v++) { ph.push((k * .37 + v * .29 + (side > 0 ? .13 : 0)) % 1); inc.push(hz(m + side * [.02, .11, -.07][v]) / SR); } });
const n = ph.length, gg = g / Math.sqrt(n);
let a = 0, c = 0;
add(t, len + 3 / rel, side * .75, x => {
let s = 0;
for (let q = 0; q < n; q++) { let p = ph[q] + inc[q]; if (p >= 1) p--; ph[q] = p; s += p; }
s = s * 2 - n;
const o = o0 + (o1 - o0) * Math.min(1, x / len);
a += o * (s - a); c += o * (a - c);
return gg * c * Math.min(1, x * att) * (x < len ? 1 : Math.exp(-(x - len) * rel));
}, dly, rev, 1);
}
};
const lead = (t, len, m, g, o = .3) => saw(t, len, [m, m + .06], g, o, o * .55, 160, 11, .42, .32);
const pluck = (t, m, g, pan, o = .3) => { let a = 0, ph = 0; const f = hz(m) / SR; add(t, .5, pan, x => { ph = (ph + f) % 1; a += (.03 + o * Math.exp(-x * 20)) * ((ph < .42 ? 1 : -.72) - a); return g * a * Math.exp(-x * 8) * Math.min(1, x * 800); }, .5, .3, 1); };
const chip = (t, len, ms, g, pan, duty = .5) => { let ph = 0; add(t, len, pan, x => { const m = ms[(x * 50 | 0) % ms.length]; ph = (ph + hz(m) / SR) % 1; return g * (ph < duty ? 1 : -1) * Math.min(1, x * 500, (len - x) * 120) * (.55 + .45 * Math.exp(-x * 5)); }, ms.length > 1 ? 0 : .3, .08); };
const click = (t, g, pan) => add(t, .02, pan, x => g * rnd() * Math.exp(-x * 500));
const bell = (t, m, g, pan = 0) => add(t, 3, pan, x => g * (Math.sin(TAU * hz(m) * x) + .4 * Math.sin(TAU * hz(m) * 2.76 * x) * Math.exp(-x * 5)) * Math.exp(-x * 1.9) * Math.min(1, x * 900), .4, .6);
const splash = (t, g, pan) => { let a = 0, c = 0; add(t, .9, pan, x => { const r = rnd(); a += .3 * (r - a); c += .04 * (a - c); return g * ((a - c) * Math.exp(-x * 6) * 1.5 + .5 * Math.sin(TAU * 520 * (x + 2.6 * x * x)) * Math.exp(-x * 24)) * Math.min(1, x * 900); }, .3, .55); };

const CH = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]], ROOT = [33, 29, 36, 31];
const BIG = [[53, 57, 60, 65], [55, 59, 62, 67], [57, 60, 64, 69], [55, 60, 64, 72]], BROOT = [29, 31, 33, 36];
const HOOK = [[[0, 3, 76], [3, 3, 76], [6, 2, 74], [8, 3, 72], [11, 3, 74], [14, 2, 76]], [[0, 3, 77], [3, 3, 76], [6, 2, 72], [8, 6, 69], [14, 2, 72]], [[0, 3, 79], [3, 3, 79], [6, 2, 76], [8, 3, 74], [11, 3, 76], [14, 2, 79]], [[0, 3, 81], [3, 3, 79], [6, 2, 74], [8, 8, 71]]];
const hook = (b0, b1, f) => { for (let b = b0; b < b1; b++) for (const [p, l, m] of HOOK[(b - b0) & 3]) f(at(b) + p * S16, l * S16 * .92, m); };
const drums = (b0, b1, g, hats = 1, claps = 1, ride = 0) => {
for (let b = b0; b < b1; b++) for (let k = 0; k < 16; k++) {
const t = at(b) + k * S16 + (k & 1 ? S16 * .09 : 0);
if (!(k & 3)) kick(at(b) + k * S16, g);
if (claps && (k === 4 || k === 12)) clap(t, .34 * g);
if (hats) { if ((k & 3) === 2) hat(t, .15 * g, .075, .22); else hat(t, [.075, .04, 0, .055][k & 3] * g, .018, -.25); }
if (ride && !(k & 1)) hat(t, .05 * g, .16, .45);
}
};
const roll = (b0, b1) => { for (let t = at(b0); t < at(b1) - .02;) { const u = (t - at(b0)) / (at(b1) - at(b0)); clap(t, .07 + .22 * u); t += u < .4 ? B / 2 : u < .75 ? B / 4 : B / 8; } };
const fill = b => [0, 1, 2, 3].forEach(k => tom(at(b) + 3 * B + k * S16, 190 - k * 32, .3, k * .3 - .45));
const groove = (b0, b1, prog, roots, g = 1, cut = .11) => {
for (let b = b0; b < b1; b++) {
const i = (b - b0) & 3, c = prog[i], r = roots[i];
saw(at(b), BAR * .96, [...c, c[0] + 12], .15 * g, cut, cut * .8, 30, 7);
for (let k = 0; k < 16; k++) if (k & 3) bass(at(b) + k * S16, S16 * .94, r + (k === 15 || k === 7 ? 12 : 0), ((k & 3) === 2 ? .34 : .21) * g);
}
};
const arp = (b0, b1, prog, g, o0, o1) => {
for (let b = b0; b < b1; b++) { const c = prog[(b - b0) & 3], pat = [0, 1, 2, 1, 2, 0, 2, 1]; for (let k = 0; k < 16; k++) if ((k * 3 + b) % 8 < 6) pluck(at(b) + k * S16, c[pat[k & 7]] + (k & 4 ? 24 : 12), g, k & 1 ? .45 : -.45, o0 + (o1 - o0) * (b - b0 + k / 16) / (b1 - b0)); }
};
const step = async p => { progress(p); await idle(); };

// ---- 0-7: dieselbe Melodie 1996, 2003, dann der Satz
hook(0, 3, (t, l, m) => chip(t, l, [m], .075, .25, .25));
for (let b = 0; b < 3; b++) for (let k = 0; k < 16; k++) { if (!(k & 1)) chip(at(b) + k * S16, S16 * 1.6, [ROOT[b] + 12 + (k & 4 ? 12 : 0)], .09, -.3); if ((k & 3) === 0) hat(at(b) + k * S16, .08, .03, 0); if (k === 4 || k === 12) hat(at(b) + k * S16, .16, .06, 0); }
for (let b = 3; b < 5; b++) { const c = CH[b - 3]; saw(at(b), BAR, c, .12, b === 3 ? .012 : .035, b === 3 ? .035 : .09, 6); for (let k = 0; k < 16; k += 2) hat(at(b) + k * S16, k & 2 ? .08 : .04, .03, .2); kick(at(b), .5); kick(at(b) + 2 * B, .5); }
hook(3, 5, (t, l, m) => pluck(t, m, .14, 0, .12));
for (let t = at(5) + .15, k = 0; k < 24; k++, t += .06 + .06 * (rnd() + 1) * .5) click(t, .13 + .05 * rnd(), -.15);
saw(at(5), 2 * BAR, CH[0], .13, .008, .12, 1);
riser(at(5), 2 * BAR, .34); roll(6.25, 7); crash(at(7), .2, true);
await step(.1);

// ---- 7-19: das Becken, voller Groove, die Lichter schlagen ein
impact(at(7), .55); crash(at(7), .3);
drums(7, 19, .85);
groove(7, 11, CH, ROOT, .9, .075); groove(11, 15, CH, ROOT, 1, .1); groove(15, 19, CH, ROOT, 1, .13);
arp(7, 11, CH, .075, .08, .22);
hook(11, 19, (t, l, m) => lead(t, l, m - 12, .2, .2));
fill(10); fill(14); fill(18); crash(at(11), .22); crash(at(15), .22);
IMP.forEach(e => splash(e.t, .42, e.x / 4));
await step(.26);

// ---- 19-31: ohne Gewicht: erst schweben, dann baut es wieder auf
impact(at(19), .38); down(at(19), 3, .3); crash(at(19), .2);
for (let b = 19; b < 25; b++) { const c = CH[(b - 19) & 3]; saw(at(b), BAR, [...c, c[0] + 12], .17, .012 + (b - 19) * .012, .024 + (b - 19) * .012, 5, 3, 0, .5); bass(at(b), BAR * .9, ROOT[(b - 19) & 3], .3, .35); if (b >= 22) for (let k = 2; k < 16; k += 4) hat(at(b) + k * S16, .1, .06, .2); }
arp(19, 25, CH, .07, .03, .2);
riser(at(23), 2 * BAR, .26); roll(24.25, 25); crash(at(25), .2, true);
impact(at(25), .42); crash(at(25), .25);
for (let b = 25; b < 31; b++) {
kick(at(b), .72); kick(at(b) + 2 * B, .72); clap(at(b) + 2 * B, .32);
for (let k = 0; k < 16; k++) { if (k % 3 === 0) bass(at(b) + k * S16, S16 * 2, ROOT[(b - 25) & 3], .28, .7); hat(at(b) + k * S16, k & 1 ? .03 : .07, .02, -.2); }
saw(at(b), BAR * .96, CH[(b - 25) & 3], .14, .045 + (b - 25) * .012, .06 + (b - 25) * .012, 12, 5);
if (b & 1) fill(b);
}
arp(25, 31, CH, .085, .1, .32);
riser(at(29), 2 * BAR, .28);
await step(.42);

// ---- 31-37: auf dem Kopf, Atem anhalten
crash(at(31), .25); impact(at(31), .3);
for (let b = 31; b < 36; b++) { const c = CH[(b - 31) & 3]; saw(at(b), BAR, [...c, c[0] + 12], .16, .025, b < 34 ? .035 : .05 + (b - 34) * .06, 5, 4, 0, .55); add(at(b), .9, 0, x => .32 * Math.sin(TAU * 42 * x) * Math.exp(-x * 6) * Math.min(1, x * 300)); }
hook(31, 35, (t, l, m) => bell(t, m + 12, .07, (m & 1) - .5));
riser(at(32.5), 4 * BAR, .42); roll(34.5, 36.5);
crash(at(37), .26, true);
await step(.5);

// ---- 37-49: Drop. Alles faellt
impact(at(37), .95); crash(at(37), .42); down(at(37), 3.5, .3);
drums(37, 49, 1, 1, 1);
groove(37, 45, CH, ROOT, 1.1, .17); groove(45, 49, CH, ROOT, 1.15, .21);
hook(37, 45, (t, l, m) => lead(t, l, m, .3, .32));
hook(45, 49, (t, l, m) => { lead(t, l, m, .27, .38); lead(t, l, m + 12, .11, .42); });
riser(at(40.5), 1.5 * BAR, .3); impact(at(42), .9); crash(at(42), .42); down(at(42), 3, .34);
fill(40); fill(44); fill(48); crash(at(45), .28);
await step(.64);

// ---- 49-57: Sonne im Nebel, weit
crash(at(49), .3); impact(at(49), .45); down(at(49), 4, .25);
for (let b = 49; b < 57; b++) { const i = (b - 49) & 3; saw(at(b), BAR, [...BIG[i], BIG[i][0] + 12, BIG[i][1] + 12], .22, .06, .09, 5, 2.5, 0, .55); bass(at(b), BAR * .95, BROOT[i], .3, .45); if (b >= 53) { kick(at(b), .65); kick(at(b) + 2 * B, .65); clap(at(b) + 2 * B, .26); } }
arp(51, 57, BIG, .07, .08, .34);
hook(49, 57, (t, l, m) => bell(t, m, .055, (m & 1) - .5));
riser(at(55), 2 * BAR, .3); roll(56.25, 57); crash(at(57), .22, true);

// ---- 57-66: Regenbogen, dann in den Tropfen
impact(at(57), .65); crash(at(57), .36);
for (let b = 57; b < 64; b++) { const i = (b - 57) & 3; saw(at(b), BAR, [...BIG[i], BIG[i][0] + 12, BIG[i][2] + 12], .25, .13, .17, 12, 2.5, 0, .5); if (b < 59) bass(at(b), BAR * .95, BROOT[i], .3, .6); }
drums(59, 64, .9, 1, 1, 1); groove(59, 64, BIG, BROOT, .8, .09);
hook(57, 64, (t, l, m) => { lead(t, l, m, .22, .36); lead(t, l, m + 12, .08, .42); });
crash(at(61), .25); fill(63);
for (let b = 64; b < 66; b++) saw(at(b), BAR, CH[0], .16, .03 + (b - 64) * .06, .09 + (b - 64) * .09, 6, 5);
for (let k = 0; k < 16; k++) pluck(at(64) + k * B / 2, 64 + [0, 3, 7, 12][k & 3] + (k >> 2) * 5, .09, k & 1 ? .5 : -.5, .25);
riser(at(64), 2 * BAR, .42); roll(65, 66); crash(at(66), .26, true);
await step(.78);

// ---- 66-79: Wuerfel, volle Energie
impact(at(66), .85); crash(at(66), .4);
drums(66, 79, 1, 1, 1, 1);
groove(66, 70, CH, ROOT, 1.15, .19); groove(70, 74, CH, ROOT, 1.15, .22); groove(74, 79, [...CH], ROOT, 1.2, .24);
hook(66, 79, (t, l, m) => { lead(t, l, m, .28, .38); chip(t, l, [m + 12], .032, .5, .25); });
arp(70, 79, CH, .055, .25, .4);
for (const b of [70, 74, 78]) { fill(b - 1); crash(at(b), .28); }
riser(at(77), 2 * BAR, .28);

// ---- 79-83: Schluss
impact(at(79), .85); crash(at(79), .42); kick(at(79), 1);
saw(at(79), 3.2 * BAR, [48, 55, 60, 64, 67, 72], .3, .16, .012, 60, .9, .2, .6);
[76, 79, 84, 88].forEach((m, k) => bell(at(79.5) + k * B, m, .09, k / 2 - .75));
bell(at(81.5), 96, .08);
await step(.86);

// ---- Summe: Sidechain, Echo, Hall, die Stille vor dem Sturz, weiche Begrenzung
kicks.sort((a, b) => a - b);
const duck = new Float32Array(N).fill(1);
for (const t of kicks) { const s = t * SR | 0; for (let i = 0, n = .42 * SR | 0; i < n && s + i < N; i++) duck[s + i] = 1 - .72 * Math.exp(-i / (.105 * SR)) * Math.min(1, i / 40 + .3); }
for (let i = 0; i < N; i++) { L[i] += SL[i] * duck[i]; R[i] += SR_[i] * duck[i]; }
const dn = B * .75 * SR | 0, a = SL, b2 = SR_; a.fill(0); b2.fill(0);
for (let i = dn; i < N; i++) { a[i] = D[i - dn] + b2[i - dn] * .4; b2[i] = a[i - dn] * .4; L[i] += a[i] * .3; R[i] += b2[i] * .3 + a[i] * .05; }
await step(.91);
for (const [out, off] of [[L, 0], [R, 29]]) {
const combs = [1130, 1173, 1082, 1032].map(n => ({ b: new Float32Array(n + off), i: 0, lp: 0 })), aps = [403, 247].map(n => ({ b: new Float32Array(n + off), i: 0 }));
for (let i = 0; i < N; i++) {
const x = V[i] * .09 + 1e-18; let y = 0;
for (const c of combs) { const o = c.b[c.i]; c.lp = o * .6 + c.lp * .4; c.b[c.i] = x + c.lp * .86; if (++c.i === c.b.length) c.i = 0; y += o; }
for (const p of aps) { const o = p.b[p.i]; p.b[p.i] = y + o * .5; if (++p.i === p.b.length) p.i = 0; y = o - y; }
out[i] += y * .5;
}
await step(off ? .98 : .95);
}
let hx = 0, hy = 0, kx = 0, ky = 0;
for (let i = 0; i < N; i++) {
const t = i / SR, gate = 1 - .985 * sm(at(36.5), at(36.56), t) * (1 - sm(at(36.985), at(37), t)), f = Math.min(1, (DUR - t) / 3.2) * gate * .93;
hy = .9975 * (hy + L[i] - hx); hx = L[i]; ky = .9975 * (ky + R[i] - kx); kx = R[i];
L[i] = Math.tanh(hy * .78) * f; R[i] = Math.tanh(ky * .78) * f;
}
progress(1);
return [L, R];
}

/* ================================================================ Ablauf der Szene, alles nur eine Funktion der Zeit */
const BW = 4, BH = 1.5, BD = 2.5, WTOP = 1.12;          // halbe Beckenmasse, Wasserspiegel
const Y0 = 2.05, Y1 = 165;                              // Beckenhoehe am Boden / in der Luft
const basinY = t => mix(Y0, Y1, Math.pow(sm(T.off + .6, T.flip + 3, t), 1.35)) + Math.sin(t * .9) * .25 * sm(T.off, T.flip, t);
const flipA = t => Math.PI * sm(T.flip, T.flipEnd, t);
const FALL = (() => {   // Fallweg: erst schwer, dann bremst der Luftwiderstand den zerreissenden Koerper
const a = new Float32Array(3600); let s = 0, v = 0;
for (let i = 0; i < a.length; i++) { a[i] = s; const tau = i / 50, vt = 7.8 * Math.exp(-Math.max(0, tau - 9.2) * .16) + .25; v += (vt - v) * (1 - Math.exp(-.02 * (tau < 9.2 ? .75 : 1.8))); s += v / 50; }
return a;
})();
const fallen = tau => { const x = clamp(tau * 50, 0, FALL.length - 2), i = x | 0; return mix(FALL[i], FALL[i + 1], x - i); };
const waterY = t => basinY(T.on) + .2 - fallen(t - T.on);

const DA = 3.1, SUNAZ = 6.76 + DA;
// Kamera: [Szenenzeit, Umlaufwinkel, Abstand, Neigung in Grad, Blickpunkt hoeher]
const KEYS = [[-8, -.5, 19, 26, 0], [0, .15, 17.5, 25, 0], [16, 1.5, 14.5, 25, 0], [20, 2.35, 8.6, 15, -.2], [24, 3.25, 15, 31, 0], [28, 3.95, 7.9, 9, 0], [32, 5.2, 16.5, 19, 0], [36, 5.95, 9.2, 22, 0], [40, 6.55, 15, 10, 0], [45, 7.05, 10.5, -7, 0],
[52, 4.4 + DA, 19, 3, 0], [59, 5.05 + DA, 17.5, -22, 0], [66, 5.65 + DA, 15, -40, -.4], [73, 6.3 + DA, 10.5, -53, -.6], [78.6, 6.8 + DA, 14, -37, -1], [80, 6.95 + DA, 16, -28, -1.5], [83.3, 7.2 + DA, 11.5, -15, -.6], [87.5, 7.55 + DA, 14.5, -5, -.3], [89.2, 7.7 + DA, 11, 2, 0], [94, 8.15 + DA, 29, 4, 1], [100, 9.3 + DA, 46, -6, 8],
[107.5, 10.15 + DA, 60, -9, 14], [115.3, SUNAZ + TAU - .13, 90, -2, 23], [122, SUNAZ + TAU + .13, 95, -1, 25], [127, SUNAZ + TAU + .4, 93, 0, 25], [134, SUNAZ + TAU + 1, 90, 1, 25]];
function key(t, c) {
let i = 1; while (i < KEYS.length - 3 && KEYS[i + 1][0] < t) i++;
const p0 = KEYS[i - 1], p1 = KEYS[i], p2 = KEYS[i + 1], p3 = KEYS[i + 2], h = p2[0] - p1[0], u = clamp((t - p1[0]) / h, 0, 1);
const m1 = (p2[c] - p0[c]) / (p2[0] - p0[0]) * h, m2 = (p3[c] - p1[c]) / (p3[0] - p1[0]) * h, u2 = u * u, u3 = u2 * u;
return (2 * u3 - 3 * u2 + 1) * p1[c] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2[c] + (u3 - u2) * m2;
}
const LCOL = [[1, .12, .45], [.1, .75, 1], [1, .62, .08], [.45, .2, 1], [.15, 1, .5], [1, .3, .1]];
function lightPos(i, t, out) {
const a = t * (.42 + .07 * i) * (i & 1 ? -1 : 1) + i * 1.9, r = 6.3 + 1.6 * Math.sin(t * .31 + i * 2.1);
out.set(Math.cos(a) * r, basinY(t) + 1.3 + 2.3 * Math.sin(t * (.5 + .06 * i) + i * 1.3), Math.sin(a) * r * .85);
for (const e of IMP) if (e.i === i && t > e.s - 1.3 && t < e.s + 1.3) {
const w = sm(e.s - 1.25, e.s, t) * (1 - sm(e.s + .1, e.s + 1.25, t));
out.x = mix(out.x, e.x, w); out.z = mix(out.z, e.z, w); out.y = mix(out.y, basinY(t) + WTOP - .2, w * w) + Math.sin(w * Math.PI) * 1.6;
}
return out;
}

/* ================================================================ Shader-Bausteine */
const COMMON = `
precision highp sampler3D;
uniform float uT,uDay,uStorm;uniform vec3 uSun;uniform vec3 uLP[6],uLC[6];uniform sampler3D uN;
float nz(vec3 p){return texture(uN,p).r;}
vec3 sky(vec3 d){
float y=d.y,s=max(dot(d,uSun),0.);
vec3 night=mix(vec3(.030,.030,.078),vec3(.004,.006,.022),pow(max(y,0.),.5));
night+=vec3(.20,.055,.22)*exp(-abs(y)*7.)+vec3(.02,.09,.16)*exp(-abs(y-.18)*5.);
vec3 day=mix(vec3(.66,.56,.52),vec3(.075,.19,.47),pow(max(y,0.),.42));
day=mix(day,vec3(1.,.58,.30),exp(-abs(y)*6.)*(.35+.65*s*s));
day+=vec3(1.,.55,.22)*pow(s,8.)*.55;
vec3 c=mix(night,day,uDay);
if(y>-.02){
vec2 q=d.xz/(y+.09);
float cl=smoothstep(.5,.74,nz(vec3(q*.045+vec2(uT*.0016,0.),.37))*.8+nz(vec3(q*.17,.71))*.28)*smoothstep(-.02,.16,y);
vec3 cc=mix(vec3(.055,.035,.10),mix(vec3(.72,.58,.6),vec3(1.25,.78,.5),s*s),uDay);
vec3 g=d*240.,id=floor(g),f=fract(g)-.5;
float r=fract(sin(dot(id,vec3(127.1,311.7,74.7)))*43758.5453);
c+=step(.993,r)*smoothstep(.45,.08,length(f))*(1.-uDay)*(1.-cl)*(1.1+.7*sin(uT*2.+r*90.))*smoothstep(.02,.2,y);
c=mix(c,cc,cl*.72);
}
c*=1.-uStorm*.72*smoothstep(-.1,.75,dot(normalize(d.xz+1e-5),-normalize(uSun.xz)));
c+=vec3(1.,.78,.5)*(smoothstep(.99955,.99985,s)*26.+pow(s,500.)*3.)*smoothstep(-.01,.03,y)*uDay;
return c;}
vec3 glow(vec3 p,vec3 d){
vec3 c=vec3(0);
for(int i=0;i<6;i++){vec3 l=uLP[i]-p;float b=dot(l,d);if(b>0.){float q=max(dot(l,l)-b*b,0.);c+=uLC[i]*(exp(-q*9.)*7.+.11/(1.+q*1.1));}}
return c;}
vec3 lit(vec3 p,vec3 n){
vec3 c=vec3(0);
for(int i=0;i<6;i++){vec3 l=uLP[i]-p;float q=dot(l,l);c+=uLC[i]*max(dot(n,l*inversesqrt(q)),0.)*5./(3.+q);}
return c;}
`;
const VSW = `varying vec3 vW,vN,vL;
void main(){vL=position;vN=mat3(modelMatrix)*normal;vec4 w=modelMatrix*vec4(position,1);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;

const WATER_V = `uniform float uT,uWob,uAmp;uniform vec4 uImp[4];varying vec3 vW,vN,vL;
float wave(vec2 p,float t){
return .085*sin(p.x*1.15+t*1.7)+.062*sin(dot(p,vec2(.55,1.35))-t*2.1)+.04*sin(dot(p,vec2(-1.7,1.9))+t*2.9)+.026*sin(dot(p,vec2(2.9,.8))-t*3.7);}
void main(){vec3 p=position;vL=p;
float top=smoothstep(${(WTOP - .02).toFixed(2)},${WTOP.toFixed(2)},p.y);
float edge=(1.-smoothstep(${(BW - .5).toFixed(1)},${BW.toFixed(1)},abs(p.x))*.7)*(1.-smoothstep(${(BD - .5).toFixed(1)},${BD.toFixed(1)},abs(p.z))*.7);
float j=.5*sin(p.x*.85+uT*1.35)*sin(p.z*1.1-uT*1.05)+.32*sin(p.x*1.7-uT*1.8+p.z*.6)+.3*cos(length(p.xz)*1.6-uT*2.2);
float rg=0.;for(int i=0;i<4;i++){vec4 m=uImp[i];float r=length(p.xz-m.xy);rg+=m.w*exp(-m.z*1.05)*sin(r*3.4-m.z*9.)*exp(-abs(r-m.z*2.6)*.85);}
p.y+=top*edge*(wave(p.xz,uT)*(uAmp+uWob*.8)+rg+uWob*(j*.62+.28));
vN=normal;
vec4 w=modelMatrix*vec4(p,1);vW=w.xyz;vL=p;gl_Position=projectionMatrix*viewMatrix*w;}`;
const WATER_F = COMMON + `
uniform float uWob,uAmp;uniform vec4 uImp[4];uniform mat4 modelMatrix;varying vec3 vW,vN,vL;
vec2 wgrad(vec2 p,float t){
vec2 g=.085*cos(p.x*1.15+t*1.7)*vec2(1.15,0.)+.062*cos(dot(p,vec2(.55,1.35))-t*2.1)*vec2(.55,1.35)+.04*cos(dot(p,vec2(-1.7,1.9))+t*2.9)*vec2(-1.7,1.9)+.026*cos(dot(p,vec2(2.9,.8))-t*3.7)*vec2(2.9,.8);
g+=.016*cos(dot(p,vec2(5.1,3.3))+t*4.6)*vec2(5.1,3.3)+.011*cos(dot(p,vec2(-4.2,7.4))-t*5.3)*vec2(-4.2,7.4)+.007*cos(dot(p,vec2(9.3,-6.1))+t*6.4)*vec2(9.3,-6.1);
g*=uAmp+uWob*.8;
for(int i=0;i<4;i++){vec4 m=uImp[i];vec2 dv=p-m.xy;float r=length(dv)+1e-4;g+=dv/r*m.w*exp(-m.z*1.05)*3.4*cos(r*3.4-m.z*9.)*exp(-abs(r-m.z*2.6)*.85);}
float e=.06;
#define J(q) (.5*sin((q).x*.85+t*1.35)*sin((q).y*1.1-t*1.05)+.32*sin((q).x*1.7-t*1.8+(q).y*.6)+.3*cos(length(q)*1.6-t*2.2))
g+=uWob*.62*vec2(J(p+vec2(e,0.))-J(p-vec2(e,0.)),J(p+vec2(0.,e))-J(p-vec2(0.,e)))/(2.*e);
return g;}
float caust(vec2 uv,float t){
vec2 p=mod(uv*6.2832,6.2832)-250.,i=p;float c=1.;
for(int n=0;n<3;n++){float tt=t*(1.-3.5/float(n+1));i=p+vec2(cos(tt-i.x)+sin(tt+i.y),sin(tt-i.y)+cos(tt+i.x));c+=1./length(vec2(p.x/(sin(i.x+tt)/.005),p.y/(cos(i.y+tt)/.005)));}
c=1.17-pow(c/3.,1.4);return clamp(pow(abs(c),7.),0.,2.5);}
void main(){
mat3 M=mat3(modelMatrix);
vec3 nl=vN;
bool top=vN.y>.5;
if(top){vec2 g=wgrad(vL.xz,uT);nl=normalize(vec3(-g.x,1.,-g.y));}
vec3 N=normalize(M*nl),V=normalize(cameraPosition-vW);
if(dot(N,V)<0.)N=normalize(N+V*(.05-dot(N,V)));
float F=.02+.98*pow(1.-max(dot(N,V),0.),5.);
vec3 rr=reflect(-V,N);
vec3 refl=sky(rr)*1.25+glow(vW,rr);
vec3 rd=refract(-V,N,.752);
vec3 ld=transpose(M)*rd;
vec3 lo=clamp(vL,vec3(-${BW}.,-${BH},-${BD}),vec3(${BW}.,${WTOP},${BD}));
vec3 bb=mix(vec3(-${BW}.,-${BH},-${BD}),vec3(${BW}.,${WTOP},${BD}),step(vec3(0),ld));
vec3 tt=(bb-lo)/(ld+vec3(1e-5));
float len=max(min(tt.x,min(tt.y,tt.z)),0.);
vec3 ex=lo+ld*len,wx=vW+rd*len;
vec3 back;
float day=.25+.75*uDay;
if(ex.y<-${(BH - .02).toFixed(2)}){
vec2 uv=ex.xz;
vec2 ti=abs(fract(uv*2.2)-.5);float grout=smoothstep(.43,.48,max(ti.x,ti.y));
float var_=fract(sin(dot(floor(uv*2.2),vec2(12.9,78.2)))*43758.5);
vec3 tile=mix(vec3(.02,.20,.30)+var_*vec3(.0,.09,.12),vec3(.30,.42,.46),grout);
vec3 up=M*vec3(0,1,0);
vec3 L=lit(wx,up)+vec3(.16,.30,.42)*day+vec3(.07,.13,.2);
float ca=caust(uv*.19,uT*.55);
back=tile*L*1.5+ca*(L*.75+vec3(.05,.16,.2));
}else back=sky(rd)*.55+glow(wx,rd)*.8+vec3(.0,.035,.055);
vec3 ab=exp(-len*vec3(.30,.085,.055));
vec3 refr=back*ab+(1.-ab)*(vec3(.006,.085,.125)+lit(vW,N)*vec3(.06,.14,.17)+uDay*vec3(.0,.09,.12));
vec3 c=mix(refr,refl,F);
for(int i=0;i<6;i++){vec3 l=normalize(uLP[i]-vW),h=normalize(l+V);c+=uLC[i]*pow(max(dot(N,h),0.),260.)*9.;}
c+=vec3(1.,.8,.55)*pow(max(dot(N,normalize(uSun+V)),0.),300.)*14.*uDay;
gl_FragColor=vec4(c,1);}`;

const GLASS_F = COMMON + `
varying vec3 vW,vN,vL;
void main(){
if(abs(vN.x)+abs(vN.z)<.01&&vL.y>0.)discard;
vec3 N=normalize(vN),V=normalize(cameraPosition-vW);if(dot(N,V)<0.)N=-N;
float F=.04+.96*pow(1.-max(dot(N,V),0.),5.);
vec3 rr=reflect(-V,N);
vec3 c=(sky(rr)*1.3+glow(vW,rr))*F+lit(vW,N)*.012;
float a=.035+F*.35;
gl_FragColor=vec4(c+vec3(.01,.025,.035),a);}`;

const METAL_F = COMMON + `
varying vec3 vW,vN,vL;
void main(){
vec3 N=normalize(vN),V=normalize(cameraPosition-vW),rr=reflect(-V,N);
float F=.55+.45*pow(1.-max(dot(N,V),0.),5.);
vec3 gold=vec3(1.,.70,.32);
vec3 c=(sky(rr)*1.6+glow(vW,rr)*.9+vec3(.035,.022,.012))*gold*F+lit(vW,N)*gold*.3;
gl_FragColor=vec4(c,1);}`;

const GROUND_F = COMMON + `
uniform float uBY;varying vec3 vW,vN,vL;
void main(){
vec3 p=vW,V=normalize(cameraPosition-p);
float dist=length(cameraPosition-p),r=length(p.xz);
float n1=nz(vec3(p.xz*.0011,.13)),n2=nz(vec3(p.xz*.0062,.53)),n3=nz(vec3(p.xz*.031,.83));
vec2 h=vec2(nz(vec3(p.xz*.0062+vec2(.006,0),.53))-n2,nz(vec3(p.xz*.0062+vec2(0,.006),.53))-n2);
vec3 N=normalize(vec3(-h.x*5.,1.,-h.y*5.));
vec2 f=floor(p.xz*.012+n2*2.2);float pick=fract(sin(dot(f,vec2(12.99,78.23)))*43758.5);
vec3 land=mix(vec3(.035,.075,.03),vec3(.17,.15,.05),pick);
land=mix(land,vec3(.02,.05,.035),smoothstep(.45,.62,n1));
land*=.6+.8*n3;
float water=smoothstep(.43,.40,n1);
vec3 amb=mix(vec3(.05,.055,.12),vec3(.55,.52,.55),uDay);
vec3 c=land*(amb+vec3(1.3,.95,.6)*max(dot(N,uSun),0.)*uDay*1.6);
vec3 rr=reflect(-V,vec3(0,1,0));
float F=.03+.97*pow(1.-max(V.y,0.),5.);
c=mix(c,sky(rr)*.85+vec3(.0,.01,.02),water*(.35+.65*F));
/* der nasse Steinplatz unter dem Becken */
float plaza=1.-smoothstep(26.,32.,r);
if(plaza>0.){
vec2 g=abs(fract(p.xz*.42)-.5);float seam=smoothstep(.465,.495,max(g.x,g.y));
float wet=smoothstep(.35,.65,nz(vec3(p.xz*.021,.21)));
vec3 rip=normalize(vec3((n3-.5)*.05,1.,(nz(vec3(p.xz*.031,.31))-.5)*.05));
vec3 pr=reflect(-V,rip);
vec3 st=vec3(.028,.030,.040)*(1.-seam*.6)*(.7+.6*n3);
vec3 s=st+lit(p,vec3(0,1,0))*(st*3.+.012)+(sky(pr)*1.2+glow(p,pr)*.9)*F*(.25+.75*wet)+glow(p,pr)*.16*wet;
float sh=1.-.7*exp(-dot(p.xz*vec2(.2,.3),p.xz*vec2(.2,.3))-max(uBY-2.,0.)*.08);
c=mix(c,s*sh,plaza);
}
vec3 hd=normalize(vec3(-V.x,.015,-V.z));
c=mix(c,sky(hd),1.-exp(-dist*.00042));
gl_FragColor=vec4(c,1);}`;

const SKY_V = `varying vec3 vD;uniform mat4 uIP,uCW;
void main(){vec4 v=uIP*vec4(position.xy,1,1);vD=mat3(uCW)*(v.xyz/v.w);gl_Position=vec4(position.xy,1,1);}`;
const SKY_F = COMMON + `varying vec3 vD;void main(){gl_FragColor=vec4(sky(normalize(vD)),1);}`;

const ORB_V = `attribute vec4 aP;attribute vec4 aC;varying vec2 vU;varying vec4 vC;
void main(){vU=position.xy;vC=aC;vec4 v=viewMatrix*vec4(aP.xyz,1);v.xy+=position.xy*aP.w;gl_Position=projectionMatrix*v;}`;
const ORB_F = `varying vec2 vU;varying vec4 vC;
void main(){float r=dot(vU,vU);if(r>1.)discard;float a=exp(-r*38.)*3.6+exp(-r*5.)*.24;a*=(1.-r);gl_FragColor=vec4((vC.rgb+exp(-r*90.)*2.)*a*vC.a,0);}`;

/* der fallende Wasserkoerper: Abstandsfeld, das von unten und aussen aufreisst */
const BLOB_F = COMMON + `
uniform float uTau,uEx;uniform vec3 uC,uHalf;uniform mat4 uVP;varying vec3 vW;
float box(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float body(vec3 p){
float tau=uTau;
vec3 q=p;q.y/=1.+tau*.05;
float k=smoothstep(1.4,7.5,tau);
float wob=nz(q*.045+vec3(0,-tau*.012,.2))-.5;
float fine=nz(q*.16+vec3(.4,-tau*.045,0))-.5;
float d=box(q,vec3(${BW}.,${((BH + WTOP) / 2).toFixed(3)},${BD}),.12+k*.75)+wob*(.55+k*3.6)+fine*(.12+k*1.5);
float n=nz(p*vec3(.078,.038,.078)+vec3(.1,-tau*.022,.6))*.64+nz(p*vec3(.24,.1,.24)+vec3(.7,-tau*.06,.3))*.36;
float e=(tau-4.3)/13.5+k*(-.16*q.y/1.4+.05*length(q.xz)/3.)+.75*smoothstep(uEx-.15,uEx+1.,tau);
return max(d,(mix(.12,.72,e)-n)*2.6);}
void main(){
vec3 ro=cameraPosition,rd=normalize(vW-ro);
vec3 inv=1./rd,t0=(uC-uHalf-ro)*inv,t1=(uC+uHalf-ro)*inv,tn=min(t0,t1),tx=max(t0,t1);
float a=max(max(tn.x,max(tn.y,tn.z)),0.),b=min(tx.x,min(tx.y,tx.z));
if(b<=a)discard;
float t=a,d=1.;bool hit=false;
for(int i=0;i<64;i++){
d=body(ro+rd*t-uC);
if(d<.012){hit=true;break;}
t+=max(d*.55,.035);
if(t>b)break;}
if(!hit)discard;
vec3 p=ro+rd*t,q=p-uC;
vec2 h=vec2(1,-1)*.035;
vec3 N=normalize(h.xyy*body(q+h.xyy)+h.yyx*body(q+h.yyx)+h.yxy*body(q+h.yxy)+h.xxx*body(q+h.xxx));
N=normalize(N+(vec3(nz(q*.33+vec3(0,-uTau*.2,0)),nz(q*.33+vec3(.3,-uTau*.2,.5)),nz(q*.33+vec3(.6,-uTau*.2,.1)))-.5)*.55);
vec3 V=-rd;if(dot(N,V)<0.)N=normalize(N+V*(.03-dot(N,V)));
float nv=max(dot(N,V),0.),F=.025+.975*pow(1.-nv,5.);
vec3 rr=reflect(rd,N),tr=refract(rd,N,.82);
float thick=.15;
vec3 pi=q+tr*.5;
for(int i=0;i<6;i++){float s=body(pi);if(s>.05)break;float st=max(-s,.3);thick+=st;pi+=tr*st;}
vec3 ab=exp(-thick*vec3(.36,.10,.065));
vec3 env=sky(tr);
vec3 inside=env*ab*1.15+(1.-ab)*(vec3(.008,.11,.16)*(.6+1.6*uDay)+glow(p,tr)*.2);
float s=max(dot(rd,uSun),0.);
inside+=vec3(.25,.85,.8)*pow(s,5.)*exp(-thick*.35)*1.5*uDay;
vec3 c=mix(inside,sky(rr)*1.35+glow(p,rr),F);
c+=vec3(1.,.82,.6)*pow(max(dot(rr,uSun),0.),120.)*16.*uDay;
c+=pow(1.-nv,3.)*mix(vec3(.10,.22,.32),vec3(.5,.55,.55),uDay);
vec4 cp=uVP*vec4(p,1);gl_FragDepth=clamp(cp.z/cp.w*.5+.5,0.,1.);
gl_FragColor=vec4(c,1);}`;

const SPECTRUM = `
vec3 spec(float x){ /* 0 violett .. 1 rot */
vec3 c=exp(-pow((vec3(x)-vec3(.86,.53,.2))/vec3(.24,.23,.21),vec3(2.)));
c.r+=.35*exp(-pow(x/.12,2.));
return c*smoothstep(-.12,.06,x)*smoothstep(1.14,.94,x);}
vec3 bow(vec3 rd,vec3 sun){
float a=degrees(acos(clamp(dot(rd,-sun),-1.,1.)));
vec3 c=spec((a-39.6)/3.1)*1.0+spec((53.6-a)/4.)*.28;
c+=vec3(.07,.075,.085)*smoothstep(41.,30.,a);
c+=spec((a-37.6)/2.)*.16;
return c;}`;
const DROP_V = COMMON + SPECTRUM + `
uniform float uTau,uBow,uRes,uEx;uniform vec3 uC;attribute vec4 aR;attribute vec3 aH;varying vec2 vU;varying vec4 vC;varying vec3 vV,vB;
void main(){
float tau=uTau;
vec3 q=aH*vec3(${BW}.,${((BH + WTOP) / 2).toFixed(3)},${BD});
vec3 q2=q;q2.y*=1.+tau*.05;
float n=nz(q2*vec3(.078,.038,.078)+vec3(.1,-tau*.022,.6))*.64+nz(q2*vec3(.24,.1,.24)+vec3(.7,-tau*.06,.3))*.36;
float k=smoothstep(1.4,7.5,tau);
float birth=4.3+13.5*((n-.12)/.6-k*(-.16*q.y/1.4+.05*length(q.xz)/3.))-.7+aR.w*1.4;
birth=min(max(birth,3.2+aR.w*2.5),uEx+aR.w*.4);
float early=step(.93,aR.z);
birth=mix(birth,2.6+aR.x*3.,early*step(.3,abs(aH.y)));
float age=tau-birth;
if(age<0.){gl_Position=vec4(2,2,2,1);return;}
float kd=1.1+aR.x*2.2,vt=.55+aR.y*aR.y*2.6;
float up=vt*(age-(1.-exp(-kd*age))/kd)*exp(-age*.045);
vec2 out2=normalize(aH.xz+(aR.xy-.5)*.7+1e-3);
float spread=(1.-exp(-age*.32))*(2.+aR.z*aR.z*17.);
vec3 p=uC+q2+vec3(out2.x*spread,up,out2.y*spread);
p+=vec3(sin(age*.8+aR.x*40.),sin(age*.6+aR.y*40.)*.6,cos(age*.7+aR.z*40.))*min(age,4.)*.35;
p.y-=max(age-8.,0.)*.12*(.5+aR.x);
float bx=max(tau-uEx,0.);
p+=normalize(q2+(aR.xyw-.5)*3.)*vec3(10.,7.,10.)*(1.-exp(-bx*1.7))*(.25+aR.w);
float size=(.022+.075*aR.y*aR.y)*(.45+.55*exp(-age*.12))*(1.+early*.5);
vec4 v=viewMatrix*vec4(p,1);
float dz=max(-v.z,.5),minSz=dz*1.5/uRes;
float fade=1.;
if(size<minSz){fade=max(size/minSz,.3);size=minSz;}
float st=1.+2.4*exp(-age*.5);
vec2 upS=(viewMatrix*vec4(0,1,0,0)).xy;float ul=length(upS);upS=ul>.05?upS/ul:vec2(0,1);
st=mix(1.,st,ul);
v.xy+=(vec2(upS.y,-upS.x)*position.x+upS*position.y*st)*size;
gl_Position=projectionMatrix*v;
vU=position.xy;
vec3 rd=normalize(p-cameraPosition);
float s=max(dot(rd,uSun),0.);
vec3 c=sky(reflect(rd,normalize(vec3(aR.x-.5,aR.y-.5,aR.z-.5))))*.75+glow(p,rd)*.5+vec3(.03,.07,.10);
c+=vec3(1.,.8,.55)*(pow(s,12.)*5.+pow(s,120.)*22.)*uDay;
c+=spec(fract(aR.x*3.+dot(rd,uSun)*14.))*pow(s,7.)*9.*pow(max(sin(aR.y*70.+uT*(2.+aR.w*4.)),0.),8.)*uDay;
float tw=.55+.45*sin(uT*(3.+aR.x*6.)+aR.y*60.);
c+=pow(max(sin(aR.z*90.+uT*(1.+aR.w*3.)),0.),24.)*mix(vec3(.6,.8,1.),vec3(1.6,1.25,.9),uDay)*3.;
vB=bow(rd,uSun)*(7.*tw)*uBow;
float alpha=smoothstep(0.,.25,age)*(1.-.62*smoothstep(7.,17.,age))*fade*smoothstep(.6,3.,dz);
vC=vec4(c,alpha);vV=rd;}`;
const DROP_F = `varying vec2 vU;varying vec4 vC;varying vec3 vB;
void main(){float r=dot(vU,vU);if(r>1.)discard;
float rim=.35+.9*r*r,hi=exp(-dot(vU-vec2(-.3,.38),vU-vec2(-.3,.38))*14.)*1.6;
float a=(1.-smoothstep(.7,1.,r))*vC.a;
gl_FragColor=vec4((vC.rgb*(rim+hi)+vB)*a,a*.55);}`;

/* Spruehnebel: eine weiche Wolke, analytisch durchintegriert; Gegenlichtkranz und Regenbogen aus dem Streuwinkel */
const MIST_F = COMMON + SPECTRUM + `
uniform vec3 uM,uR;uniform float uDen,uBow,uBack;varying vec3 vD;
float erf_(float x){float s=sign(x),a=abs(x);float t=1./(1.+.3275*a);return s*(1.-(((.94065*t-.0)*t)*exp(-a*a)));}
void main(){
vec3 rd=normalize(vD),o=(cameraPosition-uM)/uR,d=rd/uR;
float A=dot(d,d),b=dot(o,d)/A,c=dot(o,o)-b*b*A;
float I=exp(-max(c,0.))*sqrt(3.14159/A)*.5*(1.-erf_(b*sqrt(A)));
float n=nz(rd*.9+vec3(0,uT*.006,0))*.8+nz(rd*2.7+vec3(uT*.01,0,0))*.45;
float tau=uDen*I*(.45+.9*n);
float a=1.-exp(-tau);
float mu=dot(rd,uSun),s=max(mu,0.);
vec3 amb=mix(vec3(.035,.05,.10),mix(vec3(.27,.31,.41),vec3(.085,.105,.16),uStorm),uDay);
float hg=.19/pow(1.5625-1.5*mu,1.5);
vec3 col=mix(amb,vec3(.075,.065,.09)*uDay,uBack*.9)+vec3(1.,.62,.28)*min(hg*.07,.22)*uDay;
float ang=degrees(acos(clamp(mu,-1.,1.)));
float ring=fract((ang-3.)/10.5);
vec3 corona=spec(1.12-ring*1.3)*smoothstep(3.,7.5,ang)*exp(-ang/17.)*1.05*smoothstep(0.,.18,ring)*smoothstep(1.,.8,ring);
corona+=spec((ang-27.)/7.)*.3;
float rays=.45+.95*nz(vec3(normalize(rd-uSun*mu)*.55+.5));
float cover=clamp(tau*1.6,0.,1.);
vec3 add=corona*uBack*rays*rays*uDay*2.3+bow(rd,uSun)*uBow*(.75+.5*n)*uDay*1.25;
add+=vec3(1.,.8,.5)*(pow(s,2500.)*14.+pow(s,220.)*.55)*uDay;
gl_FragColor=vec4(col*a+add*cover,a*.86);}`;

/* ---- Teil zwei */
const S2COMMON = `
uniform float uT,uK;
vec3 env(vec3 d){
vec3 c=mix(vec3(.012,.008,.035),vec3(.05,.02,.12),d.y*.5+.5);
c+=vec3(3.2,.35,1.6)*pow(max(dot(d,normalize(vec3(.8,.35,.5))),0.),18.);
c+=vec3(.2,1.9,3.2)*pow(max(dot(d,normalize(vec3(-.8,.25,.3))),0.),18.);
c+=vec3(3.,1.8,.5)*pow(max(dot(d,normalize(vec3(0,.6,-.9))),0.),24.);
c+=vec3(1.6)*smoothstep(.93,.97,d.y)*1.2;
c+=vec3(.7,.3,1.2)*exp(-abs(d.y)*14.)*.55;
return c;}
`;
const SHINY_V = `varying vec3 vW,vN,vL;
void main(){vL=position;vec4 p=vec4(position,1);vec3 n=normal;
#ifdef USE_INSTANCING
p=instanceMatrix*p;n=mat3(instanceMatrix)*n;
#endif
vN=mat3(modelMatrix)*n;vec4 w=modelMatrix*p;vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const CUBE_F = S2COMMON + `varying vec3 vW,vN,vL;
void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vW),R=reflect(-V,N);
float F=.18+.82*pow(1.-abs(dot(N,V)),4.);
vec3 a=abs(vL)*2.;float e=smoothstep(.86,.97,a.x+a.y+a.z-min(a.x,min(a.y,a.z))-1.);
vec3 hue=.5+.5*cos(vW.y*.35+uT*.6+vec3(0,2.1,4.2));
vec3 c=env(R)*(F+.25)+e*hue*(1.6+2.6*uK)+hue*.025;
gl_FragColor=vec4(c,1);}`;
const FILM_F = S2COMMON + `varying vec3 vW,vN,vL;
void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vW),R=reflect(-V,N);
float nv=abs(dot(N,V));
vec3 film=.5+.5*cos(6.2832*(nv*1.6+vec3(0,.33,.67))+uT*.5);
vec3 c=env(R)*mix(vec3(1),film*1.8,.75)+film*pow(1.-nv,2.)*(.8+1.4*uK);
gl_FragColor=vec4(c,1);}`;
const BALL_F = S2COMMON + `
uniform vec3 uC,uP[6];uniform float uFlip;uniform mat4 uVP;varying vec3 vW;
float f(vec3 p){float d=1e3;for(int i=0;i<6;i++){float q=length(p-uP[i])-(.95+.12*float(i-3)*.5);float h=clamp(.5+.5*(q-d)/1.3,0.,1.);d=mix(q,d,h)-1.3*h*(1.-h);}return d;}
void main(){
vec3 ro=cameraPosition,rd=normalize(vW-ro);
float t=length(vW-ro);
vec3 c0=uC,oc=ro-c0;float bb=dot(oc,rd),cc=dot(oc,oc)-30.,hh=bb*bb-cc;
if(hh<0.)discard;
t=max(-bb-sqrt(hh),0.);float tm=-bb+sqrt(hh);
bool hit=false;
for(int i=0;i<40;i++){vec3 p=ro+rd*t-c0;p.y*=uFlip;float d=f(p);if(d<.012){hit=true;break;}t+=d*.9;if(t>tm)break;}
if(!hit)discard;
vec3 p=ro+rd*t-c0;p.y*=uFlip;
vec2 h=vec2(1,-1)*.02;
vec3 N=normalize(h.xyy*f(p+h.xyy)+h.yyx*f(p+h.yyx)+h.yxy*f(p+h.yxy)+h.xxx*f(p+h.xxx));N.y*=uFlip;
vec3 V=-rd,R=reflect(rd,N);
float F=.55+.45*pow(1.-max(dot(N,V),0.),4.);
vec3 c=env(R)*F*1.25+pow(1.-max(dot(N,V),0.),3.)*vec3(.6,.3,1.)*(.7+uK);
vec4 cp=uVP*vec4(ro+rd*t,1);gl_FragDepth=clamp(cp.z/cp.w*.5+.5,0.,1.);
gl_FragColor=vec4(c,1);}`;
const FLOOR_F = S2COMMON + `varying vec3 vW,vN,vL;
void main(){vec2 g=vW.xz*.22;vec2 fw=fwidth(g)*1.2;
vec2 s=smoothstep(-fw,fw,abs(fract(g*.5)-.5)-.25);float ch=abs(s.x-s.y);
float d=length(vW-cameraPosition);
ch=mix(ch,.5,smoothstep(.15,.6,max(fw.x,fw.y)));
vec3 c=mix(vec3(.006,.004,.02),vec3(.075,.035,.16)*(1.+.8*uK),ch);
float a=mix(.74,.9,ch);
float fog=1.-exp(-d*.011);
c=mix(c,vec3(.05,.015,.11),fog);
gl_FragColor=vec4(c,mix(a,1.,fog));}`;
const S2SKY_F = S2COMMON + `varying vec3 vD;void main(){vec3 d=normalize(vD);
vec3 c=env(d)*.35;
vec3 g=d*200.,id=floor(g),f=fract(g)-.5;float r=fract(sin(dot(id,vec3(127.1,311.7,74.7)))*43758.5453);
c+=step(.993,r)*smoothstep(.45,.08,length(f))*1.3;
gl_FragColor=vec4(c,1);}`;

/* ---- Nachbearbeitung */
const POST_V = `varying vec2 vU;void main(){vU=position.xy*.5+.5;gl_Position=vec4(position.xy,0,1);}`;
const DOWN_F = `uniform sampler2D uX;uniform vec2 uPx;uniform float uTh;varying vec2 vU;
void main(){vec3 c=texture2D(uX,vU+uPx*vec2(-1,-1)).rgb+texture2D(uX,vU+uPx*vec2(1,-1)).rgb+texture2D(uX,vU+uPx*vec2(-1,1)).rgb+texture2D(uX,vU+uPx*vec2(1,1)).rgb;
c*=.25;if(uTh>0.){float l=max(c.r,max(c.g,c.b));c*=max(l-uTh,0.)/max(l,1e-4);c=min(c,vec3(12));}
gl_FragColor=vec4(c,1);}`;
const UP_F = `uniform sampler2D uX,uY;uniform vec2 uPx;varying vec2 vU;
void main(){vec3 c=texture2D(uX,vU+uPx*vec2(-1,0)).rgb+texture2D(uX,vU+uPx*vec2(1,0)).rgb+texture2D(uX,vU+uPx*vec2(0,-1)).rgb+texture2D(uX,vU+uPx*vec2(0,1)).rgb;
gl_FragColor=vec4(texture2D(uY,vU).rgb+c*.25,1);}`;
const FINAL_F = `uniform sampler2D uA,uAB,uZ,uZB;uniform float uMix,uLens,uEra,uSweep,uFade,uRays,uT,uAsp,uFlash,uExp,uPunch,uKal;uniform vec2 uSunS,uRes,uSC;uniform vec3 uShock;varying vec2 vU;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
vec3 two(vec2 uv){
if(uKal>.001){vec2 p=(uv-.5)*vec2(uAsp,1);float a=atan(p.y,p.x)+uT*.25,w=6.2832/8.;a=abs(mod(a,w)-w*.5);
uv=mix(uv,abs(fract((vec2(cos(a),sin(a))*length(p)*1.1/vec2(uAsp,1)+.5)*.5+.5)*2.-1.),uKal);}
vec2 d=(uv-.5)*uPunch;
vec3 c=vec3(texture2D(uZ,uv-d*.02).r,texture2D(uZ,uv).g,texture2D(uZ,uv+d*.02).b)+texture2D(uZB,uv).rgb*(.42+.25*uPunch);
if(uPunch>.02){vec3 b=vec3(0);for(float i=1.;i<5.;i++)b+=texture2D(uZ,uv-d*.022*i).rgb;c=mix(c,b*.25,.35*uPunch);}
return c;}
vec3 scene(vec2 uv){
if(uShock.z>0.){vec2 p=(uv-uSC)*vec2(uAsp,1);float l=length(p),r=exp(-pow((l-uShock.x)*6.,2.))*uShock.z;uv-=p/(l+1e-4)*r*.045/vec2(uAsp,1);}
vec3 c=texture2D(uA,uv).rgb+texture2D(uAB,uv).rgb*.42;
c*=uExp;
if(uRays>.001){vec2 d=(uSunS-uv)/14.;vec2 p=uv;vec3 r=vec3(0);float w=1.;
for(int i=0;i<14;i++){p+=d;r+=texture2D(uAB,p).rgb*w;w*=.9;}
c+=r*.055*uRays*vec3(1.,.82,.6);}
return c;}
void main(){
vec2 uv=vU;
vec3 c;
if(uMix<=0.)c=scene(uv);
else if(uMix>=1.)c=two(uv);
else{
vec2 p=(uv-.5)*vec2(uAsp,1);float r=length(p),R=uLens;
if(r<R){float k=r/R;float z=sqrt(max(1.-k*k,0.));
float flat_=smoothstep(.3,1.,R);
vec2 q=p*mix(.55+.75*(1.-z),1.,flat_)*mix(1./max(R,.12)*.5,1.,flat_);
vec2 s=clamp(q/vec2(uAsp,1)+.5,0.,1.);
float ca=.012*k*k*(1.-flat_);
c=vec3(texture2D(uZ,s+ca).r,texture2D(uZ,s).g,texture2D(uZ,s-ca).b)+texture2D(uZB,s).rgb*.42;
c+=(1.-flat_)*(pow(k,6.)*vec3(.7,.85,1.)*1.4+exp(-dot(p/R-vec2(-.35,.42),p/R-vec2(-.35,.42))*28.)*2.5);
}else{
float e=exp(-(r-R)*18.);
c=scene(uv-normalize(p)/vec2(uAsp,1)*e*.05*min(R*4.,1.));
}}
c+=uFlash*vec3(.8,.9,1.);
c=aces(c);
c=pow(c,vec3(1./2.2));
if(uEra<2.&&vU.y<uSweep){
float rows=uEra<.5?220.:mix(220.,400.,clamp(uEra*2.-1.,0.,1.));
vec2 g=vec2(rows*uAsp,rows),cell=floor(uv*g);
vec2 s=(cell+.5)/g;
vec3 o=texture2D(uA,s).rgb+texture2D(uAB,s).rgb*(uEra<.5?.9:.6);
if(uEra<.5){o+=max(max(texture2D(uA,s+vec2(.6,0)/g),texture2D(uA,s-vec2(.6,0)/g)),max(texture2D(uA,s+vec2(0,.6)/g),texture2D(uA,s-vec2(0,.6)/g))).rgb*.8;}
o=pow(aces(o*(uEra<.5?1.:1.35)),vec3(1./2.2));
float lv=uEra<.5?4.:7.;
vec2 m=mod(cell,4.);float di=(mod(m.x*2.+m.y*3.,4.)*4.+mod(floor(m.x/2.)*2.+floor(m.y/2.)*3.,4.))/16.-.47;
o=floor(o*lv+.5+di)/lv;
o*=1.-.3*step(.5,fract(uv.y*g.y));
c=o;}
if(uSweep<1.&&uSweep>0.)c+=exp(-abs(vU.y-uSweep)*140.)*vec3(.6,1.,.9);
vec2 e=vU*2.-1.;c*=1.-.16*dot(e,e);
c+=(fract(sin(dot(gl_FragCoord.xy+fract(uT)*61.,vec2(12.9898,78.233)))*43758.5453)-.5)*.022;
gl_FragColor=vec4(c*uFade,1);}`;

/* ================================================================ Rauschen: kachelbares 3D-Fraktal, einmal errechnet */
function makeNoise() {
const S = 64, out = new Float32Array(S * S * S);
let seed = 7;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
let amp = 1;
for (const P of [4, 8, 16, 32]) {
const g = new Float32Array(P * P * P); for (let i = 0; i < g.length; i++) g[i] = rnd();
const step = P / S, idx = new Int32Array(S), nxt = new Int32Array(S), fr = new Float32Array(S);
for (let i = 0; i < S; i++) { const x = i * step, k = x | 0; let f = x - k; idx[i] = k; nxt[i] = (k + 1) % P; fr[i] = f * f * (3 - 2 * f); }
for (let z = 0, o = 0; z < S; z++) {
const z0 = idx[z] * P * P, z1 = nxt[z] * P * P, fz = fr[z];
for (let y = 0; y < S; y++) {
const y0 = idx[y] * P, y1 = nxt[y] * P, fy = fr[y], a = z0 + y0, b = z0 + y1, c = z1 + y0, d = z1 + y1;
for (let x = 0; x < S; x++, o++) {
const i0 = idx[x], i1 = nxt[x], fx = fr[x];
const p = g[a + i0] + (g[a + i1] - g[a + i0]) * fx, q = g[b + i0] + (g[b + i1] - g[b + i0]) * fx, r = g[c + i0] + (g[c + i1] - g[c + i0]) * fx, s = g[d + i0] + (g[d + i1] - g[d + i0]) * fx;
const u = p + (q - p) * fy, v = r + (s - r) * fy;
out[o] += (u + (v - u) * fz) * amp;
}
}
}
amp *= .5;
}
let lo = 1e9, hi = -1e9; for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
const data = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) data[i] = (out[i] - lo) / (hi - lo) * 255;
const t = new THREE.Data3DTexture(data, S, S, S);
t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter;
t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
return t;
}

/* ================================================================ Bild */
function buildStage(renderer) {
const own = [], keep = x => (own.push(x), x);
const U = {
uT: { value: 0 }, uDay: { value: 0 }, uStorm: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uN: { value: keep(makeNoise()) },
uLP: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }, uLC: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
};
const mat = (vs, fs, extra = {}, o = {}) => keep(new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { ...U, ...extra }, ...o }));
const quad = keep(new THREE.PlaneGeometry(2, 2));
const noCull = m => (m.frustumCulled = false, m);
const cam = new THREE.PerspectiveCamera(50, 16 / 9, .2, 60000);
const skyU = { uIP: { value: cam.projectionMatrixInverse }, uCW: { value: cam.matrixWorld } };

/* ---- Teil eins */
const A = new THREE.Scene();
const sky = noCull(new THREE.Mesh(quad, mat(SKY_V, SKY_F, skyU, { depthWrite: false }))); sky.renderOrder = -10; A.add(sky);
const uBY = { value: Y0 };
const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2)), mat(VSW, GROUND_F, { uBY })); A.add(ground);
const basin = new THREE.Group(); A.add(basin);
const uWob = { value: 0 }, uAmp = { value: 1 }, uImp = { value: Array.from({ length: 4 }, () => new THREE.Vector4()) };
const wg = keep(new THREE.BoxGeometry(BW * 2, BH + WTOP, BD * 2, 96, 1, 60).translate(0, (WTOP - BH) / 2, 0));
const water = noCull(new THREE.Mesh(wg, mat(WATER_V, WATER_F, { uWob, uAmp, uImp }))); basin.add(water);
const metal = mat(VSW, METAL_F);
const parts = [];
const bar = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
const RIM = 1.62, t_ = .16, ox = BW + .1, oz = BD + .1;
for (const s of [-1, 1]) {
bar(ox * 2 + t_, t_, t_, 0, RIM, s * oz); bar(t_, t_, oz * 2, s * ox, RIM, 0);
for (const u of [-1, 1]) bar(t_, RIM + BH + .1, t_, s * ox, (RIM - BH) / 2, u * oz);
}
bar(ox * 2 + t_, .3, oz * 2 + t_, 0, -BH - .16, 0);
for (const g of parts) { keep(g); basin.add(new THREE.Mesh(g, metal)); }
const gg = keep(new THREE.BoxGeometry(ox * 2, RIM + BH, oz * 2).translate(0, (RIM - BH) / 2, 0));
const glass = new THREE.Mesh(gg, mat(VSW, GLASS_F, {}, { transparent: true, depthWrite: false, side: THREE.DoubleSide })); glass.renderOrder = 2; basin.add(glass);

// Lichter mit Schweif
const NT = 14, NS = 70, NO = 6 * NT + 3 * NS, orbG = keep(new THREE.InstancedBufferGeometry());
orbG.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
const oP = new THREE.InstancedBufferAttribute(new Float32Array(NO * 4), 4), oC = new THREE.InstancedBufferAttribute(new Float32Array(NO * 4), 4);
oP.setUsage(THREE.DynamicDrawUsage); oC.setUsage(THREE.DynamicDrawUsage);
orbG.setAttribute('aP', oP); orbG.setAttribute('aC', oC); orbG.instanceCount = NO;
const add = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
const orbs = noCull(new THREE.Mesh(orbG, mat(ORB_V, ORB_F, {}, { ...add }))); orbs.renderOrder = 3; A.add(orbs);

// fallender Koerper
const uTau = { value: 0 }, uEx = { value: EX }, uC = { value: new THREE.Vector3() }, uHalf = { value: new THREE.Vector3(1, 1, 1) }, uVP = { value: new THREE.Matrix4() };
const blob = noCull(new THREE.Mesh(keep(new THREE.BoxGeometry(2, 2, 2)), mat(`uniform vec3 uC,uHalf;varying vec3 vW;void main(){vW=uC+position*uHalf;gl_Position=projectionMatrix*viewMatrix*vec4(vW,1);}`, BLOB_F, { uTau, uEx, uC, uHalf, uVP }, { side: THREE.BackSide, depthTest: true })));
blob.renderOrder = 1; A.add(blob);
// Tropfen
const ND = 26000, dg = keep(new THREE.InstancedBufferGeometry());
dg.setAttribute('position', orbG.getAttribute('position'));
const aH = new Float32Array(ND * 3), aR = new Float32Array(ND * 4);
let seed = 42; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (let i = 0; i < ND * 3; i++) aH[i] = rnd() * 2 - 1;
for (let i = 0; i < ND * 4; i++) aR[i] = rnd();
dg.setAttribute('aH', new THREE.InstancedBufferAttribute(aH, 3)); dg.setAttribute('aR', new THREE.InstancedBufferAttribute(aR, 4)); dg.instanceCount = ND;
const uBow = { value: 0 }, uBack = { value: 0 }, uRes = { value: 700 };
const drops = noCull(new THREE.Mesh(dg, mat(DROP_V, DROP_F, { uTau, uEx, uC, uBow, uRes }, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })));
drops.renderOrder = 5; A.add(drops);
// Nebel
const uM = { value: new THREE.Vector3() }, uR = { value: new THREE.Vector3(1, 1, 1) }, uDen = { value: 0 };
const mist = noCull(new THREE.Mesh(quad, mat(`varying vec3 vD;uniform mat4 uIP,uCW;void main(){vec4 v=uIP*vec4(position.xy,1,1);vD=mat3(uCW)*(v.xyz/v.w);gl_Position=vec4(position.xy,0,1);}`, MIST_F, { ...skyU, uM, uR, uDen, uBow, uBack }, { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })));
mist.renderOrder = 6; A.add(mist);

// Drahtgitter fuer 1996
const wire = [], line = (a, b) => wire.push(...a, ...b);
{
const g = 14, y = WTOP;
const c = [[-ox, -BH, -oz], [ox, -BH, -oz], [ox, -BH, oz], [-ox, -BH, oz], [-ox, RIM, -oz], [ox, RIM, -oz], [ox, RIM, oz], [-ox, RIM, oz]];
for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 5], [2, 6], [3, 7], [4, 5], [5, 6], [6, 7], [7, 4]]) line(c[a], c[b]);
for (let i = 0; i <= g; i++) line([-BW + i / g * BW * 2, y, -BD], [-BW + i / g * BW * 2, y, BD]);
for (let i = 0; i <= 9; i++) line([-BW, y, -BD + i / 9 * BD * 2], [BW, y, -BD + i / 9 * BD * 2]);
}
const lg = keep(new THREE.BufferGeometry()); lg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
const W = new THREE.Scene();
const lines = noCull(new THREE.LineSegments(lg, mat(`uniform float uT;void main(){vec3 p=position;
if(abs(p.y-${WTOP.toFixed(2)})<.01)p.y+=.22*sin(p.x*1.2+uT*2.2)*cos(p.z*1.5-uT*1.6);
gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1);}`, `void main(){gl_FragColor=vec4(.12,1.6,.38,1);}`)));
lines.position.y = Y0; W.add(lines);

/* ---- Teil zwei */
const Z = new THREE.Scene(), uK = { value: 0 }, U2 = { uT: U.uT, uK };
const mat2 = (vs, fs, extra = {}, o = {}) => keep(new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { ...U2, ...extra }, ...o }));
const cam2 = new THREE.PerspectiveCamera(50, 16 / 9, .2, 2000);
const sky2 = noCull(new THREE.Mesh(quad, mat2(SKY_V, S2SKY_F, { uIP: { value: cam2.projectionMatrixInverse }, uCW: { value: cam2.matrixWorld } }, { depthWrite: false }))); sky2.renderOrder = -10; Z.add(sky2);
const fl = new THREE.Mesh(keep(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2)), mat2(SHINY_V, FLOOR_F, {}, { transparent: true, depthWrite: false })); fl.renderOrder = 4; Z.add(fl);
const shapes = [], cubeM = mat2(SHINY_V, CUBE_F, {}, { side: THREE.DoubleSide }), filmM = mat2(SHINY_V, FILM_F, {}, { side: THREE.DoubleSide });
const NC = 125, cg = keep(new THREE.BoxGeometry(1, 1, 1));
const knotG = keep(new THREE.TorusKnotGeometry(2.3, .72, 200, 24, 2, 3)), icoG = keep(new THREE.IcosahedronGeometry(1, 0)), ringG = keep(new THREE.TorusGeometry(3.6, .2, 12, 96));
const balls = Array.from({ length: 6 }, () => new THREE.Vector3());
const spots = k => [Math.sin(k * TAU / 4) * 13, Math.cos(k * TAU / 4) * 13];
for (const flip of [1, -1]) {
const g = new THREE.Group(); g.scale.y = flip; Z.add(g);
const cubes = noCull(new THREE.InstancedMesh(cg, cubeM, NC));
cubes.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(cubes);
const knot = new THREE.Mesh(knotG, filmM); g.add(knot);
const gem = new THREE.Group();
const core = new THREE.Mesh(icoG, filmM); core.scale.setScalar(2.1); gem.add(core);
const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(ringG, cubeM); gem.add(r); return r; });
g.add(gem);
const uBC = { value: new THREE.Vector3() };
const meta = noCull(new THREE.Mesh(keep(new THREE.BoxGeometry(11, 11, 11)), mat2(SHINY_V, BALL_F, { uC: uBC, uP: { value: balls }, uFlip: { value: flip }, uVP }, { side: THREE.BackSide }))); g.add(meta);
shapes.push({ flip, cubes, knot, gem, rings, meta, uBC });
}
const tmp = new THREE.Object3D();
function form(f, i, out) {
const a = i % 5 - 2, b = (i / 5 | 0) % 5 - 2, c = (i / 25 | 0) - 2, u = (i + .5) / NC, ph = Math.acos(1 - 2 * u), th = i * 2.39996;
switch (f % 5) {
case 0: return out.set(a * 1.28, b * 1.28, c * 1.28);
case 1: return out.set(Math.sin(ph) * Math.cos(th) * 4.7, Math.cos(ph) * 4.7, Math.sin(ph) * Math.sin(th) * 4.7);
case 2: return out.set(Math.cos(u * 25 + (i & 1) * Math.PI) * 3, u * 11 - 5.5, Math.sin(u * 25 + (i & 1) * Math.PI) * 3);
case 3: return out.set(Math.cos(u * TAU) * (5 + Math.cos(i * 2.1) * 1.3), Math.sin(i * 2.1) * 1.3, Math.sin(u * TAU) * (5 + Math.cos(i * 2.1) * 1.3));
default: return out.set((i % 12 - 5.5) * 1.05, ((i / 12 | 0) - 5) * 1.05, Math.sin((i % 12) * .8 + (i / 12 | 0) * .6) * 2);
}
}
const fa = new THREE.Vector3(), fb = new THREE.Vector3();
function animTwo(t) {
const v = t - 64 * BAR, bt = t / BAR - 66, beat = ((t / B) % 1 + 1) % 1, on = beatOn(t / BAR | 0);
uK.value = on ? Math.exp(-beat * 4.5) : 0;
const kk = uK.value, fi = Math.max(0, bt) / 2, f0 = Math.floor(fi), k = f0 ? sm(0, .32, fi - f0) : 1, spin = t + .35 * Math.floor(t / B) * B + .35 * B * sm(0, .5, beat);
for (const s of shapes) {
let [x, z] = spots(0);
tmp.scale.setScalar(1);
for (let i = 0; i < NC; i++) {
form(f0 ? f0 - 1 : 0, i, fa); form(f0, i, fb);
tmp.position.lerpVectors(fa, fb, k).multiplyScalar(1 + .16 * kk);
tmp.rotation.set(k * Math.PI + spin * .5 * (i % 3 - 1), spin * .4, 0);
tmp.scale.setScalar(.8 + .38 * kk * ((i * 7) % 3 ? .5 : 1));
tmp.updateMatrix(); s.cubes.setMatrixAt(i, tmp.matrix);
}
s.cubes.instanceMatrix.needsUpdate = true;
s.cubes.position.set(x, 6.3, z); s.cubes.rotation.set(spin * .35, spin * .6, spin * .2);
[x, z] = spots(1);
s.knot.position.set(x, 5.6 + 1.4 * kk, z); s.knot.rotation.set(spin * .9, spin * 1.2, 0); s.knot.scale.set(1 + .22 * kk, 1 - .12 * kk, 1 + .22 * kk);
[x, z] = spots(2);
s.uBC.value.set(x, 5.6 * s.flip, z); s.meta.position.set(x, 5.6, z);
[x, z] = spots(3);
s.gem.position.set(x, 5.6, z); s.gem.children[0].rotation.set(spin, spin * 1.3, 0); s.gem.children[0].scale.setScalar(2 + .75 * kk);
s.rings.forEach((r, i) => { r.rotation.set(spin * (.9 + i * .4) + i, spin * (.6 + i * .3), i); r.scale.setScalar(1 + .12 * kk * (i + 1)); });
}
const sp = .9 + .5 * kk;
for (let i = 0; i < 6; i++) balls[i].set(2.6 * sp * Math.sin(t * (1.9 + i * .23) + i * 2), 2.3 * sp * Math.sin(t * (1.5 + i * .29) + i * 4), 2.6 * sp * Math.cos(t * (1.7 + i * .19) + i));
// Kamera zwei: schnell herum, mitten hindurch, wieder hinaus, am Schluss hoch
const dive = sm(3.2, 5, bt) * (1 - sm(8.5, 10.3, bt)), out = sm(11.6, 15, bt);
const az = -1.3 + v * .5 + dive * Math.sin(bt * 1.1) * .25;
const r = mix(mix(25 - 2.2 * kk, 13.2 + 2.4 * Math.sin(bt * 2.3), dive), 41, out);
cam2.position.set(Math.sin(az) * r, mix(mix(7.5 + 3 * Math.sin(v * .9), 6 + 3.4 * Math.sin(v * 1.4), dive), 17, out), Math.cos(az) * r);
cam2.lookAt(0, mix(4.8, 4.5, out), 0);
cam2.rotateZ(.28 * Math.sin(v * .8) * (1 - out));
}

/* ---- Nachbearbeitung */
const rt = (depth) => keep(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: depth, samples: depth ? 2 : 0 }));
const RA = rt(true), RZ = rt(true), M = [rt(), rt(), rt(), rt()], BA = [rt(), rt(), rt()], BZ = [rt(), rt(), rt()];
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), PS = new THREE.Scene();
const pq = noCull(new THREE.Mesh(quad)); PS.add(pq);
const pm = (fs, u) => keep(new THREE.ShaderMaterial({ vertexShader: POST_V, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false }));
const down = pm(DOWN_F, { uX: { value: null }, uPx: { value: new THREE.Vector2() }, uTh: { value: 0 } });
const up = pm(UP_F, { uX: { value: null }, uY: { value: null }, uPx: { value: new THREE.Vector2() } });
const fin = pm(FINAL_F, { uA: { value: RA.texture }, uAB: { value: BA[0].texture }, uZ: { value: RZ.texture }, uZB: { value: BZ[0].texture }, uMix: { value: 0 }, uLens: { value: 0 }, uEra: { value: 2 }, uSweep: { value: 1 }, uFade: { value: 1 }, uRays: { value: 0 }, uT: U.uT, uAsp: { value: 1 }, uFlash: { value: 0 }, uExp: { value: 1 }, uPunch: { value: 0 }, uKal: { value: 0 }, uSC: { value: new THREE.Vector2(.5, .5) }, uShock: { value: new THREE.Vector3() }, uSunS: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() } });
let W0 = 0, H0 = 0;
function size(w, h) {
if (w === W0 && h === H0) return;
W0 = w; H0 = h;
RA.setSize(w, h); RZ.setSize(w, h);
const s = k => [Math.max(2, w >> k), Math.max(2, h >> k)];
[BA, BZ].forEach(ch => ch.forEach((t, i) => t.setSize(...s(i + 2))));
M.forEach((t, i) => t.setSize(...s(i < 2 ? 3 : 2)));
fin.uniforms.uAsp.value = w / h; fin.uniforms.uRes.value.set(w, h); uRes.value = h;
}
function pass(m, target) { pq.material = m; renderer.setRenderTarget(target); renderer.render(PS, ortho); }
function bloom(src, ch) {
down.uniforms.uX.value = src.texture; down.uniforms.uPx.value.set(1 / W0, 1 / H0); down.uniforms.uTh.value = .9; pass(down, ch[0]);
down.uniforms.uTh.value = 0;
for (let i = 1; i < 3; i++) { down.uniforms.uX.value = ch[i - 1].texture; down.uniforms.uPx.value.set(1 / ch[i - 1].width, 1 / ch[i - 1].height); pass(down, ch[i]); }
up.uniforms.uX.value = ch[2].texture; up.uniforms.uPx.value.set(1 / ch[2].width, 1 / ch[2].height); up.uniforms.uY.value = ch[1].texture; pass(up, M[0]);
up.uniforms.uX.value = M[0].texture; up.uniforms.uPx.value.set(1 / M[0].width, 1 / M[0].height); up.uniforms.uY.value = ch[0].texture; pass(up, M[2]);
down.uniforms.uX.value = M[2].texture; down.uniforms.uPx.value.set(.5 / M[2].width, .5 / M[2].height); pass(down, ch[0]);
}

const v3 = new THREE.Vector3(), tgt = new THREE.Vector3();
function frame(t, w, h, rt) {
size(w, h);
U.uT.value = t;
const asp = w / h, fov = 50 * (asp < 1 ? 1.35 : 1);
const inTwo = t >= T.two, two = t >= T.lens;
if (!inTwo) {
const tau = t - T.on;
const day = sm(T.on + 1, T.bow - 3, t);
U.uDay.value = day;
const el = mix(-.08, .21, sm(T.on, T.bow + 4, t));
U.uSun.value.set(Math.sin(SUNAZ) * Math.cos(el), Math.sin(el), Math.cos(SUNAZ) * Math.cos(el));
const by = basinY(t); uBY.value = by;
basin.position.set(0, by, 0); basin.rotation.set(flipA(t), 0, 0);
uWob.value = .55 * sm(T.off, T.off + 6, t) + .45 * sm(T.flip + 6, T.flipEnd, t) + .35 * sm(T.on - 2.5, T.on, t);
uAmp.value = 1 + 1.35 * sm(24, 37, t) * (1 - sm(T.off, T.off + 6, t));
const hits = IMP.filter(e => t >= e.s && t < e.s + 3.5).slice(-4);
for (let k = 0; k < 4; k++) { const e = hits[k]; uImp.value[k].set(e ? e.x : 0, e ? e.z : 0, e ? t - e.s : 0, e ? .27 : 0); }
water.visible = t < T.on;
basin.visible = tau < 19;
const falling = t >= T.on;
const wy = falling ? waterY(t) : by;
blob.visible = falling && tau < EX + 2.2;
drops.visible = falling;
mist.visible = tau > 9;
uTau.value = tau; uC.value.set(0, wy, 0);
const g = sm(0, 17, tau);
uHalf.value.set(mix(4.6, 8.5, g), mix(2.2, 6.5, g), mix(3.1, 7, g));
uBow.value = sm(109.5, 114.5, t);
U.uStorm.value = sm(108.5, 114, t);
uBack.value = sm(95, 100.5, t) * (1 - sm(109.5, 113.5, t));
const grow = sm(10, 33, tau);
uM.value.set(0, wy + 6 + 10 * grow, 0);
uR.value.set(mix(14, 105, grow), mix(10, 70, grow), mix(14, 105, grow));
uDen.value = sm(9, 20, tau) * mix(.04, .0048, grow);
// Lichter
const on = sm(T.modern - 9, T.modern, t) * (1 - sm(T.on - .2, T.on + 3.5, t));
for (let i = 0; i < 6; i++) {
lightPos(i, t, U.uLP.value[i]);
U.uLC.value[i].fromArray(LCOL[i]).multiplyScalar(on * (.8 + (beatOn(rt / BAR | 0) ? .45 * Math.exp(-((rt / B) % 1) * 4) : 0)));
for (let k = 0; k < NT; k++) {
const o = (i * NT + k) * 4;
lightPos(i, t - k * .045, v3);
oP.array.set([v3.x, v3.y, v3.z, k ? .34 * (1 - k / NT) : 1.12], o);
oC.array.set([...LCOL[i], on * (k ? .32 * Math.pow(1 - k / NT, 1.6) : 1)], o);
}
}
const sp = IMP.filter(e => t >= e.s && t < e.s + 1.5).slice(-3);
for (let k = 0; k < 3; k++) for (let j = 0; j < NS; j++) {
const o = (6 * NT + k * NS + j) * 4, e = sp[k];
if (!e) { oC.array[o + 3] = 0; continue; }
const g = t - e.s, a = j * 2.39996, u = (j * .618) % 1, vh = .6 + 2.6 * u, vu = 3 + 5 * ((j * .377) % 1), y = vu * g - 7 * g * g;
oP.array.set([e.x + Math.cos(a) * vh * g, by + WTOP + y, e.z + Math.sin(a) * vh * g, .07 + .13 * u], o);
const c = LCOL[e.i], wh = .35 + .5 * u;
oC.array.set([mix(c[0], 1, wh), mix(c[1], 1, wh), mix(c[2], 1, wh), y > -.15 ? .85 * (1 - g / 1.5) : 0], o);
}
oP.needsUpdate = oC.needsUpdate = true;
orbs.visible = on > .002;
// Kamera
const follow = falling ? waterY(t - .75 * sm(0, 1.2, tau) * (1 - sm(2.2, 5.5, tau))) : by;
tgt.set(0, follow + key(t, 4) + (falling ? 0 : .25), 0);
const az = key(t, 1), d = key(t, 2) * (asp < 1 ? 1.15 : 1), ce = key(t, 3) * Math.PI / 180;
cam.position.set(Math.sin(az) * Math.cos(ce) * d, tgt.y + Math.sin(ce) * d, Math.cos(az) * Math.cos(ce) * d);
if (t < T.off + 6) cam.position.y = Math.max(cam.position.y, 1.2);
const shake = falling ? Math.exp(-tau * 1.1) * .55 + (tau > EX ? Math.exp(-(tau - EX) * 1.5) * .6 : 0) : 0;
cam.position.x += Math.sin(t * 47) * shake; cam.position.y += Math.sin(t * 61) * shake;
cam.fov = fov * (1 + .16 * sm(110, 115, t) + (falling ? .2 * sm(0, 1.5, tau) * (1 - sm(3, 7, tau)) : 0)); cam.aspect = asp; cam.updateProjectionMatrix();
cam.lookAt(tgt); cam.updateMatrixWorld();
uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
renderer.setRenderTarget(RA);
if (t < T.y2003) { renderer.setClearColor(0x000602, 1); renderer.clear(); lines.geometry.setDrawRange(0, 2 * Math.floor(wire.length / 6 * sm(.3, 3.6, t))); renderer.render(W, cam); }
else renderer.render(A, cam);
bloom(RA, BA);
}
if (two) {
animTwo(rt);
cam2.fov = fov * (1 + .07 * uK.value); cam2.aspect = asp; cam2.updateProjectionMatrix(); cam2.updateMatrixWorld();
uVP.value.multiplyMatrices(cam2.projectionMatrix, cam2.matrixWorldInverse);
renderer.setRenderTarget(RZ);
renderer.render(Z, cam2);
bloom(RZ, BZ);
}
const f = fin.uniforms;
f.uMix.value = inTwo ? 1 : two ? .5 : 0;
f.uLens.value = two ? mix(0, 1.6 * Math.max(1, asp), Math.pow(sm(T.lens, T.two, t), 2.1)) : 0;
f.uEra.value = t < T.y2003 ? 0 : t < T.modern + 1.4 ? mix(.5, 1, sm(T.y2003, T.modern - 1, t)) : 2;
f.uSweep.value = t < T.modern - .2 ? 1.2 : 1 - sm(T.modern - .2, T.modern + 1.3, t);
f.uFade.value = sm(0, .8, t) * (1 - sm(SEND - 2.6, SEND - .3, t)) * (1 - .58 * sm(T.end, T.end + 1.5, t));
f.uFlash.value = t > T.on ? Math.exp(-(rt - 37 * BAR) * 2.2) * .13 : 0;
f.uPunch.value = inTwo ? uK.value * (1 - sm(T.end - 1, T.end, t)) : 0;
const bt = rt / BAR - 66;
f.uKal.value = inTwo ? .85 * sm(9.6, 10.1, bt) * (1 - sm(11.6, 12.2, bt)) : 0;
const s1 = rt - 37 * BAR, s2 = rt - 42 * BAR, sa = s2 >= 0 ? s2 : s1;
if (!inTwo && sa >= 0 && sa < 2.2) {
v3.set(0, waterY(t), 0).project(cam);
f.uSC.value.set(v3.x * .5 + .5, v3.y * .5 + .5);
f.uShock.value.set(sa * .85, 0, Math.exp(-sa * 1.7));
} else f.uShock.value.z = 0;
let rays = 0;
if (!inTwo && U.uDay.value > .3) {
v3.copy(U.uSun.value).multiplyScalar(1000).add(cam.position);
const facing = cam.getWorldDirection(tgt).dot(U.uSun.value);
v3.project(cam);
f.uSunS.value.set(v3.x * .5 + .5, v3.y * .5 + .5);
rays = .13 * sm(.45, .9, facing) * sm(.3, .8, U.uDay.value);
}
f.uRays.value = rays;
f.uExp.value = inTwo ? 1 : 1 - .7 * uBack.value;
pass(fin, null);
}
return {
frame,
dispose() { for (const x of own) x.dispose && x.dispose(); shapes.forEach(s => s.cubes.dispose()); },
};
}

/* ================================================================ Schrift darueber (DOM, bleibt scharf) */
function buildText(root) {
const box = document.createElement('div');
box.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:ui-monospace,Consolas,"DejaVu Sans Mono",monospace';
root.appendChild(box);
const el = css => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;opacity:0;white-space:pre;' + css; box.appendChild(e); return e; };
const year = el('left:4.5%;top:6%;font-size:6vmin;font-weight:700;letter-spacing:.12em;');
const sub = el('left:4.6%;top:calc(6% + 8vmin);font-size:2.4vmin;letter-spacing:.08em;');
const cmd = el('left:0;right:0;bottom:11%;text-align:center;font-size:3.2vmin;color:#bff5ff;text-shadow:0 0 1.2vmin #2ad4ff;');
const scroll = el('left:0;right:0;bottom:7%;height:12vmin;');
const TXT = '   kein bild, kein sample, alles code  *  greetings to scene.org  *  an alle, die jede welle noch von hand gerechnet haben   ';
const chars = [...TXT].map(ch => { const s = document.createElement('span'); s.textContent = ch; s.style.cssText = 'position:absolute;left:0;top:4vmin;font-size:3.6vmin;font-weight:700;color:#fff'; scroll.appendChild(s); return s; });
const end1 = el('left:0;right:0;top:31%;padding:0 5%;white-space:normal;text-align:center;font-size:3.3vmin;color:#b9c6ff;letter-spacing:.06em;');
const end2 = el('left:0;right:0;top:42%;padding:0 4%;white-space:normal;text-align:center;font-size:5.6vmin;font-weight:700;color:#fff;text-shadow:0 0 2vmin #7a5cff;');
const end3 = el('left:0;right:0;top:56%;text-align:center;font-size:2.9vmin;color:#ffc94d;text-shadow:0 0 1.6vmin #ffb300aa;letter-spacing:.08em;');
end1.textContent = 'Damals jede Welle von Hand. Heute reicht ein Satz.';
end2.textContent = 'Die Freude ist dieselbe.';
end3.textContent = 'Erbauer: Claude Code & Niko Schmidt';
const win = (t, a, b, f = .5) => sm(a, a + f, t) * (1 - sm(b - f, b, t));
const type = (s, t, a, cps) => { const n = clamp(Math.floor((t - a) * cps), 0, s.length); return '> ' + s.slice(0, n) + ((t * 2.5 | 0) & 1 ? ' ' : '█'); };
const set = (e, o) => { e.style.opacity = o.toFixed(3); };
return (t, w) => {
let y = '', s = '', col = '#fff', o = 0;
if (t < T.y2003) { y = '1996'; s = 'drei Wochen für eine Welle'; col = '#3dff7a'; o = win(t, .6, T.y2003, .4); }
else if (t < T.prompt) { y = '2003'; s = 'drei Nächte für einen Shader'; col = '#ffc24d'; o = win(t, T.y2003, T.prompt, .4); }
else if (t < 20) { y = '2026'; s = 'ein Satz'; col = '#bff5ff'; o = win(t, T.prompt, 19.5, .6); }
if (o) { year.textContent = y; sub.textContent = s; year.style.color = sub.style.color = col; }
set(year, o); set(sub, o * .8);
let c = '', co = 0;
if (t > T.prompt && t < T.modern + 1.6) { c = type('ein becken mit wasser. in schön.', t, T.prompt + .3, 13); co = win(t, T.prompt, T.modern + 1.6, .4); }
if (co) cmd.textContent = c;
set(cmd, co);
const so = win(t, T.two - .5, T.end + .3, .8);
set(scroll, so);
if (so) {
const step = scroll.clientHeight * .215, x0 = w - (t - T.two + .5) * (w + chars.length * step) / (T.end - T.two + .3);
chars.forEach((e, i) => {
const x = x0 + i * step, vis = x > -step && x < w + step;
e.style.visibility = vis ? 'visible' : 'hidden';
if (vis) { e.style.transform = `translate(${x.toFixed(1)}px,${(Math.sin(x / w * 9 + t * 3) * scroll.clientHeight * .28).toFixed(1)}px)`; e.style.color = `hsl(${(x / w * 220 + 180 + t * 40) % 360},95%,72%)`; }
});
}
set(end1, sm(T.end + .5, T.end + 1.8, t) * (1 - sm(SEND - 2.2, SEND - .6, t)));
set(end2, sm(T.end + 2.6, T.end + 3.9, t) * (1 - sm(SEND - 2.2, SEND - .6, t)));
set(end3, sm(T.end + 4.6, T.end + 5.8, t) * (1 - sm(SEND - 1.6, SEND - .3, t)));
};
}

/* ================================================================ Ablauf */
let active = null;
export function run(ac, opts = {}) {
if (active) return active;
window.__lkEgg = true;
if (document.pointerLockElement) document.exitPointerLock();
const root = document.createElement('div');
root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000;cursor:none;opacity:1;transition:opacity .5s;user-select:none';
root.innerHTML = '<canvas style="width:100%;height:100%;display:block"></canvas><div style="position:absolute;left:0;right:0;top:46%;text-align:center;font:14px monospace;color:#6f7aa8;letter-spacing:.3em">DECRUNCHING <span>0</span>%</div><div style="position:absolute;right:10px;top:8px;font:11px monospace;color:#fff;opacity:.28;transition:opacity 1s">Esc &middot; M</div>';
document.body.appendChild(root);
const [cv, load, hint] = root.children, pct = load.querySelector('span');
let dead = false, raf = 0, src = null, gain = null, t0 = 0, muted = false, renderer = null, stage = null, text = null, scale = 1, ema = 16, last = 0, frames = 0, frozen = null, silent = false;
const block = e => {
if (e.type === 'keydown') {
if (e.code === 'Escape') stop();
else if (e.code === 'KeyM' && !e.repeat) { muted = !muted; if (gain) gain.gain.value = muted ? 0 : .6; }
if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d/.test(e.key)) e.preventDefault();
}
e.stopImmediatePropagation();
};
const EV = ['keydown', 'keypress'];
EV.forEach(n => window.addEventListener(n, block, true));
['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'wheel', 'contextmenu'].forEach(n => root.addEventListener(n, e => {
e.stopPropagation();
if (n === 'contextmenu') { e.preventDefault(); stop(); }
}));
function stop() {
if (dead) return; dead = true;
cancelAnimationFrame(raf);
EV.forEach(n => window.removeEventListener(n, block, true));
try { src && src.stop(); } catch (e) { }
try { ac && ac.close(); } catch (e) { }
src = gain = null;
root.style.opacity = 0;   // faengt waehrend des Ausblendens weiter die Maus, sonst bekaeme die Karte das Loslassen der rechten Taste
setTimeout(() => {
root.remove(); window.__lkEgg = false;
try { stage && stage.dispose(); if (renderer) { renderer.dispose(); renderer.forceContextLoss(); } } catch (e) { console.error(e); }
stage = renderer = null;
}, 520);
active = null; opts.onEnd && opts.onEnd();
}
function fail(msg) { load.textContent = msg; setTimeout(stop, 2500); }
function draw(t) {
const cssW = root.clientWidth || 2, cssH = root.clientHeight || 2, dpr = Math.min(devicePixelRatio || 1, 1536 / Math.max(cssW, cssH)) * scale;
const w = Math.max(2, cssW * dpr | 0), h = Math.max(2, cssH * dpr | 0);
if (cv.width !== w || cv.height !== h) renderer.setSize(w, h, false);
const sc = warp(t);
stage.frame(sc, w, h, t);
text(sc, cssW);
}
function loop(now) {
if (dead) return;
raf = requestAnimationFrame(loop);
if (frozen !== null) return;
if (last) { ema += (Math.min(100, now - last) - ema) * .06; if (++frames > 50 && ema > 29 && scale > .66) { scale = Math.max(.66, scale * .87); frames = 0; ema = 16; } }
last = now;
const t = silent ? (now - t0) / 1000 : Math.max(0, ac.currentTime - t0 - (ac.outputLatency || 0));
if (t >= DUR) return stop();
draw(t);
}
const api = active = { stop, seek(t) { frozen = t; if (stage) draw(t); }, info: () => ({ scale, ema, muted, ready: !!stage && !load.isConnected, state: ac && ac.state, info: renderer && { ...renderer.info.memory, programs: renderer.info.programs.length } }), DUR };
(async () => {
try {
renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.debug.onShaderError = (gl, prog, vs, fs) => { console.error('Shader', gl.getProgramInfoLog(prog), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)); };
} catch (e) { console.error(e); renderer = null; return fail('kein WebGL 2 - schade'); }
await idle();
if (dead) return;
try { stage = buildStage(renderer); text = buildText(root); root.appendChild(hint); } catch (e) { console.error(e); return fail('Shader sagt nein'); }
for (const t of [2, 20, 66, 111]) { stage.frame(warp(t), 64, 36, t); await idle(); if (dead) return; }   // Shader vorab uebersetzen, sonst ruckelt es mitten drin
const [L, Rr] = await synth(p => { pct.textContent = p * 100 | 0; });
if (dead) return;
load.remove();
setTimeout(() => { hint.style.opacity = 0; }, 3500);
if (frozen !== null) return draw(frozen);
try {
if (!ac) throw 0;
const buf = ac.createBuffer(2, L.length, SR); buf.copyToChannel(L, 0); buf.copyToChannel(Rr, 1);
src = ac.createBufferSource(); src.buffer = buf; gain = ac.createGain(); gain.gain.value = muted ? 0 : .6;
src.connect(gain); gain.connect(ac.destination);
await Promise.race([ac.resume(), new Promise(r => setTimeout(r, 800))]);
if (dead) return;
if (ac.state !== 'running') throw 0;
t0 = ac.currentTime + .08; src.start(t0);
} catch (e) { silent = true; t0 = performance.now(); }
raf = requestAnimationFrame(loop);
})();
return api;
}
