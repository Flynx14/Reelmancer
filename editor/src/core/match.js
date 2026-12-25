// Farben zweier Bilder angleichen und ein einzelnes Bild von selbst ausgleichen. Bilder als RGBA-Werte.
import { defaultGrade } from './color.js';

const POINTS = [0.02, 0.15, 0.35, 0.6, 0.85, 0.98];
/** Verteilung je Farbkanal: Helligkeit, unter der ein bestimmter Anteil der Bildpunkte liegt. */
export function spread(data) {
  const n = [0, 1, 2].map(() => new Uint32Array(256)); let count = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { for (const c of [0, 1, 2]) n[c][data[i + c]]++; count++; }
  return n.map((h) => POINTS.map((q) => { let s = 0; for (let v = 0; v < 256; v++) { s += h[v]; if (s >= q * count) return v / 255; } return 1; }));
}
/** Farbkurven, die ein Bild mit der Verteilung from wie eines mit der Verteilung to aussehen lassen. */
export function matchCurves(from, to, strength = 1) {
  const curves = structuredClone(defaultGrade().curves);
  ['r', 'g', 'b'].forEach((c, k) => {
    const list = [[0, 0]];
    from[k].forEach((x, i) => { const y = x + (to[k][i] - x) * strength, [px, py] = list.at(-1); if (x > px + 0.03 && x < 0.97) list.push([+x.toFixed(3), +Math.max(py, Math.min(1, y)).toFixed(3)]); });
    list.push([1, Math.max(list.at(-1)[1], 1 + (Math.min(1, to[k].at(-1) + 1 - from[k].at(-1)) - 1) * strength)]); curves[c] = list;
  });
  return curves;
}
/** Reglerwerte, die Belichtung, Kontrast und Farbstich eines Bilds ausgleichen. */
export function autoAdjust(data) {
  let l = 0, n = 0, sat = 0; const sum = [0, 0, 0], h = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) { const [r, g, b] = [data[i], data[i + 1], data[i + 2]], v = r * 0.299 + g * 0.587 + b * 0.114; h[Math.round(v)]++; l += v; n++; sum[0] += r; sum[1] += g; sum[2] += b; const hi = Math.max(r, g, b); sat += hi ? (hi - Math.min(r, g, b)) / hi : 0; }
  const at = (q) => { let s = 0; for (let v = 0; v < 256; v++) { s += h[v]; if (s >= q * n) return v / 255; } return 1; }, mean = l / n / 255, lo = at(0.02), hi = at(0.98), clamp = (v, m) => +Math.max(-m, Math.min(m, v)).toFixed(2);
  const warm = (sum[0] - sum[2]) / Math.max(1, sum[0] + sum[2]), green = (sum[1] - (sum[0] + sum[2]) / 2) / Math.max(1, sum[1]);
  return { brightness: clamp((0.46 - mean) * 0.8, 0.35), contrast: clamp((0.9 - (hi - lo)) * 0.5, 0.35), shadows: clamp(mean < 0.42 ? (0.42 - mean) * 1.2 : 0, 0.4), highlights: clamp(hi > 0.97 && mean > 0.55 ? -0.3 : 0, 0.4), temperature: clamp(-warm * 0.7, 0.3), tint: clamp(green * 0.6, 0.25), saturation: clamp((0.38 - sat / n) * 0.5, 0.25), clarity: 0.12 };
}
