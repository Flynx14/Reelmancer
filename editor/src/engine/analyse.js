// Bildanalyse ohne Zusatzmodelle: Szenenwechsel finden, Verwacklung messen, einem Punkt folgen.
import { CanvasSink } from '/node_modules/mediabunny/dist/bundles/mediabunny.mjs';
import { US, sourceSpan } from '../core/model.js';
import { openInput } from './media.js';
import { bodyBox } from '../core/person.js';
import { loadCutout, personMask } from './cutout.js';

const tick = () => new Promise((r) => setTimeout(r));
/** Kleine Graubilder des benutzten Quellbereichs, der Reihe nach. */
async function* grays(material, from, to, width) {
  const track = await openInput(material).getPrimaryVideoTrack(), w = width, h = Math.max(8, Math.round((width * material.height) / material.width));
  const c = new OffscreenCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
  let n = 0;
  for await (const f of new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 2 }).canvases(from / US, to / US)) {
    ctx.drawImage(f.canvas, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    yield { g, w, h, rgb: d, time: Math.max(from, Math.round(f.timestamp * US)) };
    if (++n % 20 === 0) await tick();
  }
}

/** Szenenwechsel im Clip als Quellzeiten. Ein Schnitt ist ein Bildsprung, der deutlich über der Bewegung davor und danach liegt. */
export async function findScenes(material, seg, onProgress = () => {}) {
  const from = seg.sourceStart, to = from + sourceSpan(seg), jumps = [];
  let prev = null;
  for await (const f of grays(material, from, to, 64)) {
    if (prev) {
      let d = 0; for (let i = 0; i < f.rgb.length; i += 4) d += Math.abs(f.rgb[i] - prev[i]) + Math.abs(f.rgb[i + 1] - prev[i + 1]) + Math.abs(f.rgb[i + 2] - prev[i + 2]);
      jumps.push([f.time, d / (f.rgb.length / 4) / 3]);
    }
    prev = f.rgb; onProgress((f.time - from) / (to - from));
  }
  const out = [];
  jumps.forEach(([time, d], i) => {
    const near = jumps.slice(Math.max(0, i - 6), i + 7).filter((_, k) => k !== Math.min(6, i)).map((x) => x[1]).sort((a, b) => a - b), usual = near[near.length >> 1] ?? 0;
    if (d > 14 && d > usual * 4 + 4 && time - (out.at(-1) ?? from) > 300000) out.push(time);
  });
  return out;
}

/** Weg der Person im Clip: [Quellzeit, u, v, Größe] rund achtmal je Sekunde, dazu harte Schnitte. part: 'body' oder 'head'. Ohne Person folgt der Weg der Bewegung im Bild. */
export async function personPath(material, seg, part, onProgress = () => {}) {
  await loadCutout(); const from = seg.sourceStart, to = from + sourceSpan(seg), n = Math.max(2, Math.ceil((to - from) / (US / 8))), times = Array.from({ length: n }, (_, i) => (from + ((to - from) * i) / n) / US), track = await openInput(material).getPrimaryVideoTrack(), first = await track.getFirstTimestamp();
  const small = new OffscreenCanvas(32, 18), ctx = small.getContext('2d', { willReadFrequently: true }), found = [], moved = [], cuts = []; let prev = null, i = 0, mx = 0.5, my = 0.5;
  for await (const f of new CanvasSink(track, { width: 384, poolSize: 2 }).canvasesAtTimestamps(times.map((t) => Math.max(first, t)))) {
    const time = Math.round(times[i++] * US); if (!f) continue;
    ctx.drawImage(f.canvas, 0, 0, 32, 18); const d = ctx.getImageData(0, 0, 32, 18).data; let sum = 0, sx = 0, sy = 0;
    if (prev) { for (let k = 0; k < 576; k++) { const q = Math.abs(d[k * 4] - prev[k * 4]) + Math.abs(d[k * 4 + 1] - prev[k * 4 + 1]) + Math.abs(d[k * 4 + 2] - prev[k * 4 + 2]), w = q > 30 ? q : 0; sum += w; sx += w * ((k % 32) + 0.5); sy += w * (Math.floor(k / 32) + 0.5); } if (sum / 576 / 3 > 32) { cuts.push(time); mx = my = 0.5; } else if (sum > 1500) { mx += (sx / sum / 32 - mx) * 0.5; my += (sy / sum / 18 - my) * 0.5; } }
    prev = d; moved.push([time, mx, my, 0]); const b = bodyBox(personMask(f.canvas));
    if (b) found.push(part === 'head' ? [time, b.headX, b.headY, b.headR * 2] : [time, b.x, Math.min((b.top + b.bottom) / 2, b.headY + b.headR * 3.2), b.bottom - b.top]);
    onProgress(i / n); if (i % 8 === 0) await tick();
  }
  return { person: found.length >= moved.length * 0.3, path: found.length >= moved.length * 0.3 ? found : moved, cuts };
}
/** Helligkeit je Bild und der Ausgleich gegen Flimmern. Langsame Änderungen und Schnitte bleiben. */
export async function measureFlicker(material, seg, onProgress = () => {}) {
  const from = seg.sourceStart, to = from + sourceSpan(seg), t = [], l = [];
  for await (const f of grays(material, from, to, 64)) { let s = 0; for (const v of f.g) s += v; t.push(f.time); l.push(s / f.g.length); onProgress((f.time - from) / (to - from)); }
  return { t, gain: flickerGain(l) };
}
export function flickerGain(l, reach = 8) {
  return l.map((v, i) => { const near = []; for (const dir of [-1, 1]) for (let k = i + dir, n = 0; n < reach && k >= 0 && k < l.length; k += dir, n++) { if (Math.abs(l[k] - v) > Math.max(25, v * 0.6)) break; near.push(l[k]); } if (near.length < 4) return 1; near.push(v); const mean = near.reduce((a, b) => a + b, 0) / near.length; return +Math.max(0.6, Math.min(1.7, mean / Math.max(4, v))).toFixed(4); });
}
/** Leerer Hintergrund: je Bildpunkt der mittlere Wert über den Clip. Was sich bewegt, verschwindet. Braucht eine ruhige Kamera. */
export async function cleanPlate(material, seg, onProgress = () => {}) {
  const from = seg.sourceStart, to = from + sourceSpan(seg), n = 25, k = Math.min(1, 1280 / material.width), w = Math.round(material.width * k), h = Math.round(material.height * k), list = [], track = await openInput(material).getPrimaryVideoTrack(), first = await track.getFirstTimestamp();
  const c = new OffscreenCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
  for await (const f of new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(Array.from({ length: n }, (_, i) => Math.max(first, (from + ((to - from) * (i + 0.5)) / n) / US)))) { if (!f) continue; ctx.drawImage(f.canvas, 0, 0); list.push(ctx.getImageData(0, 0, w, h).data); onProgress((list.length / n) * 0.6); await tick(); }
  const out = ctx.createImageData(w, h), v = new Uint8Array(list.length), mid = list.length >> 1;
  for (let y = 0; y < h; y++) { for (let i = y * w * 4; i < (y + 1) * w * 4; i++) { if (i % 4 === 3) { out.data[i] = 255; continue; } for (let q = 0; q < v.length; q++) { const x = list[q][i]; let j = q; while (j > 0 && v[j - 1] > x) { v[j] = v[j - 1]; j--; } v[j] = x; } out.data[i] = v[mid]; } if (y % 40 === 0) { onProgress(0.6 + (0.4 * y) / h); await tick(); } }
  ctx.putImageData(out, 0, 0); return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
}
/** Kleine Farbprobe eines Clips aus mehreren Stellen, für den Farbabgleich. */
export async function colorSample(material, seg, count = 5) {
  const from = seg.sourceStart, to = from + sourceSpan(seg), track = await openInput(material).getPrimaryVideoTrack(), first = await track.getFirstTimestamp(), c = new OffscreenCanvas(96, 54 * count), ctx = c.getContext('2d', { willReadFrequently: true }); let i = 0;
  for await (const f of new CanvasSink(track, { width: 96, height: 54, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(Array.from({ length: count }, (_, k) => Math.max(first, (from + ((to - from) * (k + 0.5)) / count) / US)))) if (f) ctx.drawImage(f.canvas, 0, 54 * i++);
  return ctx.getImageData(0, 0, 96, Math.max(1, 54 * i)).data;
}

/** Verschiebung von a nach b in Bildpunkten, auf Bruchteile genau. box begrenzt den verglichenen Ausschnitt. */
export function shiftBetween(a, b, w, h, reach, [dx0, dy0] = [0, 0]) {
  const m = reach + 2, cost = (dx, dy, step) => {
    let s = 0, n = 0;
    for (let y = m; y < h - m; y += step) for (let x = m; x < w - m; x += step) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; s += Math.abs(a[y * w + x] - b[Y * w + X]); n++; }
    return s / Math.max(1, n);
  };
  let best = [dx0, dy0], top = cost(dx0, dy0, 3);
  for (let dy = -reach; dy <= reach; dy += 2) for (let dx = -reach; dx <= reach; dx += 2) { const c = cost(dx, dy, 3); if (c < top - 1e-6) { top = c; best = [dx, dy]; } }
  top = Infinity; const [cx, cy] = best;
  for (let dy = cy - 1; dy <= cy + 1; dy++) for (let dx = cx - 1; dx <= cx + 1; dx++) { const c = cost(dx, dy, 2); if (c < top) { top = c; best = [dx, dy]; } }
  const [x, y] = best, peak = (l, r) => { const q = l + r - 2 * top; return q > 1e-6 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * q))) : 0; };
  return [x + peak(cost(x - 1, y, 2), cost(x + 1, y, 2)), y + peak(cost(x, y - 1, 2), cost(x, y + 1, 2))];
}

/** Kameraweg des Clips: je Bild die aufsummierte Verschiebung als Anteil der Bildbreite und -höhe. */
export async function cameraPath(material, seg, onProgress = () => {}) {
  const from = seg.sourceStart, to = from + sourceSpan(seg), t = [], x = [], y = [];
  let prev = null, sx = 0, sy = 0, last = [0, 0];
  for await (const f of grays(material, from, to, 160)) {
    if (prev) { const d = shiftBetween(prev, f.g, f.w, f.h, 10, last.map(Math.round)); sx += d[0] / f.w; sy += d[1] / f.h; last = d; }
    t.push(f.time); x.push(+sx.toFixed(5)); y.push(+sy.toFixed(5)); prev = f.g; onProgress((f.time - from) / (to - from));
  }
  return { t, x, y };
}
/** Glättet den Kameraweg. Ergebnis: Gegenbewegung je Bild und die nötige Vergrößerung. */
export function steady(path, strength) {
  const { t, x, y } = path, sigma = 0.15 + strength * 1.2, limit = 0.03 + strength * 0.09;
  const smooth = (v) => v.map((_, i) => { let s = 0, n = 0; for (let k = i; k >= 0 && t[i] - t[k] < 3 * sigma * US; k--) { const w = Math.exp(-(((t[i] - t[k]) / US / sigma) ** 2) / 2); s += v[k] * w; n += w; } for (let k = i + 1; k < v.length && t[k] - t[i] < 3 * sigma * US; k++) { const w = Math.exp(-(((t[k] - t[i]) / US / sigma) ** 2) / 2); s += v[k] * w; n += w; } return s / n; });
  const fix = (v) => { const s = smooth(v); return v.map((a, i) => +Math.max(-limit, Math.min(limit, s[i] - a)).toFixed(5)); };
  const dx = fix(x), dy = fix(y), most = Math.max(...dx.map(Math.abs), ...dy.map(Math.abs), 0);
  return { path, strength, dx, dy, zoom: +(1 / (1 - 2 * most)).toFixed(4) };
}

/** Folgt einem Punkt (u, v als Anteil des Quellbilds) ab der Quellzeit at. Liefert [Quellzeit, u, v] in beide Richtungen bis zu den Grenzen. */
export async function followPoint(material, { u, v, at, from, to }, onProgress = () => {}) {
  const W = 320, R = 14, frames = [];
  for await (const f of grays(material, from, to, W)) { frames.push(f); onProgress(((f.time - from) / (to - from)) * 0.6); if (frames.length > 5400) break; }
  if (!frames.length) return [];
  const { w, h } = frames[0], start = Math.max(0, frames.findLastIndex((f) => f.time <= at)), out = [];
  const patch = (g, cx, cy) => { const p = new Float32Array((2 * R + 1) ** 2); let i = 0, s = 0; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const q = g[Math.max(0, Math.min(h - 1, Math.round(cy) + y)) * w + Math.max(0, Math.min(w - 1, Math.round(cx) + x))]; p[i++] = q; s += q; } s /= p.length; for (let k = 0; k < p.length; k++) p[k] -= s; return p; };
  const run = async (dir) => {
    let cx = u * w, cy = v * h, vx = 0, vy = 0; const first = patch(frames[start].g, cx, cy); let tpl = first.slice(), lost = 0;
    for (let i = start + dir; i >= 0 && i < frames.length; i += dir) {
      const g = frames[i].g, px = cx + vx, py = cy + vy; let top = Infinity, bx = px, by = py;
      const score = (x, y) => { const q = patch(g, x, y); let s = 0; for (let k = 0; k < q.length; k += 2) s += Math.abs(q[k] - tpl[k]) * 0.6 + Math.abs(q[k] - first[k]) * 0.4; return s; };
      for (let y = -15; y <= 15; y += 3) for (let x = -15; x <= 15; x += 3) { const s = score(px + x, py + y); if (s < top) { top = s; bx = px + x; by = py + y; } }
      const mx = bx, my = by; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const s = score(mx + x, my + y); if (s < top) { top = s; bx = mx + x; by = my + y; } }
      lost = top / (first.length / 2) > 38 ? lost + 1 : 0; if (lost > 8) break; // aus dem Bild oder verdeckt
      if (!lost) { vx = (bx - cx) * 0.6; vy = (by - cy) * 0.6; const now = patch(g, bx, by); for (let k = 0; k < tpl.length; k++) tpl[k] = tpl[k] * 0.85 + now[k] * 0.15; cx = bx; cy = by; }
      if (cx < 0 || cy < 0 || cx > w || cy > h) break;
      out.push([frames[i].time, cx / w, cy / h]);
      if (i % 20 === 0) { onProgress(0.6 + (0.4 * out.length) / frames.length); await tick(); }
    }
  };
  out.push([frames[start].time, u, v]); await run(1); await run(-1);
  return out.sort((a, b) => a[0] - b[0]);
}

/** Dünnt eine Punktfolge aus, ohne mehr als tolerance vom Weg abzuweichen. */
export function thin(points, tolerance) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)]; let far = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) { const f = (points[i][0] - a[0]) / (b[0] - a[0]), d = Math.max(Math.abs(points[i][1] - (a[1] + (b[1] - a[1]) * f)), Math.abs(points[i][2] - (a[2] + (b[2] - a[2]) * f))); if (d > far) { far = d; at = i; } }
  return far <= tolerance ? [a, b] : [...thin(points.slice(0, at + 1), tolerance).slice(0, -1), ...thin(points.slice(at), tolerance)];
}
