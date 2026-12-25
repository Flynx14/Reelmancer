// Rauschminderung: Frequenzen, die kaum über dem Grundrauschen liegen, werden abgesenkt.
// Links und rechts teilen sich eine komplexe Fourier-Transformation.
const N = 1024, HOP = 256;
export const LATENCY = N;
const HANN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
const COS = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N)), SIN = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N));
const REV = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 0; b < 10; b++) r |= ((i >> b) & 1) << (9 - b); return r; });

export function fft(re, im, inverse = false) {
  for (let i = 0; i < N; i++) { const j = REV[i]; if (j > i) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= N; len *= 2) {
    const half = len / 2, step = N / len;
    for (let i = 0; i < N; i += len) for (let k = 0; k < half; k++) {
      const c = COS[k * step], s = inverse ? SIN[k * step] : -SIN[k * step], a = i + k, b = a + half;
      const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
  if (inverse) for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
}
const power = (re, im, k) => { const m = (N - k) % N; return re[k] ** 2 + im[k] ** 2 + re[m] ** 2 + im[m] ** 2; };

/** Schätzt das Grundrauschen je Frequenz aus den leisesten Stellen. */
export function noiseProfile([l, r]) {
  const frames = [], count = Math.min(400, Math.floor((l.length - N) / N));
  for (let f = 0; f < count; f++) {
    const at = Math.floor((f * (l.length - N)) / count), re = new Float64Array(N), im = new Float64Array(N);
    let energy = 0;
    for (let i = 0; i < N; i++) { re[i] = l[at + i] * HANN[i]; im[i] = r[at + i] * HANN[i]; energy += re[i] ** 2 + im[i] ** 2; }
    if (energy < 1e-7) continue; // digitale Stille sagt nichts über das Rauschen
    fft(re, im); frames.push(Float32Array.from({ length: N / 2 + 1 }, (_, k) => power(re, im, k)));
  }
  const out = new Float32Array(N / 2 + 1);
  if (frames.length < 8) return out;
  for (let k = 0; k < out.length; k++) { const list = frames.map((f) => f[k]).sort((a, b) => a - b); out[k] = list[Math.floor(list.length * 0.2)] / 0.3; }
  return out;
}

/** Zerlegt den Ton in Frequenzen, gewichtet sie mit weigh(re, im, want) und setzt ihn wieder zusammen. */
export class Spectral {
  constructor() {
    this.input = [new Float32Array(N), new Float32Array(N)]; this.output = [new Float32Array(N), new Float32Array(N)];
    this.gain = new Float32Array(N / 2 + 1).fill(1); this.fill = 0;
  }
  /** Nimmt beliebig viele Samples und liefert ebenso viele, um LATENCY verzögert. */
  process(channels) {
    const n = channels[0].length, out = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) {
      for (const c of [0, 1]) { this.input[c][N - HOP + this.fill] = channels[c][i]; out[c][i] = this.output[c][this.fill]; }
      if (++this.fill === HOP) { this._frame(); this.fill = 0; }
    }
    return out;
  }
  _frame() {
    const [l, r] = this.input, re = new Float64Array(N), im = new Float64Array(N), { gain } = this;
    for (let i = 0; i < N; i++) { re[i] = l[i] * HANN[i]; im[i] = r[i] * HANN[i]; }
    fft(re, im);
    const want = new Float32Array(gain.length); this.weigh(re, im, want);
    for (let k = 0; k < want.length; k++) {
      const g = (want[Math.max(0, k - 1)] + 2 * want[k] + want[Math.min(want.length - 1, k + 1)]) / 4;
      gain[k] = g > gain[k] ? 0.3 * gain[k] + 0.7 * g : 0.8 * gain[k] + 0.2 * g;
      const m = (N - k) % N; re[k] *= gain[k]; im[k] *= gain[k];
      if (m !== k) { re[m] *= gain[k]; im[m] *= gain[k]; }
    }
    fft(re, im, true);
    [re, im].forEach((src, c) => {
      const o = this.output[c]; o.copyWithin(0, HOP); o.fill(0, N - HOP);
      for (let i = 0; i < N; i++) o[i] += (src[i] * HANN[i]) / 1.5;
      this.input[c].copyWithin(0, HOP);
    });
  }
}
export class SpectralGate extends Spectral {
  constructor(profile, strength) { super(); this.profile = profile; this.strength = strength; }
  weigh(re, im, want) {
    const low = 1 - 0.97 * this.strength;
    for (let k = 0; k < want.length; k++) want[k] = Math.max(low, 1 - (3 * this.strength * this.profile[k]) / (power(re, im, k) + 1e-12));
  }
}
