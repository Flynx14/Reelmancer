// Liest unverschlüsselte CapCut-Entwürfe (draft_content.json) in das eigene Format ein.
// Nur Grundstruktur: Clips, Bilder, Ton, Text, Tempo, Lage. Effekte und Vorlagen werden gemeldet, nicht nachgeahmt.
import { createProject, createSegment, createTrack, mainTrack, newId } from './model.js';
import { hasRoom, packMain } from './edit.js';

const int = (v, d = 0) => (Number.isFinite(v) ? Math.round(v) : d);

function readText(material) {
  try { return JSON.parse(material.content).text ?? ''; } catch { return material.content ?? ''; }
}

export function importCapCutDraft(draft, name = 'CapCut-Import') {
  if (!draft || !Array.isArray(draft.tracks) || !draft.materials) throw new Error('Das ist kein lesbarer CapCut-Entwurf.');
  const p = createProject(name);
  const skipped = {};
  const skip = (what) => { skipped[what] = (skipped[what] ?? 0) + 1; };
  if (draft.canvas_config?.width > 0) Object.assign(p.canvas, { width: draft.canvas_config.width, height: draft.canvas_config.height });
  if (draft.fps > 0) p.fps = draft.fps;

  const source = new Map();
  for (const [group, list] of Object.entries(draft.materials)) if (Array.isArray(list)) for (const m of list) source.set(m.id, { group, m });

  const material = (id) => {
    const hit = source.get(id);
    if (!hit || !hit.m.path) return null;
    const known = Object.values(p.materials).find((x) => x.path === hit.m.path);
    if (known) return known;
    const kind = hit.group === 'audios' ? 'audio' : hit.m.type === 'photo' ? 'image' : 'video';
    const out = {
      id: newId('m'), kind, path: hit.m.path, name: hit.m.material_name || hit.m.name || hit.m.path.split(/[\\/]/).pop(),
      duration: int(hit.m.duration), width: hit.m.width || 0, height: hit.m.height || 0, hasAudio: kind === 'audio' || !!hit.m.has_audio,
    };
    p.materials[out.id] = out;
    return out;
  };

  let mainDone = false;
  for (const track of draft.tracks) {
    if (!['video', 'audio', 'text'].includes(track.type)) { for (const _ of track.segments ?? []) skip(track.type); continue; }
    const isMain = track.type === 'video' && !mainDone;
    if (isMain) mainDone = true;
    const target = isMain ? mainTrack(p) : createTrack(track.type);
    for (const s of track.segments ?? []) {
      const range = s.target_timerange ?? {};
      const fields = {
        start: int(range.start), duration: int(range.duration), sourceStart: int(s.source_timerange?.start),
        speed: s.speed > 0 ? s.speed : 1, volume: s.volume ?? 1, opacity: s.clip?.alpha ?? 1,
        transform: {
          x: s.clip?.transform?.x ?? 0, y: s.clip?.transform?.y ?? 0, scale: s.clip?.scale?.x ?? 1,
          rotation: s.clip?.rotation ?? 0, flipX: !!s.clip?.flip?.horizontal, flipY: !!s.clip?.flip?.vertical,
        },
      };
      if (fields.duration <= 0) { skip('leer'); continue; }
      let seg;
      if (track.type === 'text') {
        const m = source.get(s.material_id)?.m;
        if (!m) { skip('text'); continue; }
        seg = createSegment('text', { ...fields, text: readText(m) });
        if (/^#[0-9a-f]{6}$/i.test(m.text_color ?? '')) seg.style.color = m.text_color;
        if (m.font_size > 0) seg.style.size = m.font_size;
      } else {
        const m = material(s.material_id);
        if (!m) { skip('fehlendes Material'); continue; }
        seg = createSegment(m.kind, { ...fields, materialId: m.id });
      }
      if (!isMain && !hasRoom(target, seg.start, seg.duration)) { skip('Überlappung'); continue; }
      target.segments.push(seg);
    }
    target.segments.sort((a, b) => a.start - b.start);
    if (!isMain && target.segments.length) p.tracks.push(target);
  }
  packMain(p);
  return { project: p, skipped };
}
