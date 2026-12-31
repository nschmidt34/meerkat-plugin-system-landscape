'use strict';
/* Die Tasten der Knoepfe in beiden Leisten: auf jedem Knopf steht, womit man ihn auch erreicht. Wer noch keine Taste hatte, bekommt hier eine. */
(() => {
  /* Knopf -> was darauf steht */
  const SCHILD = [
    ['#vmode [data-v="2d"]', '2'], ['#vmode [data-v="3d"]', '3'], ['#mode [data-m="simple"]', '1'], ['#mode [data-m="tech"]', '1'],
    ['#bAlerts', 'I'], ['#bTicker', 'T'], ['#bFit', 'Ü'], ['#bKiosk', 'G'], ['#bKonf', 'K'],
    ['#c3cam [data-c="rts"]', 'F'], ['#c3cam [data-c="free"]', 'F'],
    ['#wsbtn', 'B'], ['#konfbtn', 'K'], ['#c3fs', 'V'], ['#c3ov', 'Ü'], ['#c3flug', 'P'], ['#c3go', 'X'], ['#c3sb', 'O'], ['#c3hb', 'H'],
  ];
  /* die neuen Tasten: Taste -> Knopf (bei Umschaltern der gerade nicht gewaehlte). Die uebrigen haben ihre Taste schon woanders. */
  const NEU = { KeyI: '#bAlerts', Digit1: '#mode button:not(.on)', KeyP: '#c3flug', KeyO: '#c3sb' };

  function beschriften() {
    for (const [wo, taste] of SCHILD) {
      const b = document.querySelector(wo);
      if (b && !b.querySelector('kbd')) { const k = document.createElement('kbd'); k.className = 'tk'; k.textContent = taste; b.appendChild(k); }
    }
  }
  addEventListener('keydown', e => {
    const wo = NEU[e.code];
    if (!wo || e.repeat || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const t = e.target;
    if (t && t.matches && (t.matches('input,textarea,select') || t.isContentEditable)) return;
    if (document.querySelector('#ws.in, #consent, #c3.kino-on, #c3.konf-on')) return;      // dort gehoeren die Tasten anderen
    const b = document.querySelector(wo);
    if (b && !b.hidden && b.getClientRects().length) { e.preventDefault(); b.click(); }
  });
  /* Jede Leiste bleibt eine Zeile. Reicht die Breite nicht: erst enger, dann kleiner (noch gut lesbar), dann nur noch Zeichen, zuletzt noch kleiner. */
  const gemerkt = new WeakMap();
  function passen(leiste) {
    if (!leiste || !leiste.clientWidth) return;
    const stand = () => [innerWidth, leiste.children.length, ...[...leiste.children].map(k => k.offsetParent ? k.textContent.length : 0)].join();
    if (gemerkt.get(leiste) === stand()) return;
    leiste.classList.remove('eng1', 'eng2'); leiste.style.zoom = '';
    const zuBreit = () => leiste.scrollWidth > leiste.clientWidth + 1;
    if (zuBreit()) leiste.classList.add('eng1');
    const kleiner = bis => { for (let z = .96; z >= bis - .001 && zuBreit(); z -= .02) leiste.style.zoom = z.toFixed(2); };
    kleiner(.84);
    if (zuBreit()) { leiste.style.zoom = ''; leiste.classList.add('eng2'); kleiner(.5); }
    gemerkt.set(leiste, stand());
  }
  const einzeilig = () => { passen(document.querySelector('.c3bar')); passen(document.querySelector('#bar')); };
  const alles = () => { beschriften(); einzeilig(); };
  addEventListener('resize', einzeilig);
  setInterval(alles, 700);                                    // die 3D-Leiste und manche Knoepfe entstehen erst spaeter
  alles();
})();
