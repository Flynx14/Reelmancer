// Bedienung mit dem Finger. Die Timeline und die Vorschau kennen nur Zeiger mit Taste; hier werden Tippen,
// Halten und Ziehen in genau diese Zeiger übersetzt. Wischen bleibt beim Browser und verschiebt die Timeline.
const HOLD = 320, SLOP = 9;

export function startTouch(a) {
  const { $, h, icon, T, K, M, player } = a, body = document.body;
  let multi = false, sheet = '';

  // ---------- Aufbau ----------
  const button = (id, name, label, run) => { const b = h('button', { id, onclick: run }, icon(name)); b.dataset.short = label; b.title = label; return b; };
  const close = () => h('button', { class: 'sheetclose', 'aria-label': 'Schließen', title: 'Schließen', onclick: () => show('') }, icon('down'));
  const home = h('button', { id: 'goHome', title: 'Zurück zur Startseite', 'aria-label': 'Zurück zur Startseite', onclick: () => a.actions.toHome() }, icon('back'));
  $('name').before(home);
  $('library').append(close()); document.querySelector('aside').append(close());
  const edit = button('mEdit', 'adjust', 'Bearbeiten', () => show(sheet === 'props' ? '' : 'props')), many = button('mMany', 'many', 'Mehrere', () => { multi = !multi; mark(); if (multi) a.toast('Tipp nacheinander auf die Clips. Noch einmal auf Mehrere beendet die Auswahl.'); });
  const ratio = button('mRatio', 'ratio', 'Format', () => a.actions.ratioMenu()), more = button('mMore', 'dots', 'Mehr', () => a.openMenu(more, a.clipMenu()));
  ratio.dataset.opens = ''; more.dataset.opens = '';
  $('toolSelect').before(edit); $('duplicate').after(many); $('detach').after(ratio, more);
  const SHORT = { split: 'Teilen', cutLeft: 'Links weg', cutRight: 'Rechts weg', delete: 'Löschen', marker: 'Marke', freeze: 'Standbild', reverse: 'Rückwärts', mirror: 'Spiegeln', rotate: 'Drehen', crop: 'Zuschnitt', duplicate: 'Kopie', detach: 'Ton lösen', record: 'Stimme', magnet: 'Magnet', snap: 'Einrasten', linkage: 'Verknüpfen', fit: 'Alles' };
  for (const [id, t] of Object.entries(SHORT)) $(id).dataset.short = t;
  for (const b of $('tools').querySelectorAll('[data-short]')) b.append(h('small', {}, b.dataset.short));
  function mark() {
    edit.classList.toggle('hot', !!a.selection()); many.setAttribute('aria-pressed', String(multi));
    for (const b of $('tabs').children) b.classList.toggle('open', sheet === 'library' && b.getAttribute('aria-selected') === 'true');
  }
  /** Blatt über der Timeline: 'library', 'props' oder nichts. */
  function show(name) { sheet = name; body.classList.toggle('sheet-library', name === 'library'); body.classList.toggle('sheet-props', name === 'props'); mark(); }

  // Umhängen zwischen Handy und großem Tablet; jede Stelle merkt sich, woher das Element kam
  const moved = new Map(), move = (el, put) => { if (!moved.has(el)) { const spot = document.createComment(''); el.before(spot); moved.set(el, spot); } put(el); };
  function arrange() {
    const phone = innerWidth < 1000 || innerHeight < 560;
    body.classList.toggle('phone', phone); body.classList.toggle('wide', phone && innerWidth > innerHeight);
    if (phone) { if (!moved.size) { move($('tabs'), (el) => body.append(el)); const row = $('controls').firstElementChild.nextElementSibling; move($('undo'), (el) => row.prepend(el)); move($('redo'), (el) => row.append(el)); } }
    else { for (const [el, spot] of moved) spot.replaceWith(el); moved.clear(); show(''); }
    a.drawRuler();
  }
  addEventListener('resize', arrange); arrange();
  // Beim Tippen in ein Feld soll die Tastatur es nicht verdecken
  addEventListener('focusin', (e) => { if (e.target.matches('input:not([type=range]):not([type=checkbox]):not([type=color]),textarea')) setTimeout(() => e.target.scrollIntoView({ block: 'nearest' }), 350); });

  let lastTab = a.tab();
  $('tabs').addEventListener('click', (e) => { if (!e.target.closest('button') && e.target !== $('tabs')) return; const same = lastTab === a.tab(); lastTab = a.tab(); show(same && sheet === 'library' ? '' : 'library'); });
  $('panel').addEventListener('click', (e) => { if (a.tab() === 'media' && e.target.closest('.card') && !e.target.closest('.star')) show(''); });
  new MutationObserver(mark).observe($('lanes'), { childList: true });

  // ---------- Zeiger ----------
  let own = false; // Ereignisse von hier laufen ungefiltert durch
  const send = (type, target, e, extra = {}) => { own = true; try { target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerType: 'mouse', pointerId: 1, isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: e.clientX, clientY: e.clientY, ...extra })); } finally { own = false; } };
  // Bricht der Browser eine Berührung ab, muss ein laufendes Ziehen trotzdem enden
  addEventListener('pointercancel', (e) => { if (!own) send('pointerup', window, e); });

  const scroller = $('scroller'), fingers = new Map();
  let touch = null, pinch = null, lastTap = { id: '', time: 0 };
  const spread = () => { const [p, q] = [...fingers.values()]; return Math.max(20, Math.hypot(p.x - q.x, p.y - q.y)); };
  const nearHead = (e) => { const r = $('playhead').getBoundingClientRect(), top = scroller.getBoundingClientRect().top; return Math.abs(e.clientX - r.left - 1) < 16 && e.clientY < top + 34; };

  function begin(e, extra) { // ab hier gehört die Berührung der Timeline, nicht mehr dem Wischen
    touch.on = true; clearTimeout(touch.timer); send('pointerdown', touch.target.isConnected ? touch.target : document.elementFromPoint(e.clientX, e.clientY) ?? scroller, e, extra);
  }
  scroller.addEventListener('pointerdown', (e) => {
    if (own || e.pointerType === 'mouse') return;
    if (e.target.closest('button,.lanehead')) return;
    e.stopImmediatePropagation(); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      if (touch) { clearTimeout(touch.timer); if (touch.on) send('pointerup', window, e); touch = null; }
      const [p, q] = [...fingers.values()], left = $('content').getBoundingClientRect().left, x = (p.x + q.x) / 2;
      pinch = { from: spread(), zoom: +$('zoom').value, x, at: x - left }; return;
    }
    if (fingers.size > 2) return;
    const start = { clientX: e.clientX, clientY: e.clientY };
    touch = { id: e.pointerId, target: e.target, start, last: start, on: false };
    if (e.target.closest('#ruler') || nearHead(e)) { touch.scrub = true; touch.target = $('ruler'); return begin(start); }
    if (e.target.closest('.seg.sel .grip,.seg.sel .vol,.seg.sel .fade')) return begin(start);
    touch.timer = setTimeout(() => {
      if (!touch || touch.on) return; navigator.vibrate?.(12); touch.held = true; begin(touch.start);
    }, HOLD);
  }, true);

  addEventListener('pointermove', (e) => {
    if (own || !fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && fingers.size === 2) {
      const zoom = Math.max(0, Math.min(100, pinch.zoom + Math.log(spread() / pinch.from) / Math.log(1.055))), z = $('zoom'), HEAD = body.querySelector('.lanehead')?.offsetWidth ?? 44;
      z.value = zoom; z.oninput(); scroller.scrollLeft = HEAD + (pinch.at - HEAD) * 1.055 ** (zoom - pinch.zoom) - (pinch.x - scroller.getBoundingClientRect().left); return;
    }
    if (touch?.id !== e.pointerId) return;
    touch.last = { clientX: e.clientX, clientY: e.clientY };
    if (!touch.on && Math.hypot(e.clientX - touch.start.clientX, e.clientY - touch.start.clientY) > SLOP) { clearTimeout(touch.timer); touch = null; } // Wischen
    else if (touch.on) edge();
  }, true);

  /** Am Rand schiebt sich die Timeline beim Ziehen weiter. */
  let sliding = 0;
  function edge() {
    if (sliding || !touch?.on || touch.scrub || touch.target.closest?.('.grip,.vol,.fade')) return;
    const step = () => {
      sliding = 0; if (!touch?.on) return;
      const r = scroller.getBoundingClientRect(), x = touch.last.clientX, by = x > r.right - 36 ? (x - r.right + 36) / 3 : x < r.left + 70 ? (x - r.left - 70) / 3 : 0; if (!by) return;
      const before = scroller.scrollLeft; scroller.scrollLeft += by; if (scroller.scrollLeft === before) return;
      send('pointermove', window, touch.last); sliding = requestAnimationFrame(step);
    };
    sliding = requestAnimationFrame(step);
  }

  const end = (e) => {
    if (own || !fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId); if (pinch) { if (!fingers.size) pinch = null; return; }
    if (touch?.id !== e.pointerId) return;
    const t = touch; touch = null; clearTimeout(t.timer);
    if (t.on || e.type === 'pointercancel') { setTimeout(mark); return; } // das echte pointerup beendet das Ziehen
    const seg = t.target.closest('.seg'), id = seg?.dataset.id ?? '', now = performance.now();
    if (id && lastTap.id === id && now - lastTap.time < 350 && seg.classList.contains('compound')) { lastTap = { id: '', time: 0 }; return a.openCompound(id); }
    lastTap = { id, time: now };
    touch = t; begin(t.start, multi && seg ? { ctrlKey: true } : {}); touch = null; send('pointerup', window, t.start); mark();
  };
  addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
  // Solange gezogen oder gezoomt wird, darf der Browser nicht wischen
  // Der Lauscher sitzt am berührten Element selbst: Zeichnet die Timeline sich neu, kommt am scroller nichts mehr an
  const still = (e) => { if ((touch?.on || pinch) && e.cancelable) e.preventDefault(); };
  scroller.addEventListener('touchstart', (e) => {
    const el = e.target, done = () => { for (const n of ['touchend', 'touchcancel']) el.removeEventListener(n, done); el.removeEventListener('touchmove', still); };
    el.addEventListener('touchmove', still, { passive: false }); for (const n of ['touchend', 'touchcancel']) el.addEventListener(n, done);
  }, { passive: true });
  scroller.addEventListener('contextmenu', (e) => { if (!own) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  // ---------- Zwei Finger im Bild: Größe und Drehung ----------
  const hands = new Map(); let grip = null, held = null;
  const angle = () => { const [p, q] = [...hands.values()]; return (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI; }, apart = () => { const [p, q] = [...hands.values()]; return Math.max(20, Math.hypot(p.x - q.x, p.y - q.y)); };
  $('screen').addEventListener('pointerdown', (e) => {
    if (own || e.pointerType === 'mouse') return; hands.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (hands.size === 1) held = a.selection()?.segment.id; // der erste Finger trifft oft neben den Clip und würde etwas anderes auswählen
    if (hands.size < 2) return; e.stopImmediatePropagation(); if (hands.size > 2 || a.isPicking()) return;
    send('pointerup', window, e); if (held && a.selection()?.segment.id !== held) a.select(held);
    const hit = a.selection(), s = hit?.segment;
    if (!s || !s.transform || hit.track.locked || !['video', 'image', 'text'].includes(s.kind)) return;
    const at = Math.round(player.time - s.start); grip = { id: s.id, at, scale: K.valueAt(s, 'scale', at), turn: K.valueAt(s, 'rotation', at), apart: apart(), angle: angle(), turning: false };
  }, true);
  addEventListener('pointermove', (e) => {
    if (own || !hands.has(e.pointerId)) return; hands.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (!grip || hands.size !== 2) return;
    let by = angle() - grip.angle; by = ((by + 540) % 360) - 180; if (Math.abs(by) > 7) grip.turning = true; // kleine Verdrehungen der Hand zählen nicht
    let turn = grip.turn + (grip.turning ? by : 0); turn = ((turn + 540) % 360) - 180; for (const q of [-180, -90, 0, 90, 180]) if (Math.abs(turn - q) < 3) turn = q;
    const values = { scale: +Math.max(0.02, Math.min(5, (grip.scale * apart()) / grip.apart)).toFixed(4), ...(grip.turning ? { rotation: Math.round(turn) } : {}) };
    a.edit((p) => { const q = M.findSegment(p, grip.id)?.segment; if (q) for (const [k, v] of Object.entries(values)) if (q.keyframes[k]?.length) K.setKeyframe(q, k, grip.at, v); else q.transform[k] = v; }, `${grip.id}:bild`);
  }, true);
  const letGo = (e) => { if (own || !hands.delete(e.pointerId) || !grip || hands.size > 1) return; grip = null; a.endMerge(); a.changed(); };
  addEventListener('pointerup', letGo, true); addEventListener('pointercancel', letGo, true);

  // ---------- Teilen nach dem Export ----------
  const share = h('button', { id: 'exShare', class: 'soft', hidden: true, type: 'button' }, 'Video teilen'); $('exCancel').after(share);
  addEventListener('exported', ({ detail }) => { share.hidden = !$('exportDialog').open; share.onclick = () => window.host.share(detail).catch((e) => a.toast(e.message)); });
  $('exportDialog').addEventListener('close', () => { share.hidden = true; }); $('exStart').addEventListener('click', () => { share.hidden = true; });

  // ---------- Fragen an die App ----------
  /** Zurück-Taste: schließt, was gerade offen ist. false heißt, die App darf in den Hintergrund. */
  window.goBack = () => {
    if (!$('popup').hidden) return a.closeMenu(), true;
    const box = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (box) { if (box.id === 'termsDialog') return false; if (!a.isExporting()) box.close(); return true; }
    if (document.fullscreenElement) return document.exitFullscreen(), true;
    if (a.isPicking()) return a.stopPicking(), true;
    if (document.getElementById('draw')) return dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true;
    if (sheet) return show(''), true;
    if ($('home').hidden) return a.goHome(true), true;
    return false;
  };
  /** Die App geht in den Hintergrund: anhalten und sichern. */
  window.goSleep = () => { if (!a.isExporting()) player.pause(); window.flushNow?.().catch(() => {}); };

  mark();
  return { props: () => { if (body.classList.contains('phone')) show('props'); }, show, sheet: () => sheet };
}
