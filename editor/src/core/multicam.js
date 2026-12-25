// Mehrere Kameras: gleichzeitig aufgenommene Clips am Ton ausrichten, zu einem Clip verbinden und zwischen den Kameras wechseln.
import { US, createSegment, findSegment, mainTrack, segEnd } from './model.js';
import { packMain, splitSegment, trackFor } from './edit.js';

/** Zeitversatz zwischen zwei Aufnahmen in Sekunden: Was in a zur Zeit t liegt, liegt in b zur Zeit t + Versatz. Pegel mit 50 Werten je Sekunde. */
export function audioLag(a, b) {
  const shape = (d, step) => { const n = Math.floor(d.length / step), out = new Float32Array(n); for (let i = 0; i < n; i++) { let m = 0; for (let k = 0; k < step; k++) m = Math.max(m, d[i * step + k]); out[i] = Math.log(m + 0.003); } const rise = new Float32Array(n); for (let i = 1; i < n; i++) rise[i] = out[i] - out[i - 1]; return rise; };
  const match = (x, y, lag) => { let dot = 0, p = 1e-6, q = 1e-6, n = 0; for (let i = Math.max(0, -lag); i < x.length && i + lag < y.length; i++) { dot += x[i] * y[i + lag]; p += x[i] ** 2; q += y[i + lag] ** 2; n++; } return n < 10 ? -1 : (dot / Math.sqrt(p * q)) * Math.min(1, n / Math.min(x.length, y.length) + 0.4); };
  const best = (x, y, from, to) => { let top = -Infinity, at = 0; for (let lag = from; lag <= to; lag++) { const s = match(x, y, lag); if (s > top) { top = s; at = lag; } } return [at, top]; };
  const long = Math.max(a.length, b.length), coarse = long > 6000 ? 5 : 1, x = shape(a, coarse), y = shape(b, coarse); let [at, score] = best(x, y, -x.length + 10, y.length - 10);
  const fx = shape(a, 1), fy = shape(b, 1); if (coarse > 1) [at, score] = best(fx, fy, (at - 2) * coarse, (at + 2) * coarse);
  const l = match(fx, fy, at - 1), r = match(fx, fy, at + 1), bend = l + r - 2 * score, part = bend < -1e-6 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * bend))) : 0;
  return { lag: (at + part) / 50, score };
}

/** Verbindet Clips zu einem Mehrkamera-Clip auf der Hauptspur mit einer durchgehenden Tonspur. lags: Versatz je Clip gegenüber dem ersten, in Sekunden. */
export function makeMulticam(p, ids, lags) {
  const hits = ids.map((id) => findSegment(p, id)), all = hits.map(({ segment }, i) => ({ materialId: segment.materialId, offset: Math.round(lags[i] * US), kind: segment.kind })), m = (a) => p.materials[a.materialId];
  const angles = all.filter((a) => a.kind === 'video'), from = Math.max(...all.map((a) => -a.offset)), to = Math.min(...all.map((a) => m(a).duration - a.offset));
  if (angles.length < 2 || to - from < US) return null;
  // Eine reine Tonaufnahme klingt meist besser als das Kameramikrofon
  const start = Math.min(...hits.map((x) => x.segment.start)), sound = all.find((a) => a.kind === 'audio') ?? all.find((a) => m(a).hasAudio), main = mainTrack(p), at = main.segments.findIndex((s) => ids.includes(s.id));
  for (const t of p.tracks) t.segments = t.segments.filter((s) => !ids.includes(s.id));
  const cam = { angles: angles.map(({ materialId, offset }) => ({ materialId, offset })), now: 0 }, seg = createSegment('video', { materialId: angles[0].materialId, start, duration: to - from, sourceStart: from + angles[0].offset, volume: 0, cam });
  const index = at >= 0 ? at : main.segments.filter((s) => s.start < start).length; main.segments.splice(index, 0, seg); packMain(p);
  if (sound) { const a = createSegment('audio', { materialId: sound.materialId, start: seg.start, duration: to - from, sourceStart: from + sound.offset }), t = trackFor(p, 'audio', a.start, a.duration); t.segments.push(a); t.segments.sort((x, y) => x.start - y.start); }
  const last = main.segments.at(-1); if (last) last.transitionOut = null;
  p.tracks = p.tracks.filter((t) => t.main || t.segments.length);
  return seg;
}
export function setAngle(s, n) {
  const c = s.cam; if (!c?.angles[n] || c.now === n) return false;
  s.sourceStart = Math.max(0, s.sourceStart + c.angles[n].offset - c.angles[c.now].offset); s.materialId = c.angles[n].materialId; s.stab = null; s.flicker = null; c.now = n; return true;
}
/** Wechselt ab Zeit t auf Kamera n. Liefert den Clip, der jetzt läuft. */
export function switchCamera(p, id, t, n) {
  const s = findSegment(p, id)?.segment; if (!s?.cam?.angles[n] || s.cam.now === n) return null;
  const right = t - s.start > US / p.fps / 2 ? splitSegment(p, id, t) : null, to = right ?? s; setAngle(to, n); return to;
}
/** Wer spricht, ist im Bild: Kamera je Abschnitt nach dem lautesten Mikrofon. Liefert [Zeit in Sekunden, Kamera], hold ist die kürzeste Einstellung. */
export function loudestCamera(peaks, offsets, from, to, hold = 2.5) {
  const base = peaks.map((d) => { const s = [...d].sort((a, b) => a - b); return s[Math.floor(s.length * 0.9)] || 1; }), step = 0.5, out = []; let now = -1, since = -Infinity;
  for (let t = from; t < to; t += step) {
    const level = peaks.map((d, i) => { let s = 0; const a = Math.round((t + offsets[i]) * 50); for (let k = a - 25; k < a + 50; k++) s += d[k] ?? 0; return s / 75 / base[i]; }), top = level.indexOf(Math.max(...level));
    if (now < 0 || (top !== now && level[top] > level[now] * 1.25 && t - since >= hold)) { now = top; since = t; out.push([t, top]); }
  }
  return out;
}
export const cameraOf = (p, t) => mainTrack(p).segments.find((s) => s.cam && t >= s.start && t < segEnd(s)) ?? null;
