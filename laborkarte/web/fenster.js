'use strict';
/* Auftragsfluss und Uebersichtskarte der 3D-Ansicht als Fenster: am Kopf ziehen, an der Ecke in der Groesse aendern, schliessen;
   in den Einstellungen ein-/ausblenden, Ecke und Groesse waehlen. Ohne Aenderung sieht alles aus wie vorher. */
(() => {
  const LS = 'lk.fenster';
  const F = {
    karte: { name: 'Übersichtskarte', ecke: 'ul', breit: { k: 220, m: 300, g: 460 }, verbirg: () => document.querySelector('#c3map'), kasten: () => document.querySelector('#c3mapwin') },
    fluss: { name: 'Auftragsfluss', ecke: 'ur', breit: { k: 240, m: 300, g: 420 }, hoch: { k: 170, m: 260, g: 440 }, verbirg: () => document.querySelector('#ticker'), kasten: () => document.querySelector('#ticker') },
  };
  const ECKEN = { ul: 'unten links', ur: 'unten rechts', ol: 'oben links', or: 'oben rechts', frei: 'frei (gezogen)' };
  let stand = {};
  try { stand = JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { stand = {}; }
  const von = id => Object.assign({ an: true, ecke: F[id].ecke, gr: 'm', x: 0, y: 0, b: 0, h: 0 }, stand[id]);
  const merke = (id, neu) => { stand[id] = Object.assign(von(id), neu); localStorage.setItem(LS, JSON.stringify(stand)); };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  /* ---------------------------------------------------------- Lage und Groesse */
  function lege(id) {
    const k = F[id].kasten(), raum = document.querySelector('#c3'); if (!k || !raum) return;
    const s = von(id), W = raum.clientWidth || innerWidth, H = raum.clientHeight || innerHeight;
    const wie_frueher = s.ecke === F[id].ecke && s.gr === 'm' && !s.b;
    k.classList.toggle('lk-fw', !wie_frueher);
    if (wie_frueher) return;
    const b = Math.min(s.b || F[id].breit[s.gr], W - 16), h = s.h || (F[id].hoch ? F[id].hoch[s.gr] : 0);
    const v = { '--fw': b + 'px', '--fh': h ? Math.min(h, H - 60) + 'px' : 'none', '--fl': 'auto', '--fr': 'auto', '--ft': 'auto', '--fb': 'auto' };
    if (s.ecke === 'frei') {
      v['--fl'] = Math.max(0, Math.min(W - b, s.x * W)) + 'px';
      v['--ft'] = Math.max(0, Math.min(H - 60, s.y * H)) + 'px';
    } else {
      v[s.ecke[1] === 'l' ? '--fl' : '--fr'] = '14px';
      if (s.ecke[0] === 'u') v['--fb'] = '14px'; else v['--ft'] = 'calc(var(--c3bar-bottom, 50px) + 8px)';
    }
    for (const [n, w] of Object.entries(v)) k.style.setProperty(n, w);
  }
  /* ein- und ausblenden laeuft ueber die Klasse "hidden", die auch die Tasten und der Knopf oben schalten */
  function zeige(id, an) {
    const e = F[id].verbirg(); if (!e) return;
    if (e.classList.contains('hidden') === an) e.classList.toggle('hidden', !an);
    if (id === 'fluss') { const k = document.querySelector('#bTicker'); if (k) k.classList.toggle('on', an); }
    merke(id, { an }); haken();
  }

  /* ---------------------------------------------------------- der Bedienungsleiste ausweichen: die runden Leisten unten in der
     Mitte (Freiflug, Hinweise, Tempo, Waffen) wuerden die Fenster verdecken; die Fenster ruecken dann darueber */
  const LEISTEN = '#c3freetag,#c3hint.on,#c3spd,#c3rbhint,.lks-bar,#c3kino-bar,.ws-hint';
  const gehoben = { karte: 0, fluss: 0 };
  function weiche() {
    const raum = document.querySelector('body.v3d #c3'), bar = raum && raum.querySelector('.c3bar');
    const leisten = !raum ? [] : [...document.querySelectorAll(LEISTEN)].filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.top > innerHeight / 2);
    for (const id of Object.keys(F)) {
      const k = F[id].kasten(); if (!k) continue;
      const r = k.getBoundingClientRect(); let hoch = 0;
      if (r.width && leisten.length) {
        const unten = r.bottom + gehoben[id], oben = r.top + gehoben[id];
        for (let i = 0; i < 3; i++) for (const l of leisten) {
          if (l.left < r.right && l.right > r.left && l.top < unten - hoch && l.bottom > oben - hoch) hoch = unten - l.top + 8;
        }
        if (bar) hoch = Math.max(0, Math.min(hoch, oben - bar.getBoundingClientRect().bottom - 8));   // nie unter die Leiste oben
      }
      if (Math.abs(hoch - gehoben[id]) >= 1) { gehoben[id] = Math.round(hoch); k.style.translate = gehoben[id] ? '0 ' + -gehoben[id] + 'px' : ''; }
    }
  }
  setInterval(weiche, 250);

  /* ---------------------------------------------------------- ziehen */
  function ziehbar(id, griff, k, groesse) {
    griff.addEventListener('pointerdown', e => {
      if (e.button !== 0 || (!groesse && e.target.closest('button'))) return;
      e.preventDefault(); e.stopPropagation(); griff.setPointerCapture(e.pointerId);
      k.style.translate = ''; const vorher = gehoben[id]; gehoben[id] = 0;
      const raum = document.querySelector('#c3').getBoundingClientRect(), roh = k.getBoundingClientRect(), r = { left: roh.left, top: roh.top - vorher, width: roh.width, height: roh.height }, x0 = e.clientX, y0 = e.clientY;
      const ziehe = m => {
        const dx = m.clientX - x0, dy = m.clientY - y0;
        if (!groesse && !dx && !dy) return;
        const links = r.left - raum.left, oben = r.top - raum.top;
        const b = groesse ? Math.max(180, Math.min(raum.width - links - 4, r.width + dx)) : r.width;
        const h = groesse ? Math.max(110, Math.min(raum.height - oben - 4, r.height + dy)) : von(id).h;
        merke(id, { ecke: 'frei', x: (links + (groesse ? 0 : dx)) / raum.width, y: (oben + (groesse ? 0 : dy)) / raum.height, b: Math.round(b), h: id === 'karte' ? 0 : Math.round(h) });
        lege(id); haken();
      };
      const los = () => { griff.removeEventListener('pointermove', ziehe); griff.removeEventListener('pointerup', los); griff.removeEventListener('pointercancel', los); };
      griff.addEventListener('pointermove', ziehe); griff.addEventListener('pointerup', los); griff.addEventListener('pointercancel', los);
    });
  }
  function zu(id) {
    const b = el('button', 'lk-fzu', '×'); b.type = 'button'; b.title = 'Ausblenden (in den Einstellungen wieder einschalten)';
    b.addEventListener('click', e => { e.stopPropagation(); zeige(id, false); });
    return b;
  }

  /* ---------------------------------------------------------- Abschnitt in den Einstellungen */
  function haken() {
    for (const id of Object.keys(F)) {
      const z = document.querySelector('#lkf-' + id); if (!z) continue;
      const s = von(id), e = F[id].verbirg();
      z.querySelector('input').checked = e ? !e.classList.contains('hidden') : s.an;
      z.querySelector('.lkf-ecke').value = s.ecke; z.querySelector('.lkf-gr').value = s.gr;
    }
  }
  function einstellungen(set) {
    if (set.querySelector('#lkf-karte')) return;
    const teil = [el('h4', '', 'Fenster')];
    for (const id of Object.keys(F)) {
      const z = el('div', 'lkf'); z.id = 'lkf-' + id;
      const l = el('label', 'chk'), c = el('input'); c.type = 'checkbox'; l.append(c, ' ' + F[id].name);
      c.addEventListener('change', () => { zeige(id, c.checked); c.blur(); });
      const wahl = (cls, titel, werte, feld) => {
        const s = el('select', cls); s.setAttribute('aria-label', F[id].name + ': ' + titel);
        for (const [v, t] of Object.entries(werte)) { const o = el('option', '', t); o.value = v; s.append(o); }
        s.addEventListener('change', () => { merke(id, { [feld]: s.value, ...(feld === 'gr' ? { b: 0, h: 0 } : {}) }); lege(id); s.blur(); });
        return s;
      };
      const reihe = el('div', 'lkf-wahl');
      reihe.append(wahl('lkf-ecke', 'Ecke', ECKEN, 'ecke'), wahl('lkf-gr', 'Größe', { k: 'klein', m: 'normal', g: 'groß' }, 'gr'));
      z.append(l, reihe); teil.push(z);
    }
    const zurueck = el('button', 'c3b', 'Fenster an ihren Platz'); zurueck.type = 'button';
    zurueck.addEventListener('click', () => { for (const id of Object.keys(F)) { merke(id, { ecke: F[id].ecke, gr: 'm', x: 0, y: 0, b: 0, h: 0 }); lege(id); zeige(id, true); } zurueck.blur(); });
    teil.push(zurueck);
    const reset = set.querySelector('#s-reset');
    for (const t of teil) set.insertBefore(t, reset);
    haken();
  }

  /* ---------------------------------------------------------- einbauen, sobald die 3D-Ansicht steht */
  const fertig = new Set();
  function beobachte(id, e) {
    new MutationObserver(() => { const an = !e.classList.contains('hidden'); if (von(id).an !== an) { merke(id, { an }); haken(); } })
      .observe(e, { attributes: true, attributeFilter: ['class'] });
  }
  function einbauen() {
    const karte = document.querySelector('#c3map'), fluss = document.querySelector('#ticker'), set = document.querySelector('#c3set');
    if (karte && !fertig.has('karte')) {
      fertig.add('karte');
      const w = el('div'); w.id = 'c3mapwin';
      const kopf = el('div', 'lk-fkopf'); kopf.append(el('span', '', 'Karte'), zu('karte'));
      const ecke = el('div', 'lk-fecke');
      karte.before(w); w.append(kopf, karte, ecke);
      for (const ev of ['pointerdown', 'wheel', 'dblclick']) w.addEventListener(ev, e => e.stopPropagation());
      ziehbar('karte', kopf, w, false); ziehbar('karte', ecke, w, true);
      if (!von('karte').an) karte.classList.add('hidden');
      beobachte('karte', karte); lege('karte');
    }
    if (fluss && set && !fertig.has('fluss')) {
      fertig.add('fluss');
      const kopf = fluss.querySelector('.tk-h'), ecke = el('div', 'lk-fecke');
      kopf.classList.add('lk-fkopf'); kopf.append(zu('fluss')); fluss.append(ecke);
      ziehbar('fluss', kopf, fluss, false); ziehbar('fluss', ecke, fluss, true);
      if (!von('fluss').an) { fluss.classList.add('hidden'); const k = document.querySelector('#bTicker'); if (k) k.classList.remove('on'); }
      beobachte('fluss', fluss); lege('fluss');
    }
    if (set) einstellungen(set);
    return fertig.size === 2 && !!set;
  }
  const warte = new MutationObserver(() => { if (einbauen()) warte.disconnect(); });
  warte.observe(document.body, { childList: true, subtree: true });
  einbauen();
  addEventListener('resize', () => { lege('karte'); lege('fluss'); });
})();
