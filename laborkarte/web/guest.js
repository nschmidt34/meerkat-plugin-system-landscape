/* Die Tuer fuer eingeladene Gaeste (docs/CONFERENCE.md): Name angeben, anklopfen, warten. Der Einladungscode steht hinter dem # in der Adresse,
   geht also nie als Teil der Adresse an den Dienst. Ist man zugelassen, liefert der Dienst unter derselben Adresse die Karte aus. */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const code = decodeURIComponent(location.hash.slice(1));
  let timer = 0, fails = 0, waited = false;

  function show(part) { for (const p of ['form', 'wait', 'msg']) $('s-' + p).hidden = p !== part; }
  function message(title, text, label, action) {
    clearTimeout(timer); $('m-title').textContent = title; $('m-text').textContent = text;
    const b = $('m-btn'); b.hidden = !label; b.textContent = label || ''; b.onclick = action || null; show('msg');
  }
  const error = text => { $('err').textContent = text || ''; $('err').hidden = !text; };
  function form() { if (!code) return message('Der Link ist unvollständig', 'Bitte öffne den ganzen Einladungslink, so wie du ihn bekommen hast – auch den Teil hinter dem #.'); show('form'); $('name').value = localStorage.getItem('lk.gast') || ''; $('name').focus(); }

  /* Zugelassen: neu laden, dann kommt die Karte. Kommt trotzdem wieder diese Seite (Cookies gesperrt?), nicht endlos im Kreis laden. */
  function enter() {
    const now = Date.now(), seen = JSON.parse(sessionStorage.getItem('lk.rein') || '[]').filter(t => now - t < 20000);
    if (seen.length >= 3) return message('Du bist zugelassen', 'Die Karte lässt sich nicht öffnen. Erlaubt dein Browser Cookies für diese Seite?', 'Noch einmal versuchen', () => { sessionStorage.removeItem('lk.rein'); location.reload(); });
    seen.push(now); sessionStorage.setItem('lk.rein', JSON.stringify(seen));
    location.reload();
  }
  function state(s) {
    if (s === 'admitted') return enter();
    if (s === 'waiting') { waited = true; show('wait'); timer = setTimeout(poll, 1500); return; }
    if (s === 'denied') return message('Kein Zutritt', 'Der Gastgeber hat dich nicht zugelassen oder wieder ausgeloggt. Mit einem neuen Einladungslink von ihm kannst du es noch einmal versuchen.', 'Noch einmal anklopfen', form);
    /* "beendet" beim ersten Oeffnen heisst meist nur: ein altes Cookie, aber ein neuer Link - dann einfach anklopfen lassen */
    if (s === 'ended' && (waited || !code)) return message('Die Sitzung ist beendet', 'Frag den Gastgeber nach einem neuen Einladungslink.');
    form();
  }
  async function poll() {
    try {
      const r = await fetch('/api/me', { cache: 'no-store' });
      if (r.status >= 500) throw new Error(String(r.status));               // z. B. die Weiterleitung, waehrend der Dienst neu startet
      const d = await r.json().catch(() => ({}));
      fails = 0; error('');
      state(d.state || (r.status === 410 ? 'ended' : 'none'));
    } catch (e) {
      if (++fails >= 15) return message('Keine Verbindung', 'Der Gastgeber ist gerade nicht erreichbar – vielleicht ist die Sitzung schon vorbei.', 'Neu versuchen', () => location.reload());
      timer = setTimeout(poll, 2000);
    }
  }

  $('form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('name').value.trim(); if (!name) return;
    $('go').disabled = true; error('');
    try {
      const r = await fetch('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Page': '1' }, body: JSON.stringify({ code, name }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) error(d.error || 'Das hat nicht geklappt (Fehler ' + r.status + ').');
      else { localStorage.setItem('lk.gast', name); state(d.state); }
    } catch (x) { error('Der Gastgeber ist gerade nicht erreichbar.'); }
    $('go').disabled = false;
  });
  window.addEventListener('hashchange', () => location.reload());
  poll();
})();
