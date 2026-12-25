// Tempo ändern, ohne die Tonhöhe zu ändern (WSOLA): überlappende Fenster werden im Quellton
// so verschoben, dass sie möglichst nahtlos an das vorige Fenster anschließen.
const HOP = 1024, WIN = HOP * 2, SEARCH = 640;
const RISE = Float32Array.from({ length: HOP }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / HOP));

/** Bester Startpunkt in `area` (Mono) für ein Fenster, das `target` fortsetzt. */
function bestOffset(area, target) {
  const score = (o, step) => {
    let dot = 0, energy = 1e-6;
    for (let i = 0; i < WIN; i += step) { const v = area[o + i]; dot += v * target[i]; energy += v * v; }
    return dot / Math.sqrt(energy);
  };
  let best = SEARCH, top = score(SEARCH, 4) + 1e-6;
  for (let o = 0; o <= 2 * SEARCH; o += 6) { const s = score(o, 4); if (s > top) { top = s; best = o; } }
  const mid = best;
  top = -Infinity;
  for (let o = Math.max(0, mid - 6); o <= Math.min(2 * SEARCH, mid + 6); o++) { const s = score(o, 2); if (s > top) { top = s; best = o; } }
  return best;
}
const mono = ([l, r]) => { const out = new Float32Array(l.length); for (let i = 0; i < l.length; i++) out[i] = l[i] + r[i]; return out; };

export class Stretcher {
  /** read(from, count) → Promise<[links, rechts]> in Quell-Samples, start = erstes Quell-Sample. */
  constructor({ read, start, speed, position = (k) => k * speed }) {
    Object.assign(this, { read, start, position });
    this.frame = 0; this.prev = 0; this.tail = null; this.queue = []; this.offset = 0;
  }
  async #step() {
    const ideal = this.start + Math.round(this.position(this.frame * HOP)) - HOP;
    let from = ideal;
    if (this.tail) {
      const target = mono(await this.read(this.prev + HOP, WIN));
      const area = mono(await this.read(ideal - SEARCH, WIN + 2 * SEARCH));
      from = ideal - SEARCH + bestOffset(area, target);
    }
    const [l, r] = await this.read(from, WIN);
    if (this.tail) {
      const out = [new Float32Array(HOP), new Float32Array(HOP)];
      [l, r].forEach((src, c) => { for (let i = 0; i < HOP; i++) out[c][i] = this.tail[c][i] * (1 - RISE[i]) + src[i] * RISE[i]; });
      this.queue.push(out);
    }
    this.tail = [l.slice(HOP), r.slice(HOP)];
    this.prev = from; this.frame++;
  }
  /** Liefert die nächsten n Ausgabe-Samples. */
  async pull(n) {
    const out = [new Float32Array(n), new Float32Array(n)];
    for (let done = 0; done < n;) {
      while (!this.queue.length) await this.#step();
      const block = this.queue[0], take = Math.min(n - done, HOP - this.offset);
      for (const c of [0, 1]) out[c].set(block[c].subarray(this.offset, this.offset + take), done);
      done += take; this.offset += take;
      if (this.offset === HOP) { this.queue.shift(); this.offset = 0; }
    }
    return out;
  }
}
