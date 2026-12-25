// Mediendateien öffnen, vermessen und Vorschaubilder/Wellenformen erzeugen.
import { ALL_FORMATS, AudioBufferSink, CanvasSink, CustomSource, Input, UrlSource } from '/node_modules/mediabunny/dist/bundles/mediabunny.mjs';
import { US, newId } from '../core/model.js';
import { parseCube } from '../core/color.js';

const urls = new Map(); // Pfad → app://-Adresse
const images = new Map();
const inputs = new Map();
const strips = new Map();
const waves = new Map();

export const urlFor = (material) => urls.get(material.path) ?? null;
export const isOffline = (material) => !material.compound && !urls.has(material.path);
export const setUrl = (path, url) => urls.set(path, url);
/** Verbundclips haben keine Datei; compound.js liefert Bilder, Wellenform und Ton. */
export const hooks = {};

export async function link(material) {
  if (material.compound) return true;
  const info = await window.host.registerMedia(material.path);
  if (info) urls.set(material.path, info.url);
  return !!info;
}

/** Auf dem Handy erlaubt der Browser nur sechs Verbindungen zugleich. Darum kommt die Datei dort in kurzen Stücken, keine Verbindung bleibt stehen. */
function piecewise(url) {
  const PIECE = 1 << 20, get = async (from, to) => { const r = await fetch(url, { headers: { range: `bytes=${from}-${to - 1}` } }); if (!r.ok) throw new Error('Die Datei ist nicht mehr lesbar.'); return r; };
  return new CustomSource({
    getSize: async () => { const r = await get(0, 1), size = +r.headers.get('content-range')?.split('/')[1]; await r.arrayBuffer(); if (!(size > 0)) throw new Error('Die Datei ist leer.'); return size; },
    read: (start, end) => { let at = start; return new ReadableStream({ async pull(c) { const to = Math.min(end, at + PIECE); c.enqueue(new Uint8Array(await (await get(at, to)).arrayBuffer())); at = to; if (at >= end) c.close(); } }, { highWaterMark: 0 }); },
    prefetchProfile: 'network', maxCacheSize: 16 << 20,
  });
}

export function openInput(material) {
  let input = inputs.get(material.path);
  if (!input) {
    const url = urlFor(material);
    if (!url) throw new Error(`Datei fehlt: ${material.path}`);
    inputs.set(material.path, (input = new Input({ formats: ALL_FORMATS, source: window.host.mobile ? piecewise(url) : new UrlSource(url) })));
  }
  return input;
}

const luts = new Map(); // Pfad → { size, data }
export const lutFor = (material) => (material ? luts.get(material.path) ?? null : null);
export async function loadLut(material) {
  if (!luts.has(material.path)) luts.set(material.path, parseCube(await (await fetch(urlFor(material))).text()));
  return luts.get(material.path);
}
export function addLut(info) { urls.set(info.path, info.url); return loadLut(info); }
export const prepareLuts = (p) => Promise.all(Object.values(p.materials).filter((m) => m.kind === 'lut' && !isOffline(m)).map(loadLut));

export async function imageFor(material) {
  if (!images.has(material.path)) {
    images.set(material.path, fetch(urlFor(material)).then((r) => r.blob()).then((b) => createImageBitmap(b)));
  }
  return images.get(material.path);
}

const ready = new Map();
/** Bild, falls es schon geladen ist; sonst wird es geladen und später geliefert. */
export function pictureNow(material) {
  if (!material || isOffline(material)) return null;
  if (!ready.has(material.path)) { ready.set(material.path, null); imageFor(material).then((b) => { ready.set(material.path, b); hooks.loaded?.(); }, () => {}); }
  return ready.get(material.path);
}
export const preparePlates = (p) => Promise.all([p, ...Object.values(p.materials).map((m) => m.compound).filter(Boolean)].flatMap((x) => x.tracks).flatMap((t) => t.segments).map((s) => p.materials[s.erase?.plate]).filter((m) => m && !isOffline(m)).map(async (m) => { ready.set(m.path, await imageFor(m)); }));

/** Liest Dauer, Größe und Tonspur aus der Datei. Wirft bei unlesbaren Dateien. */
export async function probe(info) {
  urls.set(info.path, info.url);
  const base = { id: newId('m'), path: info.path, name: info.name, width: 0, height: 0, hasAudio: false };
  if (info.type.startsWith('image/')) {
    const img = await imageFor(base);
    return { ...base, kind: 'image', duration: 0, width: img.width, height: img.height };
  }
  const input = openInput(base);
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  if (!video && !audio) throw new Error('Keine Bild- oder Tonspur gefunden');
  if (video && !(await video.canDecode())) throw new Error(`Videocodec wird nicht unterstützt (${await video.getCodec()})`);
  const duration = Math.floor((await input.computeDuration()) * US);
  if (!(duration > 0)) throw new Error('Die Datei hat keine Dauer');
  return {
    ...base, kind: video ? 'video' : 'audio', duration,
    width: video ? await video.getDisplayWidth() : 0, height: video ? await video.getDisplayHeight() : 0,
    hasAudio: !!audio && (await audio.canDecode()),
  };
}

/** Streifen kleiner Bilder für die Timeline. */
export function thumbnails(material, count = 12) {
  if (!strips.has(material.path)) {
    strips.set(material.path, material.compound ? hooks.thumbnails(material) : (async () => {
      const h = 48;
      if (material.kind === 'image') {
        const img = await imageFor(material), w = Math.max(1, Math.round((img.width / img.height) * h));
        const c = new OffscreenCanvas(w, h);
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        return [c];
      }
      const track = await openInput(material).getPrimaryVideoTrack();
      const sink = new CanvasSink(track, { height: h });
      const times = Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * (material.duration / US));
      const out = [];
      for await (const f of sink.canvasesAtTimestamps(times)) if (f) out.push(f.canvas);
      return out;
    })());
  }
  return strips.get(material.path);
}

/** Feine Wellenform für die Anzeige: Spitze und mittlere Leistung, 400 Werte je Sekunde, alle Kanäle zusammen. */
const fine = new Map();
const FINE = 400;
export function shapeOf(length) { return { rate: FINE, peak: new Float32Array(length), power: new Float32Array(length), count: new Uint16Array(length) }; }
export function addShape(out, channels, sampleRate, from) {
  for (const data of channels) for (let i = 0; i < data.length; i += 2) {
    const k = Math.floor((from + i / sampleRate) * FINE); if (k < 0 || k >= out.peak.length) continue;
    const v = Math.abs(data[i]); if (v > out.peak[k]) out.peak[k] = v; out.power[k] += v * v; out.count[k]++;
  }
}
export function endShape(out) { for (let k = 0; k < out.power.length; k++) if (out.count[k]) out.power[k] /= out.count[k]; delete out.count; return out; }
export function fineWaveform(material) {
  if (!fine.has(material.path)) {
    if (fine.size > 60) fine.delete(fine.keys().next().value);
    fine.set(material.path, (async () => {
      const out = shapeOf(Math.ceil((material.duration / US) * FINE) + 1);
      if (material.compound) { addShape(out, await hooks.mix(material), hooks.mixRate, 0); return endShape(out); }
      const track = await openInput(material).getPrimaryAudioTrack();
      for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) addShape(out, Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate, timestamp);
      return endShape(out);
    })());
    fine.get(material.path).catch(() => fine.delete(material.path));
  }
  return fine.get(material.path);
}

/** Spitzenwerte der Tonspur, 50 je Sekunde. */
export function waveform(material) {
  if (!waves.has(material.path)) {
    waves.set(material.path, material.compound ? hooks.waveform(material) : (async () => {
      const track = await openInput(material).getPrimaryAudioTrack();
      const peaks = new Float32Array(Math.ceil((material.duration / US) * 50) + 1);
      for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
        const data = buffer.getChannelData(0), step = 4;
        for (let i = 0; i < data.length; i += step) {
          const k = Math.floor((timestamp + i / buffer.sampleRate) * 50);
          if (k >= 0 && k < peaks.length) peaks[k] = Math.max(peaks[k], Math.abs(data[i]));
        }
      }
      return peaks;
    })());
  }
  return waves.get(material.path);
}
