// Einstellungsdialog: Seiten links, Werte rechts. Jede Änderung gilt sofort.
import { ACCENTS, THEMES } from './theme.js';
import { COMMANDS, blocked, comboOf, show } from './shortcuts.js';
import { PRESETS, clean, miniMap } from './layout.js';
import { HEIGHTS, STYLES } from './wave.js';
import { LICENSES, terms } from './terms.js';

/** Grenzen für Zahlenwerte; Unsinn aus alten Dateien wird so nie übernommen. */
export const RANGES = { still: [0.1, 600], text: [0.1, 600], transition: [0.1, 3], snapPx: [2, 30], nudge: [2, 100], autosave: [0.5, 60], toastTime: [2, 20], uiScale: [80, 150] };
export function tidy(prefs, base) {
  for (const [k, [lo, hi]] of Object.entries(RANGES)) { const v = +prefs[k]; prefs[k] = v >= lo && v <= hi ? v : base[k]; }
  for (const k of Object.keys(base)) if (typeof base[k] === 'boolean' && typeof prefs[k] !== 'boolean') prefs[k] = base[k];
  return prefs;
}

export function createSettings({ h, $, mobile = false, prefs, defaults, keymap, lang, save, applied, setLang, arrange, setArrange, toast, ask, version, name }) {
  let page = 'allgemein', recording = null, filter = '';
  const put = (k, v) => { prefs[k] = v; save(); applied(k); };
  const row = (label, control, hint) => h('label', { class: 'pref' }, h('span', {}, label, hint ? h('small', {}, hint) : null), control);
  const number = (label, k, step, hint, id) => { const [lo, hi] = RANGES[k], i = h('input', { type: 'number', min: lo, max: hi, step, value: prefs[k] }); if (id) i.id = id; i.addEventListener('change', () => { const v = +i.value; if (v >= lo && v <= hi) put(k, v); else i.value = prefs[k]; }); return row(label, i, hint); };
  const check = (label, k, hint) => { const i = h('input', { type: 'checkbox', class: 'switch', checked: !!prefs[k] }); i.dataset.pref = k; i.addEventListener('change', () => put(k, i.checked)); return row(label, i, hint); };
  const pick = (label, k, options, hint, then) => { const s = h('select', {}, ...Object.entries(options).map(([v, n]) => h('option', { value: v }, n))); s.value = String(prefs[k]); s.dataset.pref = k; s.addEventListener('change', () => { put(k, typeof defaults[k] === 'number' ? +s.value : s.value); then?.(); }); return row(label, s, hint); };
  const copyBlock = (text) => [h('code', { class: 'code notranslate' }, text), h('button', { type: 'button', class: 'soft', onclick: async () => { await navigator.clipboard.writeText(text).then(() => toast('Kopiert')).catch(() => toast('Kopieren ging nicht. Markiere den Text und drücke Strg+C.')); } }, 'Kopieren')];

  const PAGES = Object.fromEntries(Object.entries({
    allgemein: ['Allgemein', () => {
      const l = h('select', {}, h('option', { value: 'de' }, 'Deutsch'), h('option', { value: 'en' }, 'English')); l.classList.add('notranslate'); l.id = 'sLang'; l.value = lang; l.addEventListener('change', () => setLang(l.value));
      return [row('Sprache', l, 'Die Oberfläche lädt kurz neu, dein Projekt bleibt erhalten.'),
        pick('Beim Start zeigen', 'startPage', { start: 'Startseite', projekt: 'Letztes Projekt' }),
        number('Automatisch speichern nach (s)', 'autosave', 0.5, 'So lange nach der letzten Änderung wird gesichert.'),
        number('Hinweise anzeigen (s)', 'toastTime', 1),
        pick('Auflösung beim Export', 'exportEdge', { 480: '480p', 720: '720p', 1080: '1080p', 1440: '1440p', 2160: '4K' }, 'Voreinstellung im Exportfenster.'),
        pick('Qualität beim Export', 'exportQuality', { medium: 'Mittel', high: 'Hoch', 'very-high': 'Sehr hoch' })];
    }],
    bearbeiten: ['Bearbeiten', () => [number('Dauer Bild (s)', 'still', 0.1, 'So lang ist ein neu eingefügtes Bild.', 'sStill'), number('Dauer Text (s)', 'text', 0.1, null, 'sText'), number('Übergang (s)', 'transition', 0.1, null, 'sTransition'),
      check('Klick auf einen Clip setzt den Abspielkopf', 'clickSeek', 'Ziehen verschiebt den Clip weiterhin, ohne den Abspielkopf zu bewegen.'),
      number('Fangweite beim Einrasten (Pixel)', 'snapPx', 1), number('Bilder je großem Sprung', 'nudge', 1, 'Gilt für Umschalt und Pfeiltaste.')]],
    timeline: ['Timeline', () => [pick('Höhe der Tonspuren', 'audioHeight', Object.fromEntries(Object.keys(HEIGHTS).map((k) => [k, k[0].toUpperCase() + k.slice(1)]))), pick('Darstellung des Tons', 'waveStyle', STYLES, 'Rot heißt: Der Ton übersteuert an dieser Stelle.'), pick('Höhe der Hauptspur', 'videoHeight', { klein: 'Klein', mittel: 'Mittel', groß: 'Groß' }), mobile ? '' : check('Vorschauachse unter der Maus', 'axis', 'Zeigt das Bild an der Mausstelle, ohne den Abspielkopf zu bewegen.')]],
    vorschau: ['Vorschau', () => [pick('Qualität der Vorschau', 'quality', { 1: 'Volle Qualität', 0.5: 'Halbe Auflösung', 0.25: 'Viertel, für langsame Geräte' }), pick('Größte Auflösung der Vorschau', 'previewEdge', { 720: '720p', 1080: '1080p', 1440: '1440p', 2160: 'Wie das Projekt, bis 4K' }, 'Höher ist schärfer und braucht mehr Leistung. Der Export hängt davon nicht ab.'), check('Hilfslinien im Bild', 'guides')]],
    design: ['Design', () => {
      const themes = h('div', { class: 'themes' }, ...Object.entries(THEMES).map(([k, t]) => { const b = h('button', { type: 'button', 'aria-pressed': String(prefs.theme === k), onclick: () => { put('theme', k); draw(); } }, h('i', {}, h('b'), h('b'), h('b'), h('b')), t.name); b.style.setProperty('--a', t.colors.deep); b.style.setProperty('--b', t.colors.card); b.dataset.theme = k; return b; }));
      const own = h('input', { type: 'color', value: prefs.accent, title: 'Eigene Akzentfarbe', 'aria-label': 'Eigene Akzentfarbe' }); own.addEventListener('input', () => put('accent', own.value)); own.addEventListener('change', draw);
      const swatches = h('div', { class: 'swatches' }, ...Object.entries(ACCENTS).map(([n, c]) => { const b = h('button', { type: 'button', title: n, 'aria-label': n, 'aria-pressed': String(prefs.accent === c), onclick: () => { put('accent', c); draw(); } }); b.style.setProperty('--c', c); return b; }), own);
      const scale = h('input', { type: 'range', min: 80, max: 150, step: 5, value: prefs.uiScale }), out = h('output', {}, `${prefs.uiScale} %`); scale.style.setProperty('--p', `${((prefs.uiScale - 80) / 70) * 100}%`);
      scale.addEventListener('input', () => { out.textContent = `${scale.value} %`; scale.style.setProperty('--p', `${((scale.value - 80) / 70) * 100}%`); }); scale.addEventListener('change', () => put('uiScale', +scale.value));
      const a = arrange().arrange, toggle = (label, k, hint) => { const i = h('input', { type: 'checkbox', class: 'switch', checked: a[k] }); i.dataset.arrange = k; i.addEventListener('change', () => { setArrange({ arrange: { ...a, [k]: i.checked } }); draw(); }); return row(label, i, hint); };
      const at = h('select', {}, h('option', { value: 'bottom' }, 'Unten'), h('option', { value: 'top' }, 'Oben')); at.value = a.wideAt; at.addEventListener('change', () => { setArrange({ arrange: { ...a, wideAt: at.value } }); draw(); });
      const same = (p) => JSON.stringify(clean(p.arrange)) === JSON.stringify(a) && JSON.stringify(p.sizes) === JSON.stringify(arrange().sizes);
      const list = arrange().own, chip = (n, p) => h('button', { type: 'button', 'aria-pressed': String(same(p)), onclick: () => { setArrange({ arrange: clean(p.arrange), sizes: p.sizes }); draw(); } }, n);
      if (mobile) return [h('h4', {}, 'Farben'), themes, h('h4', {}, 'Akzentfarbe'), swatches]; // Fenstergröße und Anordnung gibt das Handy vor
      return [h('h4', {}, 'Farben'), themes, h('h4', {}, 'Akzentfarbe'), swatches, row('Größe der Oberfläche', h('span', { class: 'span' }, scale, out)),
        h('h4', {}, 'Anordnung'), h('p', {}, 'Zieh eine Fläche auf eine andere, um beide zu tauschen. Die Breiten und Höhen änderst du direkt an den Rändern im Editor.'),
        h('div', { class: 'arrange' }, miniMap(h, a, (next) => { setArrange({ arrange: next }); draw(); }), h('div', {}, row('Breiter Streifen', at), toggle('Links in voller Höhe', 'fullLeft'), toggle('Rechts in voller Höhe', 'fullRight'), toggle('Linke Fläche ausblenden', 'hideLeft'), toggle('Rechte Fläche ausblenden', 'hideRight'))),
        h('h4', {}, 'Vorlagen'), h('div', { class: 'chips' }, ...Object.entries(PRESETS).map(([n, p]) => chip(n, p))),
        h('h4', {}, 'Eigene Anordnungen'), h('div', { class: 'chips' }, ...Object.entries(list).map(([n, p]) => { const c = chip(n, p); c.classList.add('notranslate'); return h('span', {}, c, h('button', { type: 'button', title: `${n} löschen`, 'aria-label': `${n} löschen`, onclick: () => { const rest = { ...list }; delete rest[n]; setArrange({ own: rest }); draw(); } }, '×')); }), h('button', { type: 'button', onclick: async () => { const n = await ask('Anordnung speichern', 'Name', 'Meine Anordnung'); if (n) { setArrange({ own: { ...list, [n]: { arrange: a, sizes: arrange().sizes } } }); draw(); } } }, 'Jetzige speichern'))];
    }],
    tasten: ['Tastenkürzel', () => {
      const box = h('div'), find = h('input', { type: 'search', placeholder: 'Befehl oder Taste suchen', 'aria-label': 'Befehl oder Taste suchen', value: filter });
      const fill = () => {
        const q = filter.trim().toLowerCase(), kids = []; let last = '';
        for (const [id, [group, label]] of Object.entries(COMMANDS)) {
          const combos = keymap.of(id); if (q && !`${label} ${window.translate?.(label) ?? ''} ${combos.map((c) => show(c, lang)).join(' ')}`.toLowerCase().includes(q)) continue;
          if (group !== last) { kids.push(h('h4', {}, group)); last = group; }
          const rec = (old) => recording?.id === id && recording.old === old, press = (old) => { recording = rec(old) ? null : { id, old }; fill(); };
          const r = h('div', { class: 'keyrow' }, h('span', {}, label), h('div', { class: 'combos' }, ...combos.map((c) => { const b = h('button', { type: 'button', class: rec(c) ? 'rec' : 'notranslate', title: 'Anklicken und neue Tasten drücken, Entf entfernt sie', onclick: () => press(c) }, rec(c) ? 'Tasten drücken …' : show(c, lang)); return b; }),
            h('button', { type: 'button', class: rec(null) ? 'rec' : 'add', title: 'Weiteres Kürzel', 'aria-label': 'Weiteres Kürzel', onclick: () => press(null) }, rec(null) ? 'Tasten drücken …' : '+'), keymap.isOwn(id) ? h('button', { type: 'button', class: 'undo', title: 'Standard wiederherstellen', onclick: () => { keymap.reset(id); store(); } }, '↺') : null));
          r.dataset.command = id; kids.push(r);
        }
        box.replaceChildren(...(kids.length ? kids : [h('p', {}, 'Dazu gibt es keinen Befehl.')]));
      };
      const store = () => { put('keys', { ...keymap.own }); fill(); };
      refill = store;
      find.addEventListener('input', () => { filter = find.value; fill(); }); fill();
      return [h('p', {}, 'Klick auf ein Kürzel und drück die neuen Tasten. Hat ein anderer Befehl sie schon, verliert er sie. Die Ziffern 1 bis 9 bleiben für den Kamerawechsel frei.'), h('div', { class: 'topbar' }, find, h('button', { type: 'button', class: 'soft', id: 'keysReset', onclick: () => { keymap.reset(); store(); toast('Alle Kürzel stehen wieder auf Standard'); } }, 'Alle zurücksetzen')), box];
    }],
    claude: ['Mit Claude verbinden', () => {
      const box = h('div', {}, h('p', {}, 'Wird geprüft …'));
      const fill = async () => {
        const c = await window.host.claudeState(), on = h('input', { type: 'checkbox', class: 'switch', checked: c.on, id: 'claudeOn' });
        on.addEventListener('change', async () => { await window.host.claudeSet(on.checked).catch((e) => toast(e.message)); fill(); });
        box.replaceChildren(h('p', {}, 'Claude kann in diesem Editor für dich schneiden: Projekte anlegen, Medien einfügen, Texte und Übergänge setzen, das Bild prüfen und Videos exportieren. Dafür bringt das Programm einen MCP-Server mit, der nur auf diesem Rechner läuft.'),
          row('Claude darf den Editor steuern', on, 'Jeder Schritt lässt sich mit Rückgängig zurücknehmen.'), h('p', {}, h('span', { class: `state ${c.clients ? 'on' : ''}` }, !c.on ? 'Ausgeschaltet' : c.clients ? 'Claude ist verbunden' : 'Bereit, Claude ist noch nicht verbunden')),
          ...(c.on ? [h('h4', {}, 'Claude Desktop'), h('p', {}, 'Speichere die Erweiterung und öffne die Datei. Claude Desktop fragt dann, ob du sie installieren willst.'), h('button', { type: 'button', class: 'primary', onclick: async () => { const f = await window.host.claudeBundle().catch((e) => { toast(e.message); }); if (f) toast(`Gespeichert: ${f}`); } }, 'Erweiterung speichern'),
            h('p', {}, 'Oder trage den Server von Hand in die Datei claude_desktop_config.json ein:'), ...copyBlock(c.config), h('h4', {}, 'Claude Code'), h('p', {}, 'Führe diesen Befehl einmal in PowerShell aus:'), ...copyBlock(c.command), h('p', {}, 'Danach kannst du Claude zum Beispiel sagen: „Erstelle in Reelmancer ein Hochkantvideo aus den Clips in meinem Ordner und setze einen Titel davor.“')] : []),
          h('p', {}, 'Claude kann nur Mediendateien einlesen und legt fertige Videos im Ordner Videos, Reelmancer, Exporte ab. Vorhandene Dateien überschreibt es nicht.'));
      };
      fill().catch((e) => box.replaceChildren(h('p', {}, e.message))); return [box];
    }],
    info: ['Über und Rechtliches', () => [h('p', {}, h('strong', { class: 'notranslate' }, name), ` ${version}`), h('h4', {}, 'Nutzungsbedingungen (AGB)'), h('div', { class: 'legal notranslate' }, ...terms(h, lang, name)), h('h4', {}, 'Verwendete Bausteine'), h('div', { class: 'legal notranslate' }, h('ul', {}, ...LICENSES.filter(([n]) => !mobile || !/Electron|diffusion|FLUX|Qwen|Claude|MCP|Z-Image/i.test(n)).map(([n, l]) => h('li', {}, `${n}: ${l}`))))]],
  }).filter(([k]) => !mobile || !['tasten', 'claude'].includes(k)));
  let refill = () => {};
  const dialog = $('prefsDialog');
  function draw() {
    recording = null; const keep = $('prefsPage')?.scrollTop ?? 0, was = dialog.dataset.page;
    const nav = h('nav', { id: 'prefsNav' }, h('h2', {}, 'Einstellungen'), ...Object.entries(PAGES).map(([k, [n]]) => { const b = h('button', { type: 'button', 'aria-pressed': String(k === page), onclick: () => { page = k; draw(); } }, n); b.dataset.page = k; return b; }), h('button', { type: 'button', id: 'prefsClose', class: 'primary', onclick: () => dialog.close() }, 'Fertig'));
    const body = h('div', { id: 'prefsPage' }, h('h3', {}, PAGES[page][0]), ...PAGES[page][1]());
    dialog.replaceChildren(nav, body); dialog.dataset.page = page; if (was === page) body.scrollTop = keep;
  }
  dialog.addEventListener('keydown', (e) => {
    if (!recording) return; const combo = comboOf(e); if (!combo) { e.preventDefault(); return; }
    e.preventDefault(); e.stopPropagation(); const { id, old } = recording; recording = null;
    if (combo === 'Escape') return refill();
    if ((combo === 'Delete' || combo === 'Backspace') && old) { keymap.remove(id, old); return refill(); }
    if (blocked(combo)) { toast(`${show(combo, lang)} ist fest vergeben.`); return refill(); }
    const lost = old ? keymap.replace(id, old, combo) : keymap.add(id, combo); refill(); if (lost && lost !== id) toast(`${COMMANDS[lost][1]} hat ${show(combo, lang)} abgegeben.`);
  }, true);
  dialog.addEventListener('cancel', (e) => { if (recording) e.preventDefault(); });
  return { open(to = page) { page = PAGES[to] ? to : 'allgemein'; filter = ''; draw(); if (!dialog.open) dialog.showModal(); }, draw, pages: Object.keys(PAGES) };
}

/** Beim ersten Start: Bedingungen lesen und annehmen. */
export function askTerms({ h, $, lang, name }) {
  return new Promise((done) => {
    const d = $('termsDialog');
    d.replaceChildren(h('h2', {}, 'Nutzungsbedingungen'), h('p', {}, 'Bitte lies die Bedingungen, bevor du loslegst. Du findest sie später unter Einstellungen, Über und Rechtliches.'), h('div', { id: 'termsText', class: 'legal notranslate' }, ...terms(h, lang, name)), h('div', { class: 'row' }, h('button', { type: 'button', class: 'soft', onclick: () => window.host.closeWindow() }, 'Beenden'), h('button', { type: 'button', class: 'primary', id: 'termsOk', onclick: () => { d.close(); done(); } }, 'Annehmen und starten')));
    d.addEventListener('cancel', (e) => e.preventDefault()); d.showModal();
  });
}
