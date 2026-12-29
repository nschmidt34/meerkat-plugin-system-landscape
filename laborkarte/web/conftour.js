/* Fuehrung in der Konferenz: jemand bietet sie an, alle anderen werden mit Ja/Nein gefragt; wer mitkommt, dessen Kamera folgt (c3konf.js),
   bis er oben rechts beendet. Setzt sich, wer fuehrt, setzt man sich mit; geht er in den Arbeitsplatz, kommen Gaeste nach.
   Was jemand getippt hat (Namen), kommt nur als textContent ins Bild. */
export function createTour(c) {
  const { st, el, btn } = c;
  let mine = null, asked = null, question = null, mode = '', bySeat = false, byWs = false;      // mine: Nummer der Fuehrung, der ich folge
  const corner = el('div'); corner.id = 'konf-tour'; corner.hidden = true;
  const note = el('span');
  corner.append(note, btn('Führung beenden', () => guiding() ? stopAll() : leave(), 'rot'));
  document.body.appendChild(corner);

  const guiding = () => !!st.tour && !!st.me && st.tour.by === st.me.id;
  const following = () => mine != null && !!st.tour && st.tour.n === mine;
  const guide = () => following() ? c.person(st.tour.by) : null;
  const name = () => { const p = st.tour && c.person(st.tour.by); return p ? p.name : 'jemand'; };
  const stopAll = () => c.act('tour', { on: false }).catch(e => c.toast(e.message, 'err'));
  const drop = () => { if (question) { question.remove(); question = null; } };

  async function offer() {
    if (!await c.ensure3d() || !c.scene()) return c.toast('Eine Führung geht nur in der 3D-Ansicht.', 'err');
    const scene = c.scene();
    c.close(); scene.clear(); scene.ensureRoom();                  // alle anderen sehen die Raumstation: dort wird gefuehrt
    try { await c.act('tour', { on: true }); } catch (e) { c.toast(e.message, 'err'); }
  }
  async function join() {
    drop();
    const t = st.tour;
    if (!t) return;
    if (!await c.ensure3d() || !c.scene()) return c.toast('Der Führung folgen geht nur in der 3D-Ansicht.', 'err');
    const scene = c.scene();
    c.close(); if (scene.ws.isOpen()) scene.ws.leave();
    scene.clear(); scene.ensureRoom();
    await c.stand();
    if (!st.tour || st.tour.n !== t.n) return;                       // inzwischen vorbei
    mine = t.n; mode = ''; bySeat = byWs = false;
    c.poke(); sync();
  }
  function leave() {
    if (mine == null) return;
    mine = null; mode = '';
    const scene = c.scene();
    if (byWs && scene && scene.ws.isOpen()) scene.ws.leave();
    bySeat = byWs = false;                                           // wer am Tisch sitzt, bleibt sitzen
    c.poke(); render();
  }
  /* mitgehen, wenn die Person die Art wechselt (nur beim Wechsel: wer selbst aufsteht, bleibt stehen) */
  function keep() {
    const g = guide(), scene = c.scene();
    if (!g || !scene) return;
    const now = g.seat != null ? 'seat' : g.at === 'workspace' ? 'ws' : 'free';
    if (now === mode) return;
    mode = now;
    if (now !== 'ws' && byWs) { byWs = false; if (scene.ws.isOpen()) scene.ws.leave(); }
    if (now !== 'seat' && bySeat) { bySeat = false; c.stand(); }
    if (now === 'seat' && st.seat == null) { bySeat = true; c.sitAny(); }
    if (now === 'ws' && c.GUEST && !scene.ws.isOpen()) { byWs = true; c.stand(); scene.ws.enter(); }       // der Gastgeber geht nicht in den eigenen mit
  }
  function render() {
    const own = guiding(), on = st.active && (own || following()), n = st.tour ? st.tour.count : 0;
    corner.hidden = !on;
    document.body.classList.toggle('konf-folgt', following());      // die Flughinweise gelten beim Folgen nicht
    document.body.classList.toggle('konf-fuehrung', on);            // am Tisch rueckt die Spalte unter den Knopf
    if (!on) return;
    const text = own ? (n ? `Du führst · ${n} ${n === 1 ? 'folgt' : 'folgen'}` : 'Du führst') : 'Du folgst ' + name();
    if (note.textContent !== text) note.textContent = text;
  }
  /* nach jeder Antwort von "poll" */
  function sync() {
    if (c.GUEST && st.paused) return render();                     // waehrend einer Pause nichts neu entscheiden
    const t = st.tour;
    if (!t || !st.me) { leave(); drop(); return render(); }
    if (mine != null && mine !== t.n) leave();
    if (t.by === st.me.id) { asked = t.n; drop(); return render(); }
    if (asked !== t.n) {
      asked = t.n; drop();
      question = c.toast(name() + ' bietet eine Führung an. Mitkommen?', 'frage', [['Ja', join], ['Nein', drop]], 0);
    }
    keep(); render();
  }
  /* die Knoepfe im Bedienfeld; key() sagt, wann sie neu gebaut werden muessen */
  const key = () => [st.tour && st.tour.n, guiding(), following(), st.tour && name()].join();
  function buttons() {
    if (!st.tour) return [btn('Führung anbieten', offer)];
    if (guiding()) return [btn('Führung beenden', stopAll)];
    const out = [following() ? btn('Führung verlassen', leave) : btn('Bei ' + name() + ' mitkommen', join)];
    if (!c.GUEST) out.push(btn('Führung für alle beenden', stopAll, 'klein'));
    return out;
  }
  return { sync, guide, guiding, following, followed: () => following() ? mine : null, leave, offer, join, buttons, key, reset() { mine = asked = null; mode = ''; bySeat = byWs = false; drop(); render(); } };
}
