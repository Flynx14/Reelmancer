// Animierte GIFs schreiben: gemeinsame Farbtabelle aus Stichproben (Median-Schnitt), leichtes Raster gegen Streifen, LZW.
export function buildPalette(samples, size = 255) {
  let boxes = [samples];
  while (boxes.length < size) {
    let pick = -1, top = 0, axis = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (const p of b) { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); } const v = (hi - lo) * Math.sqrt(b.length); if (v > top) { top = v; pick = i; axis = c; } } });
    if (pick < 0) break;
    const b = boxes[pick].sort((x, y) => x[axis] - y[axis]), mid = b.length >> 1;
    boxes.splice(pick, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => [0, 1, 2].map((c) => Math.round(b.reduce((s, p) => s + p[c], 0) / Math.max(1, b.length))));
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v / 16 - 0.47) * 10);
export class GifWriter {
  constructor(width, height, palette, delay) {
    Object.assign(this, { width, height, palette, parts: [], cache: new Int16Array(32768).fill(-1) });
    const table = new Uint8Array(768); palette.forEach((c, i) => table.set(c, i * 3));
    this.delay = Math.max(2, Math.round(delay * 100));
    const le = (n) => [n & 255, n >> 8];
    this.parts.push(Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0))), Uint8Array.from([...le(width), ...le(height), 0xf7, 0, 0]), table, Uint8Array.from([0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0]));
  }
  #index(r, g, b) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3); let hit = this.cache[key];
    if (hit < 0) { let best = Infinity; this.palette.forEach((c, i) => { const d = (c[0] - r) ** 2 * 0.3 + (c[1] - g) ** 2 * 0.59 + (c[2] - b) ** 2 * 0.11; if (d < best) { best = d; hit = i; } }); this.cache[key] = hit; }
    return hit;
  }
  add(rgba) {
    const { width: w, height: h } = this, px = new Uint8Array(w * h), clip = (v) => Math.max(0, Math.min(255, v));
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const d = BAYER[(y & 3) * 4 + (x & 3)]; px[i] = this.#index(clip(rgba[i * 4] + d), clip(rgba[i * 4 + 1] + d), clip(rgba[i * 4 + 2] + d)); }
    const le = (n) => [n & 255, n >> 8];
    this.parts.push(Uint8Array.from([0x21, 0xf9, 4, 0, ...le(this.delay), 0, 0, 0x2c, 0, 0, 0, 0, ...le(w), ...le(h), 0, 8]), lzw(px), Uint8Array.of(0));
  }
  finish() {
    this.parts.push(Uint8Array.of(0x3b));
    const out = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0)); let at = 0;
    for (const p of this.parts) { out.set(p, at); at += p.length; }
    return out;
  }
}
/** LZW mit 8 Bit Startbreite, bereits in Blöcke zu höchstens 255 Byte geteilt. */
export function lzw(px) {
  const bytes = []; let bits = 0, held = 0, width = 9, next = 258, table = new Map();
  const put = (code) => { held |= code << bits; bits += width; while (bits >= 8) { bytes.push(held & 255); held >>>= 8; bits -= 8; } };
  put(256); let prefix = px[0];
  for (let i = 1; i < px.length; i++) {
    const key = prefix * 256 + px[i], hit = table.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    put(prefix);
    if (next === 4096) { put(256); table = new Map(); next = 258; width = 9; } else { table.set(key, next++); if (next > 1 << width && width < 12) width++; }
    prefix = px[i];
  }
  put(prefix); put(257); if (bits) bytes.push(held & 255);
  const out = new Uint8Array(bytes.length + Math.ceil(bytes.length / 255)); let at = 0;
  for (let i = 0; i < bytes.length; i += 255) { const part = bytes.slice(i, i + 255); out[at++] = part.length; out.set(part, at); at += part.length; }
  return out;
}
