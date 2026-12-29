/* Termine der Konferenz (lk/termine.py): der Gastgeber legt sie an und plant sie in Outlook (vorausgefuelltes Fenster) oder nimmt die
   Kalenderdatei; oder er traegt seinen Kalender ein (lk/kalender.py), dann zaehlt jeder Termin darin, der den Einladungslink enthaelt. Eine Minute vor
   Beginn laeuft fuer alle im Raum ein Countdown, das "Warm-up" (mit "countdown_weapons" sind dabei die Waffen aus c3shoot.js an). Zum Beginn werden alle an den Tisch
   gebeamt, wer spaeter kommt, ebenso. Die Zeit zaehlt ab dem, was der Dienst sagt ("in so vielen Sekunden"), nie nach der Uhr des Gasts.
   Titel sind von jemandem getippt: nur textContent. */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DONE = 'lk.termin.da';                                      // schon dorthin gebeamt: nach dem Neuladen nicht noch einmal
const two = n => String(n).padStart(2, '0');
const local = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;

export function createTermin(c) {
  const { st, el, btn } = c;
  let cur = null, warmFor = null, armedFor = null, ours = false, busy = false, reminded = null, reminder = null;
  const banner = el('div'); banner.id = 'konf-countdown'; banner.hidden = true;
  const head = el('small'), clock = el('b'), hint = el('p');
  const calm = btn('Ohne Waffen', () => { disarm(); calm.hidden = true; say(hint, 'Ganz in Ruhe. Zum Beginn geht es an den Tisch.'); }, 'klein');
  calm.hidden = true;
  banner.append(head, clock, hint, calm);
  document.body.appendChild(banner);
  const say = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const ARMED = 'Waffen frei! Ins Bild klicken · 1 MG · 2 Railgun · mach dich locker.';

  function disarm() { if (ours) { ours = false; const s = c.stage(); if (s) s.arm(false); } }
  /* mein Platz in der Aufstellung: bei allen dieselbe Reihenfolge, so steht niemand im anderen */
  const index = () => Math.max(0, st.people.map(p => +p.id.slice(1)).sort((a, b) => a - b).indexOf(+((st.me || {}).id || 'p0').slice(1)));
  const wsOpen = () => !!c.scene() && c.scene().ws.isOpen();

  /* 3D-Ansicht, Raumstation, nichts in der Hand; false, wenn das hier nicht geht */
  async function setup() {
    const fresh = !document.body.classList.contains('v3d');
    if (!await c.ensure3d() || !c.scene()) return false;
    const scene = c.scene(), switched = fresh || !scene.inStation();
    c.leaveTour(); scene.clear(); scene.ensureRoom();
    for (let i = 0; i < 200 && !(c.stage() && c.stage().ready()); i++) await sleep(100);
    if (switched) await sleep(1200);                              // die eben gebaute Station setzt erst noch ihren eigenen Blick
    return !!(c.stage() && c.stage().ready());
  }
  async function gather() {                                       // Warm-up: aufs Deck, wo man sich sieht
    if (wsOpen()) return;                                         // wer arbeitet, wird erst zum Beginn geholt
    busy = true;
    try { if (await setup() && st.seat == null && cur && cur.goAt > performance.now()) c.scene().warp(c.stage().spot(index())); }
    finally { busy = false; }
  }
  function flash() {
    const f = el('div'); f.id = 'konf-beam';
    for (let i = 0; i < 9; i++) { const ray = el('i'); ray.style.left = 6 + i * 11 + '%'; ray.style.animationDelay = (Math.abs(4 - i) * .05) + 's'; f.appendChild(ray); }
    document.body.appendChild(f); setTimeout(() => f.remove(), 1800);
  }
  async function beam(title) {
    busy = true;
    try {
      flash(); c.leaveTour(); c.close();
      if (wsOpen()) c.scene().ws.leave();
      if (!await setup()) { c.toast('Es geht los: ' + title, 'offer', [['Zum Tisch', c.takeSeat]], 0); return; }
      if (st.seat == null && await c.sitAny() == null) c.scene().warp(c.stage().spot(index()));      // alle zehn Plaetze voll: dabeistehen
      c.toast('Es geht los: ' + title);
    } finally { busy = false; }
  }
  function remind() {                                             // Gastgeber, Konferenz noch zu: Bescheid geben (oeffnen tut der Dienst)
    const t = !c.GUEST && !st.active ? st.soon : null;
    if (!t) { if (reminder) { reminder.remove(); reminder = null; } if (st.active) reminded = null; return; }
    const key = t.id + (t.auto ? '' : ' zu');
    if (reminded === key) return;
    reminded = key; if (reminder) reminder.remove();
    const when = t.in > 0 ? `beginnt in ${Math.max(1, Math.round(t.in / 60))} min` : 'läuft schon';
    const what = t.auto ? 'Die Karte öffnet die Konferenz 2 Minuten vorher selbst.' : 'Du hast die Konferenz dafür beendet, sie bleibt zu – ohne sie geht der Link nicht.';
    reminder = c.toast(`Termin „${t.title}“ ${when}. ${what}`, 'offer', [['Jetzt öffnen …', () => { reminder.remove(); reminder = null; c.open(); }], ['In Ordnung', () => { reminder.remove(); reminder = null; }]], 0);
  }
  function tick() {
    remind();
    const now = performance.now();
    if (!st.active || !cur || now >= cur.endAt || c.over()) { banner.hidden = true; disarm(); return; }
    const left = Math.ceil((cur.goAt - now) / 1000);
    if (left > 0) {
      banner.hidden = false; banner.classList.remove('los');
      say(head, 'Warm-up · ' + cur.title);
      say(clock, `${Math.floor(left / 60)}:${two(left % 60)}`);
      if (warmFor !== cur.id && !document.hidden) { warmFor = cur.id; calm.hidden = !cur.weapons; if (calm.hidden) say(hint, 'Zum Beginn geht es an den Tisch.'); gather(); }
      if (warmFor === cur.id && !calm.hidden) say(hint, st.seat != null ? 'Du sitzt schon. Zum Mitschießen kurz aufstehen.' : ARMED);
      const s = c.stage();                                        // einmal je Termin: wer selbst abschaltet, bleibt unbewaffnet
      if (warmFor === cur.id && armedFor !== cur.id && !busy && !calm.hidden && s && s.ready() && !wsOpen()) { armedFor = cur.id; ours = !s.armed(); if (ours) s.arm(true); }
      return;
    }
    disarm();
    if (sessionStorage.getItem(DONE) !== cur.id && !document.hidden && !busy && st.me) { sessionStorage.setItem(DONE, cur.id); beam(cur.title); }
    banner.hidden = now - cur.goAt > 3500 || sessionStorage.getItem(DONE) !== cur.id || warmFor !== cur.id;
    if (!banner.hidden) { banner.classList.add('los'); say(head, cur.title); say(clock, 'Los geht’s'); say(hint, ''); calm.hidden = true; }
  }
  setInterval(tick, 200);

  /* ------------------------------------------------------------ Abschnitt im Fenster des Gastgebers */
  function form() {
    const f = el('form', 'konf-termin');
    const input = (type, label, value) => { const lab = el('label'), i = el('input'); i.type = type; i.value = value; i.autocomplete = 'off'; lab.append(el('small', null, label), i); f.appendChild(lab); return i; };
    const next = new Date(Math.ceil((Date.now() + 5 * 60000) / 1800000) * 1800000);
    const title = input('text', 'Titel', ''), when = input('datetime-local', 'Beginn', local(next)), mins = input('number', 'Minuten', '30');
    title.maxLength = 80; title.placeholder = 'z. B. Wochenplanung'; mins.min = 5; mins.max = 480; title.parentElement.className = 'breit';
    f.appendChild(el('p', 'konf-warn', 'Die Karte öffnet die Konferenz 2 Minuten vor Beginn selbst: Dann kann angeklopft werden. Rein kommt nur, wen du reinlässt. Nach dem Termin schließt sie sich, sobald kein Gast mehr da ist.'));
    const go = el('button', 'haupt', 'Termin anlegen'); go.type = 'submit'; f.appendChild(go);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const start = new Date(when.value).getTime() / 1000;
      if (!title.value.trim() || !start) return c.toast('Bitte Titel und Beginn angeben.', 'err');
      go.disabled = true;
      try { await c.host('termin', { title: title.value.trim(), start, minutes: Math.round(+mins.value), name: c.hostName() }, true); title.value = ''; await c.session(); c.toast('Termin angelegt. Jetzt in Outlook planen oder die Kalenderdatei laden.'); }
      catch (x) { c.toast(x.message, 'err'); }
      go.disabled = false;
    });
    f.addEventListener('keydown', e => e.stopPropagation());
    return f;
  }
  async function download(t) {
    try {
      const blob = await c.hostFile('ics', { id: t.id }), a = el('a'), url = URL.createObjectURL(blob);
      a.href = url; a.download = 'termin-' + local(new Date(t.start * 1000)).replace(/:/g, '') + '.ics';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (x) { c.toast(x.message, 'err'); }
  }
  /* der Abschnitt "Kalender": Link oder Datei eintragen, Stand und Ausfall sehen, den dauerhaften Einladungslink kopieren */
  function calendarPart() {
    /* zugeklappt, bis man ihn braucht: das Fenster bleibt kurz */
    const box = el('details', 'konf-kalender'), head = el('summary'), state = el('p', 'leer'), link = el('div', 'konf-link'), f = el('form', 'konf-termin'), row = el('div', 'konf-btns');
    const lab = el('label', 'breit'), source = el('input'); source.type = 'password'; source.autocomplete = 'off'; source.spellcheck = false;
    source.placeholder = 'https://… oder /pfad/kalender.ics';
    lab.append(el('small', null, 'Abo-Link oder .ics-Datei deines Kalenders (bleibt nur hier)'), source);
    const go = el('button', 'haupt', 'Kalender eintragen'); go.type = 'submit';
    f.append(lab, go);
    const send = async (op, body, done) => {
      try { await c.host(op, body, true); if (done) done(); await c.session(); } catch (x) { c.toast(x.message, 'err'); }
    };
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (!source.value.trim()) return;
      go.disabled = true; say(go, 'Wird gelesen …');
      await send('kalender', { source: source.value.trim(), name: c.hostName() }, () => { source.value = ''; });
      go.disabled = false; say(go, 'Kalender eintragen');
    });
    f.addEventListener('keydown', e => e.stopPropagation());
    const bird = btn('Thunderbird auf diesem Rechner lesen', async () => {
      bird.disabled = true;
      await send('kalender', { source: 'thunderbird', name: c.hostName() });
      bird.disabled = false;
    }, 'klein');
    row.append(btn('Jetzt neu lesen', () => send('kalender-lesen', {}), 'klein'), btn('Kalender entfernen', () => send('kalender', { source: '' }), 'klein'));
    const url = el('input'); url.type = 'text'; url.readOnly = true; url.setAttribute('aria-label', 'Dauerhafter Einladungslink');
    link.append(url, btn('Kopieren', async () => {
      try { await navigator.clipboard.writeText(url.value); c.toast('Einladungslink kopiert.'); } catch (x) { url.type = 'text'; url.select(); }
    }, 'klein'));
    let troubled = false;
    box.append(head, state, link, row, f, bird,
      el('p', 'leer', 'Thunderbird: Die Karte liest seine auf diesem Rechner gespeicherten Kalender (auch abgeschaltete) aus einer Kopie und ändert nichts. Kalender, die auf einem Server liegen, trägst du als Link ein.'),
      el('p', 'leer', 'Jeder Kalendertermin, dessen Ort oder Beschreibung den Einladungslink enthält, öffnet die Konferenz wie ein hier angelegter – auch Serien. Die Karte liest nur, etwa alle drei Minuten. Solange ein Kalender eingetragen ist, bleibt der Link dauerhaft derselbe; „Neuer Link“ macht ihn und alle Einladungen damit ungültig.'));
    box.sync = () => {
      const k = st.kalender || {}, when = k.read_at ? new Date(k.read_at * 1000) : null;
      const parts = !k.set ? [k.error || 'Noch keiner eingetragen.'] : [
        `Eingetragen: ${k.from}. ` + (k.error ? `Gerade nicht lesbar: ${k.error}.` + (when ? ` Es gilt der Stand von ${two(when.getHours())}:${two(when.getMinutes())}.` : ' Es ist noch nichts gelesen.')
          : when ? `Gelesen um ${two(when.getHours())}:${two(when.getMinutes())}, ${k.count} ${k.count === 1 ? 'Konferenz-Termin' : 'Konferenz-Termine'} in den nächsten zwei Monaten.` : 'Wird gelesen …'),
        ...(k.next || []).map(n => { const d = new Date(n.start * 1000); return `• ${n.title} – ${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })} ${two(d.getHours())}:${two(d.getMinutes())}`; }),
        ...(k.unclear && k.unclear.length ? [`Nicht verstanden, öffnet also nicht selbst: ${k.unclear.join(', ')}.`] : [])];
      say(state, parts.join('\n'));
      state.style.whiteSpace = 'pre-line'; state.classList.toggle('konf-warn', !!(k.error || k.unclear && k.unclear.length));
      link.hidden = !st.invite; if (st.invite && url.value !== st.invite) url.value = st.invite;
      row.hidden = !k.set; bird.hidden = k.from === 'Thunderbird auf diesem Rechner';
      say(head, 'Mein Kalender' + (k.error ? ' – nicht lesbar' : k.set ? ' – eingetragen' : ''));
      if (k.error && !troubled) box.open = true;                       // ein Ausfall klappt ihn einmal auf
      troubled = !!k.error;
    };
    return box;
  }
  /* "In Outlook planen": ein echter Verweis, damit kein Fenster-Blocker dazwischengeht; die Adresse kommt vorher vom Dienst */
  function planLink(t, label, which, cls) {
    const a = el('a', cls, label); a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.addEventListener('click', e => e.stopPropagation());
    c.host('planen', { id: t.id }, true).then(d => { a.href = d[which]; }).catch(() => { a.hidden = true; });
    return a;
  }
  function fill(box) {
    if (!box.list) {
      box.list = el('div'); box.cal = calendarPart();
      box.append(el('h4', null, 'Termine'), box.list, form(),
        el('p', 'leer', '„In Outlook planen“ öffnet in Outlook im Web ein ausgefülltes Termin-Fenster: Teilnehmer eintragen und senden tust du dort, die Karte verschickt nichts und kennt keine Anmeldung. Für Outlook auf dem Rechner und Thunderbird nimm die Kalenderdatei. Solange ein Termin ansteht, behält die Einladung ihren Link, auch nach „Sitzung beenden“. Beendest du die Konferenz zu einem Termin von Hand, bleibt sie dafür zu. Die Karte muss dafür laufen.'), box.cal);
    }
    box.cal.sync();
    const sig = JSON.stringify(st.termine || []);
    if (box.list.dataset.sig === sig) return;
    box.list.dataset.sig = sig; box.list.textContent = '';
    for (const t of st.termine || []) {
      const row = el('div', 'konf-row konf-datum'), d = new Date(t.start * 1000), text = el('div');
      text.append(el('b', null, t.title), el('small', null, `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })} ${two(d.getHours())}:${two(d.getMinutes())} · ${t.minutes} min`));
      let sure = false;
      const del = btn('Löschen', b => {
        if (!sure) { sure = true; b.textContent = 'Wirklich?'; setTimeout(() => { sure = false; b.textContent = 'Löschen'; }, 4000); return; }
        c.host('termin-del', { id: t.id }, true).then(c.session).catch(e => c.toast(e.message, 'err'));
      }, 'klein');
      const plan = el('div', 'konf-plan');
      plan.append(planLink(t, 'In Outlook planen', 'office', 'konf-knopf'), planLink(t, 'Outlook.com (privat)', 'live', 'konf-leise'), btn('Kalenderdatei', () => download(t), 'klein'), del);
      row.append(text, plan);
      box.list.appendChild(row);
    }
  }
  return {
    fill,
    download,
    planLink,
    /* was "poll" ueber den laufenden Termin sagt */
    update(t) { const now = performance.now(); cur = t ? { id: t.id, title: t.title, weapons: t.weapons === true, goAt: now + t.in * 1000, endAt: now + t.left * 1000 } : null; },
  };
}
