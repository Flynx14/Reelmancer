// Export: jedes Bild exakt dekodieren, zusammensetzen, kodieren und als MP4 schreiben. Dazu Einzelbild und reiner Ton.
import {
  AudioBufferSource, CanvasSink, CanvasSource, Mp4OutputFormat, Output, Quality, StreamTarget, canEncodeAudio, canEncodeVideo,
} from '/node_modules/mediabunny/dist/bundles/mediabunny.mjs';
import { US, projectDuration, toSourceTime } from '../core/model.js';
import { nestedProject, usedMaterials } from '../core/compound.js';
import { GifWriter, buildPalette } from '../core/gif.js';
import { RATE, SegmentAudio, audibleSegments } from './audio.js';
import { drawFrame, neededPictures } from './compositor.js';
import { imageFor, isOffline, openInput, prepareLuts, preparePlates } from './media.js';
import { Flow } from './flow.js';
import { prepareCutout } from './cutout.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Zielgröße für eine kurze Kante von z. B. 1080 Pixeln. */
export function exportSize(canvas, shortEdge) {
  const k = shortEdge / Math.min(canvas.width, canvas.height);
  return { width: even(canvas.width * k), height: even(canvas.height * k) };
}

async function pick(list, test) { for (const c of list) if (await test(c)) return c; return null; }

export async function chooseCodecs({ width, height, fps, quality, preferred }) {
  const q = new Quality(quality);
  const video = await pick([...new Set([preferred ?? 'avc', 'avc', 'hevc', 'av1', 'vp9'])], (c) => canEncodeVideo(c, { width, height, quality: q, frameRate: fps }));
  const audio = await pick(['aac', 'opus'], (c) => canEncodeAudio(c, { numberOfChannels: 2, sampleRate: RATE, quality: q }));
  return { video, audio };
}

/** Liefert die Bilder eines Segments zu aufsteigenden Timeline-Zeiten. */
async function pictureReader(p, seg, times, shortEdge) {
  const material = p.materials[seg.materialId];
  if (material.compound) {
    const it = framesOf(nestedProject(p, material), times.map((t) => Math.max(0, Math.min(material.duration - 1, toSourceTime(seg, t)))), shortEdge);
    return { next: async () => (await it.next()).value, close: () => it.return() };
  }
  if (material.kind === 'image') { const img = await imageFor(material); return { next: async () => img, close() {} }; }
  const track = await openInput(material).getPrimaryVideoTrack();
  const first = await track.getFirstTimestamp(), last = Math.max(first, material.duration / US - 0.001);
  const source = times.map((t) => Math.max(first, Math.min(last, toSourceTime(seg, t) / US)));
  if (seg.smooth && !seg.reverse && seg.speed < 1) {
    // Zeitlupe glätten: benachbarte Bilder je nach Zeitpunkt ineinander blenden
    const gap = 1 / Math.max(1, (await track.computePacketStats(60)).averagePacketRate), sink = new CanvasSink(track, { poolSize: 4 });
    const now = sink.canvasesAtTimestamps(source), then = sink.canvasesAtTimestamps(source.map((x) => Math.min(last, x + gap)));
    let at = 0, a = null, b = null, ctx = null; const flow = seg.smooth === 'flow' ? new Flow() : null;
    return {
      next: async () => {
        const x = source[at++]; a = (await now.next()).value ?? a; b = (await then.next()).value ?? b;
        if (!a) return null;
        ctx ??= new OffscreenCanvas(a.canvas.width, a.canvas.height).getContext('2d');
        ctx.globalAlpha = 1; ctx.drawImage(a.canvas, 0, 0); const k = Math.max(0, Math.min(1, (x - a.timestamp) / gap));
        if (flow && b && b.timestamp > a.timestamp && k > 0.02) { ctx.drawImage(flow.between(a, b, k), 0, 0); return ctx.canvas; }
        if (b && b.timestamp > a.timestamp && k > 0.02) { ctx.globalAlpha = k; ctx.drawImage(b.canvas, 0, 0); }
        return ctx.canvas;
      }, close: () => { now.return?.(); then.return?.(); },
    };
  }
  if (!seg.reverse) {
    const it = new CanvasSink(track, { poolSize: 3 }).canvasesAtTimestamps(source);
    let held = null;
    return { next: async () => { const r = await it.next(); if (r.value) held = r.value.canvas; return held; }, close: () => it.return?.() };
  }
  // Rückwärts: blockweise vorwärts dekodieren und umgedreht ausgeben
  const sink = new CanvasSink(track), stack = [];
  let at = 0, held = null;
  return {
    next: async () => {
      if (!stack.length && at < source.length) {
        const part = source.slice(at, at + 24).reverse(); at += part.length;
        for await (const f of sink.canvasesAtTimestamps(part)) stack.push(f?.canvas ?? null);
      }
      held = stack.pop() ?? held;
      return held;
    }, close() {},
  };
}

/** Bilder für alle Segmente eines Projekts zu den Zeiten times. So läuft jeder Decoder nur in eine Richtung. */
function frameReader(p, times, shortEdge) {
  const plan = new Map(), readers = new Map(); let i = 0;
  times.forEach((t, n) => { for (const s of neededPictures(p, t)) { if (!plan.has(s.id)) plan.set(s.id, { frames: [] }); plan.get(s.id).frames.push(n); } });
  return {
    async next() {
      const now = new Map(), done = [], t = times[i];
      for (const s of neededPictures(p, t)) {
        if (!p.materials[s.materialId] || isOffline(p.materials[s.materialId])) continue;
        const { frames } = plan.get(s.id);
        if (!readers.has(s.id)) readers.set(s.id, await pictureReader(p, s, frames.map((n) => times[n]), shortEdge));
        now.set(s.id, await readers.get(s.id).next());
        if (frames.at(-1) === i) done.push(s.id);
      }
      i++;
      return { now, done: async () => { for (const id of done) { await readers.get(id).close(); readers.delete(id); } } };
    },
    async close() { for (const r of readers.values()) await r.close(); readers.clear(); },
  };
}
/** Fertige Bilder eines Projekts; die gelieferte Leinwand gilt bis zum nächsten Bild. */
export async function* framesOf(p, times, shortEdge) {
  const { width, height } = exportSize(p.canvas, shortEdge), canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d'), reader = frameReader(p, times, shortEdge);
  try { for (const t of times) { const { now, done } = await reader.next(); drawFrame(ctx, p, t, (s) => now.get(s.id)); yield canvas; await done(); } } finally { await reader.close(); }
}

function check(p, needPicture) {
  if (!projectDuration(p)) throw new Error('Das Projekt ist leer.');
  const missing = [...usedMaterials(p)].map((id) => p.materials[id]).filter((m) => m && m.kind !== 'lut' && isOffline(m));
  if (missing.length) throw new Error(`Fehlende Dateien: ${missing.map((m) => m.name).join(', ')}`);
  const audible = audibleSegments(p);
  if (!needPicture && !audible.length) throw new Error('Das Projekt enthält keinen Ton.');
  return audible;
}

export async function exportVideo(project, { shortEdge = 1080, fps = project.fps, quality = 'high', codec, audioOnly = false, auto = false, onProgress = () => {}, signal } = {}) {
  const p = structuredClone(project), duration = projectDuration(p), audible = check(p, !audioOnly);
  await prepareLuts(p); await prepareCutout(p); await preparePlates(p);
  const { width, height } = exportSize(p.canvas, shortEdge);
  const codecs = await chooseCodecs({ width, height, fps, quality, preferred: codec });
  if (audioOnly) codecs.video = null; else if (!codecs.video) throw new Error('Kein passender Videoencoder gefunden.');
  if (audible.length && !codecs.audio) throw new Error('Kein passender Tonencoder gefunden.');

  const file = await window.host.exportOpen({ name: p.name, extension: audioOnly ? 'm4a' : 'mp4', auto });
  if (!file) return null;
  let ok = false, output, pictures;
  try {
    const writable = new WritableStream({ write: (c) => window.host.exportWrite({ id: file.id, position: c.position, data: c.data }) });
    output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new StreamTarget(writable, { chunked: true }) });
    const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d'), q = new Quality(quality);
    const video = audioOnly ? null : new CanvasSource(canvas, { codec: codecs.video, quality: q, keyFrameInterval: 2 });
    if (video) output.addVideoTrack(video, { frameRate: fps });
    const audio = audible.length ? new AudioBufferSource({ codec: codecs.audio, quality: q }) : null;
    if (audio) output.addAudioTrack(audio);
    // Titelbild: Explorer und Mediaplayer zeigen es als Miniatur der Datei
    if (video && p.cover) output.setMetadataTags({ title: p.name, images: [{ data: await renderStill(p, p.cover.time, Math.min(720, shortEdge)), mimeType: 'image/png', kind: 'coverFront' }] });
    await output.start();

    const total = Math.max(1, Math.round((duration * fps) / US)), timeOf = (i) => Math.min(Math.round((i * US) / fps), duration - 1);
    const voices = new Map(); pictures = video ? framesOf(p, Array.from({ length: total }, (_, i) => timeOf(i)), shortEdge) : null;
    const totalSamples = Math.round((duration / US) * RATE), CHUNK = RATE * 5;
    let samples = 0;
    for (let i = 0; i < total; i++) {
      signal?.throwIfAborted();
      const t = timeOf(i);
      while (audio && samples < totalSamples && (samples / RATE) * US <= t) {
        const n = Math.min(CHUNK, totalSamples - samples), mix = [new Float32Array(n), new Float32Array(n)];
        for (const seg of audible) {
          const a = (seg.start / US) * RATE, b = ((seg.start + seg.duration) / US) * RATE;
          if (b <= samples || a >= samples + n) continue;
          if (!voices.has(seg.id)) voices.set(seg.id, await SegmentAudio.create(seg, p.materials[seg.materialId]));
          await voices.get(seg.id).mixInto(mix, samples, n);
          if (b <= samples + n) voices.delete(seg.id);
        }
        const buffer = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: RATE });
        mix.forEach((c, ch) => buffer.copyToChannel(c, ch));
        await audio.add(buffer);
        samples += n;
      }
      if (video) {
        ctx.drawImage((await pictures.next()).value, 0, 0);
        await video.add(i / fps, 1 / fps);
      }
      onProgress((i + 1) / total);
    }
    await output.finalize();
    ok = true;
    return { file: file.file, width, height, fps, frames: total, codecs };
  } finally {
    await pictures?.return();
    if (!ok) await output?.cancel().catch(() => {});
    await window.host.exportClose({ id: file.id, ok });
  }
}

/** Das Projekt als animiertes Bild. */
export async function exportGif(project, { shortEdge = 360, fps = 12, onProgress = () => {}, signal } = {}) {
  const p = structuredClone(project), duration = projectDuration(p); check(p, true); await prepareLuts(p); await prepareCutout(p); await preparePlates(p);
  if (duration > 60 * US) throw new Error('Ein GIF darf höchstens eine Minute lang sein. Nimm für längere Projekte ein Video.');
  const total = Math.max(1, Math.round((duration * fps) / US)), times = Array.from({ length: total }, (_, i) => Math.min(Math.round((i * US) / fps), duration - 1)), samples = [];
  const probes = Array.from({ length: Math.min(8, total) }, (_, i) => times[Math.floor(((i + 0.5) / Math.min(8, total)) * total)]);
  const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let size;
  for await (const c of framesOf(p, probes, shortEdge)) { const { data } = (size = pixels(c)), step = Math.max(1, Math.floor(data.length / 4 / 2500)) * 4; for (let i = 0; i < data.length; i += step) samples.push([data[i], data[i + 1], data[i + 2]]); }
  const gif = new GifWriter(size.width, size.height, buildPalette(samples), 1 / fps); let n = 0;
  for await (const c of framesOf(p, times, shortEdge)) { signal?.throwIfAborted(); gif.add(pixels(c).data); onProgress(++n / total); if (n % 4 === 0) await new Promise((r) => setTimeout(r)); }
  return gif.finish();
}

/** Ein einzelnes Bild des Projekts als PNG. */
export async function renderStill(project, t, shortEdge = Math.min(project.canvas.width, project.canvas.height)) {
  const p = structuredClone(project); check(p, true); await prepareLuts(p); await prepareCutout(p); await preparePlates(p);
  t = Math.min(t, projectDuration(p) - 1);
  let data = null;
  for await (const canvas of framesOf(p, [t], shortEdge)) data = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  return data;
}
/** Das unbearbeitete Quellbild eines Clips zur Timeline-Zeit t als PNG. */
export async function grabFrame(p, seg, t) {
  const c = await (await pictureReader(p, seg, [t], Math.min(p.canvas.width, p.canvas.height))).next(), copy = new OffscreenCanvas(c.width, c.height);
  copy.getContext('2d').drawImage(c, 0, 0);
  return new Uint8Array(await (await copy.convertToBlob({ type: 'image/png' })).arrayBuffer());
}
