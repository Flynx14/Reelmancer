// Tondarstellung in der Timeline: feine Wellenform, Lautstärkelinie und Griffe zum Ein- und Ausblenden.
import { US, toSourceTime } from './core/model.js';
import { gainAt } from './engine/compositor.js';
import { fineWaveform } from './engine/media.js';

export const HEIGHTS = { klein: 40, mittel: 60, groß: 92 };
export const STYLES = { spiegel: 'Gespiegelt', boden: 'Vom Boden aus', balken: 'Balken' };
const CAP = 16; // Höhe der Namenszeile
export const TOP_GAIN = 2; // oberes Ende der Lautstärkelinie: 200 %

/** Leise Stellen bleiben sichtbar, laute behalten ihre Spitzen. */
export const lift = (v) => Math.min(1, v) ** 0.72;

/** Höchster Wert und mittlere Lautheit eines Abschnitts der Quelle in Sekunden. */
export function range(w, from, to) {
  const a = Math.max(0, Math.floor(Math.min(from, to) * w.rate)), b = Math.min(w.peak.length, Math.max(a + 1, Math.ceil(Math.max(from, to) * w.rate)));
  let peak = 0, sum = 0;
  for (let i = a; i < b; i++) { if (w.peak[i] > peak) peak = w.peak[i]; sum += w.power[i]; }
  return [peak, b > a ? Math.sqrt(sum / (b - a)) : 0];
}

/** Zeichnet die Wellenform eines Clips so, wie er klingt: mit Lautstärke, Keyframes und Blenden. */
export function drawWave(canvas, w, s, { style = 'spiegel', height, colors, top = CAP } = {}) {
  const ctx = canvas.getContext('2d'), W = canvas.width, H = height - top - 2, mid = style === 'spiegel' ? top + H / 2 : height - 2, half = style === 'spiegel' ? H / 2 : H, step = style === 'balken' ? 4 : 1, bar = style === 'balken' ? 3 : 1;
  ctx.clearRect(0, 0, W, height);
  const at = (x) => s.start + (x / W) * s.duration, src = (x) => toSourceTime(s, at(x)) / US;
  if (style === 'spiegel') { ctx.fillStyle = colors.axis; ctx.fillRect(0, Math.round(mid), W, 1); }
  for (let x = 0; x < W; x += step) {
    const gain = gainAt(s, Math.min(s.start + s.duration - 1, at(x + step / 2))), [peak, rms] = range(w, src(x), src(Math.min(W, x + step))), p = lift(peak * gain) * half, r = lift(rms * gain) * half;
    const put = (v, color) => { ctx.fillStyle = color; if (style === 'spiegel') ctx.fillRect(x, mid - v, bar, Math.max(1, v * 2)); else ctx.fillRect(x, mid - v, bar, Math.max(1, v)); };
    put(p, peak * gain >= 0.995 ? colors.clip : colors.peak); put(r, colors.body);
  }
}

/** Abstand der Lautstärkelinie von der Oberkante. */
export const lineY = (volume, height) => CAP + (height - CAP - 4) * (1 - Math.min(TOP_GAIN, volume) / TOP_GAIN);
export const volumeAt = (y, height) => Math.max(0, Math.min(TOP_GAIN, (1 - (y - CAP) / (height - CAP - 4)) * TOP_GAIN));

const cssColor = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();
/** Füllt ein Clip-Element: Wellenform, Blenden, Lautstärkelinie, Griffe. */
export function dressAudio(el, s, m, w, { height, style, h }) {
  const c = document.createElement('canvas'); c.width = Math.min(12000, Math.ceil(w)); c.height = height; c.style.width = `${w}px`; el.append(c);
  const body = document.body, colors = { axis: cssColor(body, '--wave-axis'), peak: cssColor(body, '--wave-peak'), body: cssColor(body, '--wave-body'), clip: cssColor(body, '--wave-clip') };
  fineWaveform(m).then((data) => drawWave(c, data, s, { style, height, colors })).catch(() => { el.classList.add('nowave'); });
  if (w < 26) return;
  const px = (t) => (t / s.duration) * w;
  if (s.fadeIn > 0 || s.fadeOut > 0) {
    const f = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); f.setAttribute('class', 'fades'); f.setAttribute('width', w); f.setAttribute('height', height);
    const poly = (points) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); p.setAttribute('points', points); f.append(p); };
    if (s.fadeIn > 0) poly(`0,${height} 0,${CAP} ${px(s.fadeIn)},${CAP} 0,${height}`);
    if (s.fadeOut > 0) poly(`${w},${height} ${w},${CAP} ${w - px(s.fadeOut)},${CAP} ${w},${height}`);
    el.append(f);
  }
  if (!s.keyframes.volume?.length) { const line = h('div', { class: 'vol', title: 'Lautstärke: nach oben oder unten ziehen' }); line.style.top = `${lineY(s.volume, height) - 4}px`; el.append(line); }
  for (const [k, x] of [['fadeIn', px(s.fadeIn)], ['fadeOut', w - px(s.fadeOut)]]) { const d = h('div', { class: `fade ${k}`, title: k === 'fadeIn' ? 'Einblenden: nach innen ziehen' : 'Ausblenden: nach innen ziehen' }); d.style.left = `${Math.max(10, Math.min(w - 10, x))}px`; el.append(d); }
}
