/* Konferenz in der Szene, nur fuer den Gastgeber: ein Fenster mitten im Bild (starten, Einladungslink, Warteraum, rauswerfen) und die Tasten dazu.
   G oeffnet es. J und N lassen Anklopfende rein oder weisen sie ab, auch mit gefangener Maus und im Vollbild; im Arbeitsplatz, wo die Tasten in
   die Terminals gehen, mit Alt+Umschalt. Die Abschnitte baut conf.js, es sind dieselben wie im Bedienfeld. Was jemand getippt hat: nur textContent. */
export function createHud(c) {
  const { st, el, btn } = c;
  const root = el('div'); root.id = 'konf-menu'; root.hidden = true;
  const card = el('div', 'card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.tabIndex = -1;
  root.appendChild(card);
  let mode = null, parts = null, more = null, target = null, back = false, shownAt = 0, active = false;

  function show(m, title) {
    if (!root.isConnected) document.body.appendChild(root);
    if (document.pointerLockElement) document.exitPointerLock();
    mode = m; shownAt = performance.now(); root.hidden = false; card.textContent = ''; card.className = 'card ' + m; card.setAttribute('aria-label', title);
    const head = el('div', 'konf-h'), x = btn('✕', close, 'x'); x.title = 'Schließen (Esc)'; head.append(el('b', null, title), x);
    const body = el('div', 'konf-b'); card.append(head, body);
    return body;
  }
  /* erst im naechsten Takt: der Klick in die Szene, der das Fenster geoeffnet hat, nimmt den Fokus sonst wieder weg */
  const focus = sel => setTimeout(() => { const f = card.querySelector(sel); (f && !f.closest('[hidden]') ? f : card).focus({ preventScroll: true }); }, 0);

  function open() {
    if (c.GUEST || !st.available) return;
    const body = show('menu', 'Konferenz');
    parts = c.sections();
    more = btn('Chat, Fenster und Pause im Bedienfeld', () => { close(); c.openPanel(); }, 'klein mehr');
    body.append(parts.start, parts.lobby, parts.links, parts.people, parts.me, parts.stop, parts.termine, more);
    active = st.active; render(); c.refresh();
    focus(st.active ? '.konf-link button' : '.konf-h button');      // ohne Sitzung: Enter allein bricht ab
  }
  function askKick(pid) {
    const p = c.person(pid);
    if (c.GUEST || !p || p.host) return;
    back = mode === 'menu'; target = pid;
    const body = show('kick', 'Rauswerfen'), who = el('p', 'konf-lead'), name = el('b', null, p.name); name.style.color = p.color;
    who.append(name, document.createTextNode(' aus der Sitzung werfen?'));
    const row = el('div', 'konf-btns');
    row.append(btn('Abbrechen', done), btn('Rauswerfen', async b => {
      b.disabled = true;
      try { await c.kick(pid); c.toast(p.name + ' ist draußen.'); } catch (e) { c.toast(e.message, 'err'); }
      if (target === pid) done();
    }, 'rot'));
    body.append(who, el('p', 'leer', c.kickNote), row);
    focus('.konf-btns button');
  }
  function done() { target = null; if (back) { back = false; open(); } else close(); }
  function close() {
    if (!mode) return;
    mode = null; target = null; back = false; parts = null;
    if (card.contains(document.activeElement)) document.activeElement.blur();
    root.hidden = true; card.textContent = '';
  }
  function render() {
    if (mode === 'menu') {
      const had = card.contains(document.activeElement);
      more.hidden = !st.active; c.fill(parts);
      if (had && !card.contains(document.activeElement)) card.focus({ preventScroll: true });      // ein neu gebauter Knopf nimmt den Fokus nicht aus dem Fenster mit
      if (active !== st.active) { active = st.active; focus(active ? '.konf-link button' : '.konf-h button'); }      // eben gestartet: gleich "Kopieren"
    }
    else if (mode === 'kick' && !c.person(target)) done();         // ist inzwischen von selbst gegangen
  }

  /* ein Doppelklick auf das, was das Fenster geoeffnet hat, startet nichts und wirft niemanden raus */
  card.addEventListener('click', e => { if (performance.now() - shownAt < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  for (const ev of ['click', 'pointerdown', 'pointerup', 'wheel', 'dblclick', 'contextmenu']) root.addEventListener(ev, e => e.stopPropagation());
  root.addEventListener('pointerdown', e => { if (e.target === root && performance.now() - shownAt > 500) close(); });

  /* ------------------------------------------------------------ Tasten */
  const typing = e => !!(e.target && e.target.closest && e.target.closest('input:not([type=checkbox]):not([type=range]), textarea, select'));
  const plain = e => !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  const consent = () => !!document.querySelector('#consent');
  function knockKey(e) {
    if (e.code !== 'KeyJ' && e.code !== 'KeyN') return false;
    const q = c.knocking();                                     // nur, solange die Frage zu sehen ist
    if (!q || consent()) return false;
    if (c.inWorkspace() ? !(e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) : !(plain(e) && c.view3d() && !typing(e) && !c.holoTyping())) return false;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat && performance.now() - q.at > 800) c.admit(q.id, e.code === 'KeyJ');      // eine Taste, die schon unterwegs war, laesst niemanden rein
    return true;
  }
  /* Diese Datei haengt sich vor Leinwaende, Kinoplatz, Konferenzplatz und Arbeitsplatz ein (conf.js laedt zuerst) */
  window.addEventListener('keydown', e => {
    if (c.GUEST || knockKey(e)) return;
    if (mode) {
      if (consent()) return;
      e.stopImmediatePropagation();                             // nichts davon steuert die Karte dahinter
      if (e.key === 'Escape') { e.preventDefault(); mode === 'kick' ? done() : close(); }
      else if (e.key === 'Tab') {
        e.preventDefault();
        const all = [...card.querySelectorAll('button, input')].filter(q => !q.disabled && q.getClientRects().length), at = all.indexOf(document.activeElement);
        if (all.length) all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      } else if (e.code === 'KeyK' && plain(e) && !typing(e)) { e.preventDefault(); close(); }
      else if (!card.contains(e.target) && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      return;
    }
    if (e.code !== 'KeyK' || !plain(e) || e.repeat || !st.available || !c.view3d() || c.inWorkspace() || typing(e) || c.holoTyping() || consent()) return;
    e.preventDefault(); e.stopImmediatePropagation(); open();
  }, true);

  return { open, close, askKick, render, isOpen: () => !!mode, toggle: () => mode ? close() : open() };
}
