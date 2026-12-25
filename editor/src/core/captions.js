// Automatische Untertitel: Ton an leisen Stellen teilen und erkannte Wörter zu lesbaren Zeilen zusammenfassen.
export const SPEECH_RATE = 16000;

/** Zwei Kanäle mit 48 kHz → ein Kanal mit 16 kHz. Der Mittelwert dreier Werte dämpft Töne oberhalb der neuen Grenze. */
export function toSpeech([l, r]) {
  const out = new Float32Array(Math.floor(l.length / 3));
  for (let i = 0, k = 0; i < out.length; i++, k += 3) out[i] = (l[k] + l[k + 1] + l[k + 2] + r[k] + r[k + 1] + r[k + 2]) / 6;
  return out;
}
/** Teilt in höchstens 28 Sekunden lange Stücke, möglichst in einer Pause. Stille Stücke fallen weg: [von, bis]. */
export function speechParts(d, rate = SPEECH_RATE) {
  const step = Math.round(rate / 20), level = []; for (let i = 0; i < d.length; i += step) { let s = 0; const end = Math.min(d.length, i + step); for (let k = i; k < end; k++) s += d[k] * d[k]; level.push(Math.sqrt(s / (end - i))); }
  const loud = (a, b) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, level[i]); return m > 0.004; }, out = [];
  for (let a = 0; a < level.length;) {
    let b = Math.min(level.length, a + 560);
    if (b < level.length) { let best = b, low = Infinity; for (let i = a + 300; i < b; i++) { const v = level[i - 1] + level[i] + level[i + 1]; if (v < low) { low = v; best = i; } } b = best; }
    if (loud(a, b)) out.push([a * step, Math.min(d.length, b * step)]);
    a = b;
  }
  return out;
}
/** Setzt erkannte Stücke zu ganzen Wörtern zusammen. */
export function joinWords(words) {
  const list = [];
  for (const w of words) {
    const text = w.text.trim(); if (!text || w.start == null) continue;
    const end = Math.max(w.end ?? w.start + 0.3, w.start + 0.05), last = list.at(-1);
    // Satzzeichen und angehängte Wortteile gehören zum Wort davor
    if (last && (!/^\s/.test(w.text) && !w.first || /^[.,!?;:…]+$/.test(text))) { last.text += text; last.end = Math.max(last.end, end); } else list.push({ text, start: Math.max(w.start, last?.start ?? 0), end });
  }
  return list;
}
/** Erkannte Wörter ({ text, start, end } in Sekunden) → Untertitel in Mikrosekunden mit Zeiten je Wort. */
export function toCues(words, { max = 38, longest = 4 } = {}) {
  const list = joinWords(words);
  // Erst an Pausen und Satzenden trennen, dann zu lange Sätze in etwa gleich lange Zeilen
  const cues = [], phrases = [];
  for (const w of list) { const last = phrases.at(-1)?.at(-1); if (!last || w.start - last.end > 0.6 || /[.!?…]$/.test(last.text)) phrases.push([w]); else phrases.at(-1).push(w); }
  const chars = (l) => l.reduce((n, w) => n + w.text.length + 1, -1);
  const divide = (l) => {
    if (l.length < 2 || (chars(l) <= max && l.at(-1).end - l[0].start <= longest)) return void cues.push(l);
    let best = 1, low = Infinity; const half = Math.max(2, Math.ceil(chars(l) / max)), goal = (chars(l) * Math.floor(half / 2)) / half;
    for (let i = 1; i < l.length; i++) { const d = Math.abs(chars(l.slice(0, i)) - goal) - (/[,;:]$/.test(l[i - 1].text) ? 6 : 0); if (d < low) { low = d; best = i; } }
    divide(l.slice(0, best)); divide(l.slice(best));
  };
  phrases.forEach(divide);
  const us = (s) => Math.round(s * 1e6);
  return cues.map((c, i) => {
    const start = c[0].start, next = cues[i + 1]?.[0].start ?? Infinity, end = Math.max(start + 0.1, Math.min(next, Math.max(c.at(-1).end + 0.15, start + 0.7)));
    return { start: us(start), duration: us(end) - us(start), text: c.map((w) => w.text).join(' '), words: c.map((w) => [us(w.start - start), us(w.end - start)]) };
  });
}
