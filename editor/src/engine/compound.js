// Verbundclips abspielen: Der innere Ton wird einmal fertig gemischt und dient dann als Quelle für Vorschau, Wellenform und Export.
import { US } from '../core/model.js';
import { nestedProject } from '../core/compound.js';
import { RATE, encodeWav, mixProject } from './audio.js';
import { framesOf } from './exporter.js';
import { hooks, setUrl } from './media.js';

const mixes = new Map(); // Pfad des Materials → Promise<[links, rechts]>
let materials = () => ({});
/** Woher die gemeinsame Materialliste kommt; die App setzt das beim Start. */
export function useMaterials(fn) { materials = fn; }
const inner = (m) => nestedProject({ materials: materials() }, m);

export function mixOf(m) {
  if (!mixes.has(m.path)) {
    if (mixes.size > 12) mixes.delete(mixes.keys().next().value);
    mixes.set(m.path, mixProject(inner(m)).then((data) => { setUrl(m.path, URL.createObjectURL(new Blob([encodeWav(data, RATE)], { type: 'audio/wav' }))); return data; }));
    mixes.get(m.path).catch((e) => { console.error(e); });
  }
  return mixes.get(m.path);
}

hooks.reader = async (m) => {
  const mix = await mixOf(m);
  return async (from, count) => mix.map((c) => { const out = new Float32Array(count), a = Math.max(0, from), b = Math.min(c.length, from + count); if (b > a) out.set(c.subarray(a, b), a - from); return out; });
};
hooks.mix = mixOf; hooks.mixRate = RATE;
hooks.waveform = async (m) => {
  const [data] = await mixOf(m), peaks = new Float32Array(Math.ceil((m.duration / US) * 50) + 1), step = RATE / 50;
  for (let i = 0; i < data.length; i += 4) { const k = Math.floor(i / step); if (k < peaks.length) peaks[k] = Math.max(peaks[k], Math.abs(data[i])); }
  return peaks;
};
hooks.thumbnails = async (m) => {
  const n = 6, h = 48, w = Math.max(1, Math.round((m.width / m.height) * h)), out = [];
  for await (const c of framesOf(inner(m), Array.from({ length: n }, (_, i) => Math.floor(((i + 0.5) / n) * m.duration)), 96)) { const s = new OffscreenCanvas(w, h), x = s.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.drawImage(c, 0, 0, w, h); out.push(s); }
  return out;
};
