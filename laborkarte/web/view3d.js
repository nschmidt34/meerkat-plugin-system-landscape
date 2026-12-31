'use strict';
/* Umschalter 2D <-> 3D. Das 3D-Modul (city3d.js + three.js, rund 700 kB) wird erst geladen, wenn die Stadt zum ersten Mal gebraucht wird. */
(() => {
  let mod = null, busy = false;
  const btns = () => document.querySelectorAll('#vmode button');
  const mark = v => btns().forEach(b => b.classList.toggle('on', b.dataset.v === v));
  async function setView(v, persist = true) {
    if (busy) return; busy = true;
    try {
      if (v === '3d') {
        const toast = document.createElement('div'); toast.className = 'banner3d'; toast.textContent = 'Station wird gebaut …'; toast.style.cssText = 'position:fixed;left:50%;top:80px;transform:translateX(-50%);z-index:60;padding:8px 18px;border-radius:999px;background:#12305a;border:1px solid #3b6fc4'; document.body.appendChild(toast);
        try {
          for (let i = 0; i < 100 && !(typeof S !== "undefined" && S.topo && S.N && Object.keys(S.N).length); i++) await new Promise(r => setTimeout(r, 100));
          mod = mod || await import('./city3d.js');
          await mod.prepare(); toast.remove();
          if (mod.enter() === false) v = '2d';
        } catch (e) { console.error(e); v = '2d'; toast.textContent = '3D nicht möglich: ' + e.message; await new Promise(r => setTimeout(r, 3000)); }
        toast.remove();
      } else if (mod) mod.leave();
      mark(v); if (persist) localStorage.setItem('lk.view', v);
    } finally { busy = false; }
  }
  window.lkZeige3d = () => setView('3d', false);           // die Karte braucht selbst die 3D-Ansicht (conf.js): die gemerkte Wahl bleibt
  document.addEventListener('click', e => { const b = e.target.closest('#vmode button'); if (b) setView(b.dataset.v); });
  document.addEventListener('keydown', e => { if (e.target.matches && e.target.matches('input,textarea')) return; if ((e.key === '3' || e.key === '2') && !e.ctrlKey && !e.altKey && !e.metaKey) setView(e.key === '3' ? '3d' : '2d'); });
  const q = new URLSearchParams(location.search).get('view'), start = q || localStorage.getItem('lk.view') || (document.querySelector('meta[name=lk-guest]') ? '3d' : '2d');      // Gaeste einer Konferenz kommen in die Szene
  mark(start === '3d' ? '3d' : '2d'); if (start === '3d') setView('3d', false);
})();
