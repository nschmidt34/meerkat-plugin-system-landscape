/* Laborkarte 3D – Weltraum fuer das Setting "Raumstation": Sterne und Nebel, Sonne, die Erde (Karten der NASA, erde/CREDITS.md) mit Wolken, Staedtelichtern
   und Atmosphaere, weit gegenueber der Mond. Alles Teure (Rauschen) wird einmal in Texturen gerechnet; im Bild kostet der Planet nur ein paar Texturzugriffe. */
import * as THREE from './vendor/three.module.min.js';
import { SKY, clamp } from './c3kit.js';

const V3 = THREE.Vector3, Col = THREE.Color;
const NOISE = `
float h3(vec3 p){ p = fract(p*.3183099 + vec3(.71,.113,.419)); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x), mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x), mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y), f.z); }
float fb(vec3 p){ float v = 0., a = .5; for(int i=0;i<6;i++){ v += a*n3(p); p = p*2.07 + vec3(11.3,7.7,3.1); a *= .5; } return v; }`;

const BAKE_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const SURF_FS = `
uniform sampler2D uDay;
varying vec2 vUv; ${NOISE}
void main(){
  float lon = vUv.x*6.2831853, lat = (vUv.y-.5)*3.14159265;
  vec3 p = vec3(cos(lat)*cos(lon), sin(lat), cos(lat)*sin(lon));
  vec3 w = vec3(fb(p*2.1+5.), fb(p*2.1+9.), fb(p*2.1+13.)) - .5;
  float det = fb(p*9.);
  vec3 q = p*2.6 + w*2.2;
  float cl = smoothstep(.50,.80, fb(q + vec3(0, p.y*2.2, 0)) + (det-.5)*.18);      // Wolken rechnen wir selbst, sie liegen in alpha
  gl_FragColor = vec4(texture2D(uDay, vUv).rgb, cl);
}`;
const BG_FS = `
varying vec3 vDir; uniform vec3 uSun; uniform float uSunVis; ${NOISE}
void main(){
  vec3 d = normalize(vDir);
  vec3 col = vec3(.0022,.0032,.008);
  vec3 ax = normalize(vec3(.42,.78,-.46));
  float bd = dot(d,ax)*2.6, band = exp(-bd*bd);
  float n = fb(d*3.2+2.), m = fb(d*6.5+8.);
  col += band * (vec3(.030,.038,.085)*n*1.6 + vec3(.075,.030,.090)*smoothstep(.45,.8,m));
  col *= 1. - .75*band*smoothstep(.5,.72,fb(d*9.+4.));
  col += vec3(.010,.045,.060) * smoothstep(.55,.85,fb(d*2.+17.));
  float s = max(dot(d,uSun),0.);
  col += uSunVis * (smoothstep(.99955,.9998,s)*vec3(1.,.95,.85)*30. + vec3(1.,.82,.55)*(pow(s,900.)*4. + pow(s,90.)*.55 + pow(s,9.)*.075));
  gl_FragColor = vec4(col, 1.);
}`;

const PLANET_VS = `
varying vec3 vN, vW; varying vec3 vO;
void main(){ vO = position; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const PLANET_FS = `
uniform sampler2D uMap, uLights; uniform vec3 uSun, uSunCol; uniform float uSpin, uCloud;
varying vec3 vN, vW; varying vec3 vO;
void main(){
  vec3 p = normalize(vO);
  float u = -atan(p.z, abs(p.x) + abs(p.z) < 1e-6 ? 1e-6 : p.x) * .15915494, v = asin(clamp(p.y,-1.,1.)) * .31830989 + .5;
  float u2 = fract(u + .5) - .5;
  float uu = fwidth(u) <= fwidth(u2) + 1e-6 ? u : u2;                 // ohne Naht am Datumswechsel
  vec4 t = texture2D(uMap, vec2(uu + uSpin, v));
  float cl = texture2D(uMap, vec2(uu + uCloud, v)).a;
  vec3 base = pow(max(t.rgb, vec3(0.)), vec3(2.2));
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  float nl = dot(N, uSun);
  float day = smoothstep(-.12, .22, nl);
  vec3 c = base * (max(nl,0.)*1.35 + .012) * uSunCol;
  float water = smoothstep(.02,.10, t.b - max(t.r, t.g*.92));
  c += uSunCol * water * pow(max(dot(reflect(-uSun,N),V),0.), 60.) * 1.6 * (1.-cl);
  c += base * vec3(.34,.50,.95) * (1.-day) * .20 + vec3(.0015,.004,.012) * water * (1.-day);      // Mondschein: die Landmassen bleiben auch nachts zu erkennen
  c = mix(c, uSunCol*(max(nl,0.)*1.25 + .01) + vec3(.010,.015,.028)*(1.-day), cl*mix(.45,.82,day));
  float L = pow(texture2D(uLights, vec2(uu + uSpin, v)).r, .85) * 1.15;
  c += vec3(1.,.66,.28) * L * 2.6 * (1.-day) * (1.-cl*.8);
  float dusk = exp(-(nl*5.5)*(nl*5.5));
  c += vec3(.55,.16,.04) * dusk * (.10 + .5*cl);
  float fr = pow(clamp(1. - dot(N,V), 0., 1.), 2.6);
  c = mix(c, vec3(.22,.48,1.05) * (day*.95 + .02), fr*.85);
  c *= mix(1., .5, day);                                              // Tagseite gedaempft, damit sich die Stationen davor abheben
  gl_FragColor = vec4(c, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const ATMO_FS = `
uniform vec3 uSun; uniform float uR; uniform vec3 uC;
varying vec3 vN, vW; varying vec3 vO;
void main(){
  vec3 rd = normalize(vW - cameraPosition), oc = uC - cameraPosition;
  float tc = dot(oc, rd);
  float b = length(oc - rd*tc) / uR;
  float a = smoothstep(1.075, 1.0, b); a *= a;
  vec3 q = normalize(cameraPosition + rd*tc - uC);
  float nl = dot(q, uSun);
  vec3 col = mix(vec3(.9,.32,.10), vec3(.28,.58,1.25), smoothstep(-.02,.32,nl)) * smoothstep(-.28,.12,nl);
  gl_FragColor = vec4(col * a * 1.9 + vec3(.01,.02,.05)*a, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const MOND_VS = `
varying vec2 vUv; varying vec3 vN;
void main(){ vUv = uv; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position,1.); }`;
const MOND_FS = `
uniform sampler2D uMap; uniform vec3 uSun, uSunCol;
varying vec2 vUv; varying vec3 vN;
void main(){
  vec3 t = pow(texture2D(uMap, vUv).rgb, vec3(2.2));
  float nl = dot(normalize(vN), uSun);
  vec3 c = t * uSunCol * (max(nl,0.)*.9 + smoothstep(-.05,.25,nl)*.8) + t * vec3(.16,.22,.36);      // Nachtseite im Erdschein
  gl_FragColor = vec4(c, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const R = 1750, POS = new V3(-560, -2500, -1500);
const MOND_R = 230, MOND_POS = new V3(.30, -.09, .95).normalize().multiplyScalar(5200);       // gegenueber der Erde, weit draussen
const EUROPA = .675;                                                          // so weit gedreht, liegt anfangs Europa zur Kamera des Ueberblicks
const bild = (name, fertig) => new THREE.TextureLoader().load(new URL('./erde/' + name, import.meta.url).href, t => { t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; fertig(t); },
  undefined, () => console.warn('Laborkarte: Bild fehlt: erde/' + name));
const einfarbig = (r, g, b) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; return t; };

function bake(renderer, rt, fs, uniforms) {
  const sc = new THREE.Scene(), m = new THREE.ShaderMaterial({ uniforms, vertexShader: BAKE_VS, fragmentShader: fs, depthTest: false, depthWrite: false });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; sc.add(q);
  const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(sc, new THREE.Camera()); renderer.setRenderTarget(old);
  m.dispose(); q.geometry.dispose(); return rt;
}

function sunFor(mode) {
  if (mode === 'night') return new V3(.86, -.2, -.5).normalize();
  if (mode === 'dusk') return new V3(.9, .2, -.25).normalize();
  if (mode === 'day') return new V3(.62, .55, .56).normalize();
  const d = new Date(), a = (d.getHours() + d.getMinutes() / 60 - 12) / 24 * Math.PI * 2;
  return new V3(Math.sin(a) * .9 + .1, Math.cos(a) * .55 + .08, Math.cos(a) * .7 - .25).normalize();
}

export function createSpace({ renderer, scene, camera, sun, hemi, ambient, cfg }) {
  let made = null, on = false, key = '';
  const group = new THREE.Group(); group.name = 'weltraum'; group.visible = false; scene.add(group);

  function make() {
    const surf = new THREE.WebGLRenderTarget(4096, 2048, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    surf.texture.wrapS = THREE.RepeatWrapping; surf.texture.anisotropy = 8;
    const du = { uDay: { value: einfarbig(10, 26, 62) } };                    // bis die Karte geladen ist: nur Meer
    bake(renderer, surf, SURF_FS, du);
    const u = { uMap: { value: surf.texture }, uLights: { value: einfarbig(0, 0, 0) }, uSun: { value: new V3() }, uSunCol: { value: new Col(1, 1, 1) }, uSpin: { value: EUROPA }, uCloud: { value: 0 } };
    bild('tag.jpg', t => { du.uDay.value = t; bake(renderer, surf, SURF_FS, du); t.dispose(); });
    bild('nacht.jpg', t => { u.uLights.value = t; });
    const planet = new THREE.Mesh(new THREE.SphereGeometry(R, 128, 72), new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLANET_VS, fragmentShader: PLANET_FS, fog: false }));
    planet.position.copy(POS); planet.rotation.z = .38; planet.renderOrder = 9000; group.add(planet);
    const au = { uSun: u.uSun, uR: { value: R }, uC: { value: POS } };
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.08, 96, 54), new THREE.ShaderMaterial({ uniforms: au, vertexShader: PLANET_VS, fragmentShader: ATMO_FS, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    atmo.position.copy(POS); atmo.renderOrder = 9001; group.add(atmo);
    const mu = { uMap: { value: einfarbig(120, 120, 118) }, uSun: u.uSun, uSunCol: u.uSunCol };
    const mond = new THREE.Mesh(new THREE.SphereGeometry(MOND_R, 64, 40), new THREE.ShaderMaterial({ uniforms: mu, vertexShader: MOND_VS, fragmentShader: MOND_FS, fog: false }));
    mond.position.copy(MOND_POS); mond.lookAt(0, 0, 0); mond.rotateY(-Math.PI / 2); mond.renderOrder = 9000; group.add(mond);      // die vertraute Seite zeigt zu uns
    bild('mond.jpg', t => { mu.uMap.value = t; });
    /* Sterne */
    const N = 4200, p = new Float32Array(N * 3), c = new Float32Array(N * 3), v = new V3();
    let s = 12345; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < N; i++) {
      v.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); if (v.lengthSq() > 1 || v.lengthSq() < .01) { i--; continue; }
      v.normalize().multiplyScalar(7400); p.set([v.x, v.y, v.z], i * 3);
      const b = Math.pow(rnd(), 3.2) * 1.7 + .12, t = rnd(); c.set([b * (.75 + .3 * t), b * .88, b * (1.1 - .3 * t)], i * 3);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(p, 3)); sg.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.1, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }));
    stars.frustumCulled = false; stars.renderOrder = 9002; stars.userData.wusel = null; group.add(stars);
    /* Hintergrund (Nebel, Sonne) als Wuerfeltextur */
    const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
    const bgScene = new THREE.Scene(), bgU = { uSun: { value: new V3() }, uSunVis: { value: 1 } };
    bgScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({ uniforms: bgU, side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`, fragmentShader: BG_FS })));
    const cc = new THREE.CubeCamera(.1, 100, cube);
    /* Umgebung fuer Spiegelungen auf dem Metall: Nebel plus Planetenschein */
    const envScene = new THREE.Scene(), eu = { uSun: { value: new V3() }, uCol: { value: new Col() } };
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({ uniforms: eu, side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 uSun, uCol; void main(){ vec3 d = normalize(vDir); float s = max(dot(d,uSun),0.);
        vec3 c = vec3(.02,.03,.06) + vec3(.10,.22,.48)*smoothstep(.15,-.6,d.y)*(.35+.65*smoothstep(-.2,.5,uSun.y)) + uCol*(pow(s,40.)*6. + pow(s,4.)*.35);
        gl_FragColor = vec4(c,1.); }` })));
    const pmrem = new THREE.PMREMGenerator(renderer);
    made = { u, planet, stars, cube, cc, bgScene, bgU, envScene, eu, pmrem, env: null, sun: new V3(), col: new Col() };
  }

  function retune(mode) {
    const d = sunFor(mode); made.sun.copy(d);
    const night = mode === 'night', dusk = mode === 'dusk';
    made.col.setRGB(...(dusk ? [1, .66, .4] : [1, .95, .87]));
    made.u.uSun.value.copy(d); made.u.uSunCol.value.copy(made.col);
    made.bgU.uSun.value.copy(d); made.bgU.uSunVis.value = night ? .35 : 1;
    made.cc.update(renderer, made.bgScene); scene.background = made.cube.texture;
    made.eu.uSun.value.copy(d); made.eu.uCol.value.copy(made.col).multiplyScalar(night ? .08 : 1);
    const old = made.env; made.env = made.pmrem.fromScene(made.envScene, 0, .1, 100); scene.environment = made.env.texture; if (old) old.dispose();
    scene.environmentIntensity = night ? .8 : 1.1;
    const t = sun.target.position; t.set(0, 0, 0);
    if (night) { sun.position.set(-200, 330, 260); sun.color.setRGB(.5, .65, 1); sun.intensity = 1.25; hemi.intensity = .7; hemi.color.setRGB(.3, .42, .95); hemi.groundColor.setRGB(.08, .14, .34); ambient.intensity = .42; }
    else { sun.position.copy(d).multiplyScalar(500); if (sun.position.y < 90) sun.position.y = 90; sun.color.copy(made.col); sun.intensity = dusk ? 2.6 : 3.0; hemi.intensity = .55; hemi.color.setRGB(.45, .55, .85); hemi.groundColor.setRGB(.10, .22, .48); ambient.intensity = .28; }
    ambient.color.setRGB(.45, .55, .95);
  }

  return {
    group,
    get on() { return on; },
    set(v) {
      if (v === on) return; on = v;
      if (v && !made) make();
      group.visible = v; key = '';
      if (!v) scene.background = null;
    },
    update(dt, t, level, renderer) {
      SKY.night = 1; SKY.lamp = 1; SKY.t = t;
      const mode = cfg.tod || 'night', k = mode + (mode === 'auto' ? Math.floor(Date.now() / 600000) : '');
      if (k !== key) { key = k; retune(mode); }
      SKY.sun.copy(made.sun);
      made.u.uSpin.value = EUROPA - t / 2400; made.u.uCloud.value = .31 - t / 1800;       // eine Umdrehung in 40 Minuten, die Wolken etwas schneller
      made.stars.position.copy(camera.position);
      if (scene.fog) scene.fog.density = 0;
      renderer.toneMappingExposure = 1.02;
    },
  };
}
