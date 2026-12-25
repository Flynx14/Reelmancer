// Farbkurven und LUT-Dateien (.cube).
export const HSL_BANDS = [['Rot', '#e5484d'], ['Orange', '#f08c36'], ['Gelb', '#e8d13a'], ['Grün', '#3fb65f'], ['Cyan', '#35c4cf'], ['Blau', '#4a6cf0'], ['Violett', '#9156e8'], ['Magenta', '#e052b8']];
export const WHEELS = ['Schatten', 'Mittelgrau', 'Farbton', 'Offset'];
export const defaultWheels = () => Array.from({ length: 4 }, () => [0, 0, 0]);
/** Farbrad [x, y, Helligkeit] als RGB-Versatz. Oben liegt Rot, im Uhrzeigersinn folgen Gelb, Grün, Cyan, Blau, Magenta. */
export function wheelRgb([x, y, l]) {
  const r = Math.min(1, Math.hypot(x, y)), a = Math.atan2(x, -y);
  return [0, 1, 2].map((i) => Math.cos(a - (i * 2 * Math.PI) / 3) * r * 0.3 + l * 0.35);
}
export const defaultGrade = () => ({ wheels: defaultWheels(), wheelMix: 1,  hsl: Array.from({ length: 8 }, () => [0, 0, 0]), curves: { m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] } });

/** Monotone kubische Kurve durch die Punkte, ohne Überschwinger. */
export function evalCurve(points, x) {
  const n = points.length;
  if (x <= points[0][0]) return points[0][1];
  if (x >= points[n - 1][0]) return points[n - 1][1];
  const d = points.slice(1).map((p, i) => (p[1] - points[i][1]) / Math.max(1e-6, p[0] - points[i][0]));
  const slope = points.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  const i = points.findIndex((p) => p[0] > x) - 1, [x0, y0] = points[i], [x1, y1] = points[i + 1], h = x1 - x0, t = (x - x0) / h;
  return (1 + 2 * t) * (1 - t) ** 2 * y0 + t * (1 - t) ** 2 * h * slope[i] + t * t * (3 - 2 * t) * y1 + t * t * (t - 1) * h * slope[i + 1];
}
const tables = new Map();
/** 256 RGBA-Werte: erst die gemeinsame Kurve, dann die je Kanal. */
export function curveTable(curves) {
  const key = JSON.stringify(curves);
  if (!tables.has(key)) {
    if (tables.size > 60) tables.clear();
    const out = new Uint8Array(1024), clamp = (v) => Math.max(0, Math.min(1, v));
    for (let i = 0; i < 256; i++) {
      const m = clamp(evalCurve(curves.m, i / 255));
      ['r', 'g', 'b'].forEach((c, k) => { out[i * 4 + k] = Math.round(clamp(evalCurve(curves[c], m)) * 255); });
      out[i * 4 + 3] = 255;
    }
    tables.set(key, out);
  }
  return tables.get(key);
}

export function parseCube(text) {
  let size = 0, lo = [0, 0, 0], hi = [1, 1, 1];
  const values = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'LUT_3D_SIZE') size = +parts[1];
    else if (parts[0] === 'LUT_1D_SIZE') throw new Error('Nur 3D-LUTs werden unterstützt.');
    else if (parts[0] === 'DOMAIN_MIN') lo = parts.slice(1, 4).map(Number);
    else if (parts[0] === 'DOMAIN_MAX') hi = parts.slice(1, 4).map(Number);
    else if (/^[-+.\d]/.test(line)) values.push(...parts.slice(0, 3).map(Number));
  }
  if (!(size >= 2 && size <= 128) || values.length !== size ** 3 * 3 || values.some((v) => !Number.isFinite(v))) throw new Error('Die LUT-Datei ist unvollständig oder beschädigt.');
  if (lo.some((v) => v !== 0) || hi.some((v) => v !== 1)) throw new Error('LUTs mit eigenem Wertebereich werden nicht unterstützt.');
  const data = new Uint8Array(size ** 3 * 4);
  for (let i = 0; i < size ** 3; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(Math.max(0, Math.min(1, values[i * 3 + c])) * 255); data[i * 4 + 3] = 255; }
  return { size, data };
}
