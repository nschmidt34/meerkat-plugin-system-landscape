'use strict';
/* Einstellungen beim Kartendienst sichern (lk/oberflaeche.py). Laeuft vor allem anderen: erst die gespeicherten Werte in den Browser
   holen, danach jede Aenderung zurueckmelden. Ohne Antwort (Gast, LAN, Demo) bleibt alles wie bisher nur im Browser. */
(() => {
  if (document.querySelector('meta[name=lk-guest]') || !['127.0.0.1', 'localhost'].includes(location.hostname)) return;
  const LISTE = ['lk.3d', 'lk.view', 'lk.mode', 'lk.fenster', 'lk.konf.side', 'lk.konf.forall', 'lk.ws.track', 'lk.open', 'lk.pos'];
  const gehoert = k => LISTE.includes(k) || String(k).startsWith('lk.pad.');
  let werte;
  try {                                                   // einmal synchron: die Skripte danach sollen die Werte schon vorfinden
    const x = new XMLHttpRequest();
    x.open('GET', '/api/ui', false); x.setRequestHeader('X-LK-Page', '1'); x.send();
    if (x.status !== 200) return;
    werte = JSON.parse(x.responseText).werte;
  } catch (e) { return; }
  let neu = {}, uhr = 0;
  const senden = () => {
    clearTimeout(uhr); uhr = 0;
    if (!Object.keys(neu).length) return;
    const body = JSON.stringify({ werte: neu }); neu = {};
    fetch('/api/ui', { method: 'POST', headers: { 'X-LK-Page': '1', 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  };
  const merke = (k, v) => { if (gehoert(k) && werte[k] !== v) { werte[k] = v; neu[k] = v; if (!uhr) uhr = setTimeout(senden, 800); } };
  const P = Storage.prototype, setzen = P.setItem, loeschen = P.removeItem;
  for (const [k, v] of Object.entries(werte)) setzen.call(localStorage, k, v);
  for (let i = 0; i < localStorage.length; i++) {          // was dieser Browser weiss und der Dienst noch nicht: einmal nachreichen
    const k = localStorage.key(i);
    if (!(k in werte)) merke(k, localStorage.getItem(k));
  }
  P.setItem = function (k, v) { setzen.call(this, k, v); if (this === localStorage) merke(String(k), String(v)); };
  P.removeItem = function (k) { loeschen.call(this, k); if (this === localStorage && gehoert(k)) { delete werte[k]; neu[k] = null; if (!uhr) uhr = setTimeout(senden, 800); } };
  addEventListener('pagehide', senden);
})();
