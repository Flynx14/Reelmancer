// Wo steht die Person im Bild? Rechnet mit der Personenmaske (Wahrscheinlichkeit je Bildpunkt) und plant daraus den Bildausschnitt.
import { US } from './model.js';

/** Lage der Person als Anteile des Bilds, y zeigt nach unten: Mitte, halbe Breite, Oberkante, Unterkante und Kopf. Null, wenn niemand zu sehen ist. */
export function bodyBox(mask, w = 256, h = Math.round(mask.length / w)) {
  const rows = [], limit = Math.max(2, w * 0.012); let area = 0, sx = 0;
  for (let y = 0; y < h; y++) {
    let n = 0, sum = 0; for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.5) { n++; sum += x; }
    rows.push([n, n ? sum / n : 0]); area += n; sx += sum;
  }
  if (area < w * h * 0.006) return null;
  const top = rows.findIndex(([n]) => n > limit), bottom = rows.findLastIndex(([n]) => n > limit); if (top < 0) return null;
  const tall = bottom - top + 1, wide = rows.slice(top, bottom + 1).map(([n]) => n).sort((a, b) => a - b), half = wide[Math.floor(wide.length * 0.7)] / 2;
  // Kopf: von oben bis zur schmalsten Stelle nach der ersten Verbreiterung (Hals)
  let neck = top + Math.round(tall * 0.16), widest = 0;
  for (let y = top; y < top + tall * 0.6; y++) { const n = rows[y][0]; if (n > widest) widest = n; else if (n < widest * 0.8 && y > top + 3) { neck = y; let low = n; for (let k = y; k < Math.min(bottom, y + tall * 0.15); k++) if (rows[k][0] < low) { low = rows[k][0]; neck = k; } break; } }
  const head = rows.slice(top, neck + 1), size = Math.max(2, neck - top), hx = head.reduce((s, [n, x]) => s + n * x, 0) / Math.max(1, head.reduce((s, [n]) => s + n, 0));
  return { x: (sx / area + 0.5) / w, half: half / w, top: top / h, bottom: (bottom + 1) / h, headX: (hx + 0.5) / w, headY: (top + size / 2) / h, headR: size / 2 / h };
}

/** Glättet Messwerte [Zeit, …Werte] mit einer Glockenkurve; über Schnitte (cuts) hinweg wird nicht geglättet. */
export function smoothTrack(list, sigma, cuts = []) {
  const part = (t) => cuts.filter((c) => c <= t).length;
  return list.map((p, i) => {
    const own = part(p[0]), sum = p.slice(1).map(() => 0); let n = 0;
    for (const dir of [-1, 1]) for (let k = dir < 0 ? i : i + 1; k >= 0 && k < list.length; k += dir) {
      const d = (list[k][0] - p[0]) / US; if (Math.abs(d) > 3 * sigma || part(list[k][0]) !== own) break;
      const w = Math.exp(-((d / sigma) ** 2) / 2); n += w; for (let c = 0; c < sum.length; c++) sum[c] += list[k][c + 1] * w;
    }
    return [p[0], ...sum.map((v) => v / n)];
  });
}

/** Bildausschnitt, der einem Weg folgt. track: [Zeit im Clip, u, v, Größe] als Anteile des Quellbilds.
 * Liefert [Zeit, x, y, Größe des Clips]; der Rand des Bilds bleibt immer außerhalb der Leinwand.
 * hold hält die Größe des Motivs gleich (Kameraverfolgung). */
export function framing(track, { canvas, material, hold = false, zoom = 1, sigma = 0.6, cuts = [] }) {
  const fit = Math.min(canvas.width / material.width, canvas.height / material.height), bw = material.width * fit, bh = material.height * fit, cover = Math.max(canvas.width / bw, canvas.height / bh);
  const sizes = track.map((p) => p[3]).filter((v) => v > 0).sort((a, b) => a - b), usual = sizes[Math.floor(sizes.length * 0.75)] ?? 0;
  return smoothTrack(track, sigma, cuts).map(([t, u, v, size]) => {
    const scale = cover * zoom * (hold && size > 0 && usual ? Math.max(1, Math.min(2.5, usual / size)) : 1), w = bw * scale, h = bh * scale;
    const clamp = (value, room) => Math.max(-room, Math.min(room, value));
    const dx = clamp((0.5 - u) * w, Math.max(0, (w - canvas.width) / 2)), dy = clamp((v - 0.5) * h, Math.max(0, (h - canvas.height) / 2));
    return [t, (dx / canvas.width) * 2, (dy / canvas.height) * 2, scale];
  });
}

/** Dünnt [Zeit, …Werte] aus, ohne mehr als tolerance vom Weg abzuweichen. */
export function thinTrack(points, tolerance) {
  if (points.length < 3) return points;
  const a = points[0], b = points.at(-1); let far = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) { const f = (points[i][0] - a[0]) / (b[0] - a[0]); for (let c = 1; c < a.length; c++) { const d = Math.abs(points[i][c] - (a[c] + (b[c] - a[c]) * f)); if (d > far) { far = d; at = i; } } }
  return far <= tolerance ? [a, b] : [...thinTrack(points.slice(0, at + 1), tolerance).slice(0, -1), ...thinTrack(points.slice(at), tolerance)];
}
/** Wege als Keyframes. An harten Schnitten springt der Ausschnitt, statt zu schwenken. */
export function toKeyframes(points, cuts = [], tolerance = 0.006) {
  const parts = [[]]; let c = 0; const edges = [...cuts].sort((a, b) => a - b);
  for (const p of points) { while (c < edges.length && p[0] >= edges[c]) { c++; if (parts.at(-1).length) parts.push([]); } parts.at(-1).push(p); }
  const out = { x: [], y: [], scale: [] };
  for (const part of parts.filter((x) => x.length)) thinTrack(part, tolerance).forEach((p, i, l) => ['x', 'y', 'scale'].forEach((k, n) => out[k].push({ time: Math.round(p[0]), value: +p[n + 1].toFixed(4), ease: i === l.length - 1 ? 'hold' : 'linear' })));
  return out;
}
