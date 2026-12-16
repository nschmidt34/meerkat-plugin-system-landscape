/* Laborkarte 3D – VR-Modus (WebXR). Man steht als Riese ueber der Miniatur-Stadt (Strategie) und kann sich per Stick verkleinern und
   zwischen die Gebaeude stellen. Controller zeigen mit einem Strahl, der Abzug waehlt (gleiche Auswahl wie in 2D, die Optionen stehen
   danach im 2D-Fenster), Daumenstick links/rechts bewegt/dreht, Stick hoch/runter vergroessert/verkleinert den Spieler.
   Voraussetzung des Browsers: sichere Verbindung (https oder localhost) und eine Brille mit WebXR (Quest-Browser, SteamVR + Chrome/Firefox). */
import * as THREE from './vendor/three.module.min.js';
import { clamp, lerp, textTex, canvasTex } from './c3kit.js';

export function createVR({ renderer, scene, camera, getCity, pickRay, doSelect, setHover, labelOf, tipText, loop, state }) {
  const vr = { on: false, supported: false, button: null, scale: 12 };
  const dolly = new THREE.Group(); dolly.name = 'vr-dolly';
  const ctrls = [];
  let card = null, cardKey = '', cardCv = null, cardTex = null, labels = null, lastCity = null, session = null;
  const V = THREE.Vector3, tmpM = new THREE.Matrix4(), ray = new THREE.Raycaster();

  vr.check = async () => {
    if (!navigator.xr || !navigator.xr.isSessionSupported) return false;
    try { vr.supported = await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) { vr.supported = false; }
    return vr.supported;
  };

  function makeCtrl(i) {
    const c = renderer.xr.getController(i), g = new THREE.BufferGeometry().setFromPoints([new V(0, 0, 0), new V(0, 0, -1)]);
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x8ab4ff, transparent: true, opacity: .85 })); line.scale.z = 30; line.name = 'ray'; c.add(line);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); c.add(tip);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(.015, .02, .1, 10), new THREE.MeshStandardMaterial({ color: 0x1a2236, roughness: .4, metalness: .6, emissive: 0x2a4a8a, emissiveIntensity: .6 })); grip.rotation.x = Math.PI / 2; grip.position.z = .05; c.add(grip);
    c.userData.i = i; c.addEventListener('connected', e => { c.userData.src = e.data; }); c.addEventListener('disconnected', () => { c.userData.src = null; });
    c.addEventListener('selectstart', () => onSelect(c)); dolly.add(c); ctrls.push(c);
  }
  function aim(c) { tmpM.identity().extractRotation(c.matrixWorld); const o = new V().setFromMatrixPosition(c.matrixWorld), d = new V(0, 0, -1).applyMatrix4(tmpM).normalize(); return { o, d }; }
  function onSelect(c) { const { o, d } = aim(c), p = pickRay(o, d); doSelect(p || null); }

  /* Namensschilder als Sprites (die HTML-Schilder gibt es in der Brille nicht) */
  function buildLabels() {
    if (labels) { scene.remove(labels); labels.traverse(o => { if (o.material) { o.material.map && o.material.map.dispose(); o.material.dispose(); } }); }
    const city = getCity(); lastCity = city; labels = new THREE.Group(); labels.name = 'vr-labels'; if (!city) return; scene.add(labels);
    Object.values(city.nodes).forEach(o => {
      const t = labelOf(o.id); const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const g = cv.getContext('2d');
      g.fillStyle = 'rgba(8,13,26,.82)'; g.beginPath(); g.roundRect(4, 6, 504, 84, 40); g.fill(); g.strokeStyle = 'rgba(138,180,255,.8)'; g.lineWidth = 3; g.stroke(); g.font = '700 46px system-ui,sans-serif'; g.fillStyle = '#eef3ff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 256, 50);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false, depthTest: false })); s.renderOrder = 50; s.scale.set(22, 4.1, 1); s.position.set(o.x, o.h + 9, o.z); s.userData.base = [22, 4.1]; labels.add(s);
    });
  }
  function updateCard() {
    const txt = tipText(); const city = getCity();
    if (!txt || !txt.text) { if (card) card.visible = false; return; }
    if (!card) { cardCv = document.createElement('canvas'); cardCv.width = 640; cardCv.height = 360; cardTex = new THREE.CanvasTexture(cardCv); cardTex.colorSpace = THREE.SRGBColorSpace; card = new THREE.Sprite(new THREE.SpriteMaterial({ map: cardTex, transparent: true, depthWrite: false, depthTest: false })); card.renderOrder = 60; scene.add(card); }
    if (cardKey !== txt.text) {
      cardKey = txt.text; const g = cardCv.getContext('2d'); g.clearRect(0, 0, 640, 360); g.fillStyle = 'rgba(10,16,32,.92)'; g.beginPath(); g.roundRect(4, 4, 632, 352, 28); g.fill(); g.strokeStyle = 'rgba(138,180,255,.9)'; g.lineWidth = 4; g.stroke();
      const lines = txt.text.split('\n').filter(Boolean).slice(0, 6); g.fillStyle = '#eef3ff'; g.textBaseline = 'top';
      lines.forEach((l, i) => { g.font = i === 0 ? '700 44px system-ui,sans-serif' : '30px system-ui,sans-serif'; g.fillStyle = i === 0 ? '#ffffff' : '#c3cff0'; let s = l; while (g.measureText(s).width > 590 && s.length > 4) s = s.slice(0, -2); g.fillText(s === l ? l : s + '…', 24, 22 + (i ? 58 + (i - 1) * 46 : 0)); });
      cardTex.needsUpdate = true;
    }
    card.visible = true; card.scale.set(28, 15.75, 1); card.position.set(txt.x, txt.y + 14, txt.z);
  }

  vr.start = async () => {
    if (vr.on || !navigator.xr) return false;
    try {
      renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFramebufferScaleFactor(1);
      session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
      await renderer.xr.setSession(session);
    } catch (e) { console.error('VR:', e); renderer.xr.enabled = false; return false; }
    vr.on = true; if (!ctrls.length) { makeCtrl(0); makeCtrl(1); }
    scene.add(dolly); dolly.add(camera); const c = state.start(); dolly.position.set(c.x, c.y, c.z); dolly.scale.setScalar(vr.scale = c.scale); dolly.rotation.set(0, c.yaw, 0);
    buildLabels(); session.addEventListener('end', vr.end); renderer.setAnimationLoop((ts, fr) => loop(ts, fr));
    return true;
  };
  vr.end = () => {
    if (!vr.on) return; vr.on = false; renderer.setAnimationLoop(null); renderer.xr.enabled = false; dolly.remove(camera); scene.remove(dolly); camera.position.set(0, 0, 0); camera.quaternion.identity(); camera.scale.set(1, 1, 1);
    if (card) card.visible = false; if (labels) { scene.remove(labels); } state.end(); session = null;
  };
  vr.toggle = () => vr.on ? (session && session.end()) : vr.start();

  /* je Bild in der Brille: Stick-Steuerung, Zeiger-Hover, Karte */
  vr.step = dt => {
    const city = getCity(); if (city !== lastCity) buildLabels();
    ctrls.forEach(c => {
      const src = c.userData.src, gp = src && src.gamepad; if (!gp) return;
      const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0], dz = v => Math.abs(v) < .15 ? 0 : v;
      const x = dz(ax[0]), y = dz(ax[1]);
      if (src.handedness === 'left') {                                    // links: bewegen (relativ zur Blickrichtung)
        if (x || y) { const yaw = new V(); camera.getWorldDirection(yaw); yaw.y = 0; yaw.normalize(); const rt = new V(-yaw.z, 0, yaw.x), sp = 14 * dolly.scale.x * dt; dolly.position.addScaledVector(yaw, -y * sp).addScaledVector(rt, x * sp); }
      } else {                                                            // rechts: drehen (x) und groesser/kleiner (y)
        if (x) dolly.rotation.y -= x * dt * 1.6;
        if (y) { const s = clamp(dolly.scale.x * Math.exp(y * dt * 1.1), 1.4, 26); dolly.scale.setScalar(s); vr.scale = s; }
      }
    });
    // Hover: Strahl der rechten (sonst irgendeiner) Hand
    const c = ctrls.find(q => q.userData.src && q.userData.src.handedness === 'right') || ctrls[0];
    if (c) { const { o, d } = aim(c); setHover(pickRay(o, d) || null); }
    const sc = dolly.scale.x; ctrls.forEach(q => { const l = q.getObjectByName('ray'); if (l) l.scale.z = 30; });
    if (labels) labels.children.forEach(s => { const k = clamp(sc / 12, .35, 1.6); s.scale.set(s.userData.base[0] * k, s.userData.base[1] * k, 1); });
    updateCard();
  };
  vr.dolly = dolly;
  return vr;
}
