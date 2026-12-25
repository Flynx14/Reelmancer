// Personen freistellen: Ein kleines Modell sagt je Bildpunkt, ob dort eine Person ist. Läuft auf dem eigenen Rechner.
import { bodyBox } from '../core/person.js';

let segmenter = null, loading = null;
const SIZE = 256, input = new OffscreenCanvas(SIZE, SIZE), ictx = input.getContext('2d', { willReadFrequently: true });
const matte = new OffscreenCanvas(SIZE, SIZE), mctx = matte.getContext('2d'), cut = new OffscreenCanvas(1, 1), cctx = cut.getContext('2d');

export const cutoutReady = () => !!segmenter;
export function loadCutout() {
  loading ??= (async () => {
    const { ImageSegmenter } = await import('/ki/vision/vision_bundle.mjs');
    segmenter = await ImageSegmenter.createFromOptions({ wasmLoaderPath: '/ki/vision/vision_wasm_internal.js', wasmBinaryPath: '/ki/vision/vision_wasm_internal.wasm' }, { baseOptions: { modelAssetPath: '/ki/vision/selfie_segmenter.tflite', delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
  })().catch((e) => { loading = null; throw e; });
  return loading;
}
/** Braucht dieser Clip die Personenerkennung? */
export const needsPerson = (s) => !!(s.cutout || s.beauty || s.light || s.body);
const wants = (p) => p.tracks.some((t) => t.segments.some(needsPerson)) || Object.values(p.materials).some((m) => m.compound?.tracks.some((t) => t.segments.some(needsPerson)));
export const prepareCutout = async (p) => { if (wants(p)) await loadCutout(); };

/** Wahrscheinlichkeit 0 bis 1 je Bildpunkt, 256 × 256. */
export function personMask(frame) {
  ictx.drawImage(frame, 0, 0, SIZE, SIZE);
  const r = segmenter.segment(input), m = r.confidenceMasks.at(-1), out = m.getAsFloat32Array().slice();
  r.close?.(); return out;
}
const figure = new OffscreenCanvas(SIZE, SIZE), fctx = figure.getContext('2d'), last = new Map(); // Clip → zuletzt gemessene Lage
/** Maske als Leinwand (Deckkraft = Person) und die Lage der Person. Die Lage wird über kurze Zeit gemittelt, damit die Figur nicht zittert. */
export function personFigure(frame, id, time) {
  if (!segmenter) return null;
  const mask = personMask(frame), img = fctx.createImageData(SIZE, SIZE); for (let i = 0; i < mask.length; i++) img.data[i * 4 + 3] = mask[i] * 255; fctx.putImageData(img, 0, 0);
  let box = bodyBox(mask, SIZE); const old = last.get(id);
  if (box && old?.box && time > old.time && time - old.time < 200000) { const k = 1 - Math.exp(-(time - old.time) / 120000); box = Object.fromEntries(Object.entries(box).map(([n, v]) => [n, old.box[n] + (v - old.box[n]) * k])); }
  if (last.size > 60) last.clear(); last.set(id, { box, time }); return { mask: figure, box };
}
/** Bild nur mit der Person. Ohne geladenes Modell kommt das Bild unverändert zurück. */
export function cutPerson(frame, w, h, { edge = 0.5, soft = 0.3, invert = false }) {
  if (!segmenter) return frame;
  const mask = personMask(frame), img = mctx.createImageData(SIZE, SIZE), lo = edge - 0.02 - soft * 0.45, hi = edge + 0.02 + soft * 0.45;
  for (let i = 0; i < mask.length; i++) { let v = Math.max(0, Math.min(1, (mask[i] - lo) / (hi - lo))); v = v * v * (3 - 2 * v); img.data[i * 4 + 3] = (invert ? 1 - v : v) * 255; }
  mctx.putImageData(img, 0, 0);
  if (cut.width !== w || cut.height !== h) { cut.width = w; cut.height = h; } else cctx.reset();
  cctx.imageSmoothingQuality = 'high'; cctx.drawImage(frame, 0, 0, w, h); cctx.globalCompositeOperation = 'destination-in'; cctx.drawImage(matte, 0, 0, w, h);
  return cut;
}
