// Nach Text schneiden: Füllwörter, Wiederholungen und Pausen in erkannten Wörtern finden. Wörter: { text, start, end } in Sekunden.
// Reine Laute gelten überall; Wörter nur in ihrer Sprache, denn „um“ und „er“ sind im Deutschen keine Füllwörter
const SOUNDS = ['äh', 'ähm', 'öh', 'öhm', 'ehm', 'hm', 'hmm', 'mhm', 'uh', 'uhm', 'umm', 'erm', 'euh', 'ööö', 'eee'];
const FILLERS = { german: ['tja', 'sozusagen', 'quasi', 'halt', 'irgendwie'], english: ['um', 'er', 'basically', 'literally'], turkish: ['şey', 'yani', 'ııı'], hungarian: ['izé', 'szóval', 'hát'], french: ['bah', 'ben'], spanish: ['eh', 'este'] };
const PAIRS = { german: [['na', 'ja']], english: [['you', 'know'], ['i', 'mean'], ['sort', 'of'], ['kind', 'of']] };
export const plainWord = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/** Stellen der Füllwörter. */
export function fillerWords(words, language = 'german') {
  const out = new Set(), known = new Set([...SOUNDS, ...(FILLERS[language] ?? [])]), w = words.map((x) => plainWord(x.text));
  w.forEach((x, i) => { if (known.has(x)) out.add(i); for (const [a, b] of PAIRS[language] ?? []) if (x === a && w[i + 1] === b) { out.add(i); out.add(i + 1); } });
  return [...out].sort((a, b) => a - b);
}
/** Doppelt Gesagtes: Von zwei gleichen Wortfolgen direkt hintereinander wird die erste gemeldet. */
export function repeatedWords(words, longest = 6) {
  const out = new Set(), w = words.map((x) => plainWord(x.text));
  for (let n = longest; n >= 1; n--) for (let i = 0; i + 2 * n <= w.length; i++) {
    if (w[i] === '' || out.has(i)) continue; let same = true; for (let k = 0; k < n && same; k++) same = w[i + k] === w[i + n + k];
    if (same && words[i + n].start - words[i + n - 1].end < 1.5) for (let k = 0; k < n; k++) out.add(i + k);
  }
  return [...out].sort((a, b) => a - b);
}
/** Zu entfernende Zeitbereiche in Sekunden: markierte Wörter samt der Lücke danach und auf Wunsch lange Pausen. */
export function cutsFor(words, marked, { pause = 0, from = 0, to = Infinity } = {}) {
  const on = new Set(marked), out = [], add = (a, b) => { if (b - a < 0.04) return; const last = out.at(-1); if (last && a <= last[1] + 0.02) last[1] = Math.max(last[1], b); else out.push([a, b]); };
  words.forEach((w, i) => {
    const before = i ? words[i - 1].end : from, after = words[i + 1]?.start ?? Math.min(to, w.end);
    if (pause && w.start - before > pause) add(before + (i ? 0.12 : 0), w.start - 0.12);
    if (on.has(i)) add(Math.max(i && !on.has(i - 1) ? before : from, w.start - 0.03), on.has(i + 1) ? after : Math.max(w.end, Math.min(after - 0.02, w.end + 0.25)));
  });
  if (pause && words.length && Number.isFinite(to) && to - words.at(-1).end > pause) add(words.at(-1).end + 0.15, to);
  return out;
}

/** Die lebendigsten Stellen eines langen Tons. peaks: 50 Werte je Sekunde. Liefert [von, bis] in Sekunden, zeitlich geordnet und ohne Überlappung. */
export function pickMoments(peaks, { length = 30, count = 3, words = [] } = {}) {
  const total = peaks.length / 50; if (total <= length) return [[0, total]];
  const sec = Array.from({ length: Math.floor(total) }, (_, i) => { let s = 0; for (let k = i * 50; k < i * 50 + 50; k++) s += peaks[k]; return s / 50; });
  const loud = [...sec].sort((a, b) => a - b)[Math.floor(sec.length * 0.9)] || 1, said = new Float32Array(sec.length);
  for (const w of words) if (w.start < sec.length) said[Math.floor(w.start)] += /[!?]$/.test(w.text) ? 2 : 1;
  const score = sec.map((v, i) => Math.min(1.5, v / loud) + 0.7 * Math.min(1, Math.abs(v - (sec[i - 1] ?? v)) / loud) + 0.25 * Math.min(4, said[i]));
  const n = Math.round(length), list = []; let sum = score.slice(0, n).reduce((a, b) => a + b, 0);
  for (let i = 0; i + n <= sec.length; i++) { list.push([sum, i]); sum += (score[i + n] ?? 0) - score[i]; }
  const out = []; for (const [, i] of list.sort((a, b) => b[0] - a[0])) { if (out.length >= count) break; if (out.every(([a]) => Math.abs(a - i) >= n)) out.push([i, i + n]); }
  // Anfang in die nächste leise Stelle davor schieben, damit kein Wort zerschnitten wird
  const quiet = (t) => { let best = t, low = Infinity; for (let k = Math.max(0, Math.round((t - 1.5) * 50)); k <= Math.round((t + 0.5) * 50) && k < peaks.length; k++) { const v = Math.max(peaks[k], peaks[k + 1] ?? 0, peaks[k + 2] ?? 0) + Math.abs(k / 50 - t) * 0.01; if (v < low) { low = v; best = k / 50; } } return best; };
  out.sort((a, b) => a[0] - b[0]);
  const starts = out.map(([a], i) => { const q = quiet(a); return i && q < out[i - 1][1] - 1 ? a : q; });
  return starts.map((a, i) => [a, Math.min(total, starts[i + 1] ?? Infinity, a + n)]);
}
