// Verbundclips: mehrere Clips als ein Clip. Das Material trägt ein eigenes kleines Projekt (canvas, fps, tracks);
// die Mediendateien bleiben in der gemeinsamen Materialliste des Hauptprojekts.
import { createSegment, createTrack, findSegment, mainTrack, newId, projectDuration, segEnd } from './model.js';
import { hasRoom, packMain, trackFor } from './edit.js';

/** Das innere Projekt eines Verbundclips mit den Materialien des äußeren. */
export const nestedProject = (p, material) => ({ ...material.compound, materials: p.materials });

/** Alle Material-Ids, die das Projekt braucht, auch in Verbundclips. */
export function usedMaterials(p, out = new Set()) {
  for (const t of p.tracks) for (const s of t.segments) for (const id of [s.materialId, s.lut, s.erase?.plate, ...(s.cam?.angles.map((a) => a.materialId) ?? [])]) {
    if (!id || out.has(id)) continue;
    out.add(id);
    const m = p.materials[id];
    if (m?.compound) usedMaterials(nestedProject(p, m), out);
  }
  return out;
}

const loud = (p) => p.tracks.some((t) => !t.muted && t.segments.some((s) => (s.kind === 'video' || s.kind === 'audio') && p.materials[s.materialId]?.hasAudio && (s.volume > 0 || s.keyframes.volume)));

/** Trägt das innere Projekt ins Material ein. Der neue Pfad sorgt dafür, dass Vorschaubilder und Ton neu entstehen. */
export function setCompound(p, material, inner) {
  const { canvas, fps, tracks, markers, magnet, snap, linkage } = inner;
  material.compound = structuredClone({ canvas, fps, tracks, markers: markers ?? [], magnet, snap, linkage });
  material.path = `verbund:${newId('v')}`;
  Object.assign(material, { duration: projectDuration(inner), width: canvas.width, height: canvas.height, hasAudio: loud({ tracks, materials: p.materials }) });
  return material;
}

/** Fasst die gewählten Clips zusammen. Liefert den neuen Clip. */
export function makeCompound(p, ids, name) {
  const base = Math.min(...ids.map((id) => findSegment(p, id).segment.start)), tracks = [], main = mainTrack(p), at = main.segments.findIndex((s) => ids.includes(s.id));
  for (const t of p.tracks) {
    const segments = t.segments.filter((s) => ids.includes(s.id)).map((s) => ({ ...structuredClone(s), start: s.start - base }));
    if (segments.length || t.main) tracks.push({ ...createTrack(t.kind), main: t.main, muted: t.muted, hidden: t.hidden, segments });
    t.segments = t.segments.filter((s) => !ids.includes(s.id));
  }
  for (const s of tracks[0].segments) delete s.group;
  let end = 0; const gapless = tracks.find((t) => t.main).segments.every((s) => { const fits = s.start === end; end = segEnd(s); return fits; });
  // Durchsichtiger Hintergrund, damit der Verbundclip auch über anderen Bildern liegen kann
  const inner = { canvas: { ...p.canvas, background: 'transparent', fill: at >= 0 ? p.canvas.fill : '' }, fps: p.fps, tracks, markers: [], magnet: gapless && p.magnet !== false, snap: true, linkage: true };
  const material = setCompound(p, { id: newId('m'), kind: 'video', name }, { ...inner, materials: p.materials });
  p.materials[material.id] = material;
  const seg = createSegment('video', { materialId: material.id, start: base, duration: material.duration });
  if (at >= 0) { main.segments.splice(at, 0, seg); packMain(p); } else { const t = trackFor(p, 'video', base, seg.duration); t.segments.push(seg); t.segments.sort((a, b) => a.start - b.start); }
  const last = main.segments.at(-1); if (last) last.transitionOut = null;
  p.tracks = p.tracks.filter((t) => t.main || t.segments.length);
  return seg;
}

/** Löst einen Verbundclip wieder auf. Geht nur bei unverändertem Tempo; Ränder werden mitgekürzt. */
export function breakCompound(p, id) {
  const { track, segment: s } = findSegment(p, id), inner = p.materials[s.materialId]?.compound;
  if (!inner || s.speed !== 1 || s.curve || s.reverse) return null;
  const out = [], from = s.sourceStart, to = from + s.duration, index = track.segments.indexOf(s);
  track.segments.splice(index, 1);
  const rest = [];
  for (const t of inner.tracks) for (const old of t.segments) {
    const a = Math.max(from, old.start), b = Math.min(to, segEnd(old));
    if (b <= a) continue;
    const x = { ...structuredClone(old), id: createSegment(old.kind).id, start: s.start + a - from, duration: b - a };
    if (!x.reverse && !x.curve) x.sourceStart += Math.round((a - old.start) * x.speed);
    for (const list of Object.values(x.keyframes)) for (const k of list) k.time -= a - old.start;
    if (b < segEnd(old)) x.transitionOut = null;
    out.push(x.id); rest.push([t, x]);
  }
  const mains = rest.filter(([t]) => t.main).map(([, x]) => x);
  if (track.main) { track.segments.splice(index, 0, ...mains); packMain(p); }
  for (const [t, x] of rest) {
    if (track.main && t.main) continue;
    const to = hasRoom(track, x.start, x.duration) && track.kind === t.kind && !track.main ? track : trackFor(p, t.kind, x.start, x.duration);
    to.segments.push(x); to.segments.sort((a, b) => a.start - b.start);
  }
  p.tracks = p.tracks.filter((t) => t.main || t.segments.length);
  return out;
}

/** Nach dem Bearbeiten eines Verbundclips: Clips, die länger als der neue Inhalt sind, werden gekürzt. */
export function clampToMaterial(p, materialId) {
  const m = p.materials[materialId], shorten = (tracks) => {
    for (const t of tracks) for (const s of t.segments) {
      if (s.materialId !== materialId) continue;
      s.sourceStart = Math.min(s.sourceStart, Math.max(0, m.duration - 100000));
      s.duration = Math.min(s.duration, Math.max(33333, Math.floor((m.duration - s.sourceStart) / s.speed)));
    }
  };
  shorten(p.tracks); packMain(p);
}
