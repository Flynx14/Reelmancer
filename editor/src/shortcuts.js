// Tastenkürzel: Befehle mit Standardbelegung, eigene Belegung, Erkennung von Doppelbelegungen.
// Eine Kombination heißt intern immer "Ctrl+Alt+Shift+Taste", die Anzeige richtet sich nach der Sprache.

/** id: [Gruppe, Name, Standardtasten]. Die Reihenfolge ist die der Einstellungsseite. */
export const COMMANDS = {
  play: ['Wiedergabe', 'Wiedergabe', ['Space']],
  frameBack: ['Wiedergabe', 'Ein Bild zurück', ['ArrowLeft']],
  frameOn: ['Wiedergabe', 'Ein Bild vor', ['ArrowRight']],
  jumpBack: ['Wiedergabe', 'Mehrere Bilder zurück', ['Shift+ArrowLeft']],
  jumpOn: ['Wiedergabe', 'Mehrere Bilder vor', ['Shift+ArrowRight']],
  prevCut: ['Wiedergabe', 'Zum vorigen Schnitt', ['ArrowUp']],
  nextCut: ['Wiedergabe', 'Zum nächsten Schnitt', ['ArrowDown']],
  toStart: ['Wiedergabe', 'Zum Anfang', ['Home']],
  toEnd: ['Wiedergabe', 'Zum Ende', ['End']],
  full: ['Wiedergabe', 'Vollbild', ['Ctrl+Shift+F']],

  split: ['Schneiden', 'Am Abspielkopf teilen', ['Ctrl+B']],
  toolSelect: ['Schneiden', 'Auswählen', ['A']],
  toolCut: ['Schneiden', 'Teilen mit Klick', ['B']],
  cutLeft: ['Schneiden', 'Links vom Abspielkopf löschen', ['Q']],
  cutRight: ['Schneiden', 'Rechts vom Abspielkopf löschen', ['W']],
  delete: ['Schneiden', 'Löschen', ['Delete', 'Backspace']],
  freeze: ['Schneiden', 'Standbild einfügen', ['F']],
  marker: ['Schneiden', 'Marke setzen oder entfernen', ['M']],
  reverse: ['Schneiden', 'Rückwärts', []],
  mirror: ['Schneiden', 'Spiegeln', []],
  rotate: ['Schneiden', 'Um 90° drehen', []],
  crop: ['Schneiden', 'Zuschneiden', []],
  detach: ['Schneiden', 'Ton vom Video lösen', []],
  record: ['Schneiden', 'Stimme aufnehmen', []],

  undo: ['Bearbeiten', 'Rückgängig', ['Ctrl+Z']],
  redo: ['Bearbeiten', 'Wiederholen', ['Ctrl+Y', 'Ctrl+Shift+Z']],
  copy: ['Bearbeiten', 'Kopieren', ['Ctrl+C']],
  cut: ['Bearbeiten', 'Ausschneiden', ['Ctrl+X']],
  paste: ['Bearbeiten', 'Einfügen', ['Ctrl+V']],
  pasteLook: ['Bearbeiten', 'Bearbeitung übertragen', ['Ctrl+Shift+V']],
  duplicate: ['Bearbeiten', 'Duplizieren', ['Ctrl+D']],
  selectAll: ['Bearbeiten', 'Alles auswählen', ['Ctrl+A']],
  group: ['Bearbeiten', 'Gruppieren', ['Ctrl+G']],
  ungroup: ['Bearbeiten', 'Gruppe auflösen', ['Ctrl+Shift+G']],
  compound: ['Bearbeiten', 'Verbundclip erstellen', ['Alt+G']],

  magnet: ['Timeline', 'Hauptspurmagnet', ['P']],
  snap: ['Timeline', 'Einrasten', ['N']],
  linkage: ['Timeline', 'Verknüpfung mit der Hauptspur', []],
  axis: ['Timeline', 'Vorschauachse', ['S']],
  fit: ['Timeline', 'Ganze Timeline zeigen', ['Shift+Z']],
  zoomIn: ['Timeline', 'Vergrößern', ['Ctrl++', 'Ctrl+=']],
  zoomOut: ['Timeline', 'Verkleinern', ['Ctrl+-']],

  fresh: ['Projekt', 'Neues Projekt', ['Ctrl+N']],
  open: ['Projekt', 'Öffnen', ['Ctrl+O']],
  save: ['Projekt', 'Speichern', ['Ctrl+S']],
  importMedia: ['Projekt', 'Medien importieren', ['Ctrl+I']],
  export: ['Projekt', 'Exportieren', ['Ctrl+E']],
  settings: ['Projekt', 'Einstellungen', ['Ctrl+,']],
  toHome: ['Projekt', 'Zurück zur Startseite', []],
};
const MODS = ['Ctrl', 'Alt', 'Shift'];
const NAMES = { ' ': 'Space', Spacebar: 'Space', Del: 'Delete', Esc: 'Escape', '−': '-' };

/** Kombination eines Tastendrucks, oder null, solange nur Umschalt, Strg oder Alt gehalten werden. */
export function comboOf(e) {
  let key = NAMES[e.key] ?? e.key;
  if (!key || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'Process'].includes(key)) return null;
  const letter = key.length === 1; if (letter) key = key.toUpperCase();
  const shifted = e.shiftKey && !(letter && !/[\p{L}\d]/u.test(key)); // „+" und Ähnliches steckt schon im Zeichen
  return [...(e.ctrlKey || e.metaKey ? ['Ctrl'] : []), ...(e.altKey ? ['Alt'] : []), ...(shifted ? ['Shift'] : []), key].join('+');
}
const parts = (combo) => { const plus = combo.endsWith('++') || combo === '+'; const list = (plus ? combo.slice(0, -1) : combo).split('+').filter(Boolean); return plus ? [...list, '+'] : list; };
const LABELS = {
  de: { Ctrl: 'Strg', Alt: 'Alt', Shift: '⇧', Space: 'Leertaste', Delete: 'Entf', Backspace: 'Rück', Home: 'Pos1', End: 'Ende', PageUp: 'Bild auf', PageDown: 'Bild ab', Insert: 'Einfg', Escape: 'Esc', Enter: 'Eingabe', Tab: 'Tab', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', '-': '−' },
  en: { Ctrl: 'Ctrl', Alt: 'Alt', Shift: '⇧', Space: 'Space', Delete: 'Del', Backspace: 'Backspace', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn', Insert: 'Ins', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', '-': '−' },
};
export const show = (combo, lang = 'de') => (combo ? parts(combo).map((k) => LABELS[lang]?.[k] ?? k).join('+') : '');

/** Nicht belegbar: Esc schließt immer, Ziffern wechseln die Kamera, Tab bewegt den Fokus. */
export const blocked = (combo) => /^(Escape|Tab|Shift\+Tab|Enter|[1-9]|Alt\+F4)$/.test(combo);

export class Keymap {
  constructor(own = {}) { this.own = {}; for (const [id, list] of Object.entries(own ?? {})) if (COMMANDS[id] && Array.isArray(list)) this.own[id] = list.filter((x) => typeof x === 'string').slice(0, 4); }
  of(id) { return this.own[id] ?? COMMANDS[id]?.[2] ?? []; }
  first(id) { return this.of(id)[0] ?? ''; }
  find(combo) { return Object.keys(COMMANDS).find((id) => this.of(id).includes(combo)) ?? null; }
  isOwn(id) { return !!this.own[id]; }
  #set(id, list) { const base = COMMANDS[id][2]; if (list.length === base.length && list.every((x, i) => x === base[i])) delete this.own[id]; else this.own[id] = list; }
  /** Belegt eine Taste; der Befehl, der sie vorher hatte, verliert sie. Gibt ihn zurück. */
  add(id, combo) {
    if (!COMMANDS[id] || !combo || blocked(combo)) return null;
    const before = this.find(combo); if (before === id) return null;
    if (before) this.remove(before, combo);
    this.#set(id, [...this.of(id), combo].slice(-4)); return before;
  }
  replace(id, old, combo) { if (blocked(combo)) return null; const at = this.of(id).indexOf(old), before = this.find(combo); if (before && before !== id) this.remove(before, combo); const list = this.of(id).filter((x) => x !== combo || x === old); if (at < 0) return this.add(id, combo) ?? before; list[list.indexOf(old)] = combo; this.#set(id, list); return before === id ? null : before; }
  remove(id, combo) { this.#set(id, this.of(id).filter((x) => x !== combo)); }
  reset(id) { if (!id) { this.own = {}; return; } delete this.own[id]; for (const c of COMMANDS[id][2]) for (const other of Object.keys(COMMANDS)) if (other !== id && this.of(other).includes(c)) this.remove(other, c); }
}
export { MODS };
