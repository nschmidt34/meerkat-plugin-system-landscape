/* Laborkarte 3D – Darstellung: Himmel (Sterne, Mond, Sonne, Wolken, Polarlicht), Tageszeit, Umgebungslicht, Nachbearbeitung
   (Glueh-Effekt/Bloom, Umgebungsverdeckung, Mehrfach-Glaettung, Vignette, Kornraster gegen Farbstufen) und die Qualitaetsstufen
   niedrig / hoch / maximal.  Laeuft ohne Dateien von aussen. Nutzt SKY aus c3kit.js, damit alle Module die Tageszeit kennen. */
import * as THREE from './vendor/three.module.min.js';
import { EffectComposer } from './vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from './vendor/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from './vendor/jsm/postprocessing/ShaderPass.js';
import { FullScreenQuad } from './vendor/jsm/postprocessing/Pass.js';
import { SKY, Q, clamp, lerp } from './c3kit.js';

const V3 = THREE.Vector3, Col = THREE.Color;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ------------------------------------------------------------------ Qualitaetsstufen */
export const QUALITY = {
  low: { name: 'Niedrig', pr: 1, shadows: false, shadow: 1024, post: false, samples: 0, bloom: 0, ao: false, aniso: 2 },
  high: { name: 'Hoch', pr: 1.5, shadow: 2048, post: true, samples: 4, bloom: 1, ao: false, aniso: 8 },
  max: { name: 'Maximal', pr: 2.4, shadow: 4096, post: true, samples: 4, bloom: 1.25, ao: true, aniso: 16 },
};
const ORDER = ['low', 'high', 'max'];

/* ------------------------------------------------------------------ Himmel */
const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`;
const SKY_FS = `
varying vec3 vDir;
uniform vec3 uSun, uMoon, uTop, uMid, uHor, uGlow, uCloudDark, uCloudLit;
uniform float uTime, uStars, uCloud, uAurora, uSunGlow, uMoonVis, uSunVis;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float h31(vec3 p){ p = fract(p*.1031); p += dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*vn(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return v; }
void main(){
  vec3 d = normalize(vDir); float h = max(d.y,0.);
  vec3 col = mix(uHor, uMid, smoothstep(0.,.22,h)); col = mix(col, uTop, smoothstep(.18,.85,h));
  col += uGlow * pow(1.-h, 7.);                                         // Lichtglocke der Stadt am Horizont
  col += vec3(1.,.55,.25) * uSunGlow * pow(max(dot(d,uSun),0.), 5.) * smoothstep(-.05,.3,1.-h);
  if (d.y < 0.) col = mix(uHor, uHor*.45, smoothstep(0.,.35,-d.y));
  // Sterne
  if (uStars > 0. && d.y > 0.) {
    vec3 p = d*190.; vec3 c = floor(p); vec3 f = fract(p)-.5; float r = h31(c);
    vec3 off = (vec3(h31(c+1.),h31(c+2.),h31(c+3.))-.5)*.55; float dist = length(f-off);
    float sz = .06 + .2*h31(c+7.); float tw = .55 + .45*sin(uTime*(1.2+r*5.) + r*60.);
    float st = step(.935,r) * smoothstep(sz,0.,dist) * tw;
    vec3 tint = mix(vec3(.75,.85,1.), vec3(1.,.9,.75), h31(c+11.));
    col += tint * st * 2.4 * uStars * smoothstep(.0,.2,d.y);
    // Milchstrasse: schwaches Band
    float mw = exp(-pow(dot(d, normalize(vec3(.35,.8,-.5))) * 5., 2.)); col += vec3(.5,.55,.8) * mw * (.05 + .06*fbm(d.xz*9.+3.)) * uStars;
  }
  // Polarlicht
  if (uAurora > 0. && d.y > .04) {
    vec2 q = vec2(d.x, d.z) / (d.y + .35);
    float w = fbm(q*1.6 + vec2(uTime*.02, 0.)); float band = exp(-pow((d.y - (.34 + .12*sin(q.x*2.4 + w*5. + uTime*.05)))*7., 2.));
    float ray = .82 + .18*vn(vec2(q.x*14., uTime*.08)); vec3 ac = mix(vec3(.1,1.,.55), vec3(.55,.3,1.), smoothstep(.25,.7,d.y + .2*w));
    col += ac * band * ray * uAurora * .38 * smoothstep(.04,.22,d.y);
  }
  // Wolken
  if (uCloud > 0. && d.y > .01) {
    vec2 p = d.xz / (d.y + .16) * 1.15 + vec2(uTime*.006, uTime*.003);
    float n = fbm(p*1.25), n2 = fbm(p*1.25 + uSun.xz*.12);
    float dens = smoothstep(.5,.8,n) * smoothstep(.01,.22,d.y) * uCloud;
    float lit = clamp((n - n2)*3.2 + .5, 0., 1.);
    col = mix(col, mix(uCloudDark, uCloudLit, lit), clamp(dens,0.,.92));
  }
  // Mond
  { float md = dot(d,uMoon); vec3 mx = normalize(cross(uMoon, vec3(0.,1.,.001))), my = cross(mx,uMoon);
    vec2 mp = vec2(dot(d,mx), dot(d,my)) / .033;
    float disc = smoothstep(cos(.034), cos(.030), md);
    float tex = .78 + .22*fbm(mp*2.6) - .16*smoothstep(.55,.75,fbm(mp*1.3+4.));
    col += uMoonVis * (disc * vec3(1.0,.97,.9) * 2.6 * tex + vec3(.55,.65,1.) * (pow(max(md,0.),260.)*.8 + pow(max(md,0.),22.)*.09)); }
  // Sonne
  { float sd = dot(d,uSun); col += uSunVis * (smoothstep(cos(.03),cos(.026),sd) * vec3(1.,.95,.82) * 22. + vec3(1.,.8,.5)*pow(max(sd,0.),70.)*1.8 + vec3(1.,.75,.45)*pow(max(sd,0.),8.)*.35); }
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeSky() {
  const u = {
    uSun: { value: new V3(0, -1, 0) }, uMoon: { value: new V3(0, 1, 0) }, uTop: { value: new Col() }, uMid: { value: new Col() }, uHor: { value: new Col() }, uGlow: { value: new Col() },
    uCloudDark: { value: new Col() }, uCloudLit: { value: new Col() }, uTime: { value: 0 }, uStars: { value: 1 }, uCloud: { value: .5 }, uAurora: { value: .5 }, uSunGlow: { value: 0 }, uMoonVis: { value: 1 }, uSunVis: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, fog: false, toneMapped: true });
  const geo = new THREE.SphereGeometry(1000, 48, 24);
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10000; mesh.name = 'himmel'; mesh.userData.noAO = true;
  return { u, mat, geo, mesh };
}

/* ------------------------------------------------------------------ Tageszeit */
const PAL = {   // Farben im linearen Raum
  night: { top: [.004, .008, .03], mid: [.012, .026, .085], hor: [.035, .055, .13], glow: [.07, .06, .12], cd: [.012, .016, .035], cl: [.06, .075, .15], fog: [.02, .035, .075] },
  dusk: { top: [.03, .06, .22], mid: [.22, .14, .34], hor: [.95, .38, .16], glow: [.25, .1, .08], cd: [.1, .07, .12], cl: [1.0, .5, .3], fog: [.3, .17, .2] },
  day: { top: [.05, .2, .62], mid: [.16, .38, .8], hor: [.5, .66, .88], glow: [0, 0, 0], cd: [.5, .55, .65], cl: [1.1, 1.1, 1.1], fog: [.32, .46, .66] },
};
const mix3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const blend = (key, wDay, wDusk) => { const n = PAL.night[key], d = PAL.day[key], s = PAL.dusk[key], wN = 1 - wDay - wDusk; return [n[0] * wN + d[0] * wDay + s[0] * wDusk, n[1] * wN + d[1] * wDay + s[1] * wDusk, n[2] * wN + d[2] * wDay + s[2] * wDusk]; };

function sunAt(hour, mode) {                    // Richtung zur Sonne
  if (mode === 'night') return new V3(.5, -.62, .42).normalize();      // Sonne weit unter dem Horizont, Mond steht gegenueber
  if (mode === 'dusk') return new V3(.9, .075, .35).normalize();
  if (mode === 'day') return new V3(-.35, .62, -.4).normalize();
  const a = (hour - 12) / 24 * Math.PI * 2;                            // Echtzeit: Dezember, niedrige Sonne
  return new V3(Math.sin(a), Math.cos(a) * .66 - .1, -.38 * Math.cos(a)).normalize();
}
function moonFor(sun) { const m = sun.clone().negate(); m.y = Math.max(m.y, .42); m.x = clamp(m.x, -.75, .75); return m.normalize(); }

/* ------------------------------------------------------------------ Nachbearbeitung: Vignette, Sattigung, Korn */
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: .5 }, uGrain: { value: .012 }, uSat: { value: 1.08 }, uTime: { value: 0 }, uTilt: { value: 0 }, uAspect: { value: 1.6 }, uTexel: { value: new THREE.Vector2() } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig, uGrain, uSat, uTime, uTilt, uAspect; uniform vec2 uTexel; varying vec2 vUv;
  float lum(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
  void main(){
    vec2 uv = vUv; vec4 c = texture2D(tDiffuse, uv);
    if (uTexel.x > 0.) {                                                     // FXAA (kurze Fassung)
      float nw = lum(texture2D(tDiffuse, uv + vec2(-1.,-1.)*uTexel).rgb), ne = lum(texture2D(tDiffuse, uv + vec2(1.,-1.)*uTexel).rgb);
      float sw = lum(texture2D(tDiffuse, uv + vec2(-1.,1.)*uTexel).rgb), se = lum(texture2D(tDiffuse, uv + vec2(1.,1.)*uTexel).rgb), m = lum(c.rgb);
      float lo = min(m, min(min(nw,ne), min(sw,se))), hi = max(m, max(max(nw,ne), max(sw,se)));
      if (hi - lo > max(.04, hi*.125)) {
        vec2 d = vec2(-((nw+ne)-(sw+se)), (nw+sw)-(ne+se));
        float red = max((nw+ne+sw+se)*.03125, .0078125);
        d = clamp(d / (min(abs(d.x), abs(d.y)) + red), -6., 6.) * uTexel;
        vec3 a = .5 * (texture2D(tDiffuse, uv + d*(1./3.-.5)).rgb + texture2D(tDiffuse, uv + d*(2./3.-.5)).rgb);
        vec3 b = a*.5 + .25 * (texture2D(tDiffuse, uv - d*.5).rgb + texture2D(tDiffuse, uv + d*.5).rgb);
        float lb = lum(b); c.rgb = (lb < lo || lb > hi) ? a : b;
      }
    }
    if (uTilt > 0.) {                                                        // Miniatur-Effekt: oben und unten unscharf
      float k = smoothstep(.18,.5,abs(uv.y-.52)) * uTilt; vec3 s = c.rgb; float tot = 1.;
      for (int i=1;i<=6;i++){ float o = float(i)*.0022*k*4.; s += texture2D(tDiffuse, uv+vec2(0.,o)).rgb + texture2D(tDiffuse, uv-vec2(0.,o)).rgb; s += texture2D(tDiffuse, uv+vec2(o/uAspect,0.)).rgb*.5 + texture2D(tDiffuse, uv-vec2(o/uAspect,0.)).rgb*.5; tot += 3.; }
      c.rgb = mix(c.rgb, s/tot, clamp(k*1.4,0.,1.));
    }
    vec2 q = uv - .5; c.rgb *= 1. - uVig * dot(q,q) * 1.5;
    float l = dot(c.rgb, vec3(.2126,.7152,.0722)); c.rgb = mix(vec3(l), c.rgb, uSat);
    float n = fract(sin(dot(uv*vec2(1731.,977.) + uTime, vec2(12.9898,78.233))) * 43758.5453) - .5; c.rgb += n * uGrain;
    gl_FragColor = c;
  }`,
};

/* Bereinigung vor dem Bloom: ein einziger unendlicher/ungueltiger Pixel (Sonnenspiegelung, Nullnormale) wuerde sich sonst als grosses schwarzes Rechteck ausbreiten */
const CleanShader = {
  uniforms: { tDiffuse: { value: null } }, vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.,0.,0.,1.); c.rgb = clamp(c.rgb, 0., 60.); gl_FragColor = c; }`,
};

/* ------------------------------------------------------------------ Eingebaute Grafik: billigere Shader und eine schlanke Nachbearbeitung */
const WEAK_RE = /intel(?!.*\barc\b)|uhd graphics|hd graphics|iris|llvmpipe|swiftshader|basic render|radeon\(tm\) graphics|vega \d+ graphics/i;
const gpuName = gl => { try { const d = gl.getExtension('WEBGL_debug_renderer_info'); return String(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch (e) { return ''; } };
export function isWeakGpu() {
  try { const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return true; const n = gpuName(gl), l = gl.getExtension('WEBGL_lose_context'); l && l.loseContext(); return WEAK_RE.test(n); } catch (e) { return false; }
}
function patchChunks() {
  const C = THREE.ShaderChunk;
  // Schatten: vier Proben mit bilinearer Mischung statt der teuren weichen Variante
  let s = C.shadowmap_pars_fragment; const a = s.indexOf('float getShadow( sampler2D shadowMap'), b = s.indexOf('vec2 cubeToUV');
  if (a > 0 && b > a) C.shadowmap_pars_fragment = s.slice(0, a) + `float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
    float shadow = 1.0;
    shadowCoord.xyz /= shadowCoord.w;
    shadowCoord.z += shadowBias;
    bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
    if ( inFrustum && shadowCoord.z <= 1.0 ) {
      vec2 texel = 1.0 / shadowMapSize, p = shadowCoord.xy * shadowMapSize - 0.5, f = fract( p ), q = ( floor( p ) + 0.5 ) * texel;
      float z = shadowCoord.z;
      shadow = mix( mix( texture2DCompare( shadowMap, q, z ), texture2DCompare( shadowMap, q + vec2( texel.x, 0.0 ), z ), f.x ),
        mix( texture2DCompare( shadowMap, q + vec2( 0.0, texel.y ), z ), texture2DCompare( shadowMap, q + texel, z ), f.x ), f.y );
    }
    return mix( 1.0, shadow, shadowIntensity );
  }
` + s.slice(b);
  // Spiegelung: bei rauen Flaechen reicht das ohnehin berechnete diffuse Umgebungslicht
  C.lights_fragment_maps = C.lights_fragment_maps.replace('radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
    'radiance += material.roughness > .72 ? iblIrradiance * RECIPROCAL_PI : getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );');
}

/* Ein Durchgang nach dem Bild statt fuenf: Kantenglaettung, Glanz dazu, Tonwerte, Vignette, Korn. */
function makeLeanComposer(renderer, scene, camera, w, h) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace });
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), .6, .7, .7);
  bloom.blendMaterial.visible = false;                                   // gemischt wird erst im letzten Durchgang
  const hp = bloom.materialHighPassFilter;
  hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.,0.,0.,1.); texel.rgb = clamp(texel.rgb, 0., 60.);');
  const mat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: rt.texture }, tBloom: { value: bloom.renderTargetsHorizontal[0].texture }, uBloom: { value: 1 }, uVig: { value: .5 }, uGrain: { value: .012 }, uSat: { value: 1.08 }, uTime: { value: 0 }, uTilt: { value: 0 }, uAspect: { value: 1.6 }, uSharp: { value: 0 }, uTexel: { value: new THREE.Vector2() } },
    depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse, tBloom; uniform float uBloom, uVig, uGrain, uSat, uTime, uSharp; uniform vec2 uTexel; varying vec2 vUv;
    vec3 get(vec2 p){ vec3 c = texture2D(tDiffuse, p).rgb; if (any(isnan(c)) || any(isinf(c))) return vec3(0.); return clamp(c, 0., 60.); }
    float lum(vec3 c){ float l = dot(c, vec3(.299,.587,.114)); return sqrt(l / (1. + l)); }
    void main(){
      vec2 uv = vUv; vec3 c = get(uv);
      vec3 cnw = get(uv + vec2(-1.,-1.)*uTexel), cne = get(uv + vec2(1.,-1.)*uTexel), csw = get(uv + vec2(-1.,1.)*uTexel), cse = get(uv + vec2(1.,1.)*uTexel);
      float nw = lum(cnw), ne = lum(cne), sw = lum(csw), se = lum(cse), m = lum(c);
      float lo = min(m, min(min(nw,ne), min(sw,se))), hi = max(m, max(max(nw,ne), max(sw,se)));
      if (hi - lo > max(.04, hi*.125)) {
        vec2 d = vec2(-((nw+ne)-(sw+se)), (nw+sw)-(ne+se));
        float red = max((nw+ne+sw+se)*.03125, .0078125);
        d = clamp(d / (min(abs(d.x), abs(d.y)) + red), -6., 6.) * uTexel;
        vec3 a = .5 * (get(uv + d*(1./3.-.5)) + get(uv + d*(2./3.-.5)));
        vec3 b = a*.5 + .25 * (get(uv - d*.5) + get(uv + d*.5));
        float lb = lum(b); c = (lb < lo || lb > hi) ? a : b;
      } else c = max(vec3(0.), c + (c - .25 * (cnw + cne + csw + cse)) * uSharp);
      c += texture2D(tBloom, uv).rgb * uBloom;
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec2 q = uv - .5; gl_FragColor.rgb *= 1. - uVig * dot(q,q) * 1.5;
      float l = dot(gl_FragColor.rgb, vec3(.2126,.7152,.0722)); gl_FragColor.rgb = mix(vec3(l), gl_FragColor.rgb, uSat);
      float n = fract(sin(dot(uv*vec2(1731.,977.) + uTime, vec2(12.9898,78.233))) * 43758.5453) - .5; gl_FragColor.rgb += n * uGrain;
    }`,
  });
  const quad = new FullScreenQuad(mat);
  let cw = w, ch = h, pr = renderer.getPixelRatio();
  const size = () => { const W = Math.max(1, Math.floor(cw * pr)), H = Math.max(1, Math.floor(ch * pr)); rt.setSize(W, H); bloom.setSize(Math.round(W / 2), Math.round(H / 2)); mat.uniforms.uTexel.value.set(1 / W, 1 / H); };
  size();
  return {
    bloom, finish: { uniforms: mat.uniforms },
    renderTarget1: rt, renderTarget2: { dispose() { bloom.dispose(); quad.dispose(); mat.dispose(); } },
    setSize(a, b) { cw = a; ch = b; size(); }, setPixelRatio(p) { pr = p; mat.uniforms.uSharp.value = Math.min(.45, Math.max(0, (.93 - p) * 1.3)); },
    render(dt) {
      renderer.setRenderTarget(rt); renderer.render(scene, camera);
      const on = bloom.strength > 0; mat.uniforms.uBloom.value = on ? 1 : 0;
      if (on) bloom.render(renderer, null, rt, dt, false);
      renderer.setRenderTarget(null); quad.render(renderer);
    },
  };
}

/* ------------------------------------------------------------------ Hauptobjekt */
export function createFx({ renderer, scene, camera, sun, hemi, ambient, cfg, onChange }) {
  const sky = makeSky(); scene.add(sky.mesh);
  const envScene = new THREE.Scene(); const envMesh = new THREE.Mesh(sky.geo, sky.mat); envMesh.frustumCulled = false; envScene.add(envMesh);
  const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null, envKey = '';
  scene.fog = new THREE.FogExp2(0x060a14, .0019);
  const fx = { sky, level: 'high', composer: null, passes: {}, hour: 0, auto: false, parts: { shadows: true, bloom: true, ao: true }, scale: 1 };
  // Eingebaute Grafik (Intel UHD/HD/Iris, AMD-APU) oder Software-Rendering: auf "Hoch" ohne MSAA und ohne Ueberabtastung, dafuer FXAA
  fx.gpu = gpuName(renderer.getContext());
  fx.weak = WEAK_RE.test(fx.gpu);
  if (fx.weak) patchChunks();
  const lean = () => fx.weak && fx.level === 'high';
  let w = 1, h = 1, time = 0;
  const dir = new V3(), light = new V3(), target = sun.target.position;

  function hourNow() { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }

  fx.setTime = mode => { cfg.tod = mode; envKey = ''; };
  fx.space = null;                                              // Setting "Raumstation": Himmel, Licht und Umgebung kommen von dort (c3st_space.js)
  fx.spaceChanged = () => { envKey = ''; sky.mesh.visible = !(fx.space && fx.space.on); fx.applyShadows(); };

  fx.update = (dt, clockT, free) => {
    time += dt; if (!fx.composer && renderer.xr.isPresenting) renderer.info.reset();
    if (fx.space && fx.space.on) {
      fx.space.update(dt, clockT, fx.level, renderer);
      if (fx.passes.bloom) { const b = fx.passes.bloom; b.strength = QUALITY[fx.level].bloom * (fx.parts.bloom ? 1 : 0) * .5; b.radius = .55; b.threshold = 1.0; }
      if (fx.passes.finish) { fx.passes.finish.uniforms.uTime.value = time % 10; fx.passes.finish.uniforms.uTilt.value = 0; fx.passes.finish.uniforms.uAspect.value = w / h; }
      return;
    }
    const mode = cfg.tod || 'night', hr = mode === 'auto' ? hourNow() : 0;
    const sd = sunAt(hr, mode), md = moonFor(sd), sy = sd.y;
    const wDay = smooth(.1, .42, sy), wDusk = (1 - wDay) * smooth(-.22, -.01, sy);
    const night = clamp(1 - wDay - wDusk * .6, 0, 1);
    SKY.night = night; SKY.lamp = clamp(1 - smooth(.08, .5, sy) * 1.05, 0, 1); SKY.sun.copy(sy > -.05 ? sd : md); SKY.t = time;
    const U = sky.u; U.uSun.value.copy(sd); U.uMoon.value.copy(md); U.uTime.value = time;
    U.uTop.value.setRGB(...blend('top', wDay, wDusk)); U.uMid.value.setRGB(...blend('mid', wDay, wDusk)); U.uHor.value.setRGB(...blend('hor', wDay, wDusk)); U.uGlow.value.setRGB(...blend('glow', wDay, wDusk));
    U.uCloudDark.value.setRGB(...blend('cd', wDay, wDusk)); U.uCloudLit.value.setRGB(...blend('cl', wDay, wDusk));
    U.uStars.value = smooth(.35, .9, 1 - wDay - wDusk * .5) * (cfg.stars === false ? 0 : 1); U.uAurora.value = (night > .8 && fx.level !== 'low' && cfg.aurora !== false) ? .6 : 0; U.uCloud.value = fx.level === 'low' ? .3 : lerp(.6, .75, wDay);
    U.uSunGlow.value = wDusk * 1.3 + wDay * .15; U.uSunVis.value = smooth(-.06, .02, sy); U.uMoonVis.value = smooth(.5, .95, night);
    // Licht: Mond bzw. Sonne (Schattenwinkel nie flacher als ca. 20 Grad)
    const lightDir = (sy > -.04 ? sd : md).clone(); lightDir.y = Math.max(lightDir.y, .34); lightDir.normalize();
    const moonK = 1 - wDay - wDusk * .5, c = new Col().setRGB(...mix3(mix3([.68, .78, 1], [1, .93, .82], wDay), [1, .6, .32], wDusk));
    sun.color.copy(c); sun.intensity = lerp(lerp(1.15, 3.1, wDay), 2.2, wDusk); sun.position.copy(target).addScaledVector(lightDir, 330);
    hemi.color.setRGB(...mix3(mix3([.35, .47, 1], [.6, .75, 1], wDay), [.9, .55, .45], wDusk)); hemi.groundColor.setRGB(...mix3(mix3([.03, .05, .1], [.18, .17, .15], wDay), [.12, .06, .06], wDusk)); hemi.intensity = lerp(lerp(.75, 1.0, wDay), .9, wDusk);
    if (ambient) { ambient.color.setRGB(...mix3([.3, .38, .8], [.7, .78, .95], wDay)); ambient.intensity = lerp(.3, .35, wDay); }
    scene.environmentIntensity = lerp(lerp(.55, 1.0, wDay), .85, wDusk);
    const fc = blend('fog', wDay, wDusk); scene.fog.color.setRGB(...fc); scene.fog.density = lerp(.0019, .0012, wDay) * (1 + wDusk * .5);
    renderer.toneMappingExposure = lerp(lerp(1.05, .95, wDay), 1.0, wDusk);
    if (fx.passes.bloom) { const b = fx.passes.bloom, k = QUALITY[fx.level].bloom * (fx.parts.bloom ? 1 : 0); b.strength = k * lerp(.42, .18, wDay) * (1 + wDusk * .5); b.radius = .5; b.threshold = lerp(1.0, 1.15, wDay); }
    if (fx.passes.finish) { fx.passes.finish.uniforms.uTime.value = time % 10; fx.passes.finish.uniforms.uTilt.value = (fx.level === 'max' && cfg.tilt && !free) ? .85 : 0; fx.passes.finish.uniforms.uAspect.value = w / h; }
    camera.getWorldPosition(sky.mesh.position);
    // Umgebungsspiegelung neu aufbauen, wenn sich der Himmel merklich geaendert hat (Echtzeit: etwa alle paar Minuten)
    const key = mode + (mode === 'auto' ? Math.round(hr * 6) : '') + fx.level;
    if (key !== envKey) { envKey = key; const old = envRT; sky.mesh.visible = false; envRT = pmrem.fromScene(envScene, 0, .1, 1500); sky.mesh.visible = true; scene.environment = envRT.texture; if (old) old.dispose(); }
  };

  /* ---------------------------------------------------------- Qualitaet */
  function buildComposer() {
    destroyComposer();
    const P = QUALITY[fx.level]; if (!P.post) return;
    if (lean()) { const c = makeLeanComposer(renderer, scene, camera, w, h); fx.passes.bloom = c.bloom; fx.passes.finish = c.finish; c.setPixelRatio(renderer.getPixelRatio()); c.setSize(w, h); fx.composer = c; return; }
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: lean() ? 0 : P.samples, colorSpace: THREE.LinearSRGBColorSpace });
    const comp = new EffectComposer(renderer, rt); comp.setPixelRatio(renderer.getPixelRatio()); comp.setSize(w, h);
    comp.addPass(new RenderPass(scene, camera));
    if (P.ao && fx.parts.ao) {
      const ao = new GTAOPass(scene, camera, w * renderer.getPixelRatio(), h * renderer.getPixelRatio()); ao.blendIntensity = .9;
      ao.updateGtaoMaterial({ radius: 3.2, distanceExponent: 1.3, thickness: 3, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
      comp.addPass(ao); fx.passes.ao = ao;
    }
    const clean = new ShaderPass(CleanShader); comp.addPass(clean);
    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), .6, .7, .7); comp.addPass(bloom); fx.passes.bloom = bloom;
    comp.addPass(new OutputPass());
    const fin = new ShaderPass(FinishShader); comp.addPass(fin); fx.passes.finish = fin;
    fx.composer = comp; tune();
  }
  function tune() {                                             // nach jeder Groessenaenderung: Glueh-Effekt halb so gross rechnen, FXAA-Raster
    const fin = fx.passes.finish;
    if (fin && !lean()) fin.uniforms.uTexel.value.set(0, 0);
  }
  function ratio(level) {
    const P = QUALITY[level], dpr = window.devicePixelRatio || 1, cap = renderer.capabilities.maxTextureSize || 4096;
    let pr = Math.min(Math.max(dpr, P.pr > 2 ? 2 : 1) * (P.pr > 2 ? 1.2 : 1), P.pr);   // maximal: mindestens doppelte Aufloesung (Supersampling), bis 2,4
    if (level === 'high') pr = fx.weak ? Math.min(dpr, 1.25, Math.max(.9, Math.sqrt(2.2e6 / (w * h)))) * fx.scale : Math.min(Math.max(dpr, 1.25), 1.5);
    if (level === 'low') pr = Math.min(dpr, 1) * fx.scale;
    if (w * pr > cap || h * pr > cap) pr = Math.max(1, cap / Math.max(w, h));
    return pr;
  }
  fx.setScale = k => { fx.scale = k; fx.resize(w, h); };
  function destroyComposer() { if (fx.composer) { fx.composer.dispose && fx.composer.dispose(); fx.composer.renderTarget1.dispose(); fx.composer.renderTarget2.dispose(); } fx.composer = null; fx.passes = {}; }

  fx.setLevel = (level, why) => {
    if (!QUALITY[level]) level = 'high'; const P = QUALITY[level]; fx.level = level;
    renderer.setPixelRatio(ratio(level));
    Q.aniso = Math.min(P.aniso, renderer.capabilities.getMaxAnisotropy());
    scene.traverse(o => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; ms.forEach(m => ['map', 'emissiveMap', 'roughnessMap', 'normalMap', 'bumpMap', 'metalnessMap', 'aoMap'].forEach(k => { const t = m[k]; if (t && t.anisotropy !== Q.aniso) { t.anisotropy = Q.aniso; t.needsUpdate = true; } })); });
    fx.applyShadows();
    buildComposer(); envKey = ''; if (w > 1) fx.resize(w, h); if (onChange) onChange(level, why);
  };
  fx.applyShadows = () => {
    const P = QUALITY[fx.level], on = cfg.shadows && P.shadows !== false && fx.parts.shadows && !fx.shadowsOff && !(fx.space && fx.space.on);
    renderer.shadowMap.enabled = on; sun.castShadow = on; fx.shadowDirty();
    if (sun.shadow.mapSize.x !== P.shadow) { sun.shadow.mapSize.set(P.shadow, P.shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(q => q.needsUpdate = true); });
  };
  fx.resize = (nw, nh) => {
    w = nw; h = nh; renderer.setPixelRatio(ratio(fx.level)); renderer.setSize(w, h, false);
    if (fx.composer) { fx.composer.setPixelRatio(renderer.getPixelRatio()); fx.composer.setSize(w, h); tune(); }
  };
  renderer.info.autoReset = false;
  /* Schatten: die Stadt steht still, also wird die Schattenkarte nicht in jedem Bild neu gezeichnet, sondern bei Aenderungen und sonst alle paar Sekunden. */
  let shadowAt = -1e9, shadowSig = '';
  fx.shadowDirty = () => { shadowAt = -1e9; };
  fx.render = dt => {
    renderer.info.reset();
    const sm = renderer.shadowMap, still = fx.level !== 'max' && !renderer.xr.isPresenting; sm.autoUpdate = !still;
    if (still && sm.enabled) {
      const now = performance.now(), p = sun.position, sig = fx.level + '|' + p.x.toFixed(0) + '|' + p.y.toFixed(0) + '|' + p.z.toFixed(0);
      if (sig !== shadowSig || now - shadowAt > (fx.weak ? 15000 : 2500) || !sun.shadow.map) { sm.needsUpdate = true; shadowAt = now; shadowSig = sig; }
    }
    if (fx.composer && !fx.lite) fx.composer.render(dt); else renderer.render(scene, camera);
  };

  /* Auto-Stufe: erst leichter bei langsamen Bildern, bei sehr flotten Bildern auf Wunsch wieder hoeher. */
  fx.degrade = () => { const i = ORDER.indexOf(fx.level); if (i > 0) { fx.setLevel(ORDER[i - 1], 'auto-down'); return true; } return false; };
  fx.upgrade = () => { const i = ORDER.indexOf(fx.level); if (i < ORDER.length - 1) { fx.setLevel(ORDER[i + 1], 'auto-up'); return true; } return false; };
  fx.info = () => ({ level: fx.level, pr: renderer.getPixelRatio(), shadow: sun.shadow.mapSize.x, post: !!fx.composer, ao: !!fx.passes.ao, calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
  return fx;
}
