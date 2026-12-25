// Zeichnet ein Bild des Projekts. Vorschau und Export benutzen dieselbe Funktion.
import { US, activeTransition, segEnd, toSourceTime, visibleSegments, defaultTextStyle } from '../core/model.js';
import { valueAt } from '../core/keyframes.js';
import { animationAt, glyphAt, movesGlyphs } from '../core/animation.js';
import { LIVE } from './live-stickers.js';
import { cutPerson, needsPerson, personFigure } from './cutout.js';
import { curveTable, defaultGrade, defaultWheels, wheelRgb } from '../core/color.js';
import { process } from './gl.js';
import { lutFor, pictureNow } from './media.js';

export const BLENDS = {
  normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten',
  'color-dodge': 'color-dodge', 'color-burn': 'color-burn', 'soft-light': 'soft-light', 'hard-light': 'hard-light',
};
export const BLEND_NAMES = {
  normal: 'Normal', multiply: 'Multiplizieren', screen: 'Negativ multiplizieren', overlay: 'Überlagern', darken: 'Abdunkeln', lighten: 'Aufhellen',
  'color-dodge': 'Farbig abwedeln', 'color-burn': 'Farbig nachbelichten', 'soft-light': 'Weiches Licht', 'hard-light': 'Hartes Licht',
};
// Eigene Filter als Zusatz zu den Reglern.
export const FILTERS = {
  mono: { name: 'Schwarzweiß', adjust: { saturation: -1, contrast: 0.12 } },
  warm: { name: 'Abendsonne', adjust: { temperature: 0.45, saturation: 0.12 } },
  cool: { name: 'Nordlicht', adjust: { temperature: -0.4, contrast: 0.08 } },
  punch: { name: 'Kräftig', adjust: { saturation: 0.35, contrast: 0.2 } },
  faded: { name: 'Verblasst', adjust: { contrast: -0.2, brightness: 0.08, saturation: -0.2 } },
  night: { name: 'Nacht', adjust: { brightness: -0.25, temperature: -0.3, vignette: 0.6 } },
  meadow: { name: 'Wiese', adjust: { saturation: 0.25, tint: -0.35, brilliance: 0.3 } },
  coast: { name: 'Küste', adjust: { temperature: -0.2, brightness: 0.08, highlights: -0.3, saturation: 0.2 } },
  autumn: { name: 'Herbst', adjust: { temperature: 0.35, tint: 0.15, saturation: 0.1, blacks: 0.15 } },
  crystal: { name: 'Kristall', adjust: { clarity: 0.6, sharpen: 0.3, brilliance: 0.25 } },
  cinema: { name: 'Kinosaal', adjust: { contrast: 0.15, saturation: -0.15, temperature: -0.12, shadows: -0.2, vignette: 0.35 } },
  matte: { name: 'Matt', adjust: { fade: 0.6, contrast: 0.1, saturation: -0.1 } },
  desert: { name: 'Wüste', adjust: { temperature: 0.55, contrast: 0.18, saturation: -0.2, highlights: 0.2 } },
  steel: { name: 'Stahl', adjust: { temperature: -0.35, saturation: -0.45, contrast: 0.2, clarity: 0.3 } },
  analog: { name: 'Analog', adjust: { grain: 0.45, fade: 0.35, temperature: 0.18, contrast: 0.12 } },
  seventies: { name: 'Siebziger', adjust: { temperature: 0.4, tint: 0.2, fade: 0.5, saturation: 0.1, vignette: 0.3 } },
  polaroid: { name: 'Sofortbild', adjust: { fade: 0.45, tint: -0.15, brightness: 0.1, contrast: 0.15, whites: 0.3 } },
  tape: { name: 'Kassette', adjust: { grain: 0.3, saturation: 0.3, tint: 0.3, fade: 0.25 } },
  silver: { name: 'Silber', adjust: { saturation: -1, brightness: 0.06, fade: 0.35, grain: 0.15 } },
  noir: { name: 'Film noir', adjust: { saturation: -1, contrast: 0.4, blacks: -0.4, vignette: 0.6 } },
  graphite: { name: 'Grafit', adjust: { saturation: -1, clarity: 0.7, contrast: 0.1 } },
  moon: { name: 'Mondlicht', adjust: { brightness: -0.15, temperature: -0.5, saturation: -0.25, highlights: 0.3 } },
  neonnight: { name: 'Neonnacht', adjust: { tint: 0.5, temperature: -0.25, saturation: 0.4, contrast: 0.2, brightness: -0.08 } },
  candle: { name: 'Kerzenschein', adjust: { temperature: 0.6, brightness: -0.12, vignette: 0.5 } },
  soft: { name: 'Zart', adjust: { clarity: -0.5, brightness: 0.08, highlights: 0.15, saturation: -0.08 } },
  peach: { name: 'Pfirsich', adjust: { temperature: 0.2, tint: 0.25, brightness: 0.08, clarity: -0.25 } },
};
export const TRANSITIONS = { dissolve: 'Überblenden', black: 'Über Schwarz', slide: 'Schieben', wipe: 'Wischen', zoom: 'Zoomen', white: 'Weißer Blitz', push: 'Hochschieben', circle: 'Kreisblende', split: 'Vorhang', spin: 'Drehen', blur: 'Unschärfe', blinds: 'Jalousie',
  back: 'Zurückschieben', down: 'Herunterschieben', whip: 'Reißschwenk', rotzoom: 'Drehzoom', glitch: 'Störung', mosaic: 'Mosaik', burn: 'Lichtbrand', heart: 'Herzblende', star: 'Sternblende', clock: 'Uhrzeiger', diagonal: 'Diagonale', box: 'Kastenblende', checker: 'Schachbrett', flip: 'Umdrehen', squash: 'Zusammendrücken', whirl: 'Strudel', water: 'Wasser' };

const canvases = new Map();
function scratch(name, w, h) {
  let c = canvases.get(name);
  if (!c) canvases.set(name, (c = new OffscreenCanvas(w, h)));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d');
  ctx.reset();
  return ctx;
}

export function effectiveAdjust(seg) {
  const out = { blur: 0, ...(seg.off?.adjust ? {} : seg.adjust) };
  const f = FILTERS[seg.filter]?.adjust ?? {};
  for (const [k, v] of Object.entries(f)) out[k] = Math.max(-1, Math.min(1, (out[k] ?? 0) + v * seg.filterStrength));
  return out;
}
export function filterString(a, unit) {
  const parts = [];
  if (a.brightness) parts.push(`brightness(${(1 + a.brightness * 0.8).toFixed(3)})`);
  if (a.contrast) parts.push(`contrast(${(1 + a.contrast * 0.8).toFixed(3)})`);
  if (a.saturation) parts.push(`saturate(${(1 + a.saturation).toFixed(3)})`);
  if (a.blur > 0) parts.push(`blur(${(a.blur * unit * 0.04).toFixed(2)}px)`);
  return parts.join(' ') || 'none';
}

function tint(ctx, a, w, h) {
  if (a.temperature) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.abs(a.temperature) * 0.6;
    ctx.fillStyle = a.temperature > 0 ? '#ff8a1e' : '#1e7bff';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  if (a.vignette > 0) {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) / 2);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${0.85 * a.vignette})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

const sizeOf = (f) => [f.videoWidth || f.displayWidth || f.width, f.videoHeight || f.displayHeight || f.height];

const TONES = ['tint', 'highlights', 'shadows', 'whites', 'blacks', 'brilliance', 'sharpen', 'clarity', 'grain', 'fade'];
const tonePass = (a) => (TONES.some((k) => a[k]) ? { name: 'tone', uniforms: Object.fromEntries(TONES.map((k) => [k, a[k] ?? 0])) } : null);
/** Zeichnet ein Bild mit den Reglerwerten eines Filters, für die Vorschaubilder der Bibliothek. */
export function drawLook(ctx, picture, adjust) {
  const { width: w, height: h } = ctx.canvas, tone = tonePass(adjust), [pw, ph] = sizeOf(picture), k = Math.max(w / pw, h / ph), c = scratch('look', w, h);
  c.drawImage(picture, (w - pw * k) / 2, (h - ph * k) / 2, pw * k, ph * k);
  ctx.reset(); ctx.filter = filterString({ blur: 0, ...adjust }, Math.min(w, h)); ctx.drawImage(tone ? process(c.canvas, w, h, [tone], 0) : c.canvas, 0, 0); ctx.filter = 'none'; tint(ctx, adjust, w, h);
}

/** Durchgänge auf der Grafikkarte für ein Segment. */
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
/** Helligkeitsausgleich gegen Flimmern zum Zeitpunkt local. */
export function flickerAt(seg, local) {
  const f = seg.flicker; if (!f?.t.length) return 1;
  const time = toSourceTime(seg, seg.start + local); let lo = 0, hi = f.t.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f.t[mid] <= time) lo = mid; else hi = mid; }
  return 1 + (f.gain[time >= f.t[hi] ? hi : lo] - 1) * f.strength;
}
const erased = new WeakMap(); // Fläche → gezeichnete Maske
function eraseMask(e, w, h) {
  let c = erased.get(e); if (c?.width === 512 && c.of === w / h) return c;
  c = new OffscreenCanvas(512, 512); c.of = w / h; const x = c.getContext('2d'); x.filter = 'blur(2px)'; x.lineJoin = 'round'; x.lineWidth = 512 * 0.02; x.beginPath(); for (const [a, b] of e.points) x.lineTo((a + 1) * 256, (1 - b) * 256); x.closePath(); x.fill(); x.stroke();
  erased.set(e, c); return c;
}
function gpuPasses(p, seg, frame = null, local = 0, w = 1, h = 1) {
  const passes = [], who = frame && needsPerson(seg) && (seg.beauty || seg.light || seg.body) ? personFigure(frame, seg.id, local) : null;
  if (seg.flicker) passes.push({ name: 'gain', uniforms: { gain: flickerAt(seg, local) } });
  if (seg.erase?.points && frame) { const plate = seg.erase.plate ? pictureNow(p.materials[seg.erase.plate]) : null; passes.push({ name: plate ? 'patch' : 'erase', mask: eraseMask(seg.erase, w, h), plate }); }
  if (seg.enhance > 0) passes.push({ name: 'enhance', amount: seg.enhance });
  if (who && seg.beauty) { const { smooth, white, rosy } = seg.beauty; if (smooth || white || rosy) passes.push({ name: 'beauty', mask: who.mask, uniforms: { smoothing: smooth, white, rosy } }); }
  if (seg.chroma) {
    const { color, ...uniforms } = seg.chroma, n = parseInt(color.slice(1), 16);
    passes.push({ name: 'chroma', uniforms: { ...uniforms, key: [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] } });
  }
  const off = seg.off ?? {}, tone = tonePass(effectiveAdjust(seg));
  if (tone) passes.push(tone);
  const lut = seg.lut && !off.lut ? lutFor(p.materials[seg.lut]) : null;
  if (seg.grade || lut) {
    const plain = defaultGrade(), own = seg.grade ?? plain, g = { hsl: off.hsl ? plain.hsl : own.hsl, curves: off.curves ? plain.curves : own.curves }, mix = own.wheelMix ?? 1, wheels = off.wheels ? defaultWheels() : own.wheels ?? defaultWheels();
    passes.push({ name: 'grade', table: curveTable(g.curves), lut, uniforms: { bands: g.hsl.flat(), wheels: wheels.flatMap((w) => wheelRgb(w).map((v) => v * mix)), lutMix: lut ? seg.lutStrength : 0 } });
  }
  if (who && seg.light) { const { x, y, power, dark, color } = seg.light; passes.push({ name: 'light', mask: who.mask, uniforms: { lx: x, ly: y, power, dark, tone: rgb(color) } }); }
  if (who && seg.body) passes.push({ name: seg.body.type, amount: seg.body.amount, mask: who.mask, uniforms: { tone: rgb(seg.body.color) } });
  if (who?.box && seg.beauty && (seg.beauty.slim || seg.beauty.tall || seg.beauty.head)) { const b = who.box; passes.push({ name: 'shape', uniforms: { cx: b.x, wide: b.half, top: b.top, bottom: b.bottom, hx: b.headX, hy: b.headY, hr: b.headR, slim: seg.beauty.slim, tall: seg.beauty.tall, head: seg.beauty.head } }); }
  if (!off.effects) for (const e of seg.effects ?? []) passes.push({ name: e.type, amount: e.amount });
  return passes;
}

function place(ctx, seg, local, w, h) {
  const a = animationAt(seg, local), x = valueAt(seg, 'x', local) + a.x, y = valueAt(seg, 'y', local) + a.y;
  // -1…+1 vom Mittelpunkt aus, +y zeigt nach oben
  ctx.translate(w / 2 + (x * w) / 2, h / 2 - (y * h) / 2);
  ctx.rotate(((valueAt(seg, 'rotation', local) + a.rotation) * Math.PI) / 180);
  const s = valueAt(seg, 'scale', local) * a.scale;
  ctx.scale(s * a.sx * (seg.transform.sx ?? 1) * (seg.transform.flipX ? -1 : 1), s * a.sy * (seg.transform.sy ?? 1) * (seg.transform.flipY ? -1 : 1));
}

/** Maske in Bildkoordinaten: x/y von -1 bis +1 um die Mitte (oben positiv), w/h als Anteil, feather 0 bis 1. */
export const MASKS = { rect: 'Rechteck', circle: 'Kreis', half: 'Linie', band: 'Streifen', heart: 'Herz', star: 'Stern', pen: 'Stift', text: 'Text' };
function maskShape(m, w, h) {
  const c = scratch('shape', w, h);
  const soft = m.feather * Math.min(m.w * w, m.h * h) * 0.25;
  if (soft > 0.2) c.filter = `blur(${soft.toFixed(2)}px)`;
  c.beginPath();
  const mw = m.w * w, mh = m.h * h, far = 3 * (w + h);
  c.translate(w / 2 + (m.x * w) / 2, h / 2 - (m.y * h) / 2); c.rotate(((m.rotation ?? 0) * Math.PI) / 180);
  if (m.shape === 'half') c.rect(-far, 0, 2 * far, far);
  else if (m.shape === 'band') c.rect(-far, -mh / 2, 2 * far, mh);
  else if (m.shape === 'pen') { const k = [w / 2 * m.w, h / 2 * m.h]; (m.points ?? []).forEach(([x, y]) => c.lineTo(x * k[0], -y * k[1])); c.closePath(); }
  else if (m.shape === 'text') {
    const lines = String(m.text || 'TEXT').split('\n'); c.font = '900 100px "Segoe UI",sans-serif'; const wide = Math.max(...lines.map((l) => c.measureText(l).width), 1), s = Math.min(mw / wide, mh / (lines.length * 105));
    c.scale(s, s); c.textAlign = 'center'; c.textBaseline = 'middle'; lines.forEach((l, i) => c.fillText(l, 0, (i - (lines.length - 1) / 2) * 105));
    return c.canvas;
  } else if (m.shape === 'circle' || m.shape === 'rect') shapePath(c, m.shape, mw, mh, m.round ?? 0);
  else shapePath(c, m.shape, mw, mh);
  c.fill();
  return c.canvas;
}

/** Umriss einer Form um den Nullpunkt. */
export function shapePath(c, type, w, h, round = 0) {
  const x = w / 2, y = h / 2;
  if (type === 'circle') c.ellipse(0, 0, x, y, 0, 0, 2 * Math.PI);
  else if (type === 'heart') { c.moveTo(0, y); c.bezierCurveTo(-x * 1.5, 0, -x, -y * 1.35, 0, -y * 0.45); c.bezierCurveTo(x, -y * 1.35, x * 1.5, 0, 0, y); }
  else if (type === 'star') { for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.42 : 1, t = (i * Math.PI) / 5; c.lineTo(Math.sin(t) * r * x, -Math.cos(t) * r * y); } c.closePath(); }
  else if (type === 'arrow') for (const [a, b] of [[-1, -0.3], [0.2, -0.3], [0.2, -1], [1, 0], [0.2, 1], [0.2, 0.3], [-1, 0.3]]) c.lineTo(a * x, b * y);
  else if (type === 'bubble') { c.roundRect(-x, -y, w, h * 0.78, Math.min(w, h) * 0.18); c.moveTo(-x * 0.5, y * 0.55); c.lineTo(-x * 0.62, y); c.lineTo(-x * 0.1, y * 0.55); }
  else if (type === 'line') c.rect(-x, -h * 0.04, w, h * 0.08);
  else if (type === 'check') for (const [a, b] of [[-1, 0.1], [-0.7, -0.2], [-0.3, 0.25], [0.7, -0.8], [1, -0.5], [-0.3, 0.9]]) c.lineTo(a * x, b * y);
  else if (type === 'cross') for (const [a, b] of [[-1, -0.7], [-0.7, -1], [0, -0.3], [0.7, -1], [1, -0.7], [0.3, 0], [1, 0.7], [0.7, 1], [0, 0.3], [-0.7, 1], [-1, 0.7], [-0.3, 0]]) c.lineTo(a * x, b * y);
  else c.roundRect(-x, -y, w, h, (round * Math.min(w, h)) / 2);
}
export const SHAPES = { arrow: 'Pfeil', bubble: 'Sprechblase', rect: 'Rechteck', circle: 'Kreis', star: 'Stern', heart: 'Herz', check: 'Haken', cross: 'Kreuz', line: 'Linie' };

/** Entrauschtes Bild. Folgen zwei Bilder aufeinander, hilft das vorige mit; gemerkt wird es je Clip und Größe. */
const calmed = new Map();
function quietFrame(p, seg, frame, local, w, h) {
  const key = `${p.id}|${seg.id}|${w}x${h}`, step = 1.6 * (US / (p.fps ?? 30)); let e = calmed.get(key);
  if (!e || e.amount !== seg.noise) { e = { amount: seg.noise, at: null, now: new OffscreenCanvas(w, h), before: new OffscreenCanvas(w, h), linked: false }; calmed.set(key, e); if (calmed.size > 6) calmed.delete(calmed.keys().next().value); }
  if (e.at !== local) { [e.now, e.before] = [e.before, e.now]; e.linked = e.at != null && local > e.at && local - e.at <= step; e.at = local; }
  const out = process(frame, w, h, [{ name: 'quiet', amount: seg.noise }, ...(e.linked ? [{ name: 'calm', amount: seg.noise, plate: e.before }] : [])], local / US), x = e.now.getContext('2d');
  x.globalCompositeOperation = 'copy'; x.drawImage(out, 0, 0); return e.now;
}
function drawPicture(ctx, seg, frame, local, w, h, p) {
  const [fw, fh] = sizeOf(frame);
  if (!fw || !fh) return;
  const fit = Math.min(w / fw, h / fh);
  const adjust = effectiveAdjust(seg);
  let picture = frame, pw = fw, ph = fh;
  if (seg.cutout) { const k = Math.min(1, fit * Math.max(0.05, valueAt(seg, 'scale', local))); frame = picture = cutPerson(frame, Math.max(1, Math.round(fw * k)), Math.max(1, Math.round(fh * k)), seg.cutout); [pw, ph] = sizeOf(picture); }
  if (seg.noise > 0) frame = picture = quietFrame(p, seg, frame, local, fw, fh);
  const passes = gpuPasses(p, seg, frame, local, fw, fh), grow = seg.upscale > 1 ? Math.min(seg.upscale, fit * Math.max(0.05, valueAt(seg, 'scale', local))) : 1;
  if (grow > 1.05) passes.unshift({ name: 'upscale', uniforms: { from: [fw, fh] } }, { name: 'crisp', amount: 0.55, uniforms: { reach: Math.min(2, Math.max(1, grow * 0.6)) } });
  if (passes.length) {
    // Beim Verbessern wird erst vergrößert und dann geschärft, höchstens auf das Doppelte
    const k = Math.min(Math.max(seg.enhance > 0 ? 2 : 1, seg.upscale || 1), fit * Math.max(0.05, valueAt(seg, 'scale', local)));
    pw = Math.max(1, Math.round(fw * k)); ph = Math.max(1, Math.round(fh * k));
    picture = process(frame, pw, ph, passes, local / US);
  }
  if (adjust.temperature || adjust.vignette > 0) {
    pw = Math.max(1, Math.round(fw * fit)); ph = Math.max(1, Math.round(fh * fit));
    const c = scratch('tint', pw, ph);
    c.drawImage(picture, 0, 0, pw, ph);
    // Nur auf die Bildfläche wirken lassen, Transparenz bleibt erhalten
    const mask = scratch('mask', pw, ph);
    mask.drawImage(c.canvas, 0, 0);
    tint(c, adjust, pw, ph);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(mask.canvas, 0, 0);
    picture = c.canvas;
  }
  if (seg.mask) {
    const k = Math.min(1, fit * Math.max(0.05, valueAt(seg, 'scale', local)));
    const mw = Math.max(1, Math.round(fw * k)), mh = Math.max(1, Math.round(fh * k));
    const c = scratch('masked', mw, mh);
    c.drawImage(picture, 0, 0, mw, mh);
    c.globalCompositeOperation = seg.mask.invert ? 'destination-out' : 'destination-in';
    c.drawImage(maskShape(seg.mask, mw, mh), 0, 0);
    picture = c.canvas; pw = mw; ph = mh;
  }
  const crop = seg.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const cw = 1 - crop.l - crop.r, ch = 1 - crop.t - crop.b;
  if (cw <= 0 || ch <= 0) return;
  const anim = animationAt(seg, local), [sx, sy, zoom] = steadyAt(seg, local); // Verwacklung: der gezeigte Ausschnitt wandert gegen die Kamerabewegung
  const put = (c, at) => { place(c, seg, at, w, h); c.drawImage(picture, (crop.l + (cw * (1 - 1 / zoom)) / 2 - (sx * cw) / zoom) * pw, (crop.t + (ch * (1 - 1 / zoom)) / 2 - (sy * ch) / zoom) * ph, (cw * pw) / zoom, (ch * ph) / zoom, (crop.l - 0.5) * fw * fit, (crop.t - 0.5) * fh * fit, cw * fw * fit, ch * fh * fit); };
  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, valueAt(seg, 'opacity', local) * visualFade(seg, local) * anim.alpha));
  ctx.globalCompositeOperation = BLENDS[seg.blend] ?? 'source-over';
  ctx.filter = filterString({ ...adjust, blur: adjust.blur + anim.blur }, Math.min(w, h));
  const steps = blurSteps(seg, local, p.fps ?? 30, w, h);
  if (steps.length > 1) {
    // Bewegungsunschärfe: mehrere Stellungen innerhalb der Belichtungszeit zu gleichen Teilen übereinander
    const sum = scratch('motion', w, h); sum.globalCompositeOperation = 'lighter';
    for (const at of steps) { sum.save(); sum.globalAlpha = 1 / steps.length; put(sum, at); sum.restore(); }
    ctx.drawImage(sum.canvas, 0, 0);
  } else put(ctx, local);
  ctx.restore();
}
/** Zeitpunkte für die Bewegungsunschärfe; nur einer, wenn der Clip gerade stillsteht. */
export function blurSteps(seg, local, fps, w, h) {
  if (!(seg.motionBlur > 0)) return [local];
  const span = (US / fps) * seg.motionBlur * 1.6, clamp = (t) => Math.max(0, Math.min(seg.duration - 1, t)), a = clamp(local - span / 2), b = clamp(local + span / 2);
  const state = (t) => { const q = animationAt(seg, t), s = valueAt(seg, 'scale', t) * q.scale; return [((valueAt(seg, 'x', t) + q.x) * w) / 2, ((valueAt(seg, 'y', t) + q.y) * h) / 2, (s * Math.max(w, h)) / 2, ((valueAt(seg, 'rotation', t) + q.rotation) * Math.PI * Math.max(w, h)) / 360]; }, p = state(a), q = state(b), far = Math.max(...p.map((v, i) => Math.abs(v - q[i])));
  if (far < 1.5) return [local];
  const n = Math.max(3, Math.min(24, Math.ceil(far / 5))); return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/** Gegenbewegung zur Verwacklung zum Zeitpunkt local: [x, y, Vergrößerung]. */
export function steadyAt(seg, local) {
  const b = seg.stab; if (!b?.path?.t.length) return [0, 0, 1];
  const time = toSourceTime(seg, seg.start + local), { t } = b.path; let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= time) lo = mid; else hi = mid; }
  const i = time >= t[hi] ? hi : lo; return [b.dx[i], b.dy[i], b.zoom];
}
/** Punkt der Leinwand → Anteil im Quellbild eines Clips, und zurück. */
export function toPicture(seg, material, local, px, py, w, h) {
  const v = (k) => valueAt(seg, k, local), a = (-v('rotation') * Math.PI) / 180, dx = px - w / 2 - (v('x') * w) / 2, dy = py - h / 2 + (v('y') * h) / 2, fit = Math.min(w / material.width, h / material.height), s = v('scale'), tr = seg.transform;
  return [(dx * Math.cos(a) - dy * Math.sin(a)) / (s * (tr.sx ?? 1) * (tr.flipX ? -1 : 1) * material.width * fit) + 0.5, (dx * Math.sin(a) + dy * Math.cos(a)) / (s * (tr.sy ?? 1) * (tr.flipY ? -1 : 1) * material.height * fit) + 0.5];
}
export function fromPicture(seg, material, local, u, q, w, h) {
  const v = (k) => valueAt(seg, k, local), a = (v('rotation') * Math.PI) / 180, fit = Math.min(w / material.width, h / material.height), s = v('scale'), tr = seg.transform;
  const dx = (u - 0.5) * material.width * fit * s * (tr.sx ?? 1) * (tr.flipX ? -1 : 1), dy = (q - 0.5) * material.height * fit * s * (tr.sy ?? 1) * (tr.flipY ? -1 : 1);
  return [w / 2 + (v('x') * w) / 2 + dx * Math.cos(a) - dy * Math.sin(a), h / 2 - (v('y') * h) / 2 + dx * Math.sin(a) + dy * Math.cos(a)];
}

// Ein-/Ausblenden wirkt bei Text und Überlagerungen aufs Bild; bei Clips mit Ton nur auf den Ton.
function visualFade(seg, local) {
  if (seg.kind !== 'text' && seg.kind !== 'image') return 1;
  const a = seg.fadeIn > 0 ? local / seg.fadeIn : 1, b = seg.fadeOut > 0 ? (seg.duration - local) / seg.fadeOut : 1;
  return Math.max(0, Math.min(1, a, b));
}

export const textPixels = (size, w, h) => (size * Math.min(w, h)) / 150;

const STYLE = defaultTextStyle();
const CAPS = { upper: (x) => x.toLocaleUpperCase('de-DE'), lower: (x) => x.toLocaleLowerCase('de-DE'), title: (x) => x.replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('de-DE')) };
export function layoutText(ctx, seg, w, h) {
  const st = { ...STYLE, ...seg.style }, px = textPixels(st.size, w, h);
  ctx.fontVariantCaps = st.caps === 'small' ? 'small-caps' : 'normal';
  ctx.font = `${st.italic ? 'italic ' : ''}${st.weight || (st.bold ? 700 : 400)} ${px}px "${String(st.font).replace(/["\\]/g, '')}", "Segoe UI", sans-serif`;
  if (st.caps === 'small') ctx.fontVariantCaps = 'small-caps';
  ctx.letterSpacing = `${st.letterSpacing * px}px`;
  const max = w * Math.max(0.1, st.wrap), lines = [];
  for (const para of (CAPS[st.caps] ?? ((x) => x))(String(seg.text)).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  const lineHeight = px * (1.15 + st.lineSpacing);
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
  return { px, lines, lineHeight, width, height: lineHeight * lines.length };
}

export function drawText(ctx, seg, local, w, h) {
  const st = { ...STYLE, ...seg.style }, anim = animationAt(seg, local);
  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, valueAt(seg, 'opacity', local) * visualFade(seg, local) * anim.alpha));
  if (anim.blur) ctx.filter = `blur(${(anim.blur * Math.min(w, h) * 0.04).toFixed(2)}px)`;
  ctx.globalCompositeOperation = BLENDS[seg.blend] ?? 'source-over';
  place(ctx, seg, local, w, h);
  if (seg.shape) {
    const k = Math.min(w, h) / 1000;
    if (LIVE[seg.shape.type]) { ctx.scale(k, k); LIVE[seg.shape.type].draw(ctx, local / US, seg.shape.w, seg.shape.h, st.color, seg.duration / US); ctx.restore(); return; }
    ctx.beginPath(); shapePath(ctx, seg.shape.type, seg.shape.w * k, seg.shape.h * k, seg.shape.round);
    ctx.lineJoin = 'round';
    if (st.shadow) { ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 18 * k; ctx.shadowOffsetY = 6 * k; }
    if (st.strokeWidth > 0) { ctx.strokeStyle = st.strokeColor; ctx.lineWidth = st.strokeWidth * 40 * k; ctx.stroke(); ctx.shadowColor = 'transparent'; }
    ctx.fillStyle = st.color; ctx.fill(); ctx.restore();
    return;
  }
  const box = layoutText(ctx, seg, w, h);
  let left = anim.reveal < 1 ? Math.floor(box.lines.join('').length * anim.reveal) : Infinity; // Schreibmaschine
  if (st.background && !st.bend) {
    ctx.save();
    ctx.globalAlpha *= st.backgroundAlpha;
    ctx.fillStyle = st.background;
    const pad = box.px * st.backgroundPad, round = (hh) => Math.min(box.px * st.backgroundRound * 2.5, hh / 2) * (st.backgroundRound <= 0 ? 0 : 1);
    ctx.beginPath();
    if (st.backgroundLines) box.lines.forEach((l, i) => { if (!l.trim()) return; const lw = ctx.measureText(l).width, lx = st.align === 'left' ? -box.width / 2 : st.align === 'right' ? box.width / 2 - lw : -lw / 2, hh = box.px * 1.1 + pad, y = (i + 0.5) * box.lineHeight - box.height / 2 - hh / 2; ctx.roundRect(lx - pad, y, lw + 2 * pad, hh, round(hh)); });
    else ctx.roundRect(-box.width / 2 - pad, -box.height / 2 - pad / 2, box.width + 2 * pad, box.height + pad, round(box.height + pad));
    ctx.fill();
    ctx.restore();
  }
  ctx.textAlign = st.align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const x = st.align === 'left' ? -box.width / 2 : st.align === 'right' ? box.width / 2 : 0;
  const turn = (deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)], [sx, sy] = turn(st.shadowAngle), shade = /^#[0-9a-f]{6}$/i.test(st.shadowColor) ? `${st.shadowColor}${Math.round(Math.max(0, Math.min(1, st.shadowAlpha)) * 255).toString(16).padStart(2, '0')}` : 'rgba(0,0,0,.6)';
  const throwShadow = () => { ctx.shadowColor = shade; ctx.shadowBlur = box.px * st.shadowBlur; ctx.shadowOffsetX = box.px * st.shadowDistance * sx; ctx.shadowOffsetY = box.px * st.shadowDistance * sy; }, noShadow = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = ctx.shadowOffsetX = ctx.shadowOffsetY = 0; };
  /** Zeichnet ein Stück Text: Tiefe, Leuchten, Schatten, Außenkontur, Kontur, Füllung, Striche. */
  const paint = (text, x, y, own, wide) => {
    const bars = st.underline || st.strike ? (put) => { const m = wide ?? ctx.measureText(text).width, x0 = ctx.textAlign === 'left' ? x : ctx.textAlign === 'right' ? x - m : x - m / 2, d = Math.max(1, box.px * 0.065); if (st.underline) put(x0, y + box.px * 0.44, m, d); if (st.strike) put(x0, y + box.px * 0.02, m, d); } : null;
    const line = (color, width) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.strokeText(text, x, y); bars?.((...r) => ctx.strokeRect(...r)); noShadow(); };
    if (st.shadow && !st.glow) throwShadow();
    if (st.depth > 0) { const n = Math.max(2, Math.min(40, Math.round(box.px * st.depth * 0.35))), [dx, dy] = turn(st.depthAngle), step = (box.px * st.depth * 0.35) / n; ctx.fillStyle = st.depthColor; for (let i = n; i > 0; i--) { ctx.fillText(text, x + dx * step * i, y + dy * step * i); if (i === n) noShadow(); } }
    if (st.glow) { ctx.shadowColor = st.glow; ctx.shadowBlur = box.px * st.glowSize; ctx.fillStyle = st.glow; ctx.fillText(text, x, y); ctx.fillText(text, x, y); }
    if (st.stroke2Width > 0) line(st.stroke2Color, (st.stroke2Width + st.strokeWidth) * box.px * 0.25);
    if (st.strokeWidth > 0) line(st.strokeColor, st.strokeWidth * box.px * 0.25);
    if (st.fillAlpha <= 0) return noShadow();
    ctx.save(); ctx.globalAlpha *= st.fillAlpha;
    ctx.fillStyle = own ?? st.color;
    if (st.color2 && !own) {
      const m = wide ?? ctx.measureText(text).width, cx = ctx.textAlign === 'left' ? x + m / 2 : ctx.textAlign === 'right' ? x - m / 2 : x, [gx, gy] = turn(st.gradientAngle), r = (Math.abs(gx) * m + Math.abs(gy) * box.px) / 2;
      const g = ctx.createLinearGradient(cx - gx * r, y - gy * r, cx + gx * r, y + gy * r); g.addColorStop(0.1, st.color); g.addColorStop(0.9, st.color2); ctx.fillStyle = g;
    }
    ctx.fillText(text, x, y); bars?.((...r) => ctx.fillRect(...r)); ctx.restore();
  };
  if (st.bend || st.highlight || movesGlyphs(seg)) {
    drawGlyphs(ctx, seg, box, local, left, paint); ctx.restore();
    return;
  }
  box.lines.forEach((full, i) => {
    const line = full.slice(0, left); left -= full.length;
    if (!line) return;
    // Beim Tippen bleibt der Zeilenanfang stehen
    const shift = line.length < full.length && st.align !== 'left' ? (ctx.measureText(line).width - ctx.measureText(full).width) * (st.align === 'center' ? 0.5 : 1) : 0;
    const y = (i + 0.5) * box.lineHeight - box.height / 2;
    ctx.save(); ctx.translate(shift, 0);
    paint(line, x, y);
    ctx.restore();
  });
  ctx.restore();
}

/** Welches Wort gerade gesprochen wird: gemessene Zeiten, sonst nach Wortlänge verteilt. */
export function wordAt(seg, local) {
  const words = String(seg.text).split(/\s+/).filter(Boolean);
  if (seg.words?.length === words.length) { let hit = -1; seg.words.forEach(([a], i) => { if (local >= a) hit = i; }); return hit; }
  const total = words.reduce((n, x) => n + x.length + 1, 0); let at = 0;
  for (let i = 0; i < words.length; i++) { at += words[i].length + 1; if (local < (seg.duration * at) / total) return i; }
  return words.length - 1;
}
const letters = new Intl.Segmenter('de', { granularity: 'grapheme' });
/** Text Buchstabe für Buchstabe: gebogen, einzeln bewegt oder mit hervorgehobenem Wort. */
function drawGlyphs(ctx, seg, box, local, left, paint) {
  const st = { ...STYLE, ...seg.style }, lines = box.lines.map((l) => [...letters.segment(l)].map((x) => x.segment)), n = lines.reduce((s, l) => s + l.length, 0), words = String(seg.text).split(/\s+/).filter(Boolean).length, active = st.highlight ? wordAt(seg, local) : -1;
  ctx.textAlign = 'center'; let i = 0, word = -1;
  // Bogen: der ganze Text liegt auf einem Kreis, dessen Umfang zur Breite passt
  const angle = ((st.bend || 0) / 100) * Math.PI * 1.5, radius = angle ? box.width / angle : 0;
  lines.forEach((line, row) => {
    const width = ctx.measureText(line.join('')).width, x0 = st.align === 'left' ? -box.width / 2 : st.align === 'right' ? box.width / 2 - width : -width / 2, y = (row + 0.5) * box.lineHeight - box.height / 2; let text = '', gap = true;
    for (const ch of line) {
      const a = ctx.measureText(text).width; text += ch; const b = ctx.measureText(text).width, x = x0 + (a + b) / 2;
      if (/^\s$/.test(ch)) { gap = true; i++; continue; }
      if (gap) { word++; gap = false; }
      const g = glyphAt(seg, local, i, n, word, words, row, lines.length); i++;
      if (g.cursor && i <= left && (local / 400000) % 2 < 1.4) { ctx.fillStyle = st.color; ctx.fillRect(g.alpha > 0 ? x0 + b + box.px * 0.05 : x0 + a, y - box.px * 0.5, box.px * 0.07, box.px); }
      if (i > left || g.alpha <= 0 || g.scale <= 0) continue;
      ctx.save(); ctx.globalAlpha *= Math.min(1, g.alpha);
      if (radius) { const q = x / radius, r = radius - y; ctx.translate(Math.sin(q) * r, radius - Math.cos(q) * r); ctx.rotate(q); } else ctx.translate(x, y);
      ctx.translate(g.x * box.px, g.y * box.px); ctx.rotate((g.rotation * Math.PI) / 180); ctx.scale(g.scale * g.sx, g.scale); ctx.letterSpacing = '0px'; if (g.blur > 0.005) ctx.filter = `blur(${(g.blur * box.px).toFixed(1)}px)`;
      paint(g.char ?? ch, 0, 0, word === active ? st.highlight : g.hue != null ? `hsl(${g.hue} 90% 62%)` : g.second > 0 ? `color-mix(in srgb,${st.color2 || '#ffd400'} ${Math.round(g.second * 100)}%,${st.color})` : null, b - a);
      if (g.light > 0.02) { ctx.globalAlpha *= g.light; ctx.shadowColor = '#fff'; ctx.shadowBlur = box.px * 0.4; ctx.fillStyle = '#fff'; ctx.fillText(ch, 0, 0); }
      ctx.restore();
    }
    gap = true;
  });
}

function applyEffect(ctx, seg, local, w, h, p) {
  const adjust = effectiveAdjust(seg), passes = gpuPasses(p, { ...seg, chroma: null });
  const c = scratch('effect', w, h);
  c.filter = filterString(adjust, Math.min(w, h));
  c.drawImage(passes.length ? process(ctx.canvas, w, h, passes, local / US) : ctx.canvas, 0, 0);
  c.filter = 'none';
  tint(c, adjust, w, h);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, valueAt(seg, 'opacity', local) * animationAt(seg, local).alpha));
  ctx.drawImage(c.canvas, 0, 0);
  ctx.restore();
}

function drawTransition(ctx, tr, t, frameFor, w, h, project) {
  const layer = (seg, name) => {
    const c = scratch(name, w, h);
    const frame = frameFor(seg, t);
    if (frame) drawPicture(c, seg, frame, Math.max(0, Math.min(seg.duration, t - seg.start)), w, h, project);
    return c.canvas;
  };
  mixFrames(ctx, tr.type, tr.progress, layer(tr.from, 'from'), layer(tr.to, 'to'), w, h);
}
/** Mischt zwei Bilder zu einem Übergangsbild; p läuft von 0 bis 1. */
export function mixFrames(ctx, type, p, a, b, w, h) {
  const tr = { type }, k = 1 - Math.abs(1 - 2 * p), now = p < 0.5 ? a : b, ease = p * p * (3 - 2 * p), size = Math.hypot(w, h);
  const reveal = (draw) => { ctx.drawImage(a, 0, 0); ctx.beginPath(); draw(); ctx.clip(); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.drawImage(b, 0, 0); };
  ctx.save();
  if (type === 'back') { ctx.drawImage(a, ease * w, 0); ctx.drawImage(b, (ease - 1) * w, 0); }
  else if (type === 'down') { ctx.drawImage(a, 0, ease * h); ctx.drawImage(b, 0, (ease - 1) * h); }
  else if (type === 'whip') for (let i = 0; i < 10; i++) { const x = -ease * w + (i - 4.5) * k * w * 0.018; ctx.globalAlpha = 1 / (i + 1); ctx.drawImage(a, x, 0); ctx.drawImage(b, x + w, 0); }
  else if (type === 'rotzoom') { const s = 1 + k * 1.6; ctx.translate(w / 2, h / 2); ctx.rotate((p < 0.5 ? k : -k) * 0.5); ctx.scale(s, s); ctx.drawImage(now, -w / 2, -h / 2); }
  else if (type === 'glitch') ctx.drawImage(process(now, w, h, [{ name: 'glitch', amount: k * 1.6 }, { name: 'rgb', amount: k }], p * 3), 0, 0);
  else if (type === 'mosaic') ctx.drawImage(process(now, w, h, [{ name: 'pixel', amount: k * 1.3 }], 0), 0, 0);
  else if (type === 'whirl') ctx.drawImage(process(now, w, h, [{ name: 'swirl', amount: k * 1.5 }], 0), 0, 0);
  else if (type === 'water' || type === 'burn') {
    const c = scratch('mix', w, h); c.drawImage(a, 0, 0); c.globalAlpha = ease; c.drawImage(b, 0, 0);
    ctx.drawImage(process(c.canvas, w, h, type === 'water' ? [{ name: 'ripple', amount: k * 2.5 }] : [{ name: 'leak', amount: k }, { name: 'glow', amount: k }], type === 'water' ? p * 2 : 1 + p * 2), 0, 0);
  } else if (type === 'heart' || type === 'star') reveal(() => { if (p > 0.97) return ctx.rect(0, 0, w, h); ctx.save(); ctx.translate(w / 2, h / 2); shapePath(ctx, type, p ** 1.5 * size * 3.4, p ** 1.5 * size * 3.4); ctx.restore(); });
  else if (type === 'clock') reveal(() => { ctx.moveTo(w / 2, h / 2); ctx.arc(w / 2, h / 2, size, -Math.PI / 2, -Math.PI / 2 + p * 2 * Math.PI); ctx.closePath(); });
  else if (type === 'diagonal') reveal(() => { const d = p * (w + h); ctx.moveTo(0, 0); ctx.lineTo(d, 0); ctx.lineTo(0, d); ctx.closePath(); });
  else if (type === 'box') reveal(() => ctx.rect((w - w * ease) / 2, (h - h * ease) / 2, w * ease, h * ease));
  else if (type === 'checker') reveal(() => { const n = 8, m = Math.max(2, Math.round((n * h) / w)); for (let x = 0; x < n; x++) for (let y = 0; y < m; y++) { const f = Math.max(0, Math.min(1, p * 2 - ((x + y) % 2))); if (f) ctx.rect((x * w) / n, (y * h) / m, Math.ceil((w / n) * f), Math.ceil(h / m)); } });
  else if (type === 'flip') { const s = Math.max(0.001, 1 - k); ctx.translate(w / 2, 0); ctx.scale(s, 1); ctx.drawImage(now, -w / 2, 0); }
  else if (type === 'squash') { ctx.drawImage(a, 0, 0, w * (1 - ease), h); ctx.drawImage(b, w * (1 - ease), 0, w * ease, h); }
  else if (tr.type === 'black') {
    ctx.globalAlpha = Math.abs(1 - 2 * p);
    ctx.drawImage(p < 0.5 ? a : b, 0, 0);
  } else if (tr.type === 'slide') {
    const e = p * p * (3 - 2 * p);
    ctx.drawImage(a, -e * w, 0); ctx.drawImage(b, (1 - e) * w, 0);
  } else if (tr.type === 'wipe') {
    ctx.drawImage(a, 0, 0);
    ctx.beginPath(); ctx.rect(0, 0, p * w, h); ctx.clip();
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(b, 0, 0);
  } else if (tr.type === 'zoom') {
    const zoom = (img, s, alpha) => { ctx.globalAlpha = alpha; ctx.drawImage(img, (w - w * s) / 2, (h - h * s) / 2, w * s, h * s); };
    zoom(a, 1 + p, 1); zoom(b, 2 - p, p);
  } else if (tr.type === 'white') {
    ctx.drawImage(p < 0.5 ? a : b, 0, 0); ctx.globalAlpha = 1 - Math.abs(1 - 2 * p); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  } else if (tr.type === 'push') {
    const e = p * p * (3 - 2 * p); ctx.drawImage(a, 0, -e * h); ctx.drawImage(b, 0, (1 - e) * h);
  } else if (tr.type === 'circle' || tr.type === 'blinds') {
    ctx.drawImage(a, 0, 0); ctx.beginPath();
    if (tr.type === 'circle') ctx.arc(w / 2, h / 2, (p * Math.hypot(w, h)) / 2, 0, 2 * Math.PI); else for (let i = 0; i < 8; i++) ctx.rect((i * w) / 8, 0, (p * w) / 8, h);
    ctx.clip(); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.drawImage(b, 0, 0);
  } else if (tr.type === 'split') {
    const e = p * p * (3 - 2 * p) * (w / 2); ctx.drawImage(b, 0, 0);
    ctx.drawImage(a, 0, 0, w / 2, h, -e, 0, w / 2, h); ctx.drawImage(a, w / 2, 0, w / 2, h, w / 2 + e, 0, w / 2, h);
  } else if (tr.type === 'spin') {
    const k = p < 0.5 ? p * 2 : 2 - p * 2, s = 1 - 0.7 * k; ctx.translate(w / 2, h / 2); ctx.rotate((p < 0.5 ? k : -k) * Math.PI); ctx.scale(s, s); ctx.drawImage(p < 0.5 ? a : b, -w / 2, -h / 2);
  } else if (tr.type === 'blur') {
    ctx.filter = `blur(${((1 - Math.abs(1 - 2 * p)) * Math.min(w, h) * 0.05).toFixed(2)}px)`; ctx.drawImage(a, 0, 0); ctx.globalAlpha = p; ctx.drawImage(b, 0, 0);
  } else {
    ctx.drawImage(a, 0, 0); ctx.globalAlpha = p; ctx.drawImage(b, 0, 0);
  }
  ctx.restore();
}

/** Segmente, die für Zeitpunkt t ein Bild brauchen (bei Übergängen beide Seiten). */
export function neededPictures(p, t) {
  const out = visibleSegments(p, t).map((v) => v.segment);
  for (const track of p.tracks) {
    if (!track.main || track.hidden) continue;
    const tr = activeTransition(track, t);
    if (tr) for (const s of [tr.from, tr.to]) if (!out.includes(s)) out.push(s);
  }
  return out.filter((s) => s.kind === 'video' || s.kind === 'image');
}

export function drawFrame(ctx, p, t, frameFor) {
  const { width: w, height: h } = ctx.canvas;
  ctx.reset();
  ctx.fillStyle = p.canvas.background;
  ctx.fillRect(0, 0, w, h);
  for (const { track, segment } of visibleSegments(p, t)) {
    const local = t - segment.start;
    if (segment.kind === 'text') drawText(ctx, segment, local, w, h);
    else if (segment.kind === 'effect') applyEffect(ctx, segment, local, w, h, p);
    else {
      const tr = track.main ? activeTransition(track, t) : null;
      const own = track.main ? segment.back : null;
      if (own?.type === 'color') { ctx.fillStyle = own.color; ctx.fillRect(0, 0, w, h); }
      if (track.main && (own ? own.type === 'blur' : p.canvas.fill === 'blur')) {
        // Leere Ränder mit dem unscharfen, vergrößerten Bild füllen
        const back = frameFor(tr && tr.progress < 0.5 ? tr.from : tr ? tr.to : segment, t);
        if (back) {
          const [fw, fh] = sizeOf(back), sw = Math.max(1, Math.round(w / 12)), sh = Math.max(1, Math.round(h / 12)), k = Math.max(sw / fw, sh / fh) * 1.15, c = scratch('back', sw, sh);
          c.filter = `blur(${(Math.min(sw, sh) * 0.05).toFixed(1)}px) brightness(.7)`; c.drawImage(back, (sw - fw * k) / 2, (sh - fh * k) / 2, fw * k, fh * k);
          ctx.imageSmoothingQuality = 'high'; ctx.drawImage(c.canvas, 0, 0, w, h);
        }
      }
      if (tr) drawTransition(ctx, tr, t, frameFor, w, h, p);
      else { const frame = frameFor(segment, t); if (frame) drawPicture(ctx, segment, frame, local, w, h, p); }
    }
  }
}

/** Lautstärke eines Segments an Timeline-Zeit t inklusive Blenden und Keyframes. */
export function gainAt(seg, t) {
  const local = t - seg.start;
  if (local < 0 || t > segEnd(seg)) return 0;
  const a = seg.fadeIn > 0 ? local / seg.fadeIn : 1, b = seg.fadeOut > 0 ? (seg.duration - local) / seg.fadeOut : 1;
  return Math.max(0, valueAt(seg, 'volume', local) * Math.max(0, Math.min(1, a, b)));
}
export const seconds = (us) => us / US;

/** Umriss eines Segments auf der Leinwand (Bildpunkte, Drehung in Grad) für das Anfassen in der Vorschau. */
export function segmentBox(ctx, seg, material, t, w, h) {
  const local = Math.max(0, Math.min(seg.duration, t - seg.start)), k = valueAt(seg, 'scale', local), rotation = valueAt(seg, 'rotation', local);
  let bw, bh, ox = 0, oy = 0;
  if (seg.shape) { const u = Math.min(w, h) / 1000; bw = seg.shape.w * u; bh = seg.shape.h * u; }
  else if (seg.kind === 'text') { ctx.save(); const b = layoutText(ctx, seg, w, h); ctx.restore(); bw = b.width + b.px * 0.7; bh = b.height + b.px * 0.35; if (seg.style.bend) { const q = (Math.abs(seg.style.bend) / 100) * Math.PI * 1.5, r = b.width / q, sag = r * (1 - Math.cos(q / 2)); oy = (Math.sign(seg.style.bend) * sag) / 2; bh += sag; bw = Math.max(b.px * 1.5, q > Math.PI ? 2 * r : 2 * r * Math.sin(q / 2)) + b.px; } }
  else {
    if (!material?.width) return null;
    const fit = Math.min(w / material.width, h / material.height), { l, t: top, r, b } = seg.crop;
    bw = (1 - l - r) * material.width * fit; bh = (1 - top - b) * material.height * fit;
    ox = ((l - r) / 2) * material.width * fit * (seg.transform.flipX ? -1 : 1); oy = ((top - b) / 2) * material.height * fit;
  }
  const a = (rotation * Math.PI) / 180, x = ox * k * (seg.transform.sx ?? 1), y = oy * k * (seg.transform.sy ?? 1);
  bw *= seg.transform.sx ?? 1; bh *= seg.transform.sy ?? 1;
  return { x: w / 2 + (valueAt(seg, 'x', local) * w) / 2 + x * Math.cos(a) - y * Math.sin(a), y: h / 2 - (valueAt(seg, 'y', local) * h) / 2 + x * Math.sin(a) + y * Math.cos(a), w: bw * k, h: bh * k, rotation };
}
