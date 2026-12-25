// Anordnung der Oberfläche: vier Plätze (links, Mitte, rechts, breiter Streifen), vier Flächen, frei tauschbar.
export const PANELS = { library: 'Bibliothek', stage: 'Player', aside: 'Eigenschaften', timeline: 'Timeline' };
export const SLOTS = ['left', 'middle', 'right', 'wide'];
export const DEFAULT = { left: 'library', middle: 'stage', right: 'aside', wide: 'timeline', wideAt: 'bottom', fullLeft: false, fullRight: false, hideLeft: false, hideRight: false };

/** Fertige Anordnungen: Plätze und auf Wunsch Maße. */
export const PRESETS = {
  Standard: { arrange: {}, sizes: {} },
  'Großer Player': { arrange: {}, sizes: { left: 360, right: 340, bottom: 250 } },
  'Große Timeline': { arrange: {}, sizes: { bottom: 520 } },
  'Mehr Platz für Medien': { arrange: {}, sizes: { left: 760 } },
  'Mehr Platz für Eigenschaften': { arrange: {}, sizes: { left: 400, right: 600 } },
  'Player links': { arrange: { left: 'stage', middle: 'library' }, sizes: { left: 720 } },
  'Eigenschaften in voller Höhe': { arrange: { fullRight: true }, sizes: { right: 380 } },
  'Timeline oben': { arrange: { wideAt: 'top' }, sizes: {} },
  'Hochkant: Player in voller Höhe': { arrange: { middle: 'aside', right: 'stage', fullRight: true }, sizes: { right: 420 } },
};

/** Macht aus beliebigen gespeicherten Daten eine gültige Anordnung: jede Fläche genau einmal. */
export function clean(a) {
  const out = { ...DEFAULT }, open = new Set(Object.keys(PANELS));
  for (const s of SLOTS) { if (open.has(a?.[s])) { out[s] = a[s]; open.delete(a[s]); } else out[s] = null; }
  for (const s of SLOTS) if (!out[s]) { const pick = open.has(DEFAULT[s]) ? DEFAULT[s] : [...open][0]; out[s] = pick; open.delete(pick); }
  out.wideAt = a?.wideAt === 'top' ? 'top' : 'bottom';
  for (const k of ['fullLeft', 'fullRight', 'hideLeft', 'hideRight']) out[k] = a?.[k] === true;
  return out;
}
export const swap = (a, x, y) => clean({ ...a, [x]: a[y], [y]: a[x] });

/** Rasterflächen je Platz und Trennleiste: [Zeile von, Spalte von, Zeile bis, Spalte bis]. */
export function areas(a) {
  const top = a.wideAt === 'top', row = top ? [4, 5] : [2, 3], wideRow = top ? [2, 3] : [4, 5], all = [2, 5];
  const side = (full) => (full ? all : row), from = a.fullLeft && !a.hideLeft ? 3 : 1, to = a.fullRight && !a.hideRight ? 4 : 6, box = ([r0, r1], c0, c1) => [r0, c0, r1, c1];
  return { left: box(side(a.fullLeft), 1, 2), leftSplit: box(side(a.fullLeft), 2, 3), middle: box(row, 3, 4), rightSplit: box(side(a.fullRight), 4, 5), right: box(side(a.fullRight), 5, 6), wide: box(wideRow, from, to), wideSplit: box([3, 4], from, to) };
}

/** Setzt die Anordnung ins Dokument. Es wird nichts umgehängt, nur das Raster ändert sich. */
export function apply(a, root = document) {
  const at = areas(a), el = { library: root.getElementById('library'), stage: root.getElementById('stage'), aside: root.querySelector('aside'), timeline: root.getElementById('timeline') };
  const put = (node, key) => { node.style.gridArea = at[key].join(' / '); };
  for (const s of SLOTS) { put(el[a[s]], s); el[a[s]].dataset.slot = s; el[a[s]].hidden = (s === 'left' && a.hideLeft) || (s === 'right' && a.hideRight); }
  for (const [k, name] of [['left', 'leftSplit'], ['right', 'rightSplit'], ['bottom', 'wideSplit']]) { const bar = root.querySelector(`.split[data-split="${k}"]`); put(bar, name); bar.hidden = (k === 'left' && a.hideLeft) || (k === 'right' && a.hideRight); }
  const b = root.body.classList; b.toggle('wide-top', a.wideAt === 'top'); b.toggle('no-left', a.hideLeft); b.toggle('no-right', a.hideRight);
}

/** Verkleinerte Karte der Oberfläche; Flächen lassen sich mit der Maus oder per Tastatur tauschen. */
export function miniMap(h, a, onChange) {
  const map = h('div', { class: `minimap${a.wideAt === 'top' ? ' top' : ''}` });
  let from = null, picked = null;
  const tiles = SLOTS.map((s) => {
    const hidden = (s === 'left' && a.hideLeft) || (s === 'right' && a.hideRight);
    const t = h('button', { type: 'button', class: `${a[s]}${hidden ? ' gone' : ''}`, title: 'Ziehen oder nacheinander anklicken, um zwei Flächen zu tauschen' }, PANELS[a[s]]);
    t.dataset.slot = s;
    return t;
  });
  // Spalten der Karte: 1..3 statt 1..5, Zeilen: Kopf entfällt
  const col = { left: [1, 2], middle: [2, 3], right: [3, 4], wide: [a.fullLeft && !a.hideLeft ? 2 : 1, a.fullRight && !a.hideRight ? 3 : 4] }, main = a.wideAt === 'top' ? 2 : 1, wide = 3 - main;
  for (const t of tiles) { const s = t.dataset.slot, full = (s === 'left' && a.fullLeft) || (s === 'right' && a.fullRight), r = s === 'wide' ? [wide, wide + 1] : full ? [1, 3] : [main, main + 1]; t.style.gridArea = `${r[0]} / ${col[s][0]} / ${r[1]} / ${col[s][1]}`; }
  const trade = (x, y) => { if (x && y && x !== y) onChange(swap(a, x, y)); };
  const clear = () => tiles.forEach((t) => t.classList.remove('from', 'over'));
  map.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('button'); if (!t) return; from = t; const x0 = e.clientX, y0 = e.clientY; let moved = false;
    const move = (ev) => { if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; moved = true; t.classList.add('from'); t.style.translate = `${ev.clientX - x0}px ${ev.clientY - y0}px`; t.style.pointerEvents = 'none'; const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.minimap button'); tiles.forEach((q) => q.classList.toggle('over', q === over)); };
    const up = (ev) => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); t.style.translate = ''; const over = moved && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.minimap button'); t.style.pointerEvents = ''; clear(); if (moved) { map.dataset.dragged = '1'; setTimeout(() => { delete map.dataset.dragged; }); } if (over) trade(from.dataset.slot, over.dataset.slot); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  for (const t of tiles) t.addEventListener('click', () => { if (map.dataset.dragged) return; if (!picked) { picked = t; t.classList.add('from'); return; } const a0 = picked; picked = null; clear(); trade(a0.dataset.slot, t.dataset.slot); });
  map.append(...tiles); return map;
}
