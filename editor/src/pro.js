// Werkzeuge für Personen, Bildverbesserung, Stimme, Schneiden nach Text, Mehrkamera und Shorts. app.js reicht seine Bausteine herein.
import * as M from './core/model.js';
import * as E from './core/edit.js';
import { defaultGrade } from './core/color.js';
import { joinWords, toCues } from './core/captions.js';
import { autoAdjust, matchCurves, spread } from './core/match.js';
import { audioLag, cameraOf, loudestCamera, makeMulticam, setAngle, switchCamera } from './core/multicam.js';
import { framing, toKeyframes } from './core/person.js';
import { cutsFor, fillerWords, pickMoments, repeatedWords } from './core/words.js';
import { cleanPlate, colorSample, measureFlicker, personPath } from './engine/analyse.js';
import { cutoutReady, loadCutout } from './engine/cutout.js';
import { BODY, process } from './engine/gl.js';
import * as Media from './engine/media.js';

const { US } = M;
export const PLACES = { 'Auto-Zuschnitt': ['Video', 'Einfach'], 'Objekt entfernen': ['Video', 'Einfach'], 'Bild verbessern': ['Video', 'Einfach'], Haut: ['Video', 'Retusche'], Figur: ['Video', 'Retusche'], Kameras: ['Video', 'Einfach'], Lichtquelle: ['Anpassen', 'Licht'], 'Körpereffekt': ['Effekte', 'Körper'], 'Farben angleichen': ['Anpassen', 'Einfach'], 'Stimme trennen': ['Audio', 'Einfach'], 'Tonhöhe': ['Audio', 'Stimmeffekte'] };
const LIGHTS = { left: ['Von links', -0.8, 0.4, '#ffd9a8'], right: ['Von rechts', 0.8, 0.4, '#ffd9a8'], top: ['Von oben', 0, 1.1, '#ffffff'], bottom: ['Von unten', 0, -1, '#ff9a5c'], neon: ['Neon', 0.9, 0.1, '#ff3fa4'], moon: ['Mondschein', -0.6, 0.9, '#8fb4ff'] };
const PITCHES = { Kind: 5, Hell: 3, Normal: 0, Tief: -3, Riese: -7 };
const plainBeauty = () => ({ smooth: 0, white: 0, rosy: 0, slim: 0, tall: 0, head: 0 });
const count = (n, one, many) => (n === 1 ? one : `${n} ${many}`);

export function createPro(app) {
  const { h, project, edit, player, work, guard, toast } = app, seg = (id) => M.findSegment(project(), id)?.segment;
  const follow = { part: 'body', hold: false }, script = { id: null, words: [], marked: new Set(), pauses: false, language: 'german', last: -1 }, shorts = { source: '', length: 30, count: 3, captions: true, made: [] };

  // ---------- Person im Bild halten ----------
  async function keepInFrame(progress, id, { part, hold, ease = 0.6 }) {
    const s = structuredClone(seg(id)), m = project().materials[s.materialId]; if (!m || m.compound || s.kind !== 'video') throw new Error('Das geht nur mit Videoclips.');
    const { person, path, cuts } = await personPath(m, s, part, progress), local = (t) => { const x = E.sourceToTimeline(s, [t])[0]; return x == null ? null : x - s.start; };
    const line = path.map(([t, u, v, size]) => [local(t), s.transform.flipX ? 1 - u : u, v, size]).filter((p) => p[0] != null).sort((a, b) => a[0] - b[0]).filter((p, i, l) => !i || p[0] > l[i - 1][0]);
    if (line.length < 2) throw new Error('Der Clip ist dafür zu kurz.');
    const edges = cuts.map(local).filter((t) => t != null), canvas = project().canvas, keys = toKeyframes(framing(line, { canvas, material: m, hold, zoom: hold ? 1.15 : 1, sigma: ease, cuts: edges }), edges);
    if (seg(id)) edit((p) => { const x = M.findSegment(p, id).segment; Object.assign(x.keyframes, keys); x.transform.sx = x.transform.sy = 1; });
    return person;
  }
  const reframe = work('Bildausschnitt wird berechnet', async (progress, id) => { toast((await keepInFrame(progress, id, follow)) ? 'Der Ausschnitt folgt jetzt der Person. Die Keyframes kannst du unter Verwandeln ändern.' : 'Keine Person gefunden. Der Ausschnitt folgt stattdessen der Bewegung im Bild.'); });
  const reframeAll = work('Projekt wird umgeformt', async (progress, [w, hh]) => {
    const list = M.mainTrack(project()).segments.filter((s) => s.kind === 'video' && !project().materials[s.materialId].compound).map((s) => s.id);
    if (!list.length) throw new Error('Auf der Hauptspur liegt kein Video.');
    edit((p) => { p.canvas.width = w; p.canvas.height = hh; }); let n = 0;
    for (const id of list) { await keepInFrame((v) => progress((n + v) / list.length), id, { part: 'body', hold: false }); n++; }
    toast(`${count(n, 'Ein Clip', 'Clips')} neu zugeschnitten`);
  });
  // ---------- Bild ----------
  const flicker = work('Flimmern wird gemessen', async (progress, id) => { const s = structuredClone(seg(id)), f = await measureFlicker(project().materials[s.materialId], s, progress); if (seg(id)) edit((p) => { M.findSegment(p, id).segment.flicker = { ...f, strength: 1 }; }); });
  const erase = (id) => app.drawArea(id, 'Zieh einmal um das, was verschwinden soll.', (x, points) => { x.erase = { points, plate: null }; });
  const plate = work('Leerer Hintergrund wird gesucht', async (progress, id) => {
    const s = structuredClone(seg(id)), source = project().materials[s.materialId], data = await cleanPlate(source, s, progress);
    const m = { ...await Media.probe(await window.host.writeAsset({ name: `Hintergrund ${source.name.replace(/\.[^.]+$/, '')}`, extension: 'png', data })), hidden: true };
    if (seg(id)?.erase) edit((p) => { const known = E.addMaterial(p, m); M.findSegment(p, id).segment.erase.plate = known.id; });
  });
  async function sample(s) {
    const m = project().materials[s.materialId]; if (m.compound) throw new Error('Mit Verbundclips geht das nicht. Öffne ihn und wähle einen Clip darin.');
    if (m.kind !== 'image') return colorSample(m, s);
    const c = new OffscreenCanvas(160, 90).getContext('2d', { willReadFrequently: true }); c.drawImage(await Media.imageFor(m), 0, 0, 160, 90); return c.getImageData(0, 0, 160, 90).data;
  }
  const matchTo = work('Farben werden verglichen', async (_progress, id, other) => { const curves = matchCurves(spread(await sample(seg(id))), spread(await sample(seg(other))), 0.9); if (seg(id)) edit((p) => { const x = M.findSegment(p, id).segment; x.grade = { ...(x.grade ?? defaultGrade()), curves }; if (x.off) delete x.off.curves; }); toast('Farben angeglichen. Du findest sie unter Anpassen, Kurven.'); });
  const balance = work('Bild wird ausgewertet', async (_progress, id) => { const a = autoAdjust(await sample(seg(id))); if (seg(id)) edit((p) => { const x = M.findSegment(p, id).segment; x.adjust = { ...M.defaultAdjust(), ...a }; }); });

  // Kacheln der Körpereffekte: gezeichnete Figur
  let doll = null; const tiles = new Map();
  function figure() {
    if (doll) return doll; const pic = new OffscreenCanvas(62, 62), mask = new OffscreenCanvas(62, 62);
    const body = (c) => { c.beginPath(); c.arc(31, 21, 8.5, 0, 7); c.fill(); c.beginPath(); c.moveTo(13, 62); c.bezierCurveTo(14, 40, 22, 34, 31, 34); c.bezierCurveTo(40, 34, 48, 40, 49, 62); c.fill(); };
    const a = pic.getContext('2d'), g = a.createLinearGradient(0, 0, 0, 62); g.addColorStop(0, '#3c5a78'); g.addColorStop(1, '#20303f'); a.fillStyle = g; a.fillRect(0, 0, 62, 62); a.fillStyle = '#e3a585'; body(a); a.fillStyle = '#c4553f'; a.beginPath(); a.moveTo(13, 62); a.bezierCurveTo(14, 42, 22, 37, 31, 37); a.bezierCurveTo(40, 37, 48, 42, 49, 62); a.fill(); body(mask.getContext('2d'));
    return (doll = { pic, mask });
  }
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  function bodyTile(type, on, pick) {
    if (!type) return h('button', { class: 'tile', title: 'Keiner', 'aria-pressed': String(on), onclick: pick }, h('span', {}, app.icon('none')), h('small', {}, 'Keiner'));
    let el = tiles.get(type);
    if (!el) {
      const c = h('canvas', { width: 62, height: 62 }), g = c.getContext('2d'), { pic, mask } = figure(), paint = (t) => { g.clearRect(0, 0, 62, 62); g.drawImage(process(pic, 62, 62, [{ name: type, amount: 0.8, mask, uniforms: { tone: rgb(BODY[type][1]) } }], t), 0, 0); }; paint(0.4); let timer = 0;
      el = h('button', { class: 'tile', title: BODY[type][0] }, h('span', {}, c), h('small', {}, BODY[type][0].replace(/^Hintergrund (.)/, (_, x) => x.toUpperCase()))); el.onpointerenter = () => { let t = 0.4; clearInterval(timer); timer = setInterval(() => (el.isConnected ? paint((t += 0.05)) : clearInterval(timer)), 50); }; el.onpointerleave = () => { clearInterval(timer); paint(0.4); }; tiles.set(type, el);
    }
    el.setAttribute('aria-pressed', String(on)); el.onclick = pick; return el;
  }

  // ---------- Sprache ----------
  const readClip = work('Sprache wird erkannt', async (progress, id, language) => {
    const s = structuredClone(seg(id)), p = structuredClone(project()); for (const t of p.tracks) { t.segments = t.segments.filter((x) => x.id === id); t.muted = false; }
    const x = M.findSegment(p, id).segment; if (!(x.volume > 0)) x.volume = 1; delete x.keyframes.volume; x.start = 0; x.fadeIn = x.fadeOut = 0;
    const words = joinWords(await app.transcribe(progress, p, language)); if (!words.length) throw new Error('In diesem Clip wurde keine Sprache erkannt.');
    Object.assign(script, { id, words, marked: new Set(), pauses: false, language, last: -1, stamp: [s.start, s.duration, s.sourceStart, s.speed].join() }); app.show('caption', 'Textschnitt');
  });
  const fresh = () => { const s = seg(script.id); return !!s && script.stamp === [s.start, s.duration, s.sourceStart, s.speed].join(); };
  const marks = () => { const s = seg(script.id); return cutsFor(script.words, script.marked, { pause: script.pauses ? 0.6 : 0, from: 0, to: s.duration / US }); };
  function cutText() {
    const s = seg(script.id), fps = project().fps, ranges = marks().map((r) => r.map((t) => Math.min(M.segEnd(s), M.snapToFrame(s.start + t * US, fps)))).filter(([a, b]) => b > a), before = s.duration;
    if (!ranges.length) return toast('Markiere zuerst, was weg soll.');
    const n = edit((p) => E.cutRanges(p, s.id, ranges)); if (!n) return toast('Es würde nichts übrig bleiben.');
    const gone = ranges.reduce((x, [a, b]) => x + b - a, 0); script.id = null; script.words = []; app.select(null); toast(`${count(n, 'Eine Stelle', 'Stellen')} entfernt, ${(gone / US).toFixed(1).replace('.', ',')} von ${(before / US).toFixed(1).replace('.', ',')} Sekunden`);
  }
  function textPage() {
    const s = app.selection()?.segment, usable = (s?.kind === 'video' || s?.kind === 'audio') && project().materials[s.materialId]?.hasAudio, language = h('select', { 'aria-label': 'Sprache' }, ...app.LANGUAGES.map(([v, n]) => h('option', { value: v }, n))); language.value = script.language;
    const start = h('div', { class: 'speak' }, language, h('button', { class: 'primary', disabled: !usable, onclick: () => readClip(s.id, language.value) }, 'Text des Clips erkennen'));
    if (!script.words.length || !fresh()) return [start, h('p', { class: 'muted' }, usable ? 'Danach steht hier jedes gesprochene Wort. Was du anklickst, verschwindet aus dem Video.' : 'Wähle in der Timeline einen Clip, in dem gesprochen wird.')];
    const again = () => app.renderPanel(), mark = (list) => { const all = list.length && list.every((i) => script.marked.has(i)); for (const i of list) all ? script.marked.delete(i) : script.marked.add(i); again(); }, fill = fillerWords(script.words, script.language), twice = repeatedWords(script.words), total = marks().reduce((n, [a, b]) => n + b - a, 0);
    const words = script.words.map((w, i) => h('button', { class: `word ${script.marked.has(i) ? 'cut' : ''}`, 'aria-pressed': String(script.marked.has(i)), onclick: (e) => { const on = !script.marked.has(i), from = e.shiftKey && script.last >= 0 ? script.last : i; for (let k = Math.min(from, i); k <= Math.max(from, i); k++) on ? script.marked.add(k) : script.marked.delete(k); script.last = i; player.seek(seg(script.id).start + w.start * US); again(); } }, w.text));
    return [h('div', { class: 'script' }, ...words), h('p', { class: 'muted' }, 'Klick markiert ein Wort, mit Umschalt alles bis dorthin.'),
      h('button', { class: 'soft', disabled: !fill.length, onclick: () => mark(fill) }, `Füllwörter markieren (${fill.length})`), h('button', { class: 'soft', disabled: !twice.length, onclick: () => mark(twice) }, `Wiederholungen markieren (${twice.length})`),
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: script.pauses, onchange: (e) => { script.pauses = e.target.checked; again(); } }), 'Pausen über 0,6 Sekunden kürzen'),
      h('button', { id: 'cutText', class: 'primary wide', disabled: total <= 0, onclick: cutText }, total > 0 ? `${total.toFixed(1).replace('.', ',')} Sekunden herausschneiden` : 'Nichts markiert'), h('button', { class: 'soft', onclick: () => { script.words = []; again(); } }, 'Verwerfen')];
  }
  // ---------- Shorts ----------
  const RATIO = [1080, 1920];
  const makeShorts = work('Shorts werden erstellt', async (progress, language) => {
    const m = project().materials[shorts.source]; if (!m) throw new Error('Wähle zuerst ein Video.');
    const peaks = m.hasAudio ? await Media.waveform(m) : new Float32Array(Math.floor((m.duration / US) * 50)).fill(0.1), parts = pickMoments(peaks, { length: shorts.length, count: shorts.count }), done = [];
    for (const [i, [a, b]] of parts.entries()) {
      const step = (from, to) => (v) => progress((i + from + v * (to - from)) / parts.length), name = `${m.name.replace(/\.[^.]+$/, '')} Short ${i + 1}`, p = M.createProject(name); [p.canvas.width, p.canvas.height] = RATIO; p.fps = project().fps;
      const s = E.addClip(p, E.addMaterial(p, structuredClone(m))); s.sourceStart = Math.round(a * US); s.duration = Math.min(m.duration - s.sourceStart, Math.round((b - a) * US));
      const { path, cuts } = await personPath(m, s, 'body', step(0, 0.5)), local = (t) => t - s.sourceStart, edges = cuts.map(local); Object.assign(s.keyframes, toKeyframes(framing(path.map(([t, ...r]) => [local(t), ...r]), { canvas: p.canvas, material: m, cuts: edges }), edges));
      if (shorts.captions && m.hasAudio) for (const c of toCues(await app.transcribe(step(0.5, 1), p, language), { max: 20, longest: 2.5 })) E.addText(p, c.start, { ...c, caption: true, transform: { ...M.defaultTransform(), y: -0.45 }, style: { ...M.defaultTextStyle(), size: 11, strokeWidth: 0.6, shadow: false, highlight: '#ffd400' } });
      const file = await window.host.draftNew(name); await window.host.saveProject({ path: file, text: JSON.stringify(p, null, 1) });
      const picture = await app.poster(p).catch(() => ''); await window.host.recentAdd({ path: file, name, duration: M.projectDuration(p), thumb: picture }); done.push({ path: file, name, from: a, to: b, thumb: picture });
    }
    shorts.made = done; app.show('media', 'Shorts'); toast(`${count(done.length, 'Ein Short', 'Shorts')} erstellt. Sie liegen als eigene Projekte auf der Startseite.`);
  });
  function shortsPage() {
    const list = Object.values(project().materials).filter((m) => m.kind === 'video' && !m.compound && !Media.isOffline(m)); if (!list.some((m) => m.id === shorts.source)) shorts.source = list[0]?.id ?? '';
    const pick = (label, options, key, number) => { const e = h('select', { 'aria-label': label, onchange: () => { shorts[key] = number ? +e.value : e.value; } }, ...options.map(([v, n]) => h('option', { value: v }, n))); e.value = shorts[key]; return e; }, language = h('select', { 'aria-label': 'Sprache' }, ...app.LANGUAGES.map(([v, n]) => h('option', { value: v }, n))); language.value = script.language;
    const time = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    if (!list.length) return [h('p', {}, 'Importiere zuerst ein langes Video.')];
    return [h('div', { class: 'speak' }, pick('Video', list.map((m) => [m.id, m.name]), 'source'), pick('Länge', [[15, 'Etwa 15 Sekunden'], [30, 'Etwa 30 Sekunden'], [60, 'Etwa eine Minute']], 'length', true), pick('Anzahl', [[1, '1 Short'], [3, '3 Shorts'], [5, '5 Shorts'], [8, '8 Shorts']], 'count', true), h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: shorts.captions, onchange: (e) => { shorts.captions = e.target.checked; } }), 'Mit Untertiteln'), language, h('button', { class: 'primary', onclick: () => makeShorts(language.value) }, 'Shorts erstellen')),
      h('p', { class: 'muted' }, 'Sucht die lebhaftesten Stellen am Ton, schneidet sie ins Hochformat und hält Personen im Bild.'), ...(shorts.made.length ? [h('h4', {}, 'Fertig'), h('div', { class: 'captions' }, ...shorts.made.map((x) => h('button', { onclick: () => app.openDraft(x.path) }, h('small', {}, `${time(x.from)} bis ${time(x.to)}`), x.name)))] : [])];
  }
  // ---------- Mehrkamera ----------
  const multicam = work('Aufnahmen werden am Ton ausgerichtet', async (progress, ids) => {
    const list = ids.map((id) => seg(id)), m = (s) => project().materials[s.materialId]; if (list.filter((s) => s?.kind === 'video').length < 2 || list.some((s) => !['video', 'audio'].includes(s.kind) || m(s).compound)) throw new Error('Wähle mindestens zwei Videoclips derselben Szene aus, dazu wenn du willst eine Tonaufnahme.');
    if (list.some((s) => !m(s).hasAudio)) throw new Error('Alle Aufnahmen brauchen Ton, sonst lassen sie sich nicht ausrichten.');
    const peaks = []; for (const s of list) { peaks.push(await Media.waveform(m(s))); progress(peaks.length / list.length / 2); await new Promise((r) => setTimeout(r)); }
    const lags = [0]; let weak = false; for (let i = 1; i < peaks.length; i++) { const r = audioLag(peaks[0], peaks[i]); lags.push(r.lag); if (r.score < 0.25) weak = true; progress(0.5 + i / peaks.length / 2); await new Promise((r2) => setTimeout(r2)); }
    const s = edit((p) => makeMulticam(p, ids, lags)); if (!s) throw new Error('Die Aufnahmen überschneiden sich zeitlich nicht.');
    app.select(s.id); toast(weak ? 'Mehrkamera-Clip erstellt. Der Ton passt nur schlecht zusammen, prüfe, ob die Bilder gleichzeitig laufen.' : 'Mehrkamera-Clip erstellt. Mit den Tasten 1 bis 9 wechselst du am Abspielkopf die Kamera.');
  });
  function camera(n) { const s = cameraOf(project(), player.time); if (!s?.cam.angles[n]) return false; const to = edit((p) => switchCamera(p, s.id, M.snapToFrame(player.time, p.fps), n)); if (to) app.select(to.id); return true; }
  const autoCamera = work('Sprecher werden gesucht', async (_progress, id) => {
    const s = structuredClone(seg(id)), { angles } = s.cam, mats = angles.map((a) => project().materials[a.materialId]); if (mats.some((m) => !m.hasAudio)) throw new Error('Dafür braucht jede Kamera eigenen Ton.');
    const base = s.sourceStart - angles[s.cam.now].offset, list = loudestCamera(await Promise.all(mats.map(Media.waveform)), angles.map((a) => a.offset / US), base / US, (base + s.duration) / US);
    const n = edit((p) => { let now = M.findSegment(p, id).segment, k = 0; for (const [t, cam] of list) { const at = M.snapToFrame(s.start + t * US - base, p.fps); if (at <= now.start) setAngle(now, cam); else { const next = switchCamera(p, now.id, at, cam); if (next) { now = next; k++; } } } return k; });
    toast(n ? `${count(n, 'Ein Wechsel', 'Wechsel')} gesetzt` : 'Eine Kamera ist durchgehend am lautesten, deshalb gibt es keinen Wechsel.');
  });

  // ---------- Eigenschaften ----------
  /** Sagt, was das Hochskalieren bei diesem Clip bewirkt. */
  const sizeNote = (s) => {
    const m = project().materials[s.materialId], c = project().canvas; if (!m?.width) return h('span'); const fit = Math.min(c.width / m.width, c.height / m.height) * (s.transform.scale || 1), size = (k) => `${Math.round(m.width * k)} × ${Math.round(m.height * k)}`;
    return h('p', { class: 'muted' }, !(s.upscale > 1) ? `Original: ${size(1)}` : fit <= 1.05 ? 'Das Original ist schon so groß wie das Projekt. Hochskalieren hilft erst, wenn du hineinzoomst oder das Projekt größer machst.' : `Von ${size(1)} auf ${size(Math.min(s.upscale, fit))}, Kanten bleiben glatt.`);
  };
  function inspector({ s, material, kids, head, plain, slider, select, check, row, button, change }) {
    const seen = s.kind === 'video' || s.kind === 'image', film = s.kind === 'video' && !material.compound, color = (label, key, sub) => row(label, h('input', { type: 'color', class: 'wide', value: s[key][sub], oninput: (e) => change((x) => { x[key][sub] = e.target.value; }, `${key}-${sub}`) }));
    const person = (fn) => guard(async () => { if (!cutoutReady()) toast('Die Personenerkennung wird geladen.'); await loadCutout(); change(fn); }), beauty = (label, k, low = 0) => slider(label, `beauty-${k}`, low, 100, 1, { scale: 100, get: () => s.beauty?.[k] ?? 0, set: (x, v) => { x.beauty ??= plainBeauty(); x.beauty[k] = v; } });
    if (s.cam) kids.push(head('Kameras'), h('div', { class: 'chips cams' }, ...s.cam.angles.map((a, i) => h('button', { title: project().materials[a.materialId]?.name, 'aria-pressed': String(s.cam.now === i), onclick: () => { if (player.time > s.start && player.time < M.segEnd(s)) camera(i); else change((x) => setAngle(x, i)); } }, `Kamera ${i + 1}`))), h('p', { class: 'muted' }, 'Ein Klick wechselt ab dem Abspielkopf.'), button('Automatisch nach Sprecher', () => autoCamera(s.id)));
    if (film) {
      kids.push(head('Auto-Zuschnitt', { reset: s.keyframes.scale || s.keyframes.x ? () => change((x) => { for (const k of ['x', 'y', 'scale']) delete x.keyframes[k]; }) : null }), h('p', { class: 'muted' }, 'Füllt das Bildformat und hält die Person darin.'),
        select('Folgen', { body: 'Ganze Person', head: 'Kopf' }, follow.part, (v) => { follow.part = v; }), check('Größe gleich halten', follow.hold, (v) => { follow.hold = v; }), button('Der Person folgen', () => reframe(s.id), 'crop'));
    }
    if (seen) {
      kids.push(head('Objekt entfernen', { reset: s.erase ? () => change((x) => { x.erase = null; }) : null }), s.erase ? h('span') : h('p', { class: 'muted' }, 'Füllt eine Fläche mit ihrer Umgebung, zum Beispiel ein Logo oder einen Fleck.'), button(s.erase ? 'Fläche neu zeichnen' : 'Fläche im Bild zeichnen', () => erase(s.id), 'edit'));
      if (s.erase && film) kids.push(select('Füllen mit', { '': 'Umgebung', plate: 'Leerem Hintergrund' }, s.erase.plate ? 'plate' : '', (v) => (v ? plate(s.id) : change((x) => { x.erase.plate = null; }))), h('p', { class: 'muted' }, 'Der leere Hintergrund kommt aus anderen Bildern des Clips. Das löscht auch Personen, wenn die Kamera stillsteht.'));
      kids.push(head('Bild verbessern', { reset: () => change((x) => { x.enhance = 0; x.motionBlur = 0; x.flicker = null; x.upscale = 0; x.noise = 0; }) }), select('Auflösung', { 0: 'Wie im Original', 2: '2× hochskalieren', 4: '4× hochskalieren' }, String(s.upscale || 0), (v) => change((x) => { x.upscale = +v; })), sizeNote(s), plain('Entrauschen %', 'noise', 0, 100, 1, 100), plain('Schärfe und Ruhe %', 'enhance', 0, 100, 1, 100), plain('Bewegungsunschärfe %', 'motionBlur', 0, 100, 1, 100));
      if (film) kids.push(check('Flimmern entfernen', !!s.flicker, (v) => (v ? flicker(s.id) : change((x) => { x.flicker = null; }))));
      const on = (keys) => keys.some((k) => s.beauty?.[k]), skin = ['smooth', 'white', 'rosy'], shape = ['slim', 'tall', 'head'], toggle = (keys, values) => ({ on: on(keys), set: (v) => (v ? person((x) => { x.beauty = { ...plainBeauty(), ...x.beauty, ...values }; })() : change((x) => { for (const k of keys) x.beauty[k] = 0; if (Object.values(x.beauty).every((n) => !n)) x.beauty = null; })) });
      kids.push(head('Haut', toggle(skin, { smooth: 0.5, white: 0.2 })), h('p', { class: 'muted' }, 'Wirkt nur auf Hauttöne von Personen.'), ...(on(skin) ? [beauty('Glätten %', 'smooth'), beauty('Aufhellen %', 'white'), beauty('Frische %', 'rosy')] : []));
      kids.push(head('Figur', toggle(shape, { slim: 0.3 })), h('p', { class: 'muted' }, 'Funktioniert am besten mit einer Person vor ruhigem Hintergrund, denn der wird mit verzogen.'), ...(on(shape) ? [beauty('Schlanker %', 'slim', -100), beauty('Beine länger %', 'tall'), beauty('Kopf kleiner %', 'head', -100)] : []));
      kids.push(head('Körpereffekt', { reset: s.body ? () => change((x) => { x.body = null; }) : null }), h('div', { class: 'tiles' }, bodyTile('', !s.body, () => change((x) => { x.body = null; })), ...Object.keys(BODY).map((type) => bodyTile(type, s.body?.type === type, person((x) => { x.body = { amount: 0.7, ...x.body, type, color: BODY[type][1] }; })))));
      if (s.body) kids.push(plain('Stärke %', 'body.amount', 0, 100, 1, 100), color('Farbe', 'body', 'color'));
      kids.push(head('Lichtquelle', { on: !!s.light, set: (v) => (v ? person((x) => { x.light = { x: -0.8, y: 0.4, power: 0.5, dark: 0.35, color: '#ffd9a8' }; })() : change((x) => { x.light = null; })) }), h('p', { class: 'muted' }, 'Setzt ein neues Licht auf Personen.'));
      if (s.light) kids.push(select('Vorlage', { '': 'Eigene', ...Object.fromEntries(Object.entries(LIGHTS).map(([k, v]) => [k, v[0]])) }, Object.keys(LIGHTS).find((k) => LIGHTS[k][1] === s.light.x && LIGHTS[k][2] === s.light.y && LIGHTS[k][3] === s.light.color) ?? '', (v) => { if (v) change((x) => { [, x.light.x, x.light.y, x.light.color] = LIGHTS[v]; }); }), color('Farbe', 'light', 'color'), plain('Stärke %', 'light.power', 0, 200, 1, 100), plain('Umgebung dunkler %', 'light.dark', 0, 100, 1, 100), plain('Waagerecht', 'light.x', -1.5, 1.5, 0.05), plain('Senkrecht', 'light.y', -1.5, 1.5, 0.05));
      const others = project().tracks.flatMap((t) => t.segments).filter((x) => x.id !== s.id && ['video', 'image'].includes(x.kind) && !project().materials[x.materialId]?.compound);
      if (!material.compound) kids.push(head('Farben angleichen'), button('Bild automatisch ausgleichen', () => balance(s.id), 'adjust'), others.length ? select('Wie in Clip', { '': 'Clip wählen', ...Object.fromEntries(others.map((x) => [x.id, `${app.stamp(x.start).slice(3, 8)} ${project().materials[x.materialId]?.name ?? ''}`])) }, '', (v) => { if (v) matchTo(s.id, v); }) : h('p', { class: 'muted' }, 'Mit einem zweiten Clip kannst du dessen Farben übernehmen.'));
    }
    if ((s.kind === 'video' || s.kind === 'audio') && material.hasAudio) {
      kids.push(head('Stimme trennen'), select('Behalten', { '': 'Alles', voice: 'Nur die Stimme', music: 'Nur Musik und Geräusche' }, s.split, (v) => change((x) => { x.split = v; })), check('Studioklang für Stimmen', !!s.studio, (v) => change((x) => { x.studio = v; })), h('p', { class: 'muted' }, 'Reste bleiben hörbar. Am besten klappt es, wenn die Stimme in der Mitte und die Musik breit klingt.'));
      kids.push(head('Tonhöhe', { reset: s.pitch ? () => change((x) => { x.pitch = 0; }) : null }), h('div', { class: 'chips' }, ...Object.entries(PITCHES).map(([n, v]) => h('button', { 'aria-pressed': String(s.pitch === v), onclick: () => change((x) => { x.pitch = v; }) }, n))), plain('Halbtöne', 'pitch', -12, 12, 1));
    }
  }
  return { inspector, textPage, shortsPage, reframe, reframeAll, follow, flicker, plate, erase, matchTo, balance, readClip, cutText, script, shorts, makeShorts, multicam, camera, autoCamera };
}
