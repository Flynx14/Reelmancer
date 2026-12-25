// Ton eines Segments: lesen, Tempo, Rauschminderung, Stimmeffekte, Lautheit. Gemeinsam für Vorschau und Export.
import { AudioBufferSink } from '/node_modules/mediabunny/dist/bundles/mediabunny.mjs';
import { US, projectDuration, sourceProgress, sourceSpan } from '../core/model.js';
import { noiseProfile } from '../core/denoise.js';
import { SoundChain, soundNeeds } from '../core/voice.js';
import { Stretcher } from '../core/stretch.js';
import { gainAt } from './compositor.js';
import { hooks, openInput } from './media.js';

export const RATE = 48000;
export const VOICES = { phone: 'Telefon', radio: 'Altes Radio', echo: 'Echo', hall: 'Halle', robot: 'Roboter', bass: 'Mehr Bass', clear: 'Klare Stimme', megaphone: 'Megafon', under: 'Unter Wasser', cave: 'Höhle', tremolo: 'Zittern', karaoke: 'Gesang dämpfen' };
/** Mittenfrequenzen des Equalizers und fertige Einstellungen in dB. */
export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = { Bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0], Höhen: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6], Stimme: [-6, -4, -2, -1, 1, 3, 4, 3, 1, 0], Musik: [4, 3, 1, 0, -1, -1, 0, 2, 3, 4], Dumpf: [2, 2, 1, 0, -2, -5, -9, -12, -12, -12], Dünn: [-12, -12, -8, -4, 0, 2, 3, 3, 2, 0] };
export const eqActive = (eq) => !!eq?.some((v) => v);
const TAIL = RATE * 2; // so lange klingen Echo und Halle nach

/** Liest Quellton als 48-kHz-Stereo in beliebigen Stücken; hält nur benachbarte Blöcke im Speicher. */
export async function sourceReader(material) {
  if (material.compound) return hooks.reader(material);
  const sink = new AudioBufferSink(await openInput(material).getPrimaryAudioTrack());
  const BLOCK = RATE * 2, blocks = new Map();
  const load = async (i) => {
    const ctx = new OfflineAudioContext(2, BLOCK, RATE), t0 = (i * BLOCK) / RATE, t1 = t0 + BLOCK / RATE;
    for await (const { buffer, timestamp } of sink.buffers(Math.max(0, t0 - 0.1), t1)) {
      const offset = Math.max(0, t0 - timestamp);
      if (offset >= buffer.duration || timestamp >= t1) continue;
      const node = ctx.createBufferSource();
      node.buffer = buffer; node.connect(ctx.destination); node.start(Math.max(0, timestamp - t0), offset);
    }
    const out = await ctx.startRendering();
    return [out.getChannelData(0), out.getChannelData(1)];
  };
  return async (from, count) => {
    const out = [new Float32Array(count), new Float32Array(count)];
    for (let at = Math.max(0, from); at < from + count;) {
      const i = Math.floor(at / BLOCK);
      if (!blocks.has(i)) { blocks.set(i, await load(i)); for (const k of blocks.keys()) if (Math.abs(k - i) > 1) blocks.delete(k); }
      const start = at - i * BLOCK, take = Math.min(BLOCK - start, from + count - at);
      blocks.get(i).forEach((c, ch) => out[ch].set(c.subarray(start, start + take), at - from));
      at += take;
    }
    return out;
  };
}

const profiles = new Map();
/** Grundrauschen der Datei, geschätzt aus der ersten Minute. */
export function profileFor(material) {
  if (!profiles.has(material.path)) profiles.set(material.path, sourceReader(material).then((read) => read(0, Math.min(60 * RATE, Math.floor((material.duration / US) * RATE)))).then(noiseProfile));
  return profiles.get(material.path);
}

/** Baut die Kette eines Stimmeffekts. phase hält den Roboterton über Abschnitte hinweg gleichmäßig. */
export function voiceChain(ctx, type, phase = 0, eq = null, studio = false) {
  const first = ctx.createGain(), output = ctx.createGain(); let input = first;
  const filter = (kind, frequency, gain = 0, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = kind; f.frequency.value = frequency; f.gain.value = gain; f.Q.value = q; return f; };
  const chain = (...nodes) => { nodes.reduce((a, b) => (a.connect(b), b), input).connect(output); };
  const drive = (k) => { const s = ctx.createWaveShaper(); s.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * k) / Math.tanh(k)); return s; };
  if (eqActive(eq)) eq.forEach((v, i) => { if (v) { const f = filter('peaking', EQ_BANDS[i], v, 1.4); input.connect(f); input = f; } });
  if (studio) { // tiefe Störgeräusche weg, Verständlichkeit hoch, laute und leise Stellen angleichen
    const press = ctx.createDynamicsCompressor(), level = ctx.createGain(); press.threshold.value = -28; press.ratio.value = 4; press.knee.value = 12; press.attack.value = 0.005; press.release.value = 0.18; level.gain.value = 1.15;
    for (const f of [filter('highpass', 85), filter('peaking', 280, -3.5, 1), filter('peaking', 3400, 4, 0.9), filter('highshelf', 8500, 3), press, level]) { input.connect(f); input = f; }
  }
  if (type === 'phone') chain(filter('highpass', 400), filter('highpass', 400), filter('lowpass', 3000), filter('lowpass', 3000));
  else if (type === 'radio') chain(filter('highpass', 500), filter('lowpass', 3500), drive(4), filter('peaking', 1500, 6));
  else if (type === 'bass') chain(filter('lowshelf', 140, 8));
  else if (type === 'clear') chain(filter('highpass', 90), filter('peaking', 300, -3), filter('peaking', 3200, 5), filter('highshelf', 9000, 3));
  else if (type === 'robot') {
    const ring = ctx.createGain(), osc = ctx.createOscillator();
    ring.gain.value = 0;
    osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, Math.sin(phase)]), new Float32Array([0, Math.cos(phase)]), { disableNormalization: true }));
    osc.frequency.value = 60; osc.connect(ring.gain); osc.start(); chain(ring);
  } else if (type === 'echo') {
    const delay = ctx.createDelay(1), back = ctx.createGain(); delay.delayTime.value = 0.28; back.gain.value = 0.4;
    input.connect(output); input.connect(delay); delay.connect(back).connect(delay); back.connect(output);
  } else if (type === 'megaphone') chain(filter('highpass', 600), filter('lowpass', 4200), drive(8), filter('peaking', 2000, 5), filter('highpass', 600));
  else if (type === 'under') chain(filter('lowpass', 480), filter('lowpass', 480), filter('peaking', 220, 6));
  else if (type === 'tremolo') {
    const shake = ctx.createGain(), osc = ctx.createOscillator(), depth = ctx.createGain(), p = (phase / 60) * 7; shake.gain.value = 0.6; depth.gain.value = 0.4;
    osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, Math.sin(p)]), new Float32Array([0, Math.cos(p)]), { disableNormalization: true })); osc.frequency.value = 7; osc.connect(depth).connect(shake.gain); osc.start(); chain(shake);
  } else if (type === 'karaoke') {
    // Gesang liegt meist genau in der Mitte: links minus rechts löscht ihn, tiefe Töne bleiben
    const two = ctx.createChannelSplitter(2), minus = ctx.createGain(), low = filter('lowpass', 150); input.channelCount = 2; input.channelCountMode = 'explicit'; minus.gain.value = -1;
    input.connect(two); two.connect(output, 0); two.connect(minus, 1); minus.connect(output); input.connect(low).connect(output);
  } else if (type === 'hall' || type === 'cave') {
    const ir = ctx.createBuffer(2, Math.round(ctx.sampleRate * (type === 'cave' ? 2 : 1.6)), ctx.sampleRate); let seed = 1;
    for (const c of [0, 1]) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 1073741823.5 - 1) * Math.exp((-6 * i) / d.length); } }
    const room = ctx.createConvolver(), wet = ctx.createGain(); room.buffer = ir; wet.gain.value = type === 'cave' ? 1.1 : 0.5;
    input.connect(output); input.connect(room).connect(wet).connect(output);
  } else input.connect(output);
  return { input: first, output };
}

/** Liefert den fertigen Ton eines Segments der Reihe nach, für den Export. */
export class SegmentAudio {
  static async create(seg, material) {
    const self = new SegmentAudio();
    Object.assign(self, { seg, at: 0, voiceAt: 0, history: null, read: await sourceReader(material) });
    const needs = soundNeeds(seg); if (needs) self.gate = new SoundChain({ ...needs, profile: needs.strength ? await profileFor(material) : null }, RATE);
    const first = Math.round((seg.sourceStart / US) * RATE), span = (sourceSpan(seg) / US) * RATE;
    // Einheitliche Leserichtung: rückwärts laufende Clips werden gespiegelt gelesen
    self.forward = seg.reverse
      ? async (from, n) => { const r = await self.read(first + Math.round(span) - from - n, n); r.forEach((c) => c.reverse()); return r; }
      : (from, n) => self.read(first + from, n);
    self.position = (k) => span * sourceProgress(seg, (k / RATE) * US / seg.duration);
    self.plain = seg.speed === 1 && !seg.curve;
    if (!self.plain && seg.keepPitch !== false) self.stretcher = new Stretcher({ read: self.forward, start: 0, position: self.position });
    if (self.gate) self.gate.process(await self.#dry(self.gate.latency));
    return self;
  }
  async #dry(n) {
    const from = this.at; this.at += n;
    if (this.plain) return this.forward(from, n);
    if (this.stretcher) return this.stretcher.pull(n);
    const a = Math.floor(this.position(from)), b = Math.ceil(this.position(from + n)) + 2, src = await this.forward(a, b - a), out = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { const x = this.position(from + i) - a, k = Math.floor(x), f = x - k; for (const c of [0, 1]) out[c][i] = src[c][k] * (1 - f) + src[c][k + 1] * f; }
    return out;
  }
  async pull(n) {
    let out = await this.#dry(n);
    if (this.gate) out = this.gate.process(out);
    if (this.seg.voice || this.seg.studio || eqActive(this.seg.eq)) {
      const past = this.history ?? [new Float32Array(TAIL), new Float32Array(TAIL)], ctx = new OfflineAudioContext(2, TAIL + n, RATE), buffer = ctx.createBuffer(2, TAIL + n, RATE);
      const joined = out.map((c, ch) => { const j = new Float32Array(TAIL + n); j.set(past[ch]); j.set(c, TAIL); buffer.copyToChannel(j, ch); return j; });
      const chain = voiceChain(ctx, this.seg.voice, (2 * Math.PI * 60 * this.voiceAt) / RATE, this.seg.eq, this.seg.studio), node = ctx.createBufferSource();
      node.buffer = buffer; node.connect(chain.input); chain.output.connect(ctx.destination); node.start();
      const done = await ctx.startRendering();
      this.history = joined.map((c) => c.slice(n)); this.voiceAt += n;
      out = [0, 1].map((c) => done.getChannelData(c).slice(TAIL));
    }
    return out;
  }
  /** Mischt den Teil, der in [from, from+frames) liegt, in die Zielkanäle. */
  async mixInto(target, from, frames) {
    const { seg } = this, begin = Math.round((seg.start / US) * RATE), end = Math.round(((seg.start + seg.duration) / US) * RATE);
    const a = Math.max(begin, from), b = Math.min(end, from + frames);
    if (a >= b) return;
    const data = await this.pull(b - a), STEP = 128;
    for (let i = 0; i < b - a; i += STEP) {
      const g0 = gainAt(seg, ((a + i) / RATE) * US), g1 = gainAt(seg, Math.min(seg.start + seg.duration, ((a + i + STEP) / RATE) * US));
      for (let j = i; j < Math.min(i + STEP, b - a); j++) { const g = g0 + ((g1 - g0) * (j - i)) / STEP; target[0][a - from + j] += data[0][j] * g; target[1][a - from + j] += data[1][j] * g; }
    }
  }
}

/** Segmente, die im Projekt zu hören sind. */
export const audibleSegments = (p) => p.tracks.filter((t) => !t.muted).flatMap((t) => t.segments).filter((s) => (s.kind === 'video' || s.kind === 'audio') && p.materials[s.materialId]?.hasAudio && (s.volume > 0 || s.keyframes.volume));
/** Der komplette Ton eines Projekts als zwei Kanäle. */
export async function mixProject(p) {
  const n = Math.max(1, Math.round((projectDuration(p) / US) * RATE)), mix = [new Float32Array(n), new Float32Array(n)];
  for (const seg of audibleSegments(p)) await (await SegmentAudio.create(seg, p.materials[seg.materialId])).mixInto(mix, 0, n);
  return mix;
}

/** Lautheit in LUFS (K-Bewertung mit Schwellen) über höchstens zwei Minuten des Ausschnitts. */
export async function loudness(material, seg) {
  const read = await sourceReader(material), n = Math.min(120 * RATE, Math.round((sourceSpan(seg) / US) * RATE)), src = await read(Math.round((seg.sourceStart / US) * RATE), n);
  const ctx = new OfflineAudioContext(2, n, RATE), buffer = ctx.createBuffer(2, n, RATE), node = ctx.createBufferSource(), shelf = ctx.createBiquadFilter(), high = ctx.createBiquadFilter();
  src.forEach((c, i) => buffer.copyToChannel(c, i));
  shelf.type = 'highshelf'; shelf.frequency.value = 1500; shelf.gain.value = 4; high.type = 'highpass'; high.frequency.value = 38; high.Q.value = -6;
  node.buffer = buffer; node.connect(shelf).connect(high).connect(ctx.destination); node.start();
  const out = await ctx.startRendering(), blocks = [], size = RATE * 0.4;
  for (let at = 0; at + size <= n; at += size / 4) { let e = 0; for (const c of [0, 1]) { const d = out.getChannelData(c); for (let i = at; i < at + size; i++) e += d[i] * d[i]; } blocks.push(e / size); }
  const level = (list) => -0.691 + 10 * Math.log10(list.reduce((x, y) => x + y, 0) / list.length), loud = blocks.filter((e) => e > 1e-7);
  if (!loud.length) return -Infinity;
  const gate = 10 ** ((level(loud) - 10 + 0.691) / 10);
  return level(loud.filter((e) => e > gate));
}

/** Kräftige Anschläge aus der Wellenform (50 Werte je Sekunde), Zeiten in Mikrosekunden der Quelle. */
export function findBeats(peaks) {
  const rise = Float32Array.from(peaks, (v, i) => Math.max(0, v - (peaks[i - 1] ?? 0))), out = [];
  for (let i = 1; i < rise.length; i++) {
    const around = rise.subarray(Math.max(0, i - 40), i + 40), mean = around.reduce((a, b) => a + b, 0) / around.length;
    if (rise[i] > 0.08 && rise[i] > mean * 4 && rise[i] >= Math.max(...rise.subarray(Math.max(0, i - 6), i + 7)) && i - (out.at(-1) ?? -99) >= 12) out.push(i);
  }
  return out.map((i) => i * 20000);
}

export function encodeWav([l, r], rate) {
  const n = l.length, view = new DataView(new ArrayBuffer(44 + n * 4)), text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { view.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true); view.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true); }
  return new Uint8Array(view.buffer);
}
