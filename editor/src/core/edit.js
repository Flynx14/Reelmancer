// Schnittoperationen. Jede Funktion verändert das übergebene Projekt; History kümmert sich um Rückgängig.
import { US, createSegment, createTrack, findSegment, mainTrack, segEnd, sourceProgress, sourceSpan, splitCurve, toSourceTime } from './model.js';
import { splitKeyframes } from './keyframes.js';

export const MIN_DURATION = Math.round(US / 30);
const trackKindFor = (segKind) => (segKind === 'image' ? 'video' : segKind);

/** Hauptspur mit Magnet: Clips liegen immer lückenlos. */
const packed = (p, track) => track.main && p.magnet !== false;
/** Schiebt die Hauptspur zusammen. Ohne Magnet bleiben Lücken, nur Überlappungen rücken nach rechts. */
export function packMain(p) {
  const list = mainTrack(p).segments, free = p.magnet === false;
  if (free) list.sort((a, b) => a.start - b.start);
  let t = 0;
  for (const s of list) { s.start = free ? Math.max(t, s.start) : t; t = segEnd(s); }
}
/** Reiht einen Clip zur Zeit t in die Hauptspur ein (null: ans Ende). */
function putMain(p, seg, t) {
  const list = mainTrack(p).segments;
  seg.start = Math.max(0, Math.round(t ?? (list.length ? segEnd(list.at(-1)) : 0)));
  list.splice(t == null ? list.length : mainInsertIndex(p, t), 0, seg);
  packMain(p);
}

/** Verknüpfung: Was über einem Hauptspur-Clip beginnt, wandert mit ihm mit. */
export function withLinkage(p, fn) {
  const before = new Map(mainTrack(p).segments.map((s) => [s.id, s.start])), tied = [];
  for (const track of p.tracks) if (!track.main && !track.locked) for (const s of track.segments) {
    const owner = mainTrack(p).segments.find((m) => s.start >= m.start && s.start < segEnd(m));
    if (owner) tied.push([s.id, s.start, owner.id]);
  }
  const result = fn(p), now = new Map(mainTrack(p).segments.map((s) => [s.id, s.start])), moves = [];
  for (const [id, start, owner] of tied) {
    const hit = findSegment(p, id), by = (now.get(owner) ?? NaN) - before.get(owner);
    if (hit && !hit.track.main && hit.segment.start === start && by) moves.push([hit.track, hit.segment, start + by]);
  }
  for (const [track, s] of moves) track.segments.splice(track.segments.indexOf(s), 1);
  for (const [track, s, start] of moves) { s.start = Math.max(0, start); insertSorted(hasRoom(track, s.start, s.duration) ? track : trackFor(p, track.kind, s.start, s.duration), s); }
  p.tracks = p.tracks.filter((t) => t.segments.length || !moves.some(([m]) => m === t));
  return result;
}

export function hasRoom(track, start, duration, ignoreId = null) {
  return !track.segments.some((s) => s.id !== ignoreId && start < segEnd(s) && s.start < start + duration);
}

function insertSorted(track, seg) {
  track.segments.push(seg);
  track.segments.sort((a, b) => a.start - b.start);
}

/** Erste passende Nebenspur mit Platz, sonst eine neue. */
export function trackFor(p, kind, start, duration, ignoreId = null) {
  const free = p.tracks.find((t) => t.kind === kind && !t.main && !t.locked && hasRoom(t, start, duration, ignoreId));
  if (free) return free;
  const track = createTrack(kind);
  p.tracks.push(track);
  return track;
}

/** Position in der Hauptspur, an der ein Clip mit Start t eingereiht wird. */
export function mainInsertIndex(p, t, ignoreId = null) {
  const list = mainTrack(p).segments.filter((s) => s.id !== ignoreId);
  const i = list.findIndex((s) => t < s.start + s.duration / 2);
  return i < 0 ? list.length : i;
}

export function addMaterial(p, material) {
  const known = Object.values(p.materials).find((m) => m.path && m.path === material.path);
  if (known) return known;
  p.materials[material.id] = material;
  return material;
}

export function addClip(p, material, { start = null, overlay = false, still = 3 * US } = {}) {
  const kind = material.kind;
  const seg = createSegment(kind, { materialId: material.id, duration: kind === 'image' ? still : material.duration });
  if ((kind === 'video' || kind === 'image') && !overlay) {
    putMain(p, seg, start);
  } else {
    seg.start = Math.max(0, start ?? 0);
    insertSorted(trackFor(p, trackKindFor(kind), seg.start, seg.duration), seg);
  }
  return seg;
}

export function addText(p, start, fields = {}) {
  const seg = createSegment('text', { start: Math.max(0, start), ...fields });
  insertSorted(trackFor(p, 'text', seg.start, seg.duration), seg);
  return seg;
}

/** Segment verschieben. Ziel „Hauptspur“ ordnet um, Nebenspuren behalten Lücken. */
export function moveSegment(p, id, start, targetTrackId = null) {
  const hit = findSegment(p, id);
  if (!hit) return null;
  const { track, segment } = hit;
  const kind = trackKindFor(segment.kind);
  let target = targetTrackId ? p.tracks.find((t) => t.id === targetTrackId) : track;
  if (!target || target.kind !== kind || target.locked) target = track;
  start = Math.max(0, Math.round(start));
  track.segments.splice(hit.index, 1);
  if (target.main) {
    putMain(p, segment, start);
  } else {
    segment.start = start;
    segment.transitionOut = null;
    if (!hasRoom(target, start, segment.duration)) target = trackFor(p, kind, start, segment.duration);
    insertSorted(target, segment);
  }
  packMain(p);
  return segment;
}

/** Neue Überlagerungsspur für ein Segment (Bild-in-Bild). */
export function moveToNewTrack(p, id, start) {
  const hit = findSegment(p, id);
  if (!hit) return null;
  const target = createTrack(trackKindFor(hit.segment.kind));
  p.tracks.push(target);
  return moveSegment(p, id, start, target.id);
}

/** Kante ziehen: edge 'start' oder 'end', delta in Mikrosekunden. */
export function trimSegment(p, id, edge, delta) {
  const hit = findSegment(p, id);
  if (!hit) return null;
  const { track, segment: s, index } = hit;
  const material = p.materials[s.materialId];
  const limited = s.kind === 'video' || s.kind === 'audio';
  delta = Math.round(delta);
  if (edge === 'start') {
    delta = Math.min(delta, s.duration - MIN_DURATION);
    const room = s.reverse ? (material?.duration ?? 0) - s.sourceStart - sourceSpan(s) : s.sourceStart;
    if (limited) delta = Math.max(delta, -Math.floor(Math.max(0, room) / s.speed));
    if (!packed(p, track)) {
      const prev = track.segments[index - 1];
      delta = Math.max(delta, (prev ? segEnd(prev) : 0) - s.start);
      s.start += delta;
    }
    if (limited && !s.reverse) s.sourceStart = Math.max(0, s.sourceStart + Math.round(delta * s.speed));
    s.duration -= delta;
    shiftKeyframes(s, -delta);
  } else {
    delta = Math.max(delta, MIN_DURATION - s.duration);
    if (limited && material) {
      delta = Math.min(delta, s.reverse ? Math.floor(s.sourceStart / s.speed) : Math.floor((material.duration - s.sourceStart) / s.speed) - s.duration);
    }
    if (!packed(p, track)) {
      const next = track.segments[index + 1];
      if (next) delta = Math.min(delta, next.start - segEnd(s));
    }
    s.duration += delta;
    if (limited && s.reverse) s.sourceStart = Math.max(0, s.sourceStart - Math.round(delta * s.speed));
  }
  packMain(p);
  return s;
}

function shiftKeyframes(s, by) {
  for (const list of Object.values(s.keyframes)) for (const k of list) k.time += by;
}

/** Teilt ein Segment an Timeline-Zeit t. Liefert den rechten Teil oder null. */
export function splitSegment(p, id, t) {
  const hit = findSegment(p, id);
  if (!hit) return null;
  const { track, segment: s, index } = hit;
  const at = Math.round(t) - s.start;
  if (at < MIN_DURATION || s.duration - at < MIN_DURATION) return null;
  const right = createSegment(s.kind, { ...structuredClone(s), id: undefined });
  right.id = createSegment(s.kind).id;
  right.start = s.start + at;
  right.duration = s.duration - at;
  if (s.kind === 'video' || s.kind === 'audio') {
    const f = at / s.duration, w = sourceProgress(s, f), span = s.duration * s.speed, cut = toSourceTime(s, s.start + at);
    if (s.reverse) s.sourceStart = cut; else right.sourceStart = cut;
    if (s.curve) { right.speed = (span * (1 - w)) / right.duration; s.speed = (span * w) / at; [s.curve, right.curve] = splitCurve(s.curve, f); }
  }
  s.anim.out = null; right.anim.in = null; if (s.words) { s.words = null; right.words = null; }
  [s.keyframes, right.keyframes] = splitKeyframes(s, at);
  right.fadeIn = 0; s.fadeOut = 0; s.transitionOut = null;
  s.duration = at;
  track.segments.splice(index + 1, 0, right);
  return right;
}

export function removeSegment(p, id) {
  const hit = findSegment(p, id);
  if (!hit) return false;
  hit.track.segments.splice(hit.index, 1);
  if (hit.track.main && hit.index > 0 && hit.index === hit.track.segments.length) {
    hit.track.segments[hit.index - 1].transitionOut = null;
  }
  if (!hit.track.main && !hit.track.segments.length) p.tracks = p.tracks.filter((t) => t !== hit.track);
  packMain(p);
  return true;
}

export function setSpeed(p, id, speed) {
  const hit = findSegment(p, id);
  if (!hit || !(speed >= 0.1 && speed <= 100)) return null;
  const { track, segment: s, index } = hit;
  const span = sourceSpan(s);
  const oldDuration = s.duration;
  s.speed = speed;
  s.duration = Math.max(MIN_DURATION, Math.round(span / speed));
  const ratio = s.duration / oldDuration;
  for (const list of Object.values(s.keyframes)) for (const k of list) k.time = Math.round(k.time * ratio);
  const next = track.segments[index + 1];
  if (!track.main && next && segEnd(s) > next.start) {
    track.segments.splice(index, 1);
    insertSorted(trackFor(p, track.kind, s.start, s.duration), s);
  }
  packMain(p);
  return s;
}

export function duplicateSegment(p, id) {
  const hit = findSegment(p, id);
  if (!hit) return null;
  const copy = { ...structuredClone(hit.segment), id: createSegment(hit.segment.kind).id, transitionOut: null };
  delete copy.group;
  if (hit.track.main) { copy.start = segEnd(hit.segment); hit.track.segments.splice(hit.index + 1, 0, copy); packMain(p); }
  else { copy.start = segEnd(hit.segment); insertSorted(trackFor(p, hit.track.kind, copy.start, copy.duration), copy); }
  return copy;
}

/** Ton vom Video lösen: eigenes Audiosegment, das Video wird stumm. */
export function detachAudio(p, id) {
  const hit = findSegment(p, id);
  const s = hit?.segment;
  if (s?.kind !== 'video' || !p.materials[s.materialId]?.hasAudio || s.volume === 0) return null;
  const audio = createSegment('audio', {
    materialId: s.materialId, start: s.start, duration: s.duration, sourceStart: s.sourceStart,
    speed: s.speed, keepPitch: s.keepPitch, curve: s.curve, reverse: s.reverse, voice: s.voice, denoise: s.denoise, hum: s.hum, gate: s.gate, deess: s.deess, dry: s.dry, split: s.split, pitch: s.pitch, studio: s.studio, eq: s.eq, volume: s.volume, fadeIn: s.fadeIn, fadeOut: s.fadeOut,
    keyframes: s.keyframes.volume ? { volume: s.keyframes.volume } : {},
  });
  s.volume = 0; delete s.keyframes.volume;
  insertSorted(trackFor(p, 'audio', audio.start, audio.duration), audio);
  return audio;
}

/** Tauscht die Datei eines Clips und behält alle Einstellungen. Ist die neue Datei kürzer, wird der Clip kürzer. */
export function replaceMedia(p, id, material) {
  const s = findSegment(p, id)?.segment, still = material.kind === 'image';
  if (!s || (s.kind === 'audio') !== (material.kind === 'audio')) return null;
  if (s.kind !== 'audio') s.kind = material.kind;
  s.materialId = material.id; s.sourceStart = 0; s.stab = null; s.flicker = null; s.cam = null; if (s.erase?.plate) s.erase = null;
  if (still) { s.speed = 1; s.curve = null; s.reverse = false; } else s.duration = Math.min(s.duration, Math.max(MIN_DURATION, Math.floor(material.duration / s.speed)));
  packMain(p);
  return s;
}
/** Teilt einen Clip an mehreren Timeline-Zeiten. Liefert die Zahl der Schnitte. */
export function splitAt(p, id, times) { let n = 0; for (const t of [...times].sort((a, b) => b - a)) if (splitSegment(p, id, t)) n++; return n; }

/** Quellzeiten eines Clips als Timeline-Zeiten; außerhalb liegende fallen weg. */
export function sourceToTimeline(s, times) {
  const out = [];
  for (const q of times) {
    if (q < s.sourceStart || q > s.sourceStart + sourceSpan(s)) continue;
    let lo = s.start, hi = segEnd(s); // toSourceTime ist monoton, deshalb reicht Halbieren
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (toSourceTime(s, mid) < q !== s.reverse) lo = mid; else hi = mid; }
    out.push(hi);
  }
  return out.sort((a, b) => a - b);
}
/** Pausen ab einer halben Sekunde, mit etwas Luft an den Rändern. peaks: 50 Werte je Sekunde. */
export function silentRanges(peaks, s, { min = 500000, pad = 100000 } = {}) {
  const loud = Math.max(...Array.from({ length: Math.ceil(peaks.length / 5000) }, (_, i) => Math.max(...peaks.subarray(i * 5000, (i + 1) * 5000)))), limit = Math.max(0.01, loud * 0.06);
  const out = [], step = 20000;
  let from = null;
  for (let t = s.start; t <= segEnd(s); t += step) {
    const quiet = t < segEnd(s) && (peaks[Math.floor(toSourceTime(s, t) / 20000)] ?? 0) < limit;
    if (quiet) from ??= t;
    else if (from != null) { const a = from === s.start ? from : from + pad, b = t >= segEnd(s) - step ? segEnd(s) : t - pad; if (t - from >= min && b > a) out.push([a, b]); from = null; }
  }
  if (from != null && segEnd(s) - from >= min) out.push([from === s.start ? from : from + pad, segEnd(s)]);
  return out;
}
/** Schneidet Bereiche aus einem Segment. Auf Nebenspuren rücken die Reste desselben Clips auf. */
export function cutRanges(p, id, ranges) {
  const hit = findSegment(p, id), total = ranges.reduce((n, [a, b]) => n + b - a, 0);
  if (!hit || hit.segment.duration - total < MIN_DURATION) return 0;
  let n = 0;
  for (const [a, b] of [...ranges].reverse()) {
    const s = findSegment(p, id).segment, tail = b < segEnd(s) - MIN_DURATION ? splitSegment(p, id, b) : null;
    if (a <= s.start + MIN_DURATION) {
      if (!tail) continue;
      // Anfang fällt weg: der hintere Teil übernimmt
      const at = s.start; hit.track.segments.splice(hit.track.segments.indexOf(s), 1);
      if (!packed(p, hit.track)) shiftFrom(hit.track, tail, at - tail.start);
      n++; break;
    }
    const middle = splitSegment(p, id, a);
    if (!middle) continue;
    hit.track.segments.splice(hit.track.segments.indexOf(middle), 1);
    if (tail && !packed(p, hit.track)) shiftFrom(hit.track, tail, a - b);
    n++;
  }
  packMain(p);
  return n;
}
function shiftFrom(track, seg, by) {
  let end = null;
  for (const s of track.segments.slice(track.segments.indexOf(seg))) { if (end != null && s.start !== end) break; end = segEnd(s); s.start += by; }
}
/** Standbild an Timeline-Zeit t einsetzen; auf Nebenspuren liegt es auf einer eigenen Spur. */
export function insertStill(p, id, t, material, duration = 2 * US) {
  const { track, segment: s } = findSegment(p, id);
  const seg = createSegment('image', { materialId: material.id, duration, ...structuredClone({ transform: s.transform, crop: s.crop, adjust: s.adjust, filter: s.filter, filterStrength: s.filterStrength, mask: s.mask, chroma: s.chroma, grade: s.grade, lut: s.lut, lutStrength: s.lutStrength, off: s.off, blend: s.blend, opacity: s.opacity, effects: s.effects, beauty: s.beauty, light: s.light, body: s.body, erase: s.erase, enhance: s.enhance, cutout: s.cutout }) });
  if (track.main) {
    const right = splitSegment(p, id, t), index = track.segments.indexOf(s);
    seg.start = t; if (right && !packed(p, track)) right.start += duration;
    track.segments.splice(right || t - s.start >= s.duration / 2 ? index + 1 : index, 0, seg);
    packMain(p);
  } else { seg.start = t; insertSorted(trackFor(p, 'video', t, duration), seg); }
  return seg;
}
export function pasteSegment(p, { segment, main, kind, material, lut }, start) {
  for (const m of [material, lut]) if (m) p.materials[m.id] ??= m;
  const copy = { ...structuredClone(segment), id: createSegment(segment.kind).id, transitionOut: null };
  delete copy.group;
  if (main) putMain(p, copy, start);
  else { copy.start = start; insertSorted(trackFor(p, kind, start, copy.duration), copy); }
  return copy;
}
export function pasteLook(to, from) {
  const keys = ['adjust', 'filter', 'filterStrength', 'effects', 'anim', 'grade', 'lut', 'lutStrength', 'off', 'blend', 'opacity', 'voice', 'denoise', 'hum', 'gate', 'deess', 'dry', 'split', 'pitch', 'studio', 'eq', 'beauty', 'light', 'body', 'enhance', 'upscale', 'noise', 'motionBlur', 'volume', ...(to.kind === 'text' && from.kind === 'text' ? ['style'] : []), ...(from.kind !== 'audio' && to.kind !== 'audio' ? ['transform'] : []), ...(from.chroma ? ['chroma'] : []), ...(from.mask ? ['mask'] : [])];
  for (const k of keys) to[k] = structuredClone(from[k]);
}

export function setTransition(p, id, type, duration = US / 2) {
  const hit = findSegment(p, id);
  if (!hit?.track.main || hit.track.segments[hit.index + 1]?.start !== segEnd(hit.segment)) return false;
  hit.segment.transitionOut = type ? { type, duration: Math.round(duration) } : null;
  return true;
}

/** Rastet t an Kanten, Abspielkopf und Null ein, wenn näher als tolerance. */
export function snapTime(p, t, tolerance, { ignoreId = null, playhead = null } = {}) {
  const points = [0, ...p.markers];
  if (playhead != null) points.push(playhead);
  for (const tr of p.tracks) for (const s of tr.segments) if (s.id !== ignoreId) points.push(s.start, segEnd(s));
  let best = t, dist = tolerance;
  for (const q of points) if (Math.abs(q - t) < dist) { dist = Math.abs(q - t); best = q; }
  return best;
}

/** Rückgängig/Wiederholen über Schnappschüsse; gleiche mergeKeys fassen Ziehbewegungen zusammen. */
export class History {
  constructor(project, limit = 200) { this.project = project; this.limit = limit; this.past = []; this.future = []; this.mergeKey = null; }
  apply(fn, mergeKey = null) {
    const before = structuredClone(this.project);
    const result = fn(this.project);
    if (JSON.stringify(before) === JSON.stringify(this.project)) return result;
    if (!(mergeKey && mergeKey === this.mergeKey)) {
      this.past.push(before);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.mergeKey = mergeKey;
    this.future = [];
    return result;
  }
  undo() { return this.#step(this.past, this.future); }
  redo() { return this.#step(this.future, this.past); }
  #step(from, to) {
    if (!from.length) return false;
    to.push(this.project);
    this.project = from.pop();
    this.mergeKey = null;
    return true;
  }
}
