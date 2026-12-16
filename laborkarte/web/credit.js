/* Credit unten rechts. Mehr steht hier nicht. */
(() => {
  const e = document.createElement('div');
  e.id = 'lkby';
  e.textContent = 'Erbauer: Claude Code & Niko Schmidt';
  e.style.cssText = 'position:fixed;right:6px;bottom:2px;z-index:40;font:10px/12px system-ui,sans-serif;color:#9fb0d0;opacity:.3;cursor:default;transition:color .25s,opacity .25s,text-shadow .25s;user-select:none;-webkit-tap-highlight-color:transparent';
  const gold = on => { e.style.color = on ? '#ffc94d' : '#9fb0d0'; e.style.opacity = on ? 1 : .3; e.style.textShadow = on ? '0 0 6px #ffb300aa' : 'none'; };
  e.addEventListener('pointerenter', () => gold(1));
  e.addEventListener('pointerleave', () => gold(0));
  e.addEventListener('click', ev => {
    ev.stopPropagation();
    if (window.__lkEgg) return;
    let ac = null;
    try { ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 }); } catch (x) { }
    import('./egg/demo.js').then(m => { window.__lkEggRun = m.run(ac); }, err => { console.error(err); if (ac) ac.close(); });
  });
  document.body.appendChild(e);
})();
