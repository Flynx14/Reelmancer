// Führt aus, was Claude über den MCP-Server verlangt. Zeiten kommen in Sekunden, das Projekt rechnet in Mikrosekunden.
import * as M from './core/model.js';
import * as E from './core/edit.js';
import * as K from './core/keyframes.js';
import { ANIM_IN, ANIM_LOOP, TEXT_IN, TEXT_LOOP } from './core/animation.js';
import { usedMaterials } from './core/compound.js';
import { BLEND_NAMES, FILTERS, SHAPES, TRANSITIONS } from './engine/compositor.js';
import { EFFECTS } from './engine/gl.js';
import { VOICES, findBeats, loudness } from './engine/audio.js';
import { LIVE } from './engine/live-stickers.js';
import { findScenes } from './engine/analyse.js';
import { exportVideo, renderStill } from './engine/exporter.js';
import * as Media from './engine/media.js';
import { TEXT_TEMPLATES } from './presets.js';
import { SOUNDS } from './sfx.js';

const { US } = M, sec = (us) => +(us / US).toFixed(3), HOLD = 40000;
const fail = (m) => { throw new Error(m); };
const number = (v, name, lo = -Infinity, hi = Infinity) => { const n = typeof v === 'string' && v.trim() ? +v : v; if (typeof n !== 'number' || !Number.isFinite(n)) fail(`"${name}" must be a number.`); if (n < lo || n > hi) fail(`"${name}" must be between ${lo} and ${hi}.`); return n; };
const time = (v, name) => Math.round(number(v, name, 0, 86400) * US);
const oneOf = (v, options, name) => (Object.hasOwn(options, v) ? v : fail(`Unknown ${name} "${v}". Valid: ${Object.keys(options).join(', ')}`));
const color = (v, name) => (/^#[0-9a-f]{6}$/i.test(v) ? v : fail(`"${name}" must be a colour like #ff8800.`));

// ---------- Eigenschaften ----------
const share = (key, hi = 1) => (s, v, n) => { s[key] = number(v, n, 0, hi); };
const place = (key, lo, hi) => (s, v, n) => { delete s.keyframes[key]; s.transform[key] = number(v, n, lo, hi); };
const needs = (kinds, fn) => (s, v, n, p) => { if (!kinds.includes(s.kind)) fail(`"${n}" does not apply to a ${s.kind} clip.`); fn(s, v, n, p); };
const ANIMATIONS = { in: { ...ANIM_IN, ...TEXT_IN }, out: { ...ANIM_IN, ...TEXT_IN }, loop: { ...ANIM_LOOP, ...TEXT_LOOP } };
const SET = {
  speed: needs(['video', 'audio'], (s, v, n, p) => { E.setSpeed(p, s.id, number(v, n, 0.1, 100)); }), reverse: needs(['video', 'audio'], (s, v) => { s.reverse = !!v; }), keep_pitch: (s, v) => { s.keepPitch = !!v; },
  volume: (s, v, n) => { delete s.keyframes.volume; s.volume = number(v, n, 0, 3); }, opacity: (s, v, n) => { delete s.keyframes.opacity; s.opacity = number(v, n, 0, 1); },
  fade_in: (s, v, n) => { s.fadeIn = Math.min(s.duration, time(v, n)); }, fade_out: (s, v, n) => { s.fadeOut = Math.min(s.duration, time(v, n)); },
  x: place('x', -5, 5), y: place('y', -5, 5), scale: place('scale', 0.01, 10), rotation: place('rotation', -3600, 3600), flip_x: (s, v) => { s.transform.flipX = !!v; }, flip_y: (s, v) => { s.transform.flipY = !!v; },
  blend: (s, v, n) => { s.blend = oneOf(v, BLEND_NAMES, n); }, filter: (s, v, n) => { s.filter = v ? oneOf(v, FILTERS, n) : null; }, filter_strength: share('filterStrength'),
  adjust: (s, v) => { const all = M.defaultAdjust(); for (const [k, x] of Object.entries(v ?? {})) { oneOf(k, all, 'adjust field'); s.adjust[k] = number(x, `adjust.${k}`, -1, 1); } },
  effects: (s, v) => { s.effects = (Array.isArray(v) ? v : fail('"effects" must be a list.')).map((e) => ({ type: oneOf(e.type, EFFECTS, 'effect'), amount: number(e.amount ?? 1, 'amount', 0, 1) })); },
  crop: (s, v) => { const c = { l: 0, t: 0, r: 0, b: 0 }; for (const k of Object.keys(c)) if (v?.[k] != null) c[k] = number(v[k], `crop.${k}`, 0, 0.95); if (c.l + c.r >= 0.98 || c.t + c.b >= 0.98) fail('The crop leaves nothing visible.'); s.crop = c; },
  text: needs(['text'], (s, v) => { s.text = String(v); delete s.words; }),
  style: needs(['text'], (s, v) => { const base = { ...M.defaultTextStyle(), glow: '', color2: '' }; for (const [k, x] of Object.entries(v ?? {})) { if (!(k in base)) fail(`Unknown style field "${k}". Valid: ${Object.keys(base).join(', ')}`); const b = base[k]; s.style[k] = typeof b === 'number' ? number(x, `style.${k}`) : typeof b === 'boolean' ? !!x : /color|background$|glow$|highlight/i.test(k) && x ? color(x, `style.${k}`) : String(x ?? ''); } if (!(s.style.size >= 0.5 && s.style.size <= 200)) fail('"style.size" must be between 0.5 and 200.'); }),
  animation: (s, v) => { for (const [k, a] of Object.entries(v ?? {})) { oneOf(k, ANIMATIONS, 'animation slot'); if (!a) { s.anim[k] = null; continue; } const type = oneOf(a.type, ANIMATIONS[k], 'animation'); if ((TEXT_IN[type] || TEXT_LOOP[type]) && s.kind !== 'text') fail(`"${type}" only works on text.`); s.anim[k] = { type, duration: a.duration != null ? Math.max(50000, time(a.duration, 'duration')) : k === 'loop' ? 2 * US : US / 2 }; } },
  voice: (s, v, n) => { s.voice = v ? oneOf(v, VOICES, n) : ''; }, denoise: share('denoise'), gate: share('gate'), deess: share('deess'), dry: share('dry'), hum: (s, v) => { s.hum = ['50', '60'].includes(String(v)) ? String(v) : ''; }, pitch: (s, v, n) => { s.pitch = number(v, n, -12, 12); },
  upscale: (s, v) => { s.upscale = [0, 2, 4].includes(+v) ? +v : fail('"upscale" must be 0, 2 or 4.'); }, noise: share('noise'), enhance: share('enhance'), motion_blur: share('motionBlur'),
  background: (s, v, n) => { s.back = !v ? null : v === 'blur' || v === 'none' ? { type: v, color: '#000000' } : { type: 'color', color: color(v, n) }; },
};
const RENAMED = { fade_in: 'fadeIn', fade_out: 'fadeOut', filter_strength: 'filterStrength', motion_blur: 'motionBlur', keep_pitch: 'keepPitch', background: 'back' };
function assign(p, s, fields) { for (const [k, v] of Object.entries(fields)) { if (!Object.hasOwn(SET, k)) fail(`Unknown field "${k}". Valid: ${Object.keys(SET).join(', ')}`); SET[k](s, v, k, p); } }

// ---------- Schnittbefehle ----------
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !['op', 'as', ...keys].includes(k)));
const OPS = {
  add_clip(p, o, { material }) {
    const m = material(o.media), overlay = o.overlay === true || m.kind === 'audio';
    const s = E.addClip(p, m, { start: o.start != null ? time(o.start, 'start') : overlay ? 0 : null, overlay: o.overlay === true, still: o.duration != null && m.kind === 'image' ? Math.max(M.US / 30, time(o.duration, 'duration')) : 5 * US });
    if (m.kind !== 'image') { if (o.source_start) { const at = time(o.source_start, 'source_start'); if (at >= m.duration - US / 10) fail('"source_start" lies behind the end of the file.'); const from = s.start; E.trimSegment(p, s.id, 'start', at); if (!M.findSegment(p, s.id).track.main) s.start = from; } if (o.duration != null) length(p, s, time(o.duration, 'duration')); }
    assign(p, s, without(o, 'media', 'start', 'overlay', 'duration', 'source_start')); return s;
  },
  add_text(p, o) {
    const t = o.template ? TEXT_TEMPLATES.find((x) => x.name === o.template) ?? fail(`Unknown template "${o.template}". Valid: ${TEXT_TEMPLATES.map((x) => x.name).join(', ')}`) : null;
    const s = E.addText(p, time(o.start ?? 0, 'start'), { text: String(o.text ?? 'Text'), duration: Math.max(US / 10, time(o.duration ?? 3, 'duration')), ...(t ? structuredClone({ style: { ...M.defaultTextStyle(), ...t.style }, anim: { in: null, out: null, loop: null, ...t.anim }, transform: { ...M.defaultTransform(), y: t.y ?? 0 } }) : {}) });
    assign(p, s, without(o, 'text', 'start', 'duration', 'template')); return s;
  },
  add_shape(p, o) {
    const all = { ...SHAPES, ...LIVE }, type = oneOf(o.shape, all, 'shape'), live = LIVE[type];
    const s = E.addText(p, time(o.start ?? 0, 'start'), { text: '', duration: Math.max(US / 10, time(o.duration ?? 3, 'duration')), shape: { type, w: number(o.width ?? live?.w ?? 300, 'width', 1, 4000), h: number(o.height ?? live?.h ?? 300, 'height', 1, 4000), round: 0 }, style: { ...M.defaultTextStyle(), shadow: false, color: o.color ? color(o.color, 'color') : live?.color ?? '#00c1cd' } });
    assign(p, s, without(o, 'shape', 'start', 'duration', 'width', 'height', 'color')); return s;
  },
  add_effect(p, o) {
    if (!o.effect && !o.filter) fail('add_effect needs "effect" or "filter".'); const start = time(o.start ?? 0, 'start'), duration = Math.max(US / 10, time(o.duration ?? 3, 'duration')), amount = number(o.amount ?? 1, 'amount', 0, 1);
    const s = M.createSegment('effect', { start, duration, effects: o.effect ? [{ type: oneOf(o.effect, EFFECTS, 'effect'), amount }] : [], filter: o.filter ? oneOf(o.filter, FILTERS, 'filter') : null, filterStrength: o.filter ? amount : 1 });
    const t = E.trackFor(p, 'effect', start, duration); t.segments.push(s); t.segments.sort((a, b) => a.start - b.start); return s;
  },
  move(p, o, { clip }) { const s = clip(o.clip); E.moveSegment(p, s.id, time(o.start, 'start'), o.track ?? null); return s; },
  trim(p, o, { clip }) { const s = clip(o.clip); if (o.start == null && o.end == null) fail('trim needs "start" or "end".'); const from = s.start, to = M.segEnd(s); if (o.end != null) E.trimSegment(p, s.id, 'end', time(o.end, 'end') - to); if (o.start != null) E.trimSegment(p, s.id, 'start', time(o.start, 'start') - from); return s; },
  set_duration(p, o, { clip }) { const s = clip(o.clip); length(p, s, time(o.duration, 'duration')); return s; },
  split(p, o, { clip }) { const s = clip(o.clip); return E.splitSegment(p, s.id, M.snapToFrame(time(o.at, 'at'), p.fps)) ?? fail(`${o.at} s is not inside the clip (${sec(s.start)} to ${sec(M.segEnd(s))}).`); },
  delete(p, o, { clip }) { E.removeSegment(p, clip(o.clip).id); },
  duplicate(p, o, { clip }) { return E.duplicateSegment(p, clip(o.clip).id); },
  cut_ranges(p, o, { clip }) { const s = clip(o.clip), n = E.cutRanges(p, s.id, (o.ranges ?? []).map(([a, b]) => [time(a, 'from'), time(b, 'to')]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])); return { removed: n }; },
  set(p, o, { clip }) { const s = clip(o.clip); assign(p, s, without(o, 'clip')); return s; },
  keyframes(p, o, { clip }) {
    const s = clip(o.clip); if (!K.ANIMATABLE.includes(o.property)) fail(`Unknown property "${o.property}". Valid: ${K.ANIMATABLE.join(', ')}`); if (!Array.isArray(o.points)) fail('"points" must be a list.');
    delete s.keyframes[o.property]; for (const k of o.points) { if (k.ease && !K.EASINGS.includes(k.ease)) fail(`Unknown ease "${k.ease}". Valid: ${K.EASINGS.join(', ')}`); K.setKeyframe(s, o.property, Math.min(s.duration, time(k.time, 'time')), number(k.value, 'value'), k.ease ?? 'linear'); } return s;
  },
  transition(p, o, { clip }) { const s = clip(o.clip); if (!E.setTransition(p, s.id, o.type ? oneOf(o.type, TRANSITIONS, 'transition') : null, time(o.duration ?? 0.5, 'duration'))) fail('A transition needs a clip on the main track that is directly followed by another one.'); return s; },
  marker(p, o) { const t = time(o.time, 'time'); if (!p.markers.includes(t)) { p.markers.push(t); p.markers.sort((a, b) => a - b); } },
  track(p, o) { const t = p.tracks.find((x) => x.id === o.track) ?? fail(`Unknown track "${o.track}".`); for (const k of ['muted', 'hidden', 'locked']) if (o[k] != null) t[k] = !!o[k]; },
  group(p, o, { clip }) { const g = M.newId('g'); for (const c of o.clips ?? []) clip(c).group = g; },
  remove_media(p, o, { material }) { const m = material(o.media); if (usedMaterials(p).has(m.id)) fail(`${m.name} is still used on the timeline.`); delete p.materials[m.id]; },
};
function length(p, s, d) { E.trimSegment(p, s.id, 'end', Math.max(E.MIN_DURATION, d) - s.duration); }

/** Führt eine Liste von Befehlen auf einer Kopie aus. Wirft beim ersten Fehler, das Original bleibt unverändert. */
export function runOperations(project, operations) {
  if (!Array.isArray(operations) || !operations.length) fail('"operations" must be a list with at least one entry.'); if (operations.length > 500) fail('At most 500 operations per call.');
  const p = structuredClone(project), names = new Map(), results = [];
  const clip = (ref) => { const id = typeof ref === 'string' && ref.startsWith('@') ? names.get(ref.slice(1)) ?? fail(`No clip was named "${ref}" in this call.`) : ref, hit = M.findSegment(p, id); if (!hit) fail(`Unknown clip "${ref}". Call get_project for current ids.`); if (hit.track.locked) fail(`The track of clip "${ref}" is locked.`); return hit.segment; };
  const material = (ref) => { const m = p.materials[ref] ?? Object.values(p.materials).find((x) => x.path && x.path.toLowerCase() === String(ref).toLowerCase()); if (!m) fail(`Unknown media "${ref}". Import it first.`); if (Media.isOffline(m)) fail(`The file of "${m.name}" is missing.`); return m; };
  operations.forEach((o, i) => {
    try {
      if (!o || !Object.hasOwn(OPS, o.op)) fail(`Unknown operation "${o?.op}". Valid: ${Object.keys(OPS).join(', ')}`);
      const r = OPS[o.op](p, o, { clip, material }); if (o.as && r?.id) names.set(String(o.as).replace(/^@/, ''), r.id);
      results.push(!r ? { ok: true } : r.id ? { clip: r.id } : r);
    } catch (e) { fail(`Operation ${i + 1} (${o?.op}): ${e.message} Nothing was changed.`); }
  });
  const errors = M.validateProject(p); if (errors.length) fail(`The result would be invalid: ${errors[0]}. Nothing was changed.`);
  return { project: p, results: results.map((r) => { const hit = r.clip && M.findSegment(p, r.clip); return hit ? { ...r, start: sec(hit.segment.start), end: sec(M.segEnd(hit.segment)) } : r; }) };
}

const plain = JSON.stringify;
function describeClip(p, s, full) {
  const m = p.materials[s.materialId], out = { id: s.id, kind: s.shape ? 'shape' : s.kind, start: sec(s.start), end: sec(M.segEnd(s)) };
  if (m) { out.media = m.id; out.name = m.name; if (s.kind !== 'image') out.source_start = sec(s.sourceStart); }
  if (s.shape) out.shape = s.shape.type; else if (s.kind === 'text') out.text = s.text; if (s.caption) out.caption = true; if (s.transitionOut) out.transition = { type: s.transitionOut.type, duration: sec(s.transitionOut.duration) };
  if (s.speed !== 1) out.speed = s.speed; if (s.filter) out.filter = s.filter; if (s.effects?.length) out.effects = s.effects; if (s.volume !== 1) out.volume = s.volume;
  if (!full) return out;
  const base = M.createSegment(s.kind);
  for (const k of Object.keys(SET)) { const key = RENAMED[k] ?? k; if (key in out || !(key in base) || ['adjust', 'style'].includes(key)) continue; if (plain(s[key]) !== plain(base[key])) out[k] = k.startsWith('fade') ? sec(s[key]) : s[key]; }
  const diff = (a, b) => Object.fromEntries(Object.entries(a ?? {}).filter(([k, v]) => plain(v) !== plain(b?.[k])));
  for (const [k, b] of [['transform', base.transform], ['adjust', base.adjust], ['style', base.style]]) { const d = diff(s[k], b); if (Object.keys(d).length) out[k] = d; }
  if (s.anim && (s.anim.in || s.anim.out || s.anim.loop)) out.animation = Object.fromEntries(Object.entries(s.anim).filter(([, a]) => a).map(([k, a]) => [k, { type: a.type, duration: sec(a.duration) }]));
  if (Object.keys(s.keyframes).length) out.keyframes = Object.fromEntries(Object.entries(s.keyframes).map(([k, l]) => [k, l.map((x) => ({ ...x, time: sec(x.time) }))]));
  return out;
}
const describeMedia = (m) => ({ id: m.id, name: m.name, kind: m.kind, ...(m.duration ? { duration: sec(m.duration) } : {}), ...(m.width ? { width: m.width, height: m.height } : {}), ...(m.kind === 'video' ? { sound: !!m.hasAudio } : {}), ...(Media.isOffline(m) ? { missing: true } : { path: m.compound ? undefined : m.path }) });
export const describeProject = (p, now, full = false) => ({ name: p.name, width: p.canvas.width, height: p.canvas.height, fps: p.fps, background: p.canvas.background, duration: sec(M.projectDuration(p)), playhead: sec(now), markers: p.markers.map(sec), media: Object.values(p.materials).map(describeMedia), tracks: p.tracks.map((t) => ({ id: t.id, kind: t.kind, ...(t.main ? { main: true } : {}), ...(t.muted ? { muted: true } : {}), ...(t.hidden ? { hidden: true } : {}), ...(t.locked ? { locked: true } : {}), clips: t.segments.map((s) => describeClip(p, s, full)) })) });

// ---------- Werkzeuge ----------
export function createClaude(app) {
  const jobs = new Map(); let busy = Promise.resolve(), n = 0;
  const names = (o, pick = (x) => x) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pick(v)]));
  const options = {
    filters: () => names(FILTERS, (f) => f.name), effects: () => names(EFFECTS), transitions: () => names(TRANSITIONS), animations_in_out: () => ANIM_IN, animations_loop: () => ANIM_LOOP, text_animations_in_out: () => TEXT_IN, text_animations_loop: () => TEXT_LOOP,
    text_templates: () => TEXT_TEMPLATES.map((t) => t.name), shapes: () => ({ ...SHAPES, ...names(LIVE, (l) => l.name) }), blend_modes: () => BLEND_NAMES, sound_effects: () => names(SOUNDS, (s) => s.name), voice_effects: () => VOICES, adjust: () => Object.keys(M.defaultAdjust()), fonts: () => app.fonts(), speech_voices: () => window.host.voices(),
  };
  const find = (id) => M.findSegment(app.project(), id)?.segment ?? fail(`Unknown clip "${id}". Call get_project for current ids.`);
  const sound = (s) => { const m = app.project().materials[s.materialId]; return m?.hasAudio || m?.kind === 'audio' ? m : fail('This clip has no sound.'); };
  const before = () => new Set(app.project().tracks.flatMap((t) => t.segments.map((s) => s.id))), fresh = (old) => app.project().tracks.flatMap((t) => t.segments).filter((s) => !old.has(s.id)).map((s) => describeClip(app.project(), s));

  const tools = {
    get_project: ({ detail, clip }) => (clip ? describeClip(app.project(), find(clip), true) : describeProject(app.project(), app.now(), detail === 'full')),
    async new_project({ name, width = 1920, height = 1080, fps = 30 }) {
      const p = M.createProject(String(name).slice(0, 120)); p.canvas.width = Math.round(number(width, 'width', 64, 4096) / 2) * 2; p.canvas.height = Math.round(number(height, 'height', 64, 4096) / 2) * 2; p.fps = number(fps, 'fps', 1, 120);
      await app.openNew(p); return describeProject(app.project(), 0);
    },
    set_project(a) {
      app.replace((p) => { if (a.name != null) p.name = String(a.name).slice(0, 120); if (a.width != null) p.canvas.width = Math.round(number(a.width, 'width', 64, 4096) / 2) * 2; if (a.height != null) p.canvas.height = Math.round(number(a.height, 'height', 64, 4096) / 2) * 2; if (a.fps != null) p.fps = number(a.fps, 'fps', 1, 120); if (a.background != null) p.canvas.background = color(a.background, 'background'); if (a.fill != null) p.canvas.fill = a.fill === 'blur' ? 'blur' : ''; });
      const { name, canvas, fps } = app.project(); return { name, width: canvas.width, height: canvas.height, fps };
    },
    list_media_files: async ({ folder }) => ({ files: await window.host.pathInfo({ folder }) }),
    async import_media({ paths }) {
      if (!Array.isArray(paths) || !paths.length || paths.length > 100) fail('"paths" must be a list of 1 to 100 files.');
      const infos = await window.host.pathInfo({ files: paths }), found = []; for (const i of infos) found.push(await Media.probe(i).catch((e) => fail(`${i.name}: ${e.message}`)));
      const ids = []; app.replace((p) => { for (const m of found) ids.push(E.addMaterial(p, m).id); }); app.show('Medien importiert'); return { media: ids.map((id) => describeMedia(app.project().materials[id])) };
    },
    list_options: async ({ category }) => ({ [category]: await (options[category] ?? (() => fail(`Unknown category "${category}".`)))() }),
    edit({ operations, label }) {
      const r = runOperations(app.project(), operations); app.replace((p) => { for (const k of Object.keys(p)) delete p[k]; Object.assign(p, r.project); });
      app.show(label ? String(label).slice(0, 80) : `${operations.length} Schritte`); return { results: r.results, duration: sec(M.projectDuration(app.project())) };
    },
    async preview_frames({ times, size }) {
      const p = app.project(), end = M.projectDuration(p); if (!end) fail('The timeline is empty.'); if (!Array.isArray(times) || !times.length || times.length > 12) fail('"times" must be a list of 1 to 12 times.');
      const edge = Math.round(number(size ?? (times.length === 1 ? 720 : 360), 'size', 120, 1080)), pictures = [];
      for (const t of times) pictures.push(await createImageBitmap(new Blob([await renderStill(p, Math.min(end - 1, time(t, 'times')), edge)], { type: 'image/png' })));
      const w = pictures[0].width, hh = pictures[0].height, cols = Math.min(times.length, w > hh ? 3 : 4), rows = Math.ceil(times.length / cols), gap = times.length > 1 ? 6 : 0, bar = times.length > 1 ? 22 : 0;
      const c = new OffscreenCanvas(cols * (w + gap) - gap, rows * (hh + bar + gap) - gap), x = c.getContext('2d'); x.fillStyle = '#202020'; x.fillRect(0, 0, c.width, c.height); x.font = '14px "Segoe UI"'; x.textBaseline = 'middle';
      pictures.forEach((b, i) => { const px = (i % cols) * (w + gap), py = Math.floor(i / cols) * (hh + bar + gap); if (bar) { x.fillStyle = '#ffffff'; x.fillText(`${+(+times[i]).toFixed(2)} s`, px + 4, py + bar / 2); } x.drawImage(b, px, py + bar); b.close(); });
      const data = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 })).arrayBuffer()); let s = ''; for (let i = 0; i < data.length; i += 32768) s += String.fromCharCode(...data.subarray(i, i + 32768));
      return { image: { data: btoa(s), mimeType: 'image/jpeg' } };
    },
    async analyze_clip({ clip, what, language }, job) {
      const s = structuredClone(find(clip)), material = app.project().materials[s.materialId];
      if (what === 'beats') return { beats: E.sourceToTimeline(s, findBeats(await Media.waveform(sound(s)))).map(sec) };
      if (what === 'silence') return { silence: E.silentRanges(await Media.waveform(sound(s)), s).map((r) => r.map(sec)) };
      if (what === 'loudness') { const v = await loudness(sound(s), s); return { lufs: Number.isFinite(v) ? +v.toFixed(1) : null }; }
      if (what === 'scenes') { if (s.kind !== 'video') fail('Only video clips have scenes.'); return { scenes: E.sourceToTimeline(s, await findScenes(material, s, (v) => { job.progress = v; })).map(sec) }; }
      if (what !== 'transcript') fail(`Unknown analysis "${what}".`); sound(s);
      const words = await app.transcribe((v) => { job.progress = v; }, s.id, app.language(language ?? 'german')); return { text: words.map((w) => w.text).join('').trim(), words: words.map((w) => [w.text.trim(), +w.start.toFixed(2), +w.end.toFixed(2)]) };
    },
    async add_captions({ language, clip, translate_to_english: english = false, replace = true }) { if (clip) sound(find(clip)); const old = before(); await app.captions(app.language(language), clip ?? '', replace, english); return { captions: fresh(old) }; },
    async add_speech({ text, start, voice, rate = 0 }) { const all = await window.host.voices(); if (voice && !all.some((v) => v.id === voice)) fail(`Unknown voice. Valid: ${all.map((v) => v.id).join(', ')}`); const old = before(); await app.speak(String(text), voice ?? all[0]?.id ?? '', number(rate, 'rate', -10, 10), time(start, 'start')); return { clips: fresh(old) }; },
    async add_sound_effect({ type, start }) { oneOf(type, SOUNDS, 'sound effect'); const at = time(start, 'start'), old = before(); await app.sound(type, at); return { clips: fresh(old) }; },
    async create_image({ prompt, format = '16:9', engine = 'local', reference }, job) {
      if (!String(prompt).trim()) fail('"prompt" is empty.'); const local = engine === 'local'; if (local && !(await window.host.hasLocalImages())) fail('The local image model is not installed. Use engine "web" if the user agrees that the description is sent to Pollinations.');
      const ref = reference ? app.project().materials[reference] ?? fail(`Unknown media "${reference}".`) : null; if (ref && (!local || ref.kind !== 'image')) fail('"reference" must be a picture and only works with engine "local".');
      app.onProgress((v) => { job.progress = v; });
      const r = await (local ? window.host.makeLocalImage({ prompt: String(prompt), format, reference: ref?.path ?? null }) : window.host.makeImage({ prompt: String(prompt), format }));
      if (r.stopped) fail('The user stopped it.'); if (r.wait) fail(`The free service needs a break. Try again in ${r.wait} seconds.`);
      const m = { ...await Media.probe(r.info), name: String(prompt).slice(0, 60), ki: true }; app.replace((p) => { E.addMaterial(p, m); }); return { media: describeMedia(m) };
    },
    async export_video({ name, height = 1080, fps, quality = 'high', codec, audio_only: audioOnly = false }, job) {
      const p = structuredClone(app.project()); if (!M.projectDuration(p)) fail('The timeline is empty.'); if (name) p.name = String(name).slice(0, 120);
      if (![480, 720, 1080, 1440, 2160].includes(+height)) fail('"height" must be 480, 720, 1080, 1440 or 2160.');
      const r = await exportVideo(p, { shortEdge: +height, fps: fps ? number(fps, 'fps', 1, 120) : p.fps, quality, codec, audioOnly, auto: true, onProgress: (v) => { job.progress = v; } }); app.show('Video exportiert');
      return { file: r.file, ...(audioOnly ? {} : { width: r.width, height: r.height }), duration: sec(M.projectDuration(p)) };
    },
    undo({ steps = 1, redo = false }) { let done = 0; while (done < number(steps, 'steps', 1, 100) && app.step(redo)) done++; return { steps: done }; },
    async save_project() { return { file: await app.save() }; },
  };
  const slow = new Set(['analyze_clip', 'add_captions', 'add_speech', 'create_image', 'export_video']);
  const settle = async (job, wait) => { await Promise.race([job.done, new Promise((r) => setTimeout(r, wait))]); if (!job.over) return { status: 'running', job: job.id, ...(job.progress != null ? { progress: +(+job.progress).toFixed(2) } : {}) }; jobs.delete(job.id); if (job.error) throw job.error; return job.result; };

  /** Ein Aufruf nach dem anderen; lange Arbeiten laufen als Auftrag weiter. */
  return async function call(tool, args = {}) {
    if (tool === 'check_job') { const job = jobs.get(args.job) ?? fail(`Unknown job "${args.job}".`); return settle(job, number(args.wait ?? 40, 'wait', 0, 50) * 1000); }
    if (!Object.hasOwn(tools, tool)) fail(`Unknown tool "${tool}".`);
    const job = { id: `job${++n}`, over: false }, run = busy.then(async () => { await app.ready(); return tools[tool](args, job); });
    busy = run.catch(() => {}); job.done = run.then((r) => { job.result = r; job.over = true; }, (e) => { job.error = e; job.over = true; });
    if (!slow.has(tool)) { await job.done; if (job.error) throw job.error; return job.result; }
    jobs.set(job.id, job); return settle(job, HOLD);
  };
}
