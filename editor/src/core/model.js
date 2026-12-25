// Projektmodell. Alle Zeiten sind ganze Mikrosekunden.
export const US = 1_000_000;
export const FORMAT = 'schnittwerk-projekt';
export const FORMAT_VERSION = 1;

// Zeichenebenen: höhere Zahl liegt weiter vorn. Spurreihenfolge entscheidet innerhalb der Ebene.
export const LAYER = { video: 0, effect: 10000, filter: 10000, text: 14000, audio: -1 };

export const TRACK_KINDS = ['video', 'audio', 'text', 'effect'];

let counter = 0;
export function newId(prefix = 'x') {
  const rnd = globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(16).slice(2, 10);
  return `${prefix}_${rnd}${(counter++).toString(36)}`;
}

export function createProject(name = 'Neues Projekt') {
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    id: newId('p'),
    name,
    canvas: { width: 1920, height: 1080, background: '#000000' },
    fps: 30,
    snap: true, magnet: true, linkage: true,
    materials: {},
    // Index 0 ist die Hauptspur; sie bleibt lückenlos, solange der Magnet an ist.
    tracks: [createTrack('video', { main: true })],
    markers: [],
  };
}

export function createTrack(kind, extra = {}) {
  return { id: newId('t'), kind, main: false, muted: false, hidden: false, locked: false, segments: [], ...extra };
}

export const defaultTransform = () => ({ x: 0, y: 0, scale: 1, rotation: 0, flipX: false, flipY: false, sx: 1, sy: 1 });
export const defaultAdjust = () => ({ brightness: 0, contrast: 0, saturation: 0, temperature: 0, blur: 0, vignette: 0, tint: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, brilliance: 0, sharpen: 0, clarity: 0, grain: 0, fade: 0 });

export const defaultCrop = () => ({ l: 0, t: 0, r: 0, b: 0 });
// back: eigener Hintergrund auf der Hauptspur; stab: ausgeglichene Verwacklung; eq: zehn Bänder in dB
export const defaultTextStyle = () => ({
  font: 'Segoe UI', size: 9, color: '#ffffff', bold: true, italic: false, align: 'center',
  strokeColor: '#000000', strokeWidth: 0, shadow: true, background: '', backgroundAlpha: 0.6,
  letterSpacing: 0, lineSpacing: 0.2, bend: 0, highlight: '',
  weight: 0, underline: false, strike: false, caps: '', fillAlpha: 1, wrap: 0.9, gradientAngle: 90, stroke2Color: '#ff3fa4', stroke2Width: 0,
  shadowColor: '#000000', shadowAlpha: 0.6, shadowBlur: 0.12, shadowDistance: 0.05, shadowAngle: 90, glowSize: 0.45,
  backgroundRound: 0.2, backgroundPad: 0.35, backgroundLines: false, depth: 0, depthColor: '#1d3b6e', depthAngle: 45,
});

export function createSegment(kind, fields) {
  const base = {
    id: newId('s'), kind, materialId: null,
    start: 0, duration: 3 * US, sourceStart: 0,
    speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, opacity: 1, blend: 'normal',
    transform: defaultTransform(), adjust: defaultAdjust(), crop: defaultCrop(), mask: null, chroma: null, keepPitch: true,
    effects: [], anim: { in: null, out: null, loop: null }, grade: null, lut: null, lutStrength: 1,
    curve: null, reverse: false, smooth: false, voice: '', denoise: 0, hum: '', gate: 0, deess: 0, dry: 0, split: '', pitch: 0, studio: false, eq: null, back: null, stab: null, cutout: null, filter: null, filterStrength: 1,
    transitionOut: null, keyframes: {}, linkId: null,
    // beauty: Haut und Figur; light: Lichtquelle; body: Effekt an der Person; erase: entfernte Fläche; flicker: Helligkeit je Bild; cam: Kameras eines Mehrkamera-Clips
    beauty: null, light: null, body: null, erase: null, flicker: null, enhance: 0, upscale: 0, noise: 0, motionBlur: 0, cam: null,
    off: {}, // abgeschaltete Bereiche: adjust, hsl, curves, wheels, lut, effects
  };
  if (kind === 'text') Object.assign(base, { text: 'Text', style: defaultTextStyle() });
  return { ...base, ...structuredClone(fields ?? {}) };
}

export const segEnd = (s) => s.start + s.duration;
/** Wie viel Quellmaterial das Segment verbraucht. */
export const sourceSpan = (s) => Math.round(s.duration * s.speed);

// Tempokurve: Punkte [x, Faktor] über die Länge des Segments. seg.speed bleibt das Durchschnittstempo,
// deshalb ändern Kurven weder die Dauer noch den verbrauchten Quellbereich.
function curveValue(c, x) {
  if (x <= 0) return c[0][1];
  if (x >= 1) return c.at(-1)[1];
  const i = c.findIndex((p) => p[0] > x), [x0, y0] = c[i - 1], [x1, y1] = c[i];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}
function curveArea(c, x) {
  if (x <= 0) return c[0][1] * x;
  let sum = 0;
  for (let i = 1; i < c.length; i++) {
    const [x0, y0] = c[i - 1], [x1] = c[i], to = Math.min(x, x1);
    if (to <= x0) break;
    sum += ((y0 + curveValue(c, to)) / 2) * (to - x0);
  }
  return x > 1 ? sum + c.at(-1)[1] * (x - 1) : sum;
}
/** Anteil des Quellbereichs, der beim Anteil f der Segmentlänge abgespielt ist. */
export const sourceProgress = (s, f) => (s.curve ? curveArea(s.curve, f) / curveArea(s.curve, 1) : f);
export const speedAt = (s, t) => (s.curve ? (s.speed * curveValue(s.curve, (t - s.start) / s.duration)) / curveArea(s.curve, 1) : s.speed);
export function splitCurve(c, f) {
  if (!c) return [null, null];
  const v = curveValue(c, f);
  return [[...c.filter((p) => p[0] < f).map(([x, y]) => [x / f, y]), [1, v]], [[0, v], ...c.filter((p) => p[0] > f).map(([x, y]) => [(x - f) / (1 - f), y])]];
}
/** Timeline-Zeit → Zeit in der Quelldatei. */
export function toSourceTime(s, t) {
  if (!s.curve && !s.reverse) return s.sourceStart + Math.round((t - s.start) * s.speed);
  const w = sourceProgress(s, (t - s.start) / s.duration);
  return s.sourceStart + Math.round(s.duration * s.speed * (s.reverse ? 1 - w : w));
}
/** Ergänzt Felder, die ältere Projekte noch nicht kennen. */
export function upgradeProject(p) {
  p.magnet ??= true; p.linkage ??= true; p.markers ??= [];
  for (const t of p.tracks) for (const s of t.segments) for (const [k, v] of Object.entries(createSegment(s.kind))) { if (s[k] === undefined) s[k] = v; else if (k === 'adjust' || k === 'transform' || k === 'style') s[k] = { ...v, ...s[k] }; }
  return p;
}

export function projectDuration(p) {
  let end = 0;
  for (const t of p.tracks) for (const s of t.segments) end = Math.max(end, segEnd(s));
  return end;
}

export const mainTrack = (p) => p.tracks.find((t) => t.main);

export function findSegment(p, id) {
  for (const track of p.tracks) {
    const index = track.segments.findIndex((s) => s.id === id);
    if (index >= 0) return { track, index, segment: track.segments[index] };
  }
  return null;
}

/** Rundet auf ein ganzes Bild. */
export function snapToFrame(us, fps) {
  return Math.round((Math.round((us * fps) / US) * US) / fps);
}

/** Welche sichtbaren Segmente zum Zeitpunkt t gezeichnet werden, von hinten nach vorn. */
export function visibleSegments(p, t) {
  const out = [];
  p.tracks.forEach((track, i) => {
    if (track.hidden || track.kind === 'audio') return;
    for (const s of track.segments) {
      if (t >= s.start && t < segEnd(s)) out.push({ track, segment: s, z: LAYER[track.kind] + i });
    }
  });
  return out.sort((a, b) => a.z - b.z);
}

/** Übergang, der an der Schnittkante zwischen zwei Hauptspur-Clips gerade läuft (um die Kante zentriert). */
export function activeTransition(track, t) {
  for (let i = 0; i < track.segments.length - 1; i++) {
    const a = track.segments[i], b = track.segments[i + 1];
    const tr = a.transitionOut;
    if (!tr || segEnd(a) !== b.start) continue;
    const half = Math.round(Math.min(tr.duration, a.duration, b.duration) / 2);
    const cut = segEnd(a);
    if (t >= cut - half && t < cut + half) {
      return { from: a, to: b, type: tr.type, progress: (t - (cut - half)) / (2 * half) };
    }
  }
  return null;
}

export function validateProject(p) {
  const errors = [];
  if (p?.format !== FORMAT) return ['Unbekanntes Projektformat'];
  if (p.version > FORMAT_VERSION) return ['Projekt stammt aus einer neueren Version'];
  if (p.tracks.filter((t) => t.main).length !== 1) errors.push('Genau eine Hauptspur erwartet');
  for (const track of p.tracks) {
    let prev = 0;
    for (const s of track.segments) {
      for (const k of ['start', 'duration', 'sourceStart']) if (!Number.isInteger(s[k])) errors.push(`${s.id}.${k} ist keine ganze Zahl`);
      if (s.duration <= 0) errors.push(`${s.id} hat keine Dauer`);
      if (s.start < prev) errors.push(`${s.id} überlappt`);
      if (track.main && p.magnet !== false && s.start !== prev) errors.push(`${s.id} hinterlässt eine Lücke in der Hauptspur`);
      if (s.materialId && !p.materials[s.materialId]) errors.push(`${s.id} verweist auf fehlendes Material`);
      prev = segEnd(s);
    }
  }
  return errors;
}
