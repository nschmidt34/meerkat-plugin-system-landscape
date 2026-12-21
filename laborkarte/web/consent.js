/* Sicherheitsabfrage vor dem ersten Terminal: beim ersten Betreten des 3D-Arbeitsplatzes oder beim ersten "Shell öffnen".
   Der Dienst merkt sich die Zustimmung (lk/shell.py) und startet vorher weder eine Shell noch Claude Code. */
const HEAD = { 'Content-Type': 'application/json', 'X-LK-Page': '1' };
let box = null, pending = null;

export const isOpen = () => !!box;                             // solange sie offen ist, gehoeren Maus und Tasten ihr

async function post(op, body, token) {
  const r = await fetch('/api/shell/' + op, { method: 'POST', headers: token ? { ...HEAD, 'X-LK-Shell': token } : HEAD, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || String(r.status));
  return d;
}

/* true: zugestimmt (jetzt oder frueher). false: abgebrochen oder der Dienst ist nicht erreichbar. before() laeuft, ehe die Abfrage erscheint. */
export function ensure(before) {
  if (!pending) pending = post('session', {}).then(s => s.consent || ask(before), () => false).finally(() => { pending = null; });
  return pending;
}

function ask(before) {
  return new Promise(done => {
    if (before) before();
    if (document.pointerLockElement) document.exitPointerLock();
    const root = box = document.createElement('div'); root.id = 'consent';
    root.innerHTML = `<div class="card" role="alertdialog" aria-modal="true" aria-labelledby="consent-h">
      <h2 id="consent-h">⚠ Sicherheitsabfrage</h2>
      <p><b>Hier öffnet die Laborkarte echte Terminals.</b> Wer diese Seite bedient, führt jeden Befehl mit allen Rechten deines Benutzers aus: auf diesem Rechner und mit deinen SSH-Schlüsseln auf den Rechnern deiner Karte. Claude Code läuft hier ebenfalls mit deinen Rechten.</p>
      <p>Diese Abfrage hält keine Programme auf, die schon als dein Benutzer laufen, auch keine eingesperrten mit Zugriff auf das lokale Netz (Flatpak, Snap, Container im Netz des Rechners). Sie können die Terminals benutzen und diese Zustimmung selbst geben.</p>
      <p>Ganz abschalten: <code>"shell": false, "workspace": false</code> in <code>~/.config/laborkarte/config.json</code>, dann den Dienst neu starten.</p>
      <p class="err" hidden></p>
      <div class="row"><button type="button" class="no">Abbrechen</button><button type="button" class="yes">Verstanden, Terminals erlauben</button></div></div>`;
    const no = root.querySelector('.no'), yes = root.querySelector('.yes'), err = root.querySelector('.err'), shown = performance.now();
    const close = ok => {
      if (box !== root) return;
      window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true);
      root.remove(); box = null; done(ok);
    };
    const key = e => {                                         // nichts davon erreicht die Karte dahinter; Knoepfe reagieren trotzdem auf Enter und Leertaste
      e.stopImmediatePropagation();
      if (e.type !== 'keydown') return;
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === no ? yes : no).focus(); }
    };
    window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true);
    for (const ev of ['click', 'pointerdown', 'mousedown', 'wheel', 'contextmenu']) root.addEventListener(ev, e => e.stopPropagation());
    no.onclick = () => close(false);
    yes.onclick = async () => {
      if (performance.now() - shown < 600) return;             // ein Doppelklick auf den Knopf davor stimmt nicht zu
      yes.disabled = no.disabled = true;
      try {
        const s = await post('session', {});
        await post('consent', { accept: true }, s.token);
        close(true);
      } catch (x) { err.textContent = 'Die Zustimmung wurde nicht gespeichert: ' + x.message; err.hidden = false; yes.disabled = no.disabled = false; }
    };
    document.body.appendChild(root);
    no.focus();                                                // Enter allein bricht ab
  });
}
