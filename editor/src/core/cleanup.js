// Tonreinigung in Echtzeit: Netzbrummen, leise Stellen, Zischlaute, Raumhall. Jede Stufe nimmt und liefert zwei Kanäle.
import { Spectral } from './denoise.js';

const biquad = (b0, b1, b2, a0, a1, a2) => { const c = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0], m = [[0, 0], [0, 0]]; return (ch, x) => { const s = m[ch], y = c[0] * x + s[0]; s[0] = c[1] * x - c[3] * y + s[1]; s[1] = c[2] * x - c[4] * y; return y; }; };
const notch = (f, q, rate) => { const w = (2 * Math.PI * f) / rate, k = Math.sin(w) / (2 * q), c = Math.cos(w); return biquad(1, -2 * c, 1, 1 + k, -2 * c, 1 - k); };
const highpass = (f, rate) => { const w = (2 * Math.PI * f) / rate, k = Math.sin(w) / Math.SQRT2, c = Math.cos(w); return biquad((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + k, -2 * c, 1 - k); };
const smooth = (ms, rate) => 1 - Math.exp(-1 / ((ms / 1000) * rate));

/** Netzbrummen: Grundton (50 oder 60 Hz) und sieben Obertöne schmal herausnehmen. */
export class HumFilter {
  constructor(base, rate) { this.stages = Array.from({ length: 8 }, (_, i) => notch(base * (i + 1), 12 + i * 4, rate)); }
  process(channels) { return channels.slice(0, 2).map((d, ch) => Float32Array.from(d, (x) => { for (const f of this.stages) x = f(ch, x); return x; })); }
}

/** Dämpft alles unterhalb einer Schwelle, damit Pausen still sind. Öffnet schnell, schließt weich. */
export class Gate {
  constructor(amount, rate) { this.open = 10 ** ((-62 + amount * 34) / 20); this.shut = this.open * 0.6; this.up = smooth(3, rate); this.down = smooth(140, rate); this.track = smooth(12, rate); this.hold = Math.round(rate * 0.16); this.left = 0; this.level = 0; this.gain = 0.02; }
  process(channels) {
    const [l, r] = channels, out = [new Float32Array(l.length), new Float32Array(l.length)];
    for (let i = 0; i < l.length; i++) {
      const v = Math.max(l[i] * l[i], r[i] * r[i]); this.level += (v - this.level) * (v > this.level ? this.track * 6 : this.track); const e = Math.sqrt(this.level);
      if (e > this.open) this.left = this.hold; else if (e > this.shut && this.left > 0) this.left = Math.max(this.left, 1); else if (this.left > 0) this.left--;
      const want = this.left > 0 ? 1 : 0.02; this.gain += (want - this.gain) * (want > this.gain ? this.up : this.down);
      out[0][i] = l[i] * this.gain; out[1][i] = r[i] * this.gain;
    }
    return out;
  }
}

/** Zischlaute: senkt die Höhen nur in den Augenblicken, in denen sie überwiegen. */
export class DeEsser {
  constructor(amount, rate) { this.amount = amount; this.high = highpass(5200, rate); this.high2 = highpass(5200, rate); this.fast = smooth(2, rate); this.slow = smooth(40, rate); this.hi = this.all = 1e-9; this.cut = 0; }
  process(channels) {
    const [l, r] = channels, out = [new Float32Array(l.length), new Float32Array(l.length)];
    for (let i = 0; i < l.length; i++) {
      const a = this.high2(0, this.high(0, l[i])), b = this.high2(1, this.high(1, r[i]));
      this.hi += (a * a + b * b - this.hi) * this.fast; this.all += (l[i] * l[i] + r[i] * r[i] - this.all) * this.fast;
      const x = Math.max(0, Math.min(1, (this.hi / (this.all + 1e-9) - 0.18) / 0.4)), want = this.hi > 1e-6 ? x * x * (3 - 2 * x) * this.amount : 0;
      this.cut += (want - this.cut) * (want > this.cut ? this.fast * 2 : this.slow);
      out[0][i] = l[i] - a * this.cut; out[1][i] = r[i] - b * this.cut;
    }
    return out;
  }
}

/** Raumhall mindern: Was nur noch das Ausklingen früherer Klänge ist, wird je Frequenz zurückgenommen. */
export class Dry extends Spectral {
  constructor(amount) { super(); this.amount = amount; this.tail = new Float32Array(513); this.past = Array.from({ length: 4 }, () => new Float32Array(513)); this.n = 0; }
  weigh(re, im, want) {
    const N = 1024, old = this.past[this.n % 4]; this.n++;
    for (let k = 1; k <= 512; k++) {
      const m = N - k, lr = (re[k] + re[m]) / 2, li = (im[k] - im[m]) / 2, rr = (im[k] + im[m]) / 2, ri = (re[m] - re[k]) / 2, p = lr * lr + li * li + rr * rr + ri * ri + 1e-12;
      this.tail[k] = Math.max(this.tail[k] * 0.93, old[k] * 0.5); old[k] = p;
      want[k] = Math.max(1 - 0.92 * this.amount, Math.min(1, Math.sqrt(Math.max(0, 1 - (this.amount * 1.15 * this.tail[k]) / p))));
    }
    want[0] = want[1];
  }
}
