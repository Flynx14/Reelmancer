// Flüssige Zeitlupe: Bewegung zwischen zwei Bildern messen und echte Zwischenbilder rechnen.
import { process } from './gl.js';

const W = 192, CELL = 8, REACH = 0.25; // REACH: größte Bewegung als Anteil des Bilds, die ins Farbfeld passt

/** Bewegungsfeld von a nach b (Graubilder w × h): je Feld [dx, dy] in Bildpunkten. Erst grob, dann fein. */
export function motionField(a, b, w, h, cell = CELL) {
  const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell), field = new Float32Array(cols * rows * 2);
  const cost = (cx, cy, dx, dy, r, step) => { let s = 0, n = 0; for (let y = -r; y < r; y += step) for (let x = -r; x < r; x += step) { const X = cx + x, Y = cy + y, U = X + dx, V = Y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; n++; s += U < 0 || V < 0 || U >= w || V >= h ? 40 : Math.abs(a[Y * w + X] - b[V * w + U]); } return n ? s / n : 0; };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const cx = i * cell + (cell >> 1), cy = j * cell + (cell >> 1), at = (j * cols + i) * 2; let best = [0, 0], top = cost(cx, cy, 0, 0, cell, 2) - 1.2; // kleiner Vorteil für Stillstand
    const tries = [[0, 0]]; if (i) tries.push([field[at - 2], field[at - 1]]); if (j) tries.push([field[at - cols * 2], field[at - cols * 2 + 1]]);
    for (let dy = -20; dy <= 20; dy += 4) for (let dx = -28; dx <= 28; dx += 4) tries.push([dx, dy]);
    for (const [dx, dy] of tries) { const c = cost(cx, cy, Math.round(dx), Math.round(dy), cell, 2) + (Math.abs(dx) + Math.abs(dy)) * 0.03; if (c < top) { top = c; best = [Math.round(dx), Math.round(dy)]; } }
    for (const step of [2, 1]) { const [x, y] = best; for (let dy = -step; dy <= step; dy += step) for (let dx = -step; dx <= step; dx += step) { const c = cost(cx, cy, x + dx, y + dy, cell, 1) + (Math.abs(x + dx) + Math.abs(y + dy)) * 0.03; if (c < top || (step === 1 && !dx && !dy && c < top)) { top = c; best = [x + dx, y + dy]; } } }
    field[at] = best[0]; field[at + 1] = best[1];
  }
  // Ausreißer durch den mittleren Wert der Nachbarn ersetzen
  const out = new Float32Array(field.length), list = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (const c of [0, 1]) { list.length = 0; for (let y = Math.max(0, j - 1); y <= Math.min(rows - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(cols - 1, i + 1); x++) list.push(field[(y * cols + x) * 2 + c]); list.sort((p, q) => p - q); out[(j * cols + i) * 2 + c] = list[list.length >> 1]; }
  return { field: out, cols, rows };
}

export class Flow {
  constructor() { this.key = ''; this.map = null; }
  #gray(canvas, h) { this.small ??= new OffscreenCanvas(W, h).getContext('2d', { willReadFrequently: true }); if (this.small.canvas.height !== h) this.small.canvas.height = h; this.small.drawImage(canvas, 0, 0, W, h); const d = this.small.getImageData(0, 0, W, h).data, g = new Float32Array(W * h); for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114; return g; }
  /** Bild zwischen a und b; k von 0 bis 1. a, b: { canvas, timestamp }. */
  between(a, b, k) {
    const w = a.canvas.width, h = a.canvas.height, key = `${a.timestamp}|${b.timestamp}`;
    if (key !== this.key) {
      const sh = Math.max(16, Math.round((W * h) / w)), { field, cols, rows } = motionField(this.#gray(a.canvas, sh), this.#gray(b.canvas, sh), W, sh), data = new Uint8ClampedArray(cols * rows * 4);
      for (let i = 0; i < cols * rows; i++) { data[i * 4] = 128 + (field[i * 2] / W / REACH) * 255; data[i * 4 + 1] = 128 + (field[i * 2 + 1] / sh / REACH) * 255; data[i * 4 + 3] = 255; }
      this.map = new ImageData(data, cols, rows); this.key = key;
    }
    return process(a.canvas, w, h, [{ name: 'flow', amount: k, mask: this.map, plate: b.canvas, uniforms: { reach: REACH } }]);
  }
}
