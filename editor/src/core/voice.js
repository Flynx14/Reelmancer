// Stimme und Musik trennen, Tonhöhe ändern. Vorschau (Worklet) und Export benutzen dieselbe Kette.
import { DeEsser, Dry, Gate, HumFilter } from './cleanup.js';
import { LATENCY, Spectral, SpectralGate } from './denoise.js';

/** Trennt Stimme und Rest ohne gelerntes Modell: Stimmen liegen meist in der Stereomitte, im Sprachbereich, und wechseln schnell; Musik und Geräusche klingen länger durch. */
export class VoiceSplit extends Spectral {
  constructor(keep, rate = 48000) {
    super(); this.keep = keep; this.floor = new Float32Array(513); this.wide = 0;
    this.band = Float32Array.from({ length: 513 }, (_, k) => { const f = (k * rate) / 1024; return Math.max(0, Math.min(1, (f - 70) / 60)) * Math.max(0, Math.min(1, (11000 - f) / 4000)); });
  }
  weigh(re, im, want) {
    const N = 1024, { floor, band } = this; let side = 0, all = 1e-9;
    for (let k = 1; k <= 512; k++) {
      const m = N - k, lr = (re[k] + re[m]) / 2, li = (im[k] - im[m]) / 2, rr = (im[k] + im[m]) / 2, ri = (re[m] - re[k]) / 2, l = lr * lr + li * li, r = rr * rr + ri * ri, p = l + r + 1e-12, same = (2 * (lr * rr + li * ri)) / p;
      side += (1 - same) * p; all += p;
      floor[k] += (p - floor[k]) * (p > floor[k] ? 0.004 : 0.12);
      const middle = Math.max(0, Math.min(1, (same - 0.55) / 0.4)), alive = Math.max(0, 1 - (1.6 * floor[k]) / p);
      // In breitem Stereo entscheidet die Mitte, bei Mono der schnelle Wechsel
      const voice = band[k] * middle * (alive * (1 - this.wide) + this.wide * (0.45 + 0.55 * alive));
      want[k] = this.keep === 'voice' ? 0.03 + 0.97 * voice : 1 - 0.94 * voice;
    }
    this.wide += (Math.min(1, (side / all) * 5) - this.wide) * 0.02; want[0] = want[1];
  }
}

/** Ändert die Tonhöhe bei gleichem Tempo: zwei Leseköpfe wandern durch einen kurzen Speicher und blenden ineinander. */
export class PitchShifter {
  constructor(semitones) { this.ratio = 2 ** (semitones / 12); this.size = 8192; this.memory = [new Float32Array(8192), new Float32Array(8192)]; this.at = 0; this.phase = 0; }
  process(channels) {
    const n = channels[0].length, out = [new Float32Array(n), new Float32Array(n)], W = 2400, step = (1 - this.ratio) / W, mask = this.size - 1;
    for (let i = 0; i < n; i++) {
      for (const c of [0, 1]) this.memory[c][this.at] = channels[c][i];
      for (const q of [this.phase, (this.phase + 0.5) % 1]) {
        const d = q * W + 2, k = Math.floor(d), f = d - k, g = 0.5 - 0.5 * Math.cos(2 * Math.PI * q);
        for (const c of [0, 1]) { const m = this.memory[c]; out[c][i] += g * (m[(this.at - k) & mask] * (1 - f) + m[(this.at - k - 1) & mask] * f); }
      }
      this.at = (this.at + 1) & mask; this.phase = (((this.phase + step) % 1) + 1) % 1;
    }
    return out;
  }
}
/** Was ein Clip an Tonbearbeitung braucht; leer, wenn nichts zu tun ist. */
export const soundNeeds = (s) => (s.denoise > 0 || s.split || s.pitch || +s.hum || s.gate > 0 || s.deess > 0 || s.dry > 0 ? { strength: s.denoise || 0, split: s.split || '', pitch: s.pitch || 0, hum: +s.hum || 0, gate: s.gate || 0, deess: s.deess || 0, dry: s.dry || 0 } : null);
export class SoundChain {
  constructor({ profile, strength, split, pitch, hum, gate, deess, dry }, rate = 48000) {
    this.stages = [hum ? new HumFilter(hum, rate) : null, strength > 0 && profile ? new SpectralGate(profile, strength) : null, dry > 0 ? new Dry(dry) : null, deess > 0 ? new DeEsser(deess, rate) : null, gate > 0 ? new Gate(gate, rate) : null, split ? new VoiceSplit(split, rate) : null, pitch ? new PitchShifter(pitch) : null].filter(Boolean);
    this.latency = (strength > 0 && profile ? LATENCY : 0) + (dry > 0 ? LATENCY : 0) + (split ? LATENCY : 0) + (pitch ? 1200 : 0);
  }
  process(channels) { return this.stages.reduce((d, s) => s.process(d), channels); }
}
