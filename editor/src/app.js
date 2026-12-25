import * as M from './core/model.js';
import * as E from './core/edit.js';
import * as K from './core/keyframes.js';
import { importCapCutDraft } from './core/capcut-import.js';
import { parseSrt, writeSrt } from './core/srt.js';
import { breakCompound, clampToMaterial, makeCompound, setCompound, usedMaterials } from './core/compound.js';
import { ANIM_IN, ANIM_LOOP, TEXT_GROUPS, TEXT_IN, TEXT_LOOP, animationAt } from './core/animation.js';
import { HSL_BANDS, WHEELS, defaultGrade, defaultWheels, evalCurve, wheelRgb } from './core/color.js';
import { BLEND_NAMES, FILTERS, MASKS, SHAPES, TRANSITIONS, drawLook, drawText, fromPicture, mixFrames, segmentBox, shapePath, toPicture } from './engine/compositor.js';
import { cameraPath, findScenes, followPoint, steady, thin } from './engine/analyse.js';
import { useMaterials } from './engine/compound.js';
import { LIVE } from './engine/live-stickers.js';
import { SPEECH_RATE, speechParts, toCues, toSpeech } from './core/captions.js';
import { loadCutout } from './engine/cutout.js';
import { EFFECTS, defaultChroma, process } from './engine/gl.js';
import { EQ_BANDS, EQ_PRESETS, VOICES, audibleSegments, encodeWav, mixProject, findBeats, loudness } from './engine/audio.js';
import { EMOJIS, GROUPS, SPEED_CURVES, TEXT_EFFECTS, TEXT_TEMPLATES, shapeIcon } from './presets.js';
import { curveEditor } from './curve-editor.js';
import { icon } from './icons.js';
import { SOUNDS, renderSound } from './sfx.js';
import * as Media from './engine/media.js';
import { PLACES as PRO_PLACES, createPro } from './pro.js';
import { HEIGHTS, dressAudio, volumeAt } from './wave.js';
import { COMMANDS, Keymap, comboOf, show as showCombo } from './shortcuts.js';
import * as Layout from './layout.js';
import { applyTheme } from './theme.js';
import { askTerms, createSettings, tidy } from './settings.js';
import { TERMS_VERSION } from './terms.js';
import { T, startI18n } from './i18n.js';
import { Player } from './engine/player.js';
import { exportGif, exportVideo, grabFrame, renderStill } from './engine/exporter.js';
import { createClaude } from './claude.js';
import { startTouch } from './mobile/touch.js';

const $ = (id) => document.getElementById(id);
const { US } = M;
const MOBILE = !!window.host.mobile, say = (pc, phone) => (MOBILE ? phone : pc); // auf dem Handy stellt mobile/host.js window.host bereit
let touch = null; // Bedienung fürs Handy, siehe mobile/touch.js
const HEAD = MOBILE ? 44 : 174; // Spurkopf und Titelbild-Knopf
const NAME = new URLSearchParams(location.search).get('name') || 'Editor';
document.title = NAME; document.querySelector('.brand').textContent = NAME;
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'style') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.filter((x) => x != null));
  return el;
};

let history = new E.History(M.createProject());
/** Kleine Ablage für Einstellungen, Gemerktes und Voreinstellungen. */
const stored = (key, base) => { try { return JSON.parse(localStorage.getItem(key)) ?? base; } catch { return base; } };
const store = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const PREFS = { still: 5, text: 3, transition: 0.5, quality: 1, clickSeek: true, audioHeight: 'mittel', waveStyle: 'spiegel', videoHeight: 'mittel', snapPx: 8, nudge: 10, autosave: 1.5, startPage: 'start', guides: false, axis: true, toastTime: 5, exportEdge: 1080, exportQuality: 'high', previewEdge: 1080, lang: '', theme: 'dunkel', accent: '#00c1cd', uiScale: 100, keys: {}, terms: 0, ...(window.host.mobile ? { previewEdge: 720, videoHeight: 'klein', axis: false } : {}) };
const prefs = tidy({ ...PREFS, ...stored('einstellungen', {}) }, PREFS);
const lang = ['de', 'en'].includes(prefs.lang) ? prefs.lang : new URLSearchParams(location.search).has('e2e') ? 'de' : 'en'; // Startsprache Englisch, Deutsch steht in den Einstellungen; die Tests laufen auf Deutsch
startI18n(lang); history.project.name = T(history.project.name);
const LOCALE = lang === 'en' ? 'en-GB' : 'de-DE';
const keymap = new Keymap(prefs.keys), keyOf = (id) => showCombo(keymap.first(id), lang);
const savePrefs = () => store('einstellungen', prefs);
let extra = { of: null, ids: [] }; // weitere ausgewählte Clips neben selected
const picked = () => (selected ? [selected, ...(extra.of === selected ? extra.ids.filter((id) => M.findSegment(project(), id)) : [])] : []);
function pickMany(ids) { selected = ids[0] ?? null; extra = { of: selected, ids: ids.slice(1) }; propTab = ''; changed(); }
let projectPath = null, selected = null, tab = 'media', saved = '', picking = null;
const project = () => history.project;
useMaterials(() => project().materials);
const nest = []; // offene Ebenen über dem gerade bearbeiteten Verbundclip
const selection = () => (selected ? M.findSegment(project(), selected) : null);
const player = new Player($('view'), project);
for (const b of document.querySelectorAll('[data-icon]')) b.prepend(icon(b.dataset.icon));
$('play').append(icon('play'));
let viewZoom = 0; // 0 = einpassen
const pxPerSecond = () => 4 * 1.055 ** +$('zoom').value;
const toX = (t) => HEAD + (t / US) * pxPerSecond();
const toTime = (x) => Math.max(0, ((x - HEAD) / pxPerSecond()) * US);

let toastTimer;
function toast(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, prefs.toastTime * 1000);
}
const guard = (fn) => Object.assign(async (...a) => { try { return await fn(...a); } catch (e) { console.error(e); toast(e.message); } }, { raw: fn }); // raw reicht Fehler weiter

function edit(fn, mergeKey = null) {
  const linked = mergeKey == null && project().linkage !== false;
  const empty = !M.projectDuration(project()), result = history.apply(linked ? (p) => E.withLinkage(p, fn) : fn, mergeKey);
  changed(mergeKey == null);
  if (empty && M.projectDuration(project())) actions.fit(); // der erste Clip soll ganz zu sehen sein
  return result;
}
let autosaveTimer;
function changed(full = true) {
  if (selected && M.findSegment(project(), selected)?.track.locked) selected = null; // Gesperrtes ist nicht auswählbar
  if (selected && !selection()) selected = null;
  renderTimeline();
  if (full) { renderInspector(); renderPanel(); }
  renderChrome();
  player.refresh();
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => flush().catch(() => {}), prefs.autosave * 1000);
}
// Jedes Projekt bekommt beim ersten Schnitt eine Datei im Projektordner und speichert sich dort selbst.
// Projekte, die woanders liegen, werden nur mit Strg+S geschrieben.
let ownFile = false, flushing = Promise.resolve(), listedAs = '';
const inTest = new URLSearchParams(location.search).has('e2e');
let drafts = !inTest;
function flush(leaving = false) {
  clearTimeout(autosaveTimer);
  return (flushing = flushing.catch(() => {}).then(async () => {
    const p = whole(), text = JSON.stringify(p, null, 1);
    try {
      await window.host.writeAutosave(JSON.stringify(p));
      if (drafts && (ownFile || (!projectPath && M.projectDuration(p)))) {
        if (!projectPath) { projectPath = await window.host.draftNew(p.name); ownFile = true; rememberPath(p); renderInspector(); }
        if (text !== saved) { await window.host.saveProject({ path: projectPath, text }); saved = text; }
        if (leaving && listedAs !== projectPath + text) { await remember(); listedAs = projectPath + text; }
      }
      $('autosaved').textContent = `Automatisch gespeichert: ${new Date().toLocaleTimeString(LOCALE)}`;
    } catch (e) { console.error(e); $('autosaved').textContent = 'Automatische Sicherung fehlgeschlagen'; throw e; }
  }));
}
/** Das ganze Projekt, auch während ein Verbundclip offen ist. */
function whole() {
  let p = project();
  for (const level of [...nest].reverse()) { const outer = structuredClone(level.history.project); putBack(outer, level, p); p = outer; }
  return p;
}
/** Überträgt den Inhalt eines bearbeiteten Verbundclips ins äußere Projekt. */
function putBack(outer, level, inner) {
  for (const [id, m] of Object.entries(inner.materials)) if (id !== level.id) outer.materials[id] = structuredClone(m);
  if (!M.projectDuration(inner) || content(inner) === level.content) return;
  setCompound(outer, outer.materials[level.id], inner); clampToMaterial(outer, level.id);
}
const content = (p) => JSON.stringify([p.tracks, p.canvas, p.fps]);
function openCompound(segId) {
  const s = M.findSegment(project(), segId)?.segment, m = project().materials[s?.materialId];
  if (!m?.compound) return;
  // Der Verbundclip selbst und alles, was ihn enthält, darf nicht in sich selbst liegen
  const materials = Object.fromEntries(Object.entries(structuredClone(project().materials)).filter(([id, x]) => id !== m.id && !(x.compound && usedMaterials({ ...x.compound, materials: project().materials }).has(m.id))));
  const p = M.upgradeProject({ ...M.createProject(m.name), ...structuredClone(m.compound), materials }), at = M.toSourceTime(s, Math.max(s.start, Math.min(player.time, M.segEnd(s))));
  player.pause(); nest.push({ history, id: m.id, time: player.time, name: m.name, content: content(p) });
  history = new E.History(p); selected = null; player.seek(Math.min(at, m.duration)); changed(); actions.fit();
}
function closeCompound() {
  const level = nest.pop(), inner = project(); if (!level) return;
  player.pause(); history = level.history; selected = null;
  if (M.projectDuration(inner)) history.apply((p) => putBack(p, level, inner)); else toast('Der Verbundclip war leer, deshalb bleibt sein alter Inhalt.');
  player.seek(level.time); changed(); actions.fit();
}
const closeAll = () => { while (nest.length) closeCompound(); };
const rememberPath = (p) => store('letztes', { id: p.id, path: projectPath, own: ownFile });

// ---------- Kopfzeile und Vorschau ----------
const RATIOS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:3': [1440, 1080], '3:4': [1080, 1440], '4:5': [1080, 1350], '21:9': [2520, 1080] };
$('ratio').append(...Object.keys(RATIOS).map((r) => h('option', { value: r }, r)), h('option', { value: 'custom', hidden: true }, 'Eigene'));

function renderChrome() {
  const p = project();
  $('undo').disabled = !history.past.length; $('redo').disabled = !history.future.length;
  if (document.activeElement !== $('name')) $('name').value = p.name;
  const empty = !M.projectDuration(p);
  $('export').disabled = empty;
  const { width, height } = p.canvas, k = Math.min(1, prefs.previewEdge / Math.min(width, height));
  const w = Math.round(width * k * prefs.quality), hh = Math.round(height * k * prefs.quality);
  if ($('view').width !== w || $('view').height !== hh) { $('view').width = w; $('view').height = hh; }
  fitView();
  $('ratio').value = Object.entries(RATIOS).find(([, [a, b]]) => Math.abs(a / b - width / height) < 0.005)?.[0] ?? 'custom';
  const s = selection();
  const kind = s?.segment.kind, seen = ['video', 'image', 'text'].includes(kind);
  for (const id of ['split', 'cutLeft', 'cutRight']) $(id).disabled = empty;
  for (const id of ['delete', 'duplicate']) $(id).disabled = !s;
  for (const id of ['freeze', 'detach']) $(id).disabled = kind !== 'video';
  $('reverse').disabled = kind !== 'video' && kind !== 'audio'; $('mirror').disabled = $('rotate').disabled = !seen; $('crop').disabled = kind !== 'video' && kind !== 'image';
  for (const id of ['magnet', 'snap', 'linkage']) $(id).setAttribute('aria-pressed', String(p[id] !== false));
  $('axis').setAttribute('aria-pressed', String(axis)); $('toolSelect').replaceChildren(icon(cutting ? 'blade' : 'pointer')); $('quality').textContent = { 1: 'Voll', 0.5: '1/2', 0.25: '1/4' }[prefs.quality];
  $('record').setAttribute('aria-pressed', String(!!recorder));
  $('crumb').hidden = !nest.length;
  if (nest.length) $('crumb').replaceChildren(h('button', { onclick: closeCompound }, 'Zurück'), h('span', {}, `Du bearbeitest „${nest.at(-1).name}“`));
  clock();
}
/** Vorschaubild einpassen oder vergrößern. */
function fitView() {
  const { width, height } = project().canvas, s = $('screen'), k = Math.min((s.clientWidth - 16) / width, (s.clientHeight - 16) / height) * (viewZoom || 1);
  if (k > 0) Object.assign($('view').style, { width: `${width * k}px`, height: `${height * k}px` });
}
const stamp = (t) => {
  const f = Math.floor((t * project().fps) / US + 0.001), fps = Math.round(project().fps), s = Math.floor(f / fps);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, f % fps].map((n) => String(n).padStart(2, '0')).join(':');
};
function clock() {
  $('now').textContent = stamp(player.time); $('total').textContent = stamp(M.projectDuration(project()));
  $('playhead').style.left = `${toX(player.time)}px`;
  renderBox();
}
player.onTime = () => {
  clock();
  $('meter').style.setProperty('--v', player.level());
  if (player.playing) {
    const s = $('scroller'), x = toX(player.time);
    if (x > s.scrollLeft + s.clientWidth - 40 || x < s.scrollLeft) s.scrollLeft = x - 80;
  } else if (selected) renderInspector();
};
player.onState = (on) => { $('play').replaceChildren(icon(on ? 'pause' : 'play')); $('play').setAttribute('aria-label', on ? 'Pause' : 'Wiedergabe'); if (!on) { $('meter').style.setProperty('--v', 0); renderInspector(); } };

// ---------- Bibliothek ----------
const TABS = { media: 'Medien', audio: 'Audio', text: 'Text', sticker: 'Sticker', effect: 'Effekte', transition: 'Übergänge', caption: 'Untertitel', filter: 'Filter', adjust: 'Anpassung' };
const pages = {};
function renderTabs() {
  $('tabs').replaceChildren(...Object.entries(TABS).map(([id, name]) => h('button', { role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; query = ''; renderTabs(); renderPanel(); } }, icon(id), name)));
}
const favs = new Set(stored('gemerkt', []));
const TEXT_ONLY = new Set(['type', ...Object.keys(TEXT_IN), ...Object.keys(TEXT_LOOP)]);
/** Kachel; mit key bekommt sie einen Stern zum Merken. */
function card(label, thumb, onclick, extra = '', key = '') {
  const el = h('button', { class: `card ${extra}`, onclick, title: label }, h('span', { class: 'pic' }, thumb), h('span', { class: 'label' }, label));
  if (key) el.firstChild.append(h('i', { class: `star ${favs.has(key) ? 'on' : ''}`, title: favs.has(key) ? 'Nicht mehr merken' : 'Merken', onclick: (e) => { e.stopPropagation(); if (!favs.delete(key)) favs.add(key); store('gemerkt', [...favs]); renderPanel(); } }, icon('star')));
  return el;
}
const swatch = (css, text = '') => h('span', { class: 'thumb', style: css }, text);

/** Legt eine Spur über das ganze Bild an, die Filter oder Effekte trägt. */
function addEffectLayer(fields) {
  selected = edit((q) => {
    const seg = M.createSegment('effect', { start: Math.round(player.time), ...fields });
    const track = E.trackFor(q, 'effect', seg.start, seg.duration);
    track.segments.push(seg); track.segments.sort((a, b) => a.start - b.start);
    return seg;
  }).id;
  changed();
}
const pictured = (m) => m && (m.kind === 'video' || m.kind === 'image');
/** Bild, an dem Filter und Effekte gezeigt werden: ausgewählter Clip, sonst das erste Medium. */
function sampleMaterial() {
  const all = Object.values(project().materials), own = project().materials[selection()?.segment.materialId];
  const m = pictured(own) ? own : all.find(pictured);
  return m && !Media.isOffline(m) ? m : null;
}
let demo = null, demo2 = null;
function demoPicture() {
  if (!demo) {
    demo = new OffscreenCanvas(120, 120); const c = demo.getContext('2d'), g = c.createLinearGradient(0, 0, 0, 120);
    g.addColorStop(0, '#e9b46c'); g.addColorStop(0.5, '#c9775a'); g.addColorStop(0.58, '#3f7f73'); g.addColorStop(1, '#26504f');
    c.fillStyle = g; c.fillRect(0, 0, 120, 120); c.fillStyle = '#fff3d6'; c.beginPath(); c.arc(84, 36, 12, 0, 7); c.fill(); c.fillStyle = '#17363a'; c.fillRect(28, 52, 13, 46); c.fillRect(46, 66, 20, 32);
  }
  return demo;
}
function demoSecond() {
  if (!demo2) {
    demo2 = new OffscreenCanvas(120, 120); const c = demo2.getContext('2d'), g = c.createLinearGradient(0, 0, 120, 120);
    g.addColorStop(0, '#163a6b'); g.addColorStop(0.6, '#3c7fc0'); g.addColorStop(1, '#9fd8e8');
    c.fillStyle = g; c.fillRect(0, 0, 120, 120); c.fillStyle = '#0d2342'; c.beginPath(); c.moveTo(0, 104); c.lineTo(38, 50); c.lineTo(62, 82); c.lineTo(84, 60); c.lineTo(120, 104); c.lineTo(120, 120); c.lineTo(0, 120); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(28, 26, 8, 0, 7); c.fill();
  }
  return demo2;
}
/** Vorschaubild, das beim Überfahren läuft. draw(ctx, bild, sekunden). Fertige Kacheln werden wiederverwendet. */
const moving = new Map();
function liveThumb(key, rest, draw) {
  const m = sampleMaterial(), id = `${key}|${m?.path ?? ''}`;
  if (moving.has(id)) return moving.get(id);
  const c = h('canvas', { width: 120, height: 120 }), el = h('span', { class: 'thumb' }, c), ctx = c.getContext('2d');
  let picture = demoPicture(), timer;
  const paint = (t) => { ctx.reset(); draw(ctx, picture, t); };
  if (m) Media.thumbnails(m).then((list) => { if (list.length && lively(list[list.length >> 1])) { const p = list[list.length >> 1], k = Math.max(120 / p.width, 120 / p.height); picture = new OffscreenCanvas(120, 120); picture.getContext('2d').drawImage(p, (120 - p.width * k) / 2, (120 - p.height * k) / 2, p.width * k, p.height * k); paint(rest); } }).catch(() => {});
  paint(rest);
  el.onpointerenter = () => { let t = 0; clearInterval(timer); timer = setInterval(() => { if (!el.isConnected) return clearInterval(timer); paint((t += 0.04)); }, 40); };
  el.onpointerleave = () => { clearInterval(timer); paint(rest); };
  if (moving.size > 400) moving.clear();
  moving.set(id, el);
  return el;
}
/** Einfarbige Bilder zeigen keinen Effekt; dann bleibt es beim Beispielbild. */
function lively(c) {
  const x = new OffscreenCanvas(8, 8).getContext('2d'); x.drawImage(c, 0, 0, 8, 8); const d = x.getImageData(0, 0, 8, 8).data; let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return hi - lo > 16;
}
const effectThumb = (type) => liveThumb(`fx:${type}`, 0.05, (ctx, pic, t) => ctx.drawImage(process(pic, 120, 120, [{ name: type, amount: 0.7 }], t), 0, 0));
const transitionThumb = (type) => liveThumb(`tr:${type}`, 0.55, (ctx, pic, t) => { const f = (t % 1.5) / 1.1; if (f >= 1) ctx.drawImage(demoSecond(), 0, 0); else mixFrames(ctx, type, f, pic, demoSecond(), 120, 120); });
const filterThumb = (id) => liveThumb(`look:${id}`, 0, (ctx, pic) => drawLook(ctx, pic, FILTERS[id].adjust));
const thumbUrls = new Map();
function thumbUrl(m) {
  if (!thumbUrls.has(m.path)) thumbUrls.set(m.path, Media.thumbnails(m).then(async ([c]) => {
    const blob = c.convertToBlob ? await c.convertToBlob() : await new Promise((r) => c.toBlob(r));
    return URL.createObjectURL(blob);
  }));
  return thumbUrls.get(m.path);
}

const flat = (s) => ({ ...M.defaultTextStyle(), shadow: false, ...s });
const styled = (s) => ({ style: { ...M.defaultTextStyle(), ...s } });
const captionLook = () => ({ transform: { ...M.defaultTransform(), y: -0.75 }, ...styled({ size: 8, strokeWidth: 0.5, shadow: false }) });
const putText = (fields) => () => { selected = edit((q) => E.addText(q, player.time, { duration: Math.round(prefs.text * US), ...fields, ...(fields.text ? { text: T(fields.text) } : {}) })).id; propTab = ''; changed(); touch?.props(); };
const grid = (...cards) => h('div', { class: 'grid' }, ...cards);
const pill = (label, name, fn, cls = '') => h('button', { class: `pill ${cls}`, onclick: fn }, icon(name), label);
const importButton = () => h('button', { class: 'import big', onclick: importMedia }, icon('add'), 'Importieren', h('small', {}, say('Videos, Bilder und Musik, auch mit der Maus hierher ziehen', 'Videos, Bilder und Musik von deinem Handy')));
const recordButton = () => pill(recorder ? 'Aufnahme beenden' : 'Aufnehmen', 'mic', toggleRecording, recorder ? 'live' : '');
/** Medienliste mit Suche, Ansicht, Sortierung und Artfilter. */
const mediaView = { sort: 'Importzeit', kind: 'Alle', list: false };
function mediaPage(kinds) {
  const all = Object.values(project().materials).filter((m) => kinds.includes(m.kind) && !m.sfx && !m.stock && !m.hidden);
  if (!all.length) return [importButton()];
  const names = { Video: 'video', Bild: 'image', Ton: 'audio' }, list = all.filter((m) => mediaView.kind === 'Alle' || kinds.length < 2 || m.kind === names[mediaView.kind]);
  if (mediaView.sort === 'Name') list.sort((a, b) => a.name.localeCompare(b.name, 'de')); else if (mediaView.sort === 'Länge') list.sort((a, b) => b.duration - a.duration); else if (mediaView.sort === 'Art') list.sort((a, b) => a.kind.localeCompare(b.kind));
  const tool = (id, name, title, items) => { const b = h('button', { id, class: 'tool', title, 'aria-label': title }, icon(name)); b.onclick = () => (items ? openMenu(b, items()) : (mediaView.list = !mediaView.list, renderPanel())); if (items) b.dataset.opens = ''; return b; };
  return [h('div', { class: 'topbar' }, pill('Importieren', 'add', importMedia, 'accent'), recordButton(), searchField('Medien suchen'),
    tool('mediaList', mediaView.list ? 'tiles' : 'list', mediaView.list ? 'Als Kacheln zeigen' : 'Als Liste zeigen'),
    tool('mediaSort', 'sort', 'Sortieren', () => ['Importzeit', 'Name', 'Länge', 'Art'].map((n) => ({ label: n, on: mediaView.sort === n, run: () => { mediaView.sort = n; renderPanel(); } }))),
    kinds.length > 1 ? tool('mediaKind', 'funnel', 'Nach Art filtern', () => ['Alle', ...Object.keys(names)].map((n) => ({ label: n, on: mediaView.kind === n, run: () => { mediaView.kind = n; renderPanel(); } }))) : null),
    h('h4', {}, mediaView.kind === 'Alle' || kinds.length < 2 ? 'Alle' : mediaView.kind), h('div', { class: `grid wide ${mediaView.list ? 'rows' : ''}` }, ...list.map(materialCard))];
}
const searchField = (placeholder) => h('input', { type: 'search', placeholder, 'aria-label': placeholder, value: query, oninput: (e) => { query = e.target.value; sift(); } });
/** Abschnitte mit Überschrift je Gruppe. */
const sections = (kind, make) => Object.entries(GROUPS[kind]).flatMap(([name, ids]) => { const t = h('h4', {}, name); t.dataset.group = name; return [t, grid(...ids.map(make))]; });
const remembered = (kind, make) => { const ids = Object.values(GROUPS[kind]).flat().filter((id) => favs.has(`${kind}:${id}`)); return ids.length ? [grid(...ids.map(make))] : [h('p', {}, 'Noch nichts gemerkt. Klick auf den Stern einer Kachel, dann liegt sie hier.')]; };
const effectCard = (type) => card(EFFECTS[type], effectThumb(type), () => {
  const s = selection()?.segment;
  if (!s || !['video', 'image', 'effect'].includes(s.kind)) return addEffectLayer({ effects: [{ type, amount: 0.6 }] });
  edit((q) => { const list = M.findSegment(q, s.id).segment.effects; if (!list.some((x) => x.type === type)) list.push({ type, amount: 0.6 }); });
  showProps('Effekte');
}, '', `effect:${type}`);
const transitionCard = (id) => card(TRANSITIONS[id], transitionThumb(id), () => {
  // Passt die Auswahl nicht, gilt der Schnitt, der dem Abspielkopf am nächsten liegt
  const near = M.mainTrack(project()).segments.slice(0, -1).sort((a, b) => Math.abs(M.segEnd(a) - player.time) - Math.abs(M.segEnd(b) - player.time)), first = selected && near.find((s) => s.id === selected);
  for (const s of first ? [first, ...near] : near) if (edit((q) => E.setTransition(q, s.id, id, prefs.transition * US))) { selected = s.id; changed(); return showProps('Übergang'); }
  toast('Übergänge brauchen zwei Clips, die auf der Hauptspur direkt aneinander liegen.');
}, '', `transition:${id}`);
const filterCard = (id) => card(FILTERS[id].name, filterThumb(id), () => {
  const s = selection()?.segment;
  if (s && s.kind !== 'text' && s.kind !== 'audio') { edit((q) => { M.findSegment(q, s.id).segment.filter = id; }); showProps('Anpassen'); } else addEffectLayer({ filter: id });
}, '', `filter:${id}`);

// Selbst gezeichnete Hintergründe
const fillWith = (...colors) => (c, w, hh) => { const g = c.createLinearGradient(0, 0, w, hh); colors.forEach((x, i) => g.addColorStop(colors.length < 2 ? 0 : i / (colors.length - 1), x)); c.fillStyle = g; c.fillRect(0, 0, w, hh); };
const STOCK = {
  black: ['Schwarz', fillWith('#000')], white: ['Weiß', fillWith('#fff')], green: ['Grünfläche', fillWith('#00c800')], blue: ['Blaufläche', fillWith('#0047ff')],
  dawn: ['Morgenrot', fillWith('#2b1055', '#d76d77', '#ffaf7b')], sea: ['Tiefsee', fillWith('#02111f', '#0b486b', '#3b8d99')], mint: ['Minze', fillWith('#0f9b8e', '#b8f2d0')], dusk: ['Dämmerung', fillWith('#0f0c29', '#302b63', '#7a4b8f')],
  grid: ['Raster', (c, w, hh) => { fillWith('#0e1a2b')(c, w, hh); c.strokeStyle = '#2c4a72'; c.lineWidth = w / 960; const s = w / 24; c.beginPath(); for (let x = 0; x <= w; x += s) { c.moveTo(x, 0); c.lineTo(x, hh); } for (let y = 0; y <= hh; y += s) { c.moveTo(0, y); c.lineTo(w, y); } c.stroke(); }],
  rays: ['Strahlen', (c, w, hh) => { fillWith('#f2b632')(c, w, hh); c.fillStyle = '#f7cd62'; for (let i = 0; i < 16; i += 1) { const a = (i * Math.PI) / 8; c.beginPath(); c.moveTo(w / 2, hh / 2); c.lineTo(w / 2 + Math.cos(a) * w, hh / 2 + Math.sin(a) * w); c.lineTo(w / 2 + Math.cos(a + 0.196) * w, hh / 2 + Math.sin(a + 0.196) * w); c.fill(); } }],
  dots: ['Punkte', (c, w, hh) => { fillWith('#f4e7da')(c, w, hh); c.fillStyle = '#d9583b'; const s = w / 20; for (let y = 0; y * s < hh + s; y++) for (let x = 0; x < 21; x++) { c.beginPath(); c.arc((x + (y % 2) / 2) * s, y * s, s * 0.16, 0, 7); c.fill(); } }],
  bars: ['Testbild', (c, w, hh) => ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'].forEach((x, i) => { c.fillStyle = x; c.fillRect(Math.floor((i * w) / 7), 0, Math.ceil(w / 7), hh); })],
};
const addStock = guard(async (id) => {
  const [name, draw] = STOCK[id];
  let m = Object.values(project().materials).find((x) => x.stock === id && !Media.isOffline(x));
  if (!m) { const c = new OffscreenCanvas(1920, 1080); draw(c.getContext('2d'), 1920, 1080); m = { ...await Media.probe(await window.host.writeAsset({ name, extension: 'png', data: new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()) })), stock: id, name: T(name) }; }
  selected = edit((p) => E.addClip(p, E.addMaterial(p, m), { still: prefs.still * US })).id; changed();
});
function stockThumb(id) { const c = h('canvas', { width: 160, height: 90 }); STOCK[id][1](c.getContext('2d'), 160, 90); return h('span', { class: 'thumb' }, c); }

// Eigene Voreinstellungen
const LOOK_KEYS = ['adjust', 'filter', 'filterStrength', 'grade', 'off'];
const savePreset = guard(async (kind) => {
  const s = selection().segment, list = stored('voreinstellungen', []), name = await ask('Voreinstellung speichern', 'Name', T(`Voreinstellung ${list.length + 1}`));
  if (!name) return;
  store('voreinstellungen', [...list, { id: M.newId('v'), kind, name, data: kind === 'text' ? structuredClone(s.style) : Object.fromEntries(LOOK_KEYS.map((k) => [k, structuredClone(s[k])])) }]); renderPanel(); toast(`„${name}“ liegt unter ${kind === 'text' ? 'Text' : 'Anpassung'}, Deine Voreinstellungen`);
});
function presetPage(kind) {
  const list = stored('voreinstellungen', []).filter((v) => v.kind === kind);
  if (!list.length) return [h('p', {}, kind === 'text' ? 'Wähle einen Text und speichere sein Aussehen rechts unten als Voreinstellung.' : 'Wähle einen Clip und speichere seine Farben rechts unter Anpassen als Voreinstellung.')];
  return [grid(...list.map((v) => {
    const el = card(v.name, kind === 'text' ? swatch(`font-size:24px;font-weight:700;font-family:'${v.data.font}';color:${v.data.color};${v.data.background ? `background-color:${v.data.background}` : ''}`, 'Aa') : liveThumb(`preset:${v.id}`, 0, (ctx, pic) => drawLook(ctx, pic, v.data.adjust)), () => {
      const s = selection()?.segment;
      if (kind === 'text') { if (s?.kind === 'text' && !s.shape) edit((q) => { M.findSegment(q, s.id).segment.style = structuredClone(v.data); }); else putText({ style: v.data })(); }
      else if (s && ['video', 'image', 'effect'].includes(s.kind)) { edit((q) => { Object.assign(M.findSegment(q, s.id).segment, structuredClone(v.data)); }); showProps('Anpassen'); } else addEffectLayer(v.data);
    });
    el.oncontextmenu = (e) => { e.preventDefault(); openMenu(e, [{ label: 'Voreinstellung löschen', run: () => { store('voreinstellungen', stored('voreinstellungen', []).filter((x) => x.id !== v.id)); renderPanel(); } }]); };
    return el;
  })), h('p', {}, 'Rechtsklick auf eine Kachel löscht sie.')];
}
/** Fragt einen kurzen Text ab; null bei Abbruch. */
function ask(title, label, value) {
  $('askTitle').textContent = title; $('askLabel').textContent = label; $('askValue').value = value; $('askDialog').returnValue = ''; $('askDialog').showModal(); $('askValue').select();
  return new Promise((done) => { $('askDialog').onclose = () => done($('askDialog').returnValue === 'ok' ? $('askValue').value.trim() : null); });
}
function materialCard(m) {
  const offline = Media.isOffline(m), thumb = swatch('', offline ? 'Datei fehlt' : '');
  if (!offline && m.kind === 'audio') { thumb.classList.add('sound'); thumb.append(icon('audio')); }
  if (!offline && m.kind !== 'audio') thumbUrl(m).then((url) => { thumb.style.backgroundImage = `url(${url})`; }).catch(() => {});
  if (m.duration) { const s = Math.round(m.duration / US); thumb.append(h('span', { class: 'time' }, `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`)); }
  if (Object.values(project().tracks).some((t) => t.segments.some((s) => s.materialId === m.id))) thumb.append(h('span', { class: 'used' }, 'Hinzugefügt'));
  const el = card(m.name, thumb, () => { if (!offline) selected = edit((q) => E.addClip(q, m, { start: m.kind === 'audio' ? player.time : null, still: prefs.still * US })).id, changed(); }, offline ? 'offline' : '');
  el.draggable = !offline && !MOBILE; el.ondragstart = (e) => { e.dataTransfer.setData('text/x-material', m.id); e.dataTransfer.effectAllowed = 'copy'; };
  el.oncontextmenu = (e) => {
    e.preventDefault(); const used = usedMaterials(project()).has(m.id);
    openMenu(e, [{ label: 'An die Hauptspur hängen', off: offline || m.kind === 'audio', run: () => el.click() }, { label: 'Als Bild-in-Bild einfügen', off: offline || m.kind === 'audio', run: () => { selected = edit((q) => E.addClip(q, m, { overlay: true, start: player.time, still: prefs.still * US })).id; changed(); } }, { line: true }, { label: used ? 'Entfernen (wird noch verwendet)' : 'Aus dem Projekt entfernen', off: used, run: () => edit((q) => { delete q.materials[m.id]; }) }]);
  };
  return el;
}
const addSound = guard(async (type, at = player.time) => {
  const start = Math.round(at);
  let m = Object.values(project().materials).find((x) => x.sfx === type && !Media.isOffline(x));
  if (!m) { const d = renderSound(type); m = { ...await Media.probe(await window.host.writeAsset({ name: SOUNDS[type].name, extension: 'wav', data: encodeWav([d, d], 48000) })), sfx: type, name: T(SOUNDS[type].name) }; }
  selected = edit((p) => E.addClip(p, E.addMaterial(p, m), { start })).id; changed();
});
// KI-Bild: Beschreibung → Bild → Medium im Projekt
const paint = { prompt: '', format: '16:9', busy: false, until: 0, error: '', local: false, source: 'web', reference: '', done: null };
window.host.hasLocalImages().then((v) => { paint.local = v; if (v) paint.source = 'pc'; if (document.getElementById('paintGo')) renderPanel(); });
window.host.onImageProgress((v) => { paint.done = v; drawPaint(); });
const paintWait = () => paint.source === 'pc' ? 0 : Math.max(0, Math.ceil((paint.until - Date.now()) / 1000));
let paintClock = 0;
function drawPaint() {
  const b = document.getElementById('paintGo'); if (!b) return; const wait = paintWait();
  b.disabled = paint.busy || wait > 0; b.textContent = paint.busy ? (paint.done ? `Bild wird erstellt: ${Math.round(paint.done * 100)} %` : 'Bild wird erstellt') : wait ? `Nächstes Bild in ${wait} s` : 'Bild erstellen';
  const e = document.getElementById('paintError'); e.textContent = paint.error; e.hidden = !paint.error;
  document.getElementById('paintStop').hidden = !(paint.busy && paint.source === 'pc');
  clearTimeout(paintClock); if (wait && !paint.busy) paintClock = setTimeout(drawPaint, 500);
}
/** Vorlage zum Erweitern: das Bild kleiner in die Mitte, ringsum ein grauer Rand, den das Modell füllt. */
async function withBorder(m, format) {
  const [w, hh] = { '16:9': [1344, 768], '9:16': [768, 1344], '1:1': [1024, 1024], '4:3': [1152, 864], '4:5': [896, 1120] }[format], c = new OffscreenCanvas(w, hh), x = c.getContext('2d'), k = Math.min(w / m.width, hh / m.height) * 0.72;
  x.fillStyle = '#808080'; x.fillRect(0, 0, w, hh); x.imageSmoothingQuality = 'high'; x.drawImage(await Media.imageFor(m), (w - m.width * k) / 2, (hh - m.height * k) / 2, m.width * k, m.height * k);
  return (await window.host.writeAsset({ name: 'Vorlage zum Erweitern', extension: 'png', data: new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()) })).path;
}
const makePicture = guard(async () => {
  if (paint.busy || paintWait()) return;
  if (!paint.prompt.trim()) { paint.error = 'Beschreib zuerst, was auf dem Bild sein soll.'; return drawPaint(); }
  paint.busy = true; paint.done = null; paint.error = ''; const pc = paint.source === 'pc', ref = pc && project().materials[paint.reference]; drawPaint(); const prompt = paint.prompt.trim();
  try {
    const r = await (pc ? window.host.makeLocalImage({ prompt, format: paint.format, reference: !ref ? null : prompt === PAINT_JOBS.Erweitern ? await withBorder(ref, paint.format) : ref.path }) : window.host.makeImage({ prompt, format: paint.format }));
    if (r.stopped) paint.error = 'Abgebrochen.'; else if (r.wait) { paint.until = Date.now() + r.wait * 1000; paint.error = 'Der kostenlose Dienst macht gerade Pause. Danach kannst du es noch einmal versuchen.'; } else {
      if (!pc) paint.until = Date.now() + 45000; const m = { ...await Media.probe(r.info), name: prompt.slice(0, 60), ki: true };
      edit((p) => { E.addMaterial(p, m); });
    }
  } catch (e) { paint.error = e.message.replace(/^.*Error: /, ''); }
  paint.busy = false; if (document.getElementById('paintGo')) renderPanel();
});
const PAINT_JOBS = { Erweitern: 'Replace the gray border with a natural continuation of the photo so the scene fills the whole frame. Keep the picture in the middle exactly as it is.', Hintergrund: 'Replace the background with a sunny beach, keep the person unchanged', Entfernen: 'Remove the object in the foreground, fill the area naturally', Licht: 'Relight the scene with warm evening light from the left', Zeichentrick: 'Turn this into a colorful cartoon drawing' };
function paintPage() {
  const made = Object.values(project().materials).filter((m) => m.ki).reverse(), format = h('select', { 'aria-label': 'Format', oninput: (e) => { paint.format = e.target.value; } }, ...[['16:9', 'Querformat 16:9'], ['9:16', 'Hochformat 9:16'], ['1:1', 'Quadrat 1:1'], ['4:3', '4:3'], ['4:5', '4:5']].map(([v, n]) => h('option', { value: v }, n))); format.value = paint.format;
  const pc = paint.source === 'pc', pictures = Object.values(project().materials).filter((m) => m.kind === 'image' && !Media.isOffline(m)), source = h('select', { 'aria-label': 'Womit', disabled: paint.busy, oninput: (e) => { paint.source = e.target.value; paint.error = ''; renderPanel(); } }, h('option', { value: 'pc' }, 'Auf diesem PC (FLUX.2 klein)'), h('option', { value: 'web' }, 'Im Internet (Pollinations)')); source.value = paint.source;
  if (!pictures.some((m) => m.id === paint.reference)) paint.reference = '';
  const reference = h('select', { 'aria-label': 'Vorlage', oninput: (e) => { paint.reference = e.target.value; } }, h('option', { value: '' }, 'Ohne Vorlage'), ...pictures.map((m) => h('option', { value: m.id }, `Ändern: ${m.name}`))); reference.value = paint.reference;
  setTimeout(drawPaint);
  return [h('div', { class: 'speak' }, h('textarea', { 'aria-label': 'Bildbeschreibung', maxlength: 1500, placeholder: 'Was soll auf dem Bild sein? Zum Beispiel: roter Sportwagen am Strand, Sonnenuntergang', value: paint.prompt, oninput: (e) => { paint.prompt = e.target.value; } }), paint.local ? source : null, format, pc ? reference : null, pc ? h('div', { class: 'round' }, ...Object.entries(PAINT_JOBS).map(([n, text]) => h('button', { onclick: () => { paint.prompt = text; if (!paint.reference) paint.reference = pictures.at(-1)?.id ?? ''; renderPanel(); } }, n))) : null, h('button', { id: 'paintGo', class: 'primary', onclick: () => makePicture() }, 'Bild erstellen'), h('button', { id: 'paintStop', class: 'soft', hidden: true, onclick: () => window.host.stopImage() }, 'Abbrechen')),
    h('p', { id: 'paintError', role: 'alert', hidden: true }), ...(made.length ? [h('h4', {}, 'Deine Bilder'), h('div', { class: 'grid wide' }, ...made.map(materialCard))] : []),
    h('p', { class: 'muted' }, pc ? 'Läuft auf deiner Grafikkarte, nichts wird hochgeladen. Mit einer Vorlage beschreibst du, was sich ändern soll, zum Beispiel: Hintergrund durch einen Strand ersetzen.' : 'Kostenlos über Pollinations, ohne Anmeldung. Alle 45 Sekunden ein Bild, mit kleinem Logo in der Ecke. Deine Beschreibung geht an diesen Dienst, schreib also nichts Privates hinein.'),
    h('h4', {}, 'Nano Banana'), h('p', { class: 'muted' }, 'Googles Modell gibt es kostenlos nur in Gemini selbst, mit eigenem Google-Konto. ' + say('Lade das Bild dort herunter und zieh es hier ins Fenster.', 'Speichere das Bild dort und importiere es hier unter Medien.')), h('button', { class: 'soft', onclick: () => window.host.openGemini() }, 'Gemini im Browser öffnen')];
}
// Soundboard: Klick spielt ab, Plus legt den Sound an den Abspielkopf
const board = { list: [], complete: false, error: '', busy: false, search: '', audio: null, on: '' };
async function fillBoard() {
  if (board.busy || board.complete) return; board.busy = true; board.error = '';
  try { while (!board.complete) { Object.assign(board, await window.host.boardMore()); drawBoard(); if (!board.complete) await new Promise((r) => setTimeout(r, 300)); } } catch (e) { board.error = e.message.replace(/^.*Error: /, ''); }
  board.busy = false; drawBoard();
}
function stopBoard() { board.audio?.pause(); board.audio = null; board.on = ''; markBoard(); }
const markBoard = () => { for (const b of document.querySelectorAll('.pad')) b.classList.toggle('on', b.dataset.file === board.on); };
const playBoard = guard(async (s) => {
  const again = board.on === s.file; stopBoard(); if (again) return;
  board.on = s.file; markBoard();
  try { const info = await window.host.boardSound({ file: s.file }); if (board.on !== s.file) return; const a = board.audio = new Audio(info.url); a.onended = () => { if (board.audio === a) stopBoard(); }; await a.play(); } catch (e) { if (board.on === s.file) stopBoard(); if (e.name !== 'AbortError') throw e; }
});
const addBoard = guard(async (s) => {
  const start = Math.round(player.time), info = await window.host.boardSound({ file: s.file, keep: true }), old = Object.values(project().materials).find((m) => m.path === info.path && !Media.isOffline(m));
  const m = old ?? { ...await Media.probe(info), name: s.name }; selected = edit((p) => E.addClip(p, E.addMaterial(p, m), { start })).id; changed();
});
function drawBoard() {
  const box = document.getElementById('pads'); if (!box) return;
  const words = board.search.toLowerCase().split(/\s+/).filter(Boolean), hits = board.list.filter((s) => words.every((w) => s.name.toLowerCase().includes(w)));
  // Nur neue Kacheln anhängen, damit die Liste beim Nachladen nicht springt
  if (box.dataset.search !== board.search) { box.replaceChildren(); box.dataset.search = board.search; }
  box.append(...hits.slice(box.childElementCount).map((s) => { const el = h('div', { class: 'pad' }, h('button', { class: 'hit', title: s.name, onclick: () => playBoard(s) }, h('i', { style: `background:${s.color}` }), h('span', {}, s.name)), h('button', { class: 'plus', title: 'In die Timeline einfügen', 'aria-label': `${s.name} einfügen`, onclick: () => addBoard(s) }, icon('add'))); el.dataset.file = s.file; return el; }));
  document.getElementById('padInfo').textContent = board.error || (board.complete ? (hits.length ? `${hits.length} Sounds` : 'Kein Sound mit diesem Namen.') : `${board.list.length} Sounds geladen, weitere folgen`);
  document.getElementById('padRetry').hidden = !board.error; markBoard();
}
function boardPage() {
  setTimeout(() => { drawBoard(); if (!e2e) fillBoard(); });
  return [h('input', { type: 'search', class: 'search', placeholder: 'Sounds suchen', 'aria-label': 'Sounds suchen', value: board.search, oninput: (e) => { board.search = e.target.value; drawBoard(); } }), h('p', { id: 'padInfo', class: 'muted' }), h('button', { id: 'padRetry', class: 'soft', hidden: true, onclick: () => fillBoard() }, 'Erneut versuchen'), h('div', { id: 'pads' }), h('p', { class: 'muted' }, 'Sounds von Myinstants. Klick spielt ab, Plus fügt am Abspielkopf ein. Viele stammen aus Filmen, Spielen und Liedern: Prüfe die Rechte, bevor du ein Video veröffentlichst.')];
}
/** Inhalt der Bibliothek: Reiter oben, Unterseiten links. */
const PAGES = {
  media: {
    Importieren: () => mediaPage(['video', 'image', 'audio']),
    Aufnehmen: () => [h('button', { class: 'import', onclick: chooseScreen }, icon('screen'), 'Bildschirm oder Fenster'), h('button', { class: 'import', onclick: recordCamera }, icon('camera'), 'Kamera'), h('button', { class: 'import', onclick: toggleRecording }, icon('mic'), recorder ? 'Aufnahme beenden' : 'Nur Stimme'), h('p', {}, 'Die Aufnahme wird im Videoordner gespeichert und an die Hauptspur gehängt.')],
    'KI-Bild': () => paintPage(),
    Shorts: () => pro.shortsPage(),
    Bibliothek: () => [h('h4', {}, 'Hintergründe'), h('div', { class: 'grid wide' }, ...Object.keys(STOCK).map((id) => card(STOCK[id][0], stockThumb(id), () => addStock(id)))), h('p', {}, 'Die Flächen werden beim Einfügen gezeichnet und im Videoordner abgelegt.')],
  },
  audio: {
    Importieren: () => mediaPage(['audio']),
    Soundeffekte: () => [searchField('Soundeffekte suchen'), grid(...Object.entries(SOUNDS).map(([type, s]) => card(s.name, h('span', { class: 'thumb sound' }, icon('audio')), () => addSound(type))))],
    Soundboard: () => boardPage(),
    Aufnahme: () => [h('div', { class: 'topbar' }, recordButton()), h('p', {}, 'Die Aufnahme beginnt am Abspielkopf und landet als Tonclip in der Timeline.')],
  },
  text: {
    'Text hinzufügen': () => [grid(
      card('Standardtext', swatch('font-size:18px;color:#fff', 'Text'), putText({})),
      card('Titel', swatch('font-size:26px;font-weight:700;color:#fff', 'Titel'), putText({ text: 'Titel', ...styled({ size: 18 }) })),
      card('Untertitel', swatch('font-size:14px;color:#fff;align-items:end;padding-bottom:8px', 'Untertitel'), putText({ text: 'Untertitel', ...captionLook() })),
      card('Kasten', swatch('font-size:17px;color:#ffd166', 'Kasten'), putText({ text: 'Hinweis', ...styled({ background: '#000000', color: '#ffd166', shadow: false }) })))],
    'Deine Voreinstellungen': () => presetPage('text'),
    Texteffekte: () => [h('p', {}, 'Klick färbt den ausgewählten Text um. Ohne Auswahl entsteht ein neuer.'), grid(...TEXT_EFFECTS.map((e) => card(e.name, swatch(`font-size:27px;font-weight:800;${e.css}`, 'Text'), () => {
      const s = selection()?.segment;
      if (s?.kind === 'text' && !s.shape) edit((q) => { Object.assign(M.findSegment(q, s.id).segment.style, e.style); }); else putText({ text: e.name, ...styled({ size: 18, ...e.style }) })();
    })))],
    Vorlesen: () => {
      const s = selection()?.segment, area = h('textarea', { 'aria-label': 'Text zum Vorlesen', value: s?.kind === 'text' && !s.shape ? s.text : '', placeholder: 'Was soll gesprochen werden?' }), voice = h('select', { 'aria-label': 'Stimme' }, h('option', {}, 'Stimmen werden geladen')), rate = h('select', { 'aria-label': 'Sprechtempo' }, ...[['0.8', 'Langsam'], ['1', 'Normal'], ['1.25', 'Schnell'], ['1.6', 'Sehr schnell']].map(([v, n]) => h('option', { value: v }, n))); rate.value = '1';
      (voicesList ??= window.host.voices()).then((list) => voice.replaceChildren(...list.map((v) => h('option', { value: v.id }, `${v.name} (${v.lang})`)))).catch(() => { voicesList = null; voice.replaceChildren(h('option', {}, 'Keine Stimme gefunden')); });
      return [h('div', { class: 'speak' }, area, voice, rate, h('button', { class: 'primary', onclick: () => speak(area.value, voice.value, +rate.value, s?.kind === 'text' ? s.start : player.time) }, 'Vorlesen lassen')), h('p', { class: 'muted' }, say('Windows spricht den Text auf deinem PC. Die Aufnahme landet als Tonclip in der Timeline.', 'Dein Handy spricht den Text. Die Aufnahme landet als Tonclip in der Timeline.'))];
    },
    Textvorlagen: () => [grid(...TEXT_TEMPLATES.map(({ name, css, style, anim, y = 0, text }) => card(name, swatch(css, name), putText({ text: text ?? name, transform: { ...M.defaultTransform(), y }, anim: { in: null, out: null, loop: null, ...anim }, ...styled(style) }))))],
  },
  sticker: {
    Bewegt: () => [grid(...Object.entries(LIVE).map(([type, s]) => card(s.name, liveSticker(type), putText({ text: '', duration: type === 'countdown' ? 3 * US : Math.round(prefs.text * US), shape: { type, w: s.w, h: s.h, round: 0 }, style: flat({ color: s.color ?? '#ffffff' }) }))))],
    Emojis: () => [h('div', { class: 'emojis' }, ...EMOJIS.map((e) => h('button', { 'aria-label': `Emoji ${e} einfügen`, onclick: putText({ text: e, style: flat({ size: 30, bold: false }), anim: { in: { type: 'pop', duration: 400000 }, out: null, loop: null } }) }, e)))],
    Formen: () => [grid(...Object.entries(SHAPES).map(([type, name]) => card(name, h('span', { class: 'thumb' }, shapeIcon(type)), putText({ text: '', shape: { type, w: type === 'line' || type === 'arrow' ? 420 : 320, h: type === 'arrow' ? 200 : type === 'bubble' ? 240 : 320, round: 0.15 }, style: flat({ color: '#ffffff' }) }))))],
  },
  effect: {
    Gespeichert: () => remembered('effect', effectCard),
    Videoeffekte: () => [searchField('Effekte suchen'), ...sections('effect', effectCard)],
  },
  transition: {
    Gespeichert: () => remembered('transition', transitionCard),
    'Übergänge': () => [searchField('Übergänge suchen'), ...sections('transition', transitionCard), h('button', { class: 'soft', onclick: () => { const n = edit((q) => M.mainTrack(q).segments.filter((s) => E.setTransition(q, s.id, selection()?.segment.transitionOut?.type ?? 'dissolve', prefs.transition * US)).length); toast(n ? `${n} Schnitte mit Übergang versehen` : 'Dafür müssen mindestens zwei Clips aneinander liegen.'); } }, 'Auf alle Schnitte anwenden')],
  },
  caption: {
    'Untertitel hinzufügen': () => {
      const list = project().tracks.flatMap((t) => t.segments).filter((s) => s.caption).sort((a, b) => a.start - b.start);
      return [h('button', { class: 'import', onclick: putText({ text: 'Untertitel', caption: true, ...captionLook() }) }, icon('add'), 'Untertitel hinzufügen'), h('div', { class: 'captions' }, ...list.map((s) => h('button', { class: s.id === selected ? 'on' : '', onclick: () => { selected = s.id; player.seek(s.start); changed(); } }, h('small', {}, stamp(s.start).slice(3, 8)), s.text))),
        ...(list.length ? [h('button', { class: 'soft', onclick: () => saveSrt(list) }, 'Als Datei speichern (.srt)'), h('button', { class: 'soft', onclick: () => edit((q) => { for (const s of list) { const x = M.findSegment(q, s.id).segment; x.style = { ...x.style, highlight: x.style.highlight ? '' : '#ffd400' }; } }) }, list[0].style.highlight ? 'Wörter nicht mehr hervorheben' : 'Gesprochenes Wort hervorheben'), h('button', { class: 'soft', onclick: () => edit((q) => { for (const s of list) E.removeSegment(q, s.id); }) }, 'Alle Untertitel löschen')] : [])];
    },
    'Automatisch': () => {
      const pick = (label, list, value) => { const e = h('select', { 'aria-label': label }, ...list.map(([v, n]) => h('option', { value: v }, n))); e.value = value; return e; }, s = selection()?.segment, usable = (s?.kind === 'video' || s?.kind === 'audio') && project().materials[s.materialId]?.hasAudio;
      const language = pick('Sprache', LANGUAGES, stored('sprache', 'german')), source = pick('Quelle', [['all', 'Ganzes Projekt'], ...(usable ? [['clip', 'Nur der ausgewählte Clip']] : [])], 'all'), old = h('input', { type: 'checkbox', checked: true }), both = h('input', { type: 'checkbox', checked: stored('zweisprachig', false) });
      return [h('div', { class: 'speak' }, language, source, h('label', { class: 'inline' }, old, 'Vorhandene Untertitel ersetzen'), h('label', { class: 'inline' }, both, 'Darunter auf Englisch übersetzen'), h('button', { class: 'primary', onclick: () => { store('sprache', language.value); store('zweisprachig', both.checked); autoCaptions(language.value, source.value === 'clip' ? s.id : null, old.checked, both.checked); } }, 'Untertitel erstellen')), h('p', { class: 'muted' }, 'Die Erkennung läuft auf deinem PC, nichts wird hochgeladen. Laute Musik im Hintergrund verschlechtert das Ergebnis.')];
    },
    Textschnitt: () => pro.textPage(),
    'Untertitel-Datei': () => [h('button', { class: 'import', onclick: importSrt }, icon('open'), 'Datei laden (.srt)'), h('p', {}, 'Die Zeiten aus der Datei bleiben erhalten.')],
  },
  filter: {
    Gespeichert: () => remembered('filter', filterCard),
    Filterbibliothek: () => [searchField('Filter suchen'), ...sections('filter', filterCard)],
  },
  adjust: {
    'Anpassung hinzufügen': () => [grid(card('Eigene Anpassung', h('span', { class: 'thumb' }, icon('adjust')), () => { addEffectLayer({}); showProps('Anpassen'); })), h('p', {}, 'Legt eine Spur an, die alle Bilder darunter verändert: Regler, HSL, Kurven und Farbräder.')],
    'Deine Voreinstellungen': () => presetPage('look'),
    LUT: () => [h('button', { class: 'import', onclick: () => { const s = selection()?.segment; if (!s || !['video', 'image', 'effect'].includes(s.kind)) addEffectLayer({}); chooseLut(selected); showProps('Anpassen'); } }, icon('open'), 'LUT importieren (.cube)'), h('p', {}, 'Wirkt auf die Auswahl, sonst auf das ganze Bild.')],
  },
};
const FOLDED = new Set(); // zugeklappte Unterseiten mit Gruppen
const GROUPED = { Videoeffekte: 'effect', 'Übergänge': 'transition', Filterbibliothek: 'filter' };
function sift() { const q = query.trim().toLowerCase(), panel = $('panel'); for (const c of panel.querySelectorAll('.card')) c.hidden = !!q && !c.textContent.toLowerCase().includes(q); for (const t of panel.querySelectorAll('h4[data-group]')) t.hidden = !!q && ![...t.nextElementSibling.children].some((c) => !c.hidden); }
let query = '';
function renderPanel() {
  const names = Object.keys(PAGES[tab]), page = names.includes(pages[tab]) ? pages[tab] : names.find((n) => n !== 'Gespeichert'), panel = $('panel'), top = panel.dataset.page === tab + page ? panel.scrollTop : 0, typing = panel.contains(document.activeElement) && document.activeElement.type === 'search';
  const jump = (n, g) => { pages[tab] = n; query = ''; renderPanel(); panel.querySelector(`[data-group="${g}"]`)?.scrollIntoView({ block: 'start' }); mark(g); };
  const mark = (g) => { for (const b of $('subs').querySelectorAll('.child')) b.classList.toggle('on', [g, T(g)].includes(b.textContent)); };
  $('subs').replaceChildren(...names.flatMap((n) => {
    const kind = GROUPED[n], open = kind && n === page && !FOLDED.has(n);
    return [h('button', { class: 'entry', title: n, 'aria-pressed': String(n === page), onclick: () => { if (kind && n === page) { if (!FOLDED.delete(n)) FOLDED.add(n); } pages[tab] = n; query = ''; renderPanel(); } }, h('span', {}, n), kind ? h('i', { class: `caret ${open ? 'up' : ''}` }) : null), ...(open ? Object.keys(GROUPS[kind]).map((g) => h('button', { class: 'child', onclick: () => jump(n, g) }, g)) : [])];
  }));
  panel.replaceChildren(...PAGES[tab][page]()); panel.dataset.page = tab + page; panel.scrollTop = top; sift();
  const heads = [...panel.querySelectorAll('h4[data-group]')];
  panel.onscroll = heads.length ? () => mark(heads.findLast((t) => t.offsetTop - panel.scrollTop < 60 + panel.offsetTop)?.dataset.group ?? heads[0].dataset.group) : null; panel.onscroll?.();
  if (typing) { const f = panel.querySelector('input[type=search]'); f?.focus(); f?.setSelectionRange(query.length, query.length); }
}

const importMedia = guard(async () => addFiles(await window.host.chooseMedia()));
async function addFiles(infos, { place = false } = {}) {
  const failed = [];
  for (const info of infos) {
    try {
      const m = await Media.probe(info);
      edit((p) => {
        const first = !Object.values(p.materials).some((x) => x.width) && m.width;
        const known = E.addMaterial(p, m);
        if (first) { const k = Math.min(1, 2160 / Math.min(m.width, m.height)); p.canvas.width = Math.round((m.width * k) / 2) * 2; p.canvas.height = Math.round((m.height * k) / 2) * 2; }
        if (place) E.addClip(p, known);
      });
    } catch (e) { failed.push(`${info.name}: ${e.message}`); }
  }
  if (failed.length) toast(failed.join(' · '));
}
const importSrt = guard(async () => {
  const text = await window.host.openSrt();
  if (text == null) return;
  const cues = parseSrt(text);
  if (!cues.length) throw new Error('In der Datei stehen keine lesbaren Untertitel.');
  edit((p) => { for (const c of cues) E.addText(p, c.start, { ...c, caption: true, ...captionLook() }); });
  toast(`${cues.length} Untertitel eingefügt`);
});

const chooseLut = guard(async (id) => {
  const info = await window.host.chooseLut();
  if (!info) return;
  await Media.addLut(info);
  edit((p) => { const m = E.addMaterial(p, { id: M.newId('m'), kind: 'lut', path: info.path, name: info.name, duration: 0, width: 0, height: 0, hasAudio: false }); M.findSegment(p, id).segment.lut = m.id; });
});

// Sprachaufnahme: läuft neben der Wiedergabe mit und landet als Tonclip am Startpunkt
let recorder = null;
const toggleRecording = guard(async () => {
  if (recorder) return recorder.stop();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { throw new Error(say('Kein Mikrofon erreichbar. Prüfe den Anschluss und die Mikrofonfreigabe in den Windows-Einstellungen.', 'Kein Mikrofon erreichbar. Erlaube das Mikrofon in den App-Einstellungen deines Handys.')); }
  const parts = [], start = Math.round(player.time);
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = guard(async () => {
    recorder = null; player.pause(); stream.getTracks().forEach((t) => t.stop()); renderPanel();
    const ctx = new OfflineAudioContext(2, 1, 48000), sound = await ctx.decodeAudioData(await new Blob(parts).arrayBuffer());
    const info = await window.host.writeAsset({ name: 'Aufnahme', extension: 'wav', data: encodeWav([sound.getChannelData(0), sound.getChannelData(sound.numberOfChannels - 1)], sound.sampleRate) });
    const m = await Media.probe(info);
    selected = edit((p) => E.addClip(p, E.addMaterial(p, m), { start })).id; changed();
    toast(`Aufnahme gespeichert: ${info.path}`);
  });
  recorder.start(); renderPanel();
  if (start < M.projectDuration(project()) - US / 5) player.play();
});

/** Nimmt einen Bildstrom auf und schreibt ihn laufend auf die Platte. */
async function recordStream(stream, name) {
  const mime = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,opus', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)), extension = mime.includes('mp4') ? 'mp4' : 'webm';
  const file = await window.host.assetOpen({ name, extension }); let at = 0, writing = Promise.resolve(), failed = null;
  recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 }); recorder.since = performance.now();
  recorder.ondataavailable = (e) => { writing = writing.then(async () => { const data = new Uint8Array(await e.data.arrayBuffer()), position = at; at += data.length; await window.host.exportWrite({ id: file.id, position, data }); }).catch((x) => { failed = x; }); };
  recorder.onstop = guard(async () => {
    recorder = null; stream.getTracks().forEach((t) => t.stop()); $('live').hidden = true; renderPanel(); renderChrome(); await writing; await window.host.exportClose({ id: file.id, ok: !failed && at > 0 });
    if (failed || !at) throw new Error('Die Aufnahme konnte nicht gespeichert werden.');
    const m = await Media.probe(await window.host.registerMedia(file.file)); selected = edit((p) => E.addClip(p, E.addMaterial(p, m))).id; changed(); toast(`Aufnahme gespeichert: ${file.file}`);
  });
  stream.getVideoTracks()[0].onended = () => recorder?.state === 'recording' && recorder.stop();
  recorder.start(1000); showRecording(); renderPanel(); renderChrome();
}
function showRecording() {
  const box = $('live'), text = h('span', {}); box.replaceChildren(text, h('button', { onclick: () => recorder?.stop() }, 'Beenden')); box.hidden = false;
  const show = () => { if (!recorder) return clearInterval(timer); const s = Math.floor((performance.now() - recorder.since) / 1000); text.textContent = `Aufnahme läuft ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }, timer = setInterval(show, 500); show();
}
const recordCamera = guard(async () => {
  if (recorder) return recorder.stop(); let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: true }).catch(() => navigator.mediaDevices.getUserMedia({ video: true })); } catch { throw new Error(say('Keine Kamera erreichbar. Prüfe den Anschluss und die Kamerafreigabe in den Windows-Einstellungen.', 'Keine Kamera erreichbar. Erlaube die Kamera in den App-Einstellungen deines Handys.')); }
  await recordStream(stream, 'Kamera');
});
const chooseScreen = guard(async () => {
  if (recorder) return recorder.stop();
  const list = await window.host.screens();
  $('screenList').replaceChildren(...list.map((s) => h('button', { title: s.name, onclick: guard(async () => { $('screenDialog').close(); await window.host.chooseScreen({ id: s.id, sound: $('screenSound').checked }); await recordStream(await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: $('screenSound').checked }), 'Bildschirm'); }) }, h('span', { style: s.thumb ? `background-image:url(${s.thumb})` : '' }), h('small', {}, s.name))));
  $('screenDialog').showModal();
});
$('screenCancel').onclick = () => $('screenDialog').close();

// ---------- Eigenschaften ----------
function renderInspector() {
  const box = $('inspector'), hit = selection();
  if (box.contains(document.activeElement) && box.dataset.id === selected && ['TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (box.dataset.dragging) return;
  if (picking && picking !== selected) return stopPicking();
  box.dataset.id = selected ?? '';
  const foot = (...kids) => { $('propsfoot').replaceChildren(...kids); $('propsfoot').hidden = !kids.length; };
  if (!hit) {
    const p = project(), line = (a, b) => h('div', { class: 'info' }, h('span', {}, a), h('b', {}, b));
    $('props').replaceChildren(h('button', { role: 'tab', 'aria-selected': 'true' }, 'Einzelheiten')); $('propsubs').hidden = true;
    box.replaceChildren(line('Name', p.name), line('Pfad', projectPath ?? 'Noch nicht gespeichert'), line('Farbraum', 'SDR, Rec. 709'), line('Importierte Medien', `${Object.keys(p.materials).length}, bleiben am Speicherort`), line('Ränder', p.canvas.fill === 'blur' ? 'Unscharfes Bild' : 'Farbe'), h('hr'),
      line('Seitenverhältnis', $('ratio').value === 'custom' ? 'Eigenes' : $('ratio').value), line('Auflösung', `${p.canvas.width} × ${p.canvas.height}`), line('Bildfrequenz', `${p.fps.toFixed(2).replace('.', ',')} Bilder/s`), line('Dauer', stamp(M.projectDuration(p))));
    foot(h('button', { class: 'soft', onclick: () => openProject() }, 'Ändern'));
    return;
  }
  const s = hit.segment, material = project().materials[s.materialId] ?? {}, local = Math.max(0, Math.min(s.duration, player.time - s.start));
  const change = (fn, key) => edit((p) => fn(M.findSegment(p, s.id).segment), key && `${s.id}:${key}`);
  const kids = [];
  const fill = (el) => el.style.setProperty('--p', `${((el.value - el.min) / (el.max - el.min)) * 100}%`), near = US / project().fps / 2;
  /** ‹ ◇ › springt zwischen Keyframes und setzt oder löscht sie am Abspielkopf. */
  const keyNav = (...keys) => {
    const times = [...new Set(keys.flatMap((k) => (s.keyframes[k] ?? []).map((f) => f.time)))].sort((a, b) => a - b), at = times.find((x) => Math.abs(x - local) < near);
    const go = (x, label, sign) => h('button', { class: 'step', disabled: x == null, title: label, 'aria-label': label, onclick: () => player.seek(s.start + x) }, sign);
    return h('span', { class: 'keys' }, go(times.findLast((x) => x < local - near), 'Voriger Keyframe', '‹'),
      h('button', { class: `key ${at != null ? 'on' : ''}`, title: at != null ? 'Keyframe entfernen' : 'Keyframe setzen', 'aria-label': at != null ? 'Keyframe entfernen' : 'Keyframe setzen', onclick: () => change((x) => { for (const k of keys) { const hitKey = x.keyframes[k]?.find((f) => Math.abs(f.time - local) < near); if (at != null) { if (hitKey) K.removeKeyframe(x, k, hitKey.time); } else K.setKeyframe(x, k, Math.round(local), K.valueAt(x, k, local), 'ease-in-out'); } }) }, at != null ? '◆' : '◇'), go(times.find((x) => x > local + near), 'Nächster Keyframe', '›'));
  };
  /** Zahlenfeld mit Auf- und Ab-Pfeilen. */
  const numField = (label, value, min, max, step, apply) => {
    const input = h('input', { type: 'number', min, max, step, value, 'aria-label': label, onchange: (e) => apply(+e.target.value, true) }), by = (n) => apply(+(+input.value + n * step).toFixed(4), true);
    return h('span', { class: 'num' }, input, h('span', { class: 'updown' }, h('button', { tabIndex: -1, 'aria-label': `${label} erhöhen`, onclick: () => by(1) }), h('button', { tabIndex: -1, 'aria-label': `${label} verringern`, onclick: () => by(-1) })));
  };
  const slider = (label, key, min, max, step, { get, set, scale = 1, animate = false, track = '' }) => {
    const shown = +(get() * scale).toFixed(2);
    const apply = (v, end) => {
      if (!Number.isFinite(v)) return;
      const value = Math.max(min, Math.min(max, v)) / scale;
      change((x) => (animate && x.keyframes[key]?.length ? K.setKeyframe(x, key, Math.round(local), value) : set(x, value)), key);
      num.firstChild.value = range.value = +(value * scale).toFixed(2); fill(range);
      if (end) { history.mergeKey = null; delete box.dataset.dragging; renderInspector(); }
    };
    const range = h('input', { type: 'range', min, max, step, value: shown, 'aria-label': label, class: track ? 'tinted' : '', oninput: (e) => { box.dataset.dragging = '1'; apply(+e.target.value); }, onchange: (e) => apply(+e.target.value, true) });
    range.value = shown; fill(range); if (track) range.style.setProperty('--track', track);
    const num = numField(`${label} Wert`, shown, min, max, step, apply);
    return h('div', { class: 'field slide' }, h('label', {}, label), range, num, animate ? keyNav(key) : null);
  };
  const anim = (label, key, min, max, step, scale = 1) => slider(label, key, min, max, step, {
    scale, animate: true, get: () => K.valueAt(s, key, local), set: (x, v) => { if (key === 'opacity' || key === 'volume') x[key] = v; else x.transform[key] = v; },
  });
  const plain = (label, path, min, max, step, scale = 1) => {
    const [a, b] = path.split('.');
    return slider(label, path, min, max, step, { scale, get: () => (b ? s[a][b] ?? 0 : s[a]), set: (x, v) => { if (b) x[a][b] = v; else x[a] = v; } });
  };
  const select = (label, options, value, fn) => { const el = h('select', { class: 'wide', onchange: (e) => fn(e.target.value) }, ...Object.entries(options).map(([v, n]) => h('option', { value: v }, n))); el.value = value; return row(label, el); };
  const check = (label, value, fn) => row(label, h('input', { type: 'checkbox', class: 'switch', checked: value, onchange: (e) => fn(e.target.checked) }));
  /** Überschrift einer Gruppe: on/set ergibt das Häkchen, reset den Rücksetz-Knopf, keys die Keyframe-Pfeile. */
  const head = (title, options = {}) => Object.assign(h('h3', {}, title), { options });
  const switchable = (key) => ({ on: !s.off?.[key], set: (v) => change((x) => { x.off = { ...x.off }; if (v) delete x.off[key]; else x.off[key] = true; }) });

  const button = (label, fn, name) => h('button', { class: 'soft', onclick: fn }, name ? icon(name) : null, label);
  const curve = (points, options, set, key) => curveEditor(points, { ...options,
    onInput: (list) => { box.dataset.dragging = '1'; change((x) => set(x, list), key); }, onEnd: () => { history.mergeKey = null; delete box.dataset.dragging; renderInspector(); } });
  if (s.kind === 'text' && s.shape) {
    const color = (label, key) => row(label, h('input', { type: 'color', class: 'wide', value: s.style[key], oninput: (e) => change((x) => { x.style[key] = e.target.value; }, key) }));
    kids.push(h('h3', {}, 'Form'), LIVE[s.shape.type] ? select('Sticker', Object.fromEntries(Object.entries(LIVE).map(([k, x]) => [k, x.name])), s.shape.type, (v) => change((x) => { x.shape = { ...x.shape, type: v, w: LIVE[v].w, h: LIVE[v].h }; })) : select('Form', SHAPES, s.shape.type, (v) => change((x) => { x.shape.type = v; })), color('Farbe', 'color'), plain('Breite', 'shape.w', 10, 2000, 5), plain('Höhe', 'shape.h', 10, 2000, 5));
    if (s.shape.type === 'rect') kids.push(plain('Rundung %', 'shape.round', 0, 100, 1, 100));
    if (!LIVE[s.shape.type]) kids.push(plain('Kontur', 'style.strokeWidth', 0, 2, 0.05), color('Konturfarbe', 'strokeColor'), check('Schatten', s.style.shadow, (v) => change((x) => { x.style.shadow = v; })));
  } else if (s.kind === 'text') {
    const area = h('textarea', { value: s.text, 'aria-label': 'Text', oninput: (e) => change((x) => { x.text = e.target.value; }, 'text'), onblur: () => { history.mergeKey = null; } });
    const color = (label, key) => row(label, h('input', { type: 'color', class: 'wide', value: s.style[key] || '#000000', oninput: (e) => change((x) => { x.style[key] = e.target.value; }, key) }));
    kids.push(h('h3', {}, 'Text'), area,
      fontPicker(s.style.font, (v) => change((x) => { x.style.font = v; })),
      plain('Größe', 'style.size', 2, 60, 0.5), color('Farbe', 'color'),
      row('Stil', h('div', { class: 'chips' }, ...[['bold', 'F', 'Fett'], ['italic', 'K', 'Kursiv'], ['underline', 'U', 'Unterstrichen'], ['strike', 'S', 'Durchgestrichen']].map(([k, letter, name]) => { const b = h('button', { class: `style-${k}`, title: name, 'aria-label': name, 'aria-pressed': String(!!s.style[k]), onclick: () => change((x) => { x.style[k] = !x.style[k]; if (k === 'bold') x.style.weight = 0; }) }, letter); return b; }))),
      select('Strichstärke', { 0: 'Wie Fett', 100: 'Hauchdünn', 300: 'Leicht', 400: 'Normal', 600: 'Halbfett', 800: 'Extrafett', 900: 'Schwer' }, String(s.style.weight ?? 0), (v) => change((x) => { x.style.weight = +v; })),
      select('Schreibweise', { '': 'Wie getippt', upper: 'GROSSBUCHSTABEN', lower: 'kleinbuchstaben', title: 'Wortanfänge Groß', small: 'Kapitälchen' }, s.style.caps ?? '', (v) => change((x) => { x.style.caps = v; })),
      plain('Füllung %', 'style.fillAlpha', 0, 100, 1, 100),
      h('h3', {}, 'Textkontur'), plain('Kontur', 'style.strokeWidth', 0, 2, 0.05), color('Konturfarbe', 'strokeColor'), plain('Zweite Kontur', 'style.stroke2Width', 0, 2, 0.05), ...(s.style.stroke2Width > 0 ? [color('Farbe außen', 'stroke2Color')] : []),
      head('Textschatten', { on: !!s.style.shadow, set: (v) => change((x) => { x.style.shadow = v; }) }));
    if (s.style.shadow) kids.push(color('Schattenfarbe', 'shadowColor'), plain('Deckkraft %', 'style.shadowAlpha', 0, 100, 1, 100), plain('Unschärfe %', 'style.shadowBlur', 0, 100, 1, 100), plain('Abstand %', 'style.shadowDistance', 0, 60, 1, 100), plain('Winkel °', 'style.shadowAngle', 0, 360, 5));
    kids.push(head('Tiefe (3D)', { on: s.style.depth > 0, set: (v) => change((x) => { x.style.depth = v ? 0.5 : 0; }) }));
    if (s.style.depth > 0) kids.push(plain('Tiefe %', 'style.depth', 1, 150, 1, 100), color('Tiefenfarbe', 'depthColor'), plain('Richtung °', 'style.depthAngle', 0, 360, 5));
    kids.push(head('Textkasten', { on: !!s.style.background, set: (v) => change((x) => { x.style.background = v ? '#000000' : ''; }) }));
    if (s.style.background) kids.push(color('Kastenfarbe', 'background'), plain('Deckkraft %', 'style.backgroundAlpha', 0, 100, 1, 100), plain('Rand %', 'style.backgroundPad', 0, 150, 1, 100), plain('Ecken %', 'style.backgroundRound', 0, 100, 1, 100), check('Jede Zeile einzeln', !!s.style.backgroundLines, (v) => change((x) => { x.style.backgroundLines = v; })));
    kids.push(h('h3', {}, 'Farbspiel'));
    kids.push(check('Wort hervorheben', !!s.style.highlight, (v) => change((x) => { x.style.highlight = v ? '#ffd400' : ''; })));
    if (s.style.highlight) kids.push(color('Wortfarbe', 'highlight'));
    kids.push(check('Farbverlauf', !!s.style.color2, (v) => change((x) => { x.style.color2 = v ? '#ff7a3a' : ''; })));
    if (s.style.color2) kids.push(color('Zweite Farbe', 'color2'), plain('Verlaufswinkel °', 'style.gradientAngle', 0, 360, 5));
    kids.push(check('Leuchten', !!s.style.glow, (v) => change((x) => { x.style.glow = v ? '#ff3fa4' : ''; })));
    if (s.style.glow) kids.push(color('Leuchtfarbe', 'glow'), plain('Leuchtweite %', 'style.glowSize', 5, 150, 5, 100));
    kids.push(h('h3', {}, 'Absatz'), row('Ausrichtung', h('div', { class: 'chips' }, ...Object.entries({ left: 'Links', center: 'Mitte', right: 'Rechts' }).map(([v, n]) => h('button', { 'aria-pressed': String(s.style.align === v), onclick: () => change((x) => { x.style.align = v; }) }, n)))),
      plain('Abstand', 'style.letterSpacing', -0.1, 1, 0.01), plain('Zeilenabstand', 'style.lineSpacing', -0.3, 2, 0.05), plain('Textbreite %', 'style.wrap', 10, 100, 1, 100), plain('Bogen', 'style.bend', -100, 100, 1), button('Vorlesen lassen', () => { tab = 'text'; pages.text = 'Vorlesen'; renderTabs(); renderPanel(); }, 'mic'));
  }
  if (s.kind !== 'audio' && s.kind !== 'effect') {
    const W = project().canvas.width / 2, H = project().canvas.height / 2, value = (k) => K.valueAt(s, k, local), put = (values, key) => change((x) => { for (const [k, v] of Object.entries(values)) if (x.keyframes[k]?.length) K.setKeyframe(x, k, Math.round(local), v); else x.transform[k] = v; }, key);
    const place = (label, k, unit) => h('label', { class: 'axis' }, label, numField(`Position ${label}`, Math.round(value(k) * unit), -9999, 9999, 1, (v) => { if (Number.isFinite(v)) put({ [k]: v / unit }); }));
    const same = (s.transform.sx ?? 1) === (s.transform.sy ?? 1) && !uneven.has(s.id), stretch = (label, k) => slider(label, k, 1, 500, 1, { scale: 100, get: () => value('scale') * (s.transform[k] ?? 1), set: (x, v) => { x.transform[k] = v / K.valueAt(x, 'scale', local); } });
    const align = (edge) => {
      const b = boxOf(s), a = (b.rotation * Math.PI) / 180, w = $('view').width, hh = $('view').height, bw = b.w * Math.abs(Math.cos(a)) + b.h * Math.abs(Math.sin(a)), bh = b.w * Math.abs(Math.sin(a)) + b.h * Math.abs(Math.cos(a));
      const goal = { left: ['x', bw / 2], hcenter: ['x', w / 2], right: ['x', w - bw / 2], top: ['y', bh / 2], vcenter: ['y', hh / 2], bottom: ['y', hh - bh / 2] }[edge];
      put(goal[0] === 'x' ? { x: +(value('x') + (2 * (goal[1] - b.x)) / w).toFixed(4) } : { y: +(value('y') - (2 * (goal[1] - b.y)) / hh).toFixed(4) });
    };
    const dial = h('span', { class: 'dial', style: `--r:${value('rotation')}deg`, title: 'Ziehen zum Drehen', onpointerdown: (e) => {
      const r = dial.getBoundingClientRect(), move = (ev) => { const v = Math.round((Math.atan2(ev.clientX - r.left - r.width / 2, r.top + r.height / 2 - ev.clientY) * 180) / Math.PI); box.dataset.dragging = '1'; dial.style.setProperty('--r', `${v}deg`); put({ rotation: v }, 'rotation'); };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); history.mergeKey = null; delete box.dataset.dragging; renderInspector(); };
      addEventListener('pointermove', move); addEventListener('pointerup', up); e.preventDefault();
    } });
    kids.push(head('Verwandeln', { reset: () => change((x) => { x.transform = M.defaultTransform(); for (const k of ['scale', 'x', 'y', 'rotation']) delete x.keyframes[k]; }), keys: ['scale', 'x', 'y', 'rotation'] }),
      ...(same ? [anim('Größe %', 'scale', 1, 500, 1, 100)] : [stretch('Breite %', 'sx'), stretch('Höhe %', 'sy')]),
      check('Einheitliche Skalierung', same, (v) => { if (v) { uneven.delete(s.id); change((x) => { x.transform.sx = x.transform.sy = 1; }); } else uneven.add(s.id); renderInspector(); }),
      h('div', { class: 'field line' }, h('label', {}, 'Position'), h('span', { class: 'pair' }, place('X', 'x', W), place('Y', 'y', H)), keyNav('x', 'y')),
      h('div', { class: 'field line' }, h('label', {}, 'Drehen'), h('span', { class: 'pair' }, numField('Drehung', +value('rotation').toFixed(1), -3600, 3600, 1, (v) => { if (Number.isFinite(v)) put({ rotation: v }); }), dial), keyNav('rotation')),
      h('div', { class: 'aligns' }, ...Object.entries({ left: 'Links', hcenter: 'Waagerecht mittig', right: 'Rechts', top: 'Oben', vcenter: 'Senkrecht mittig', bottom: 'Unten' }).map(([k, n]) => h('button', { title: `${n} ausrichten`, 'aria-label': `${n} ausrichten`, onclick: () => align(k) }, icon(k)))));
    if (s.kind !== 'text') kids.push(check('Spiegeln', s.transform.flipX, (v) => change((x) => { x.transform.flipX = v; })));
    const eased = ['scale', 'x', 'y', 'rotation'].flatMap((k) => s.keyframes[k] ?? []).filter((k) => k.time <= local + near).sort((a, b) => a.time - b.time).at(-1);
    if (eased) kids.push(select('Bewegung danach', { linear: 'Gleichmäßig', 'ease-in-out': 'Sanft', 'ease-in': 'Sanft anfahren', 'ease-out': 'Sanft abbremsen', hold: 'Springen' }, eased.ease ?? 'linear', (v) => change((x) => { for (const k of ['scale', 'x', 'y', 'rotation']) for (const f of x.keyframes[k] ?? []) if (Math.abs(f.time - eased.time) < near) f.ease = v; })));
    if (!hit.track.main) kids.push(h('h3', {}, 'Bewegung verfolgen'), h('p', { class: 'muted' }, 'Klick im Bild auf etwas, das sich bewegt. Dieser Clip wandert dann mit.'), button(picking === s.id && pickFor === 'track' ? 'Klick jetzt ins Bild' : 'Punkt im Bild wählen', () => (picking ? stopPicking() : startTracking(s.id)), 'pick'));
    if (hit.track.main && s.kind !== 'text') kids.push(head('Hintergrund', { reset: s.back ? () => change((x) => { x.back = null; }) : null }), select('Ränder', { '': 'Wie im Projekt', none: 'Keine', blur: 'Unscharfes Bild', color: 'Farbe' }, s.back?.type ?? '', (v) => change((x) => { x.back = v ? { type: v, color: x.back?.color ?? '#1e3a5f' } : null; })), ...(s.back?.type === 'color' ? [row('Farbe', h('input', { type: 'color', class: 'wide', value: s.back.color, oninput: (e) => change((x) => { x.back.color = e.target.value; }, 'back') }))] : []));
    if (s.kind === 'video' && !material.compound) kids.push(head('Verwacklung ausgleichen', { on: !!s.stab, set: (v) => (v ? stabilize(s.id) : change((x) => { x.stab = null; })) }), s.stab ? slider('Stärke %', 'stab', 0, 100, 5, { scale: 100, get: () => s.stab.strength, set: (x, v) => { x.stab = steady(x.stab.path, v); } }) : h('p', { class: 'muted' }, 'Misst das Wackeln und schiebt das Bild dagegen. Dafür wird es etwas vergrößert.'));
    kids.push(head('Mischung', { reset: () => change((x) => { x.blend = 'normal'; x.opacity = 1; delete x.keyframes.opacity; }) }), select('Modus', BLEND_NAMES, s.blend, (v) => change((x) => { x.blend = v; })), anim('Deckkraft %', 'opacity', 0, 100, 1, 100));
  }
  if (s.kind !== 'audio') {
    const plainText = s.kind === 'text' && !s.shape, tile = (key, type, name) => {
      const c = h('canvas', { width: 62, height: 62 }), el = h('button', { class: 'tile', title: name, 'aria-pressed': String((s.anim[key]?.type ?? '') === type), onclick: () => change((x) => { x.anim[key] = type ? { duration: key === 'loop' ? 2 * US : 500000, ...x.anim[key], type } : null; }) }, h('span', {}, type ? c : icon('none')), h('small', {}, name));
      if (!type) return el;
      if (TEXT_IN[type] || TEXT_LOOP[type]) {
        const seg = M.createSegment('text', { text: 'Abc', duration: 1.4 * US, style: { ...M.defaultTextStyle(), size: 62, shadow: false }, anim: { in: null, out: null, loop: null, [key]: { type, duration: key === 'loop' ? 1.4 * US : 0.7 * US } } }), g = c.getContext('2d'); let timer = 0;
        const paint = (t) => { g.reset(); drawText(g, seg, t % seg.duration, 62, 62); }; paint(key === 'loop' ? 0.4 * US : 0.36 * US);
        el.onpointerenter = () => { const t0 = performance.now(); clearInterval(timer); timer = setInterval(() => (el.isConnected ? paint((performance.now() - t0) * 1000) : clearInterval(timer)), 40); }; el.onpointerleave = () => { clearInterval(timer); paint(key === 'loop' ? 0.4 * US : 0.36 * US); };
        return el;
      }
      c.getContext('2d').drawImage(demoPicture(), 0, 0, 62, 62); let frame = 0;
      const fake = { duration: 1.4 * US, anim: { [key]: { type, duration: key === 'loop' ? 1.4 * US : 0.65 * US } } };
      const run = (begun) => (now) => { if (!el.isConnected || !frame) return; const q = animationAt(fake, ((now - begun) * 1000) % fake.duration); Object.assign(c.style, { transform: `translate(${q.x * 31}px,${-q.y * 31}px) rotate(${q.rotation}deg) scale(${q.scale * q.sx},${q.scale * q.sy})`, opacity: q.alpha, filter: q.blur ? `blur(${q.blur * 3}px)` : '', clipPath: `inset(0 ${100 - q.reveal * 100}% 0 0)` }); frame = requestAnimationFrame(run(begun)); };
      el.onpointerenter = () => { frame = requestAnimationFrame(run(performance.now())); }; el.onpointerleave = () => { cancelAnimationFrame(frame); frame = 0; c.removeAttribute('style'); };
      return el;
    };
    if (s.kind !== 'effect') for (const [title, key, groupsOf, names] of [['Einblenden', 'in', GROUPS.in, { ...ANIM_IN, ...TEXT_IN }], ['Ausblenden', 'out', GROUPS.in, { ...ANIM_IN, ...TEXT_IN }], ['Kombo', 'loop', GROUPS.loop, { ...ANIM_LOOP, ...TEXT_LOOP }]]) {
      const now = s.anim[key], group = groupsOf[animGroup] && (plainText || !TEXT_GROUPS.has(animGroup)) ? animGroup : 'Alle', ids = (group === 'Alle' ? Object.values(groupsOf).flat() : groupsOf[group]).filter((id) => !TEXT_ONLY.has(id) || plainText);
      kids.push(head(`Animation ${title}`, { bare: true }), h('div', { class: 'round' }, ...['Alle', ...Object.keys(groupsOf).filter((g) => plainText || !TEXT_GROUPS.has(g))].map((g) => h('button', { 'aria-pressed': String(g === group), onclick: () => { animGroup = g; renderInspector(); } }, g))), h('div', { class: 'tiles' }, tile(key, '', 'Keine'), ...ids.map((id) => tile(key, id, names[id]))));
      if (now) kids.push(slider('Dauer s', `anim-${key}`, 0.1, 5, 0.1, { scale: 1 / US, get: () => now.duration, set: (x, v) => { x.anim[key].duration = Math.round(v); } }));
    }
  }
  if (['video', 'image', 'effect'].includes(s.kind)) {
    kids.push(head('Effekte', { ...switchable('effects'), reset: () => change((x) => { x.effects = []; }) }));
    s.effects.forEach((e, i) => kids.push(slider(EFFECTS[e.type], `fx${i}`, 0, 100, 1, { scale: 100, get: () => e.amount, set: (x, v) => { x.effects[i].amount = v; } }), row('', button('Entfernen', () => change((x) => { x.effects.splice(i, 1); })))));
    kids.push(button('Effekt hinzufügen', () => { tab = 'effect'; renderTabs(); renderPanel(); }, 'add'));
  }
  if (s.kind === 'video' || s.kind === 'image') {
    kids.push(head('Person freistellen', { on: !!s.cutout, set: guard(async (v) => { if (v) { toast('Die Personenerkennung wird geladen.'); await loadCutout(); } change((x) => { x.cutout = v ? { edge: 0.5, soft: 0.3, invert: false } : null; }); }) }), h('p', { class: 'muted' }, 'Entfernt alles außer Personen, ohne grünen Hintergrund. Leg den Clip auf eine Spur über dem neuen Hintergrund.'));
    if (s.cutout) kids.push(plain('Kante %', 'cutout.edge', 5, 95, 1, 100), plain('Weich %', 'cutout.soft', 0, 100, 1, 100), check('Umkehren', !!s.cutout.invert, (v) => change((x) => { x.cutout.invert = v; })));
    kids.push(head('Chroma-Key', { on: !!s.chroma, set: (v) => { change((x) => { x.chroma = v ? defaultChroma() : null; }); if (v) startPicking(s.id); else if (picking) stopPicking(); }, reset: () => change((x) => { x.chroma = null; }) }), s.chroma ? '' : h('p', { class: 'muted' }, 'Entfernt eine Farbe aus dem Bild, zum Beispiel einen grünen Hintergrund.'));
    if (s.chroma) kids.push(row('Farbe', h('input', { type: 'color', class: 'wide', value: s.chroma.color, oninput: (e) => change((x) => { x.chroma.color = e.target.value; }, 'chroma') })),
      row('', h('div', { class: 'chips' }, h('button', { 'aria-pressed': String(picking === s.id), onclick: () => (picking ? stopPicking() : startPicking(s.id)) }, icon('pick'), picking === s.id ? 'Klick ins Bild' : 'Aus Bild wählen'))),
      plain('Stärke %', 'chroma.strength', 0, 100, 1, 100), plain('Kante %', 'chroma.soft', 0, 100, 1, 100), plain('Farbstich %', 'chroma.spill', 0, 100, 1, 100));
    kids.push(head('Zuschnitt', { reset: () => change((x) => { x.crop = M.defaultCrop(); }) }), ...Object.entries({ l: 'Links', r: 'Rechts', t: 'Oben', b: 'Unten' }).map(([k, n]) => plain(`${n} %`, `crop.${k}`, 0, 95, 1, 100)));
    const setMask = (v) => change((x) => { x.mask = v ? { x: 0, y: 0, w: 0.6, h: 0.6, feather: 0, invert: false, rotation: 0, round: 0, ...x.mask, shape: v } : null; });
    kids.push(head('Maske', { on: !!s.mask, set: (v) => setMask(v ? 'half' : ''), reset: () => setMask('') }), h('div', { class: 'tiles' }, ...Object.entries({ half: 'Teilen', band: 'Filmstreifen', circle: 'Kreis', rect: 'Rechteck', star: 'Sterne', heart: 'Herz', text: 'Text', pen: 'Stift' }).map(([k, n]) => {
      const c = h('canvas', { width: 62, height: 62 }), g = c.getContext('2d'); g.fillStyle = '#4f4f4f'; g.fillRect(9, 13, 44, 36); g.fillStyle = '#d9d9d9'; g.save(); g.beginPath(); g.rect(9, 13, 44, 36); g.clip(); g.translate(31, 31); g.beginPath(); if (k === 'half') g.rect(-22, 0, 44, 18); else if (k === 'band') g.rect(-22, -8, 44, 16); else if (k === 'text') { g.font = '900 30px "Segoe UI"'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('T', 0, 1); } else if (k === 'pen') { g.moveTo(-14, 6); g.bezierCurveTo(-18, -16, 4, -18, 14, -8); g.bezierCurveTo(20, 4, 6, 6, 2, 13); g.bezierCurveTo(-4, 16, -12, 14, -14, 6); } else shapePath(g, k, k === 'rect' ? 28 : 26, k === 'rect' ? 20 : 26); g.fill(); g.restore();
      return h('button', { class: 'tile', title: n, 'aria-pressed': String(s.mask?.shape === k), onclick: () => (k === 'pen' ? drawMask(s.id) : setMask(k)) }, h('span', {}, c), h('small', {}, n));
    })));
    if (s.mask?.shape === 'pen') kids.push(button('Neu zeichnen', () => drawMask(s.id), 'edit'));
    if (s.mask?.shape === 'text') kids.push(h('textarea', { value: s.mask.text ?? 'TEXT', 'aria-label': 'Text der Maske', oninput: (e) => change((x) => { x.mask.text = e.target.value; }, 'masktext'), onblur: () => { history.mergeKey = null; } }));
    if (s.mask) kids.push(plain('Breite %', 'mask.w', 1, 200, 1, 100), plain('Höhe %', 'mask.h', 1, 200, 1, 100), plain('X', 'mask.x', -1, 1, 0.01), plain('Y', 'mask.y', -1, 1, 0.01), plain('Drehung °', 'mask.rotation', -180, 180, 1), ...(s.mask.shape === 'rect' ? [plain('Rundung %', 'mask.round', 0, 100, 1, 100)] : []), plain('Weich %', 'mask.feather', 0, 100, 1, 100), check('Umkehren', s.mask.invert, (v) => change((x) => { x.mask.invert = v; })));
  }
  if (s.kind === 'video' || s.kind === 'audio') {
    kids.push(h('h3', {}, 'Tempo'),
      row('Tempo', h('input', { type: 'number', class: 'wide', min: 0.1, max: 100, step: 0.1, value: +s.speed.toFixed(3), onchange: (e) => edit((p) => E.setSpeed(p, s.id, +e.target.value)) })),
      row('', h('div', { class: 'chips' }, ...[0.5, 1, 1.5, 2, 4].map((v) => h('button', { 'aria-pressed': String(Math.abs(s.speed - v) < 0.001), onclick: () => edit((p) => E.setSpeed(p, s.id, v)) }, `${String(v).replace('.', ',')}×`)))),
      check('Tonhöhe halten', s.keepPitch !== false, (v) => change((x) => { x.keepPitch = v; })),
      check('Rückwärts', s.reverse, (v) => change((x) => { x.reverse = v; })), s.reverse ? h('p', { class: 'muted' }, 'Den Rückwärtston hörst du erst im Export.') : h('span'),
      s.kind === 'video' && s.speed < 1 && !s.reverse ? select('Zeitlupe glätten', { '': 'Nein', blend: 'Bilder überblenden', flow: 'Bewegung berechnen' }, s.smooth === 'flow' ? 'flow' : s.smooth ? 'blend' : '', (v) => { change((x) => { x.smooth = v === 'flow' ? 'flow' : !!v; }); if (v) toast('Geglättet wird im Export: Dort werden Zwischenbilder berechnet.'); }) : h('span'),
      h('h3', {}, 'Tempokurve'), select('Kurve', { '': 'Gleichmäßig', ...Object.fromEntries(Object.entries(SPEED_CURVES).map(([k, c]) => [k, c.name])), ...(s.curve ? { own: 'Eigene' } : {}) }, s.curve ? Object.keys(SPEED_CURVES).find((k) => JSON.stringify(SPEED_CURVES[k].points) === JSON.stringify(s.curve)) ?? 'own' : '', (v) => { if (v !== 'own') change((x) => { x.curve = v ? structuredClone(SPEED_CURVES[v].points) : null; }); }));
    if (s.curve) kids.push(curve(s.curve, { min: 0.2, max: 5, log: true, label: 'Tempokurve' }, (x, list) => { x.curve = list; }, 'curve'), h('p', { class: 'muted' }, 'Oben ist schneller, unten langsamer. Die Cliplänge bleibt gleich.'));
    if (project().materials[s.materialId]?.hasAudio) {
      const m = project().materials[s.materialId];
      kids.push(h('h3', {}, 'Ton'), anim('Lautstärke %', 'volume', 0, 300, 1, 100), 
        head('Tonunterdrückung', { on: soundOn(s), set: (v) => change((x) => { Object.assign(x, v ? { denoise: 0.75, hum: '50', gate: 0.35, deess: 0.3 } : { denoise: 0, hum: '', gate: 0, deess: 0, dry: 0 }); }), reset: () => change((x) => { Object.assign(x, { denoise: 0, hum: '', gate: 0, deess: 0, dry: 0 }); }) }),
        plain('Rauschen −%', 'denoise', 0, 100, 1, 100), select('Netzbrummen', { '': 'Lassen', 50: '50 Hz entfernen (Europa)', 60: '60 Hz entfernen (Amerika)' }, String(s.hum || ''), (v) => change((x) => { x.hum = v; })),
        plain('Pausen stumm %', 'gate', 0, 100, 1, 100), plain('Zischlaute −%', 'deess', 0, 100, 1, 100), plain('Raumhall −%', 'dry', 0, 100, 1, 100),
        head('Lautheit und Schnitt', {}),
        button('Lautheit angleichen', guard(async () => {
          if (s.keyframes.volume) throw new Error('Die Lautstärke hat Keyframes. Entferne sie, um die Lautheit anzugleichen.');
          const level = await loudness(m, s);
          if (!Number.isFinite(level)) throw new Error('In diesem Clip ist kein Ton zu hören.');
          const gain = Math.min(3, 10 ** ((-14 - level) / 20));
          change((x) => { x.volume = gain; }); toast(`Von ${level.toFixed(1).replace('.', ',')} auf ${(level + 20 * Math.log10(gain)).toFixed(1).replace('.', ',')} LUFS gebracht`);
        })),
        button('Marken im Takt setzen', guard(async () => {
          const beats = findBeats(await Media.waveform(m)), marks = E.sourceToTimeline(s, beats);
          if (!marks.length) throw new Error('Keine deutlichen Schläge gefunden.');
          edit((p) => { p.markers = [...new Set([...p.markers, ...marks])].sort((a, b) => a - b); }); toast(`${marks.length} Marken gesetzt`);
        })),
        button('Stille herausschneiden', guard(async () => {
          const ranges = E.silentRanges(await Media.waveform(m), s), n = edit((p) => E.cutRanges(p, s.id, ranges));
          if (!n) throw new Error('Keine Pausen über einer halben Sekunde gefunden.');
          selected = null; changed(); toast(n === 1 ? 'Eine Pause entfernt' : `${n} Pausen entfernt`);
        })),
        head('Equalizer', { on: !!s.eq, set: (v) => change((x) => { x.eq = v ? Array(10).fill(0) : null; }), reset: s.eq ? () => change((x) => { x.eq = Array(10).fill(0); }) : null }),
        ...(s.eq ? [select('Vorlage', { '': 'Eigene', ...Object.fromEntries(Object.keys(EQ_PRESETS).map((k) => [k, k])) }, Object.keys(EQ_PRESETS).find((k) => String(EQ_PRESETS[k]) === String(s.eq)) ?? '', (v) => { if (v) change((x) => { x.eq = [...EQ_PRESETS[v]]; }); }),
          h('div', { class: 'eq' }, ...EQ_BANDS.map((f, i) => { const out = h('b', {}, String(s.eq[i])), r = h('input', { type: 'range', class: 'upright', min: -12, max: 12, step: 1, 'aria-label': `${f} Hertz`, oninput: () => { box.dataset.dragging = '1'; out.textContent = r.value; change((x) => { x.eq[i] = +r.value; }, `eq${i}`); }, onchange: () => { history.mergeKey = null; delete box.dataset.dragging; renderInspector(); } }); r.value = s.eq[i]; return h('label', {}, out, r, f < 1000 ? String(f) : `${f / 1000}k`); }))] : [h('p', { class: 'muted' }, 'Hebt tiefe, mittlere und hohe Töne einzeln an oder senkt sie ab.')]),
        h('h3', {}, 'Stimme'), h('div', { class: 'grid three' }, ...Object.entries({ '': 'Keine', ...VOICES }).map(([v, n]) => { const c = card(n, h('span', { class: 'thumb' }, icon(v ? 'mic' : 'sound')), () => change((x) => { x.voice = v; })); c.setAttribute('aria-pressed', String(s.voice === v)); return c; })));
    }
  }
  pro.inspector({ s, material, kids, head, plain, slider, select, check, row, button, change });
  if (s.kind !== 'effect') kids.push(h('h3', {}, 'Ein- und Ausblenden'), plain('Einblenden s', 'fadeIn', 0, 5, 0.1, 1 / US), plain('Ausblenden s', 'fadeOut', 0, 5, 0.1, 1 / US));
  if (['video', 'image', 'effect'].includes(s.kind)) {
    kids.push(head('Filter', { reset: () => change((x) => { x.filter = null; x.filterStrength = 1; }) }), select('Name', { '': 'Keiner', ...Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, f.name])) }, s.filter ?? '', (v) => change((x) => { x.filter = v || null; })));
    if (s.filter) kids.push(plain('Stärke %', 'filterStrength', 0, 100, 1, 100));
    kids.push(head('LUT', { ...switchable('lut'), reset: s.lut ? () => change((x) => { x.lut = null; }) : null }), row('Name', h('button', { class: 'soft wide', onclick: () => chooseLut(s.id) }, s.lut ? project().materials[s.lut]?.name ?? 'LUT fehlt' : 'Datei laden (.cube)')));
    if (s.lut) kids.push(plain('Intensität', 'lutStrength', 0, 100, 1, 100));
    kids.push(head('Anpassen', { ...switchable('adjust'), reset: () => change((x) => { x.adjust = M.defaultAdjust(); }) }));
    const tone = (label, k, low = -100, track = '') => slider(label, `adjust.${k}`, low, 100, 1, { scale: 100, track, get: () => s.adjust[k] ?? 0, set: (x, v) => { x.adjust[k] = v; } });
    kids.push(h('h5', {}, 'Farbe'), tone('Temperatur', 'temperature', -100, 'linear-gradient(90deg,#2d7dff,#8a8a8a,#ff9a2e)'), tone('Farbton', 'tint', -100, 'linear-gradient(90deg,#34c759,#8a8a8a,#e052b8)'), tone('Sättigung', 'saturation', -100, 'linear-gradient(90deg,#8a8a8a,#c96a5a,#ff3b30)'),
      h('h5', {}, 'Helligkeit'), tone('Helligkeit', 'brightness'), tone('Kontrast', 'contrast'), tone('Lichter', 'highlights'), tone('Schatten', 'shadows'), tone('Weiß', 'whites'), tone('Schwarz', 'blacks'), tone('Brillanz', 'brilliance'),
      h('h5', {}, 'Effekte'), tone('Schärfen', 'sharpen', 0), tone('Klarheit', 'clarity'), tone('Partikel', 'grain', 0), tone('Verblassen', 'fade', 0), tone('Unschärfe', 'blur', 0), tone('Vignette', 'vignette', 0));
    const grade = s.grade ?? defaultGrade(), base = HSL_BANDS[band][1], own = (x) => (x.grade ??= defaultGrade()), side = (n) => HSL_BANDS[(band + n + 8) % 8][1];
    kids.push(head('HSL', { ...switchable('hsl'), reset: () => change((x) => { own(x).hsl = defaultGrade().hsl; }) }), h('div', { class: 'bands' }, ...HSL_BANDS.map(([n, c], i) => h('button', { title: n, 'aria-label': n, 'aria-pressed': String(band === i), style: `--c:${c}`, onclick: () => { band = i; renderInspector(); } }))),
      ...[['Farbton', `linear-gradient(90deg,${side(-1)},${base},${side(1)})`], ['Sättigung', `linear-gradient(90deg,#808080,${base})`], ['Helligkeit', `linear-gradient(90deg,#000,${base},#fff)`]].map(([n, track], k) => slider(n, `hsl${band}${k}`, -100, 100, 1, { scale: 100, track, get: () => grade.hsl[band][k], set: (x, v) => { own(x).hsl[band][k] = v; } })));
    kids.push(head('Kurven', { ...switchable('curves'), reset: () => change((x) => { own(x).curves = defaultGrade().curves; }) }), h('div', { class: 'chips' }, ...Object.entries({ m: 'Leuchtkraft', r: 'Rot', g: 'Grün', b: 'Blau' }).map(([k, n]) => h('button', { 'aria-pressed': String(channel === k), onclick: () => { channel = k; renderInspector(); } }, n))),
      curve(grade.curves[channel], { min: 0, max: 1, evaluate: evalCurve, color: { r: '#ff7b72', g: '#6fd68a', b: '#7aa2ff' }[channel], label: 'Farbkurve' }, (x, list) => { own(x).curves[channel] = list; }, `curve-${channel}`),
      h('p', { class: 'muted' }, 'Klick setzt einen Punkt, Doppelklick entfernt ihn.'));
    const wheels = grade.wheels ?? defaultWheels();
    const wheel = (i) => {
      const [x0, y0, l0] = wheels[i], now = [x0, y0, l0], dot = h('i'), disc = h('span', { class: 'disc', title: 'Ziehen färbt, Doppelklick setzt zurück' }, dot), nums = h('span', { class: 'rgb' });
      const show = () => { dot.style.left = `${50 + now[0] * 50}%`; dot.style.top = `${50 + now[1] * 50}%`; nums.replaceChildren(...wheelRgb(now).map((v) => h('b', {}, v.toFixed(2).replace('.', ',')))); };
      const send = () => { box.dataset.dragging = '1'; show(); change((x) => { const g = own(x); g.wheels ??= defaultWheels(); g.wheels[i] = [...now]; }, `wheel${i}`); }, end = () => { history.mergeKey = null; delete box.dataset.dragging; renderInspector(); };
      disc.onpointerdown = (e) => {
        const r = disc.getBoundingClientRect(), move = (ev) => { let x = (ev.clientX - r.left) / r.width * 2 - 1, y = (ev.clientY - r.top) / r.height * 2 - 1; const len = Math.max(1, Math.hypot(x, y)); now[0] = +(x / len).toFixed(3); now[1] = +(y / len).toFixed(3); send(); };
        const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); end(); };
        addEventListener('pointermove', move); addEventListener('pointerup', up); if (e.detail < 2) move(e); e.preventDefault();
      };
      const clear = () => { change((x) => { const g = own(x); g.wheels ??= defaultWheels(); g.wheels[i] = [0, 0, 0]; }); };
      disc.ondblclick = clear;
      const light = h('input', { type: 'range', class: 'upright', min: -100, max: 100, step: 1, value: l0 * 100, 'aria-label': `${WHEELS[i]} Helligkeit`, oninput: (e) => { now[2] = e.target.value / 100; send(); }, onchange: end }); light.value = l0 * 100;
      show();
      return h('div', { class: 'wheel' }, h('div', {}, h('span', {}, WHEELS[i]), h('button', { class: 'reset', title: 'Zurücksetzen', 'aria-label': `${WHEELS[i]} zurücksetzen`, onclick: clear }, icon('reset'))), h('div', { class: 'disk' }, disc, light), nums);
    };
    kids.push(head('Farbrad', { ...switchable('wheels'), reset: () => change((x) => { const g = own(x); g.wheels = defaultWheels(); g.wheelMix = 1; }) }), slider('Intensität', 'wheelMix', 0, 100, 1, { scale: 100, get: () => grade.wheelMix ?? 1, set: (x, v) => { own(x).wheelMix = v; } }), h('div', { class: 'wheels' }, ...WHEELS.map((_, i) => wheel(i))));
  }
  if (s.kind === 'video' && !project().materials[s.materialId]?.compound) kids.push(h('h3', {}, 'Szenen'), h('p', { class: 'muted' }, 'Findet harte Schnitte im Video und teilt den Clip dort.'), button('Szenen erkennen und teilen', () => splitScenes(s.id), 'split'));
  if (s.transitionOut) kids.push(head('Übergang', { reset: () => edit((p) => E.setTransition(p, s.id, null)) }), select('Art', { ...TRANSITIONS, '': 'Entfernen' }, s.transitionOut.type, (v) => edit((p) => E.setTransition(p, s.id, v || null, s.transitionOut.duration))), slider('Dauer s', 'tr', 0.1, 3, 0.1, { scale: 1 / US, get: () => s.transitionOut.duration, set: (x, v) => { x.transitionOut.duration = Math.round(v); } }));
  const top = box.scrollTop;
  // Überschriften werden zu aufklappbaren Gruppen
  const name = project().materials[s.materialId]?.name ?? { text: s.shape ? SHAPES[s.shape.type] : 'Text', effect: s.effects.length ? 'Effektspur' : 'Filterspur' }[s.kind] ?? 'Clip';
  const out = [], sound = s.kind === 'video' || s.kind === 'audio', main = s.kind === 'text' ? (s.shape ? 'Form' : 'Text') : 'Video';
  const where = (t) => (['Verwandeln', 'Mischung', 'Zuschnitt', 'Hintergrund', 'Bewegung verfolgen'].includes(t) ? [main, 'Einfach'] : t === 'Ein- und Ausblenden' ? sound ? ['Audio', 'Einfach'] : ['Animation', 'Blende'] : PLACES[t] ?? [main, 'Einfach']);
  let group = null;
  for (const k of kids) {
    if (k.tagName === 'H3') {
      const title = k.textContent, o = k.options ?? {}, stop = (e) => e.stopPropagation(), tools = h('span', { class: 'headtools', onclick: (e) => { stop(e); if (!e.target.closest('input')) e.preventDefault(); } });
      if (o.reset) tools.append(h('button', { class: 'reset', title: 'Zurücksetzen', 'aria-label': `${title} zurücksetzen`, onclick: o.reset }, icon('reset')));
      if (o.keys) tools.append(keyNav(...o.keys));
      group = h('details', { class: `${o.bare ? 'bare' : ''} ${o.on === false ? 'off' : ''}`, open: groups[title] ?? !CLOSED.has(title) }, h('summary', { onclick: (e) => { groups[title] = !e.currentTarget.parentElement.open; } }, o.set ? h('input', { type: 'checkbox', checked: o.on, 'aria-label': `${title} einschalten`, onclick: stop, onchange: (e) => o.set(e.target.checked) }) : null, title, h('i', { class: 'caret' }), tools));
      [group.dataset.tab, group.dataset.sub] = where(title);
      out.push(group);
    } else if (group) group.append(k); else out.push(k);
  }
  // Reiter wie im Vorbild: oben der Bereich, darunter die Unterseite
  const tabs = [...new Set(out.map((g) => g.dataset.tab))].sort((a, b) => TAB_ORDER.indexOf(a) - TAB_ORDER.indexOf(b));
  const now = tabs.includes(propTab) ? propTab : tabs[0], pages = [...new Set(out.filter((g) => g.dataset.tab === now).map((g) => g.dataset.sub))].sort((a, b) => (b === 'Einfach') - (a === 'Einfach')), page = pages.includes(propSub) ? propSub : pages[0];
  for (const g of out) { g.hidden = g.dataset.tab !== now || g.dataset.sub !== page; if (!g.hidden && out.filter((o) => o.dataset.tab === now && o.dataset.sub === page).length === 1) g.open = true; }
  $('props').replaceChildren(...tabs.map((t) => h('button', { role: 'tab', 'aria-selected': String(t === now), onclick: () => showProps(t) }, t)));
  $('propsubs').hidden = pages.length < 2;
  $('propsubs').replaceChildren(...pages.map((t) => h('button', { 'aria-pressed': String(t === page), onclick: () => showProps(now, t) }, t)));
  $('props').title = name;
  const others = (kinds) => project().tracks.filter((t) => !t.locked).flatMap((t) => t.segments).filter((x) => x.id !== s.id && kinds.includes(x.kind) && !x.shape);
  const everywhere = (kinds, keys) => h('button', { class: 'soft', onclick: () => { const list = others(kinds); edit((p) => { for (const o of list) { const x = M.findSegment(p, o.id).segment; for (const k of keys) x[k] = structuredClone(s[k]); } }); toast(list.length ? `Auf ${list.length} weitere übertragen` : 'Es gibt keinen weiteren passenden Clip.'); } }, 'Auf alle anwenden');
  if (now === 'Anpassen') foot(h('button', { class: 'primary', onclick: () => savePreset('look') }, 'Als Voreinstellung speichern'), everywhere(['video', 'image'], [...LOOK_KEYS, 'lut', 'lutStrength']));
  else if (now === 'Text') foot(h('button', { class: 'primary', onclick: () => savePreset('text') }, 'Als Voreinstellung speichern'), everywhere(['text'], ['style']));
  else if (now === 'Animation') foot(everywhere(s.kind === 'text' ? ['text'] : ['video', 'image'], ['anim']));
  else if (now === 'Übergang') foot(h('button', { class: 'soft', onclick: () => { const n = edit((p) => M.mainTrack(p).segments.filter((x) => E.setTransition(p, x.id, s.transitionOut.type, s.transitionOut.duration)).length); toast(`${n} Schnitte mit diesem Übergang versehen`); } }, 'Auf alle anwenden'));
  else foot();
  box.replaceChildren(...out);
  box.scrollTop = top;
}
/** Alle auf dem Rechner installierten Schriften, jede in ihrer eigenen Gestalt. */
let fontList = null; const BASIC_FONTS = ['Segoe UI', 'Arial', 'Bahnschrift', 'Georgia', 'Impact', 'Times New Roman', 'Consolas'];
async function loadFonts() { if (!fontList) { fontList = BASIC_FONTS; fontList = await window.host.fonts().then((l) => (l.length ? l : BASIC_FONTS), () => BASIC_FONTS); } return fontList; }
function fontPicker(value, fn) {
  const el = h('select', { class: 'wide notranslate', 'aria-label': 'Schrift', onchange: () => { el.style.fontFamily = `"${el.value}"`; fn(el.value); } });
  const fill = (list) => { el.replaceChildren(...[...new Set([value, ...list])].sort((a, b) => a.localeCompare(b)).map((f) => { const o = h('option', { value: f }, MOBILE && f === 'Segoe UI' ? 'Standard' : f); o.style.fontFamily = `"${f}"`; return o; })); el.value = value; el.style.fontFamily = `"${value}"`; };
  fill(fontList ?? BASIC_FONTS); if (!fontList) loadFonts().then((l) => { if (el.isConnected) fill(l); }); return row('Schrift', el);
}
const groups = {}, CLOSED = new Set(['Zuschnitt']), uneven = new Set();
let animGroup = 'Alle';
const PLACES = { ...PRO_PLACES, Text: ['Text', 'Einfach'], Textkontur: ['Text', 'Einfach'], Textschatten: ['Text', 'Einfach'], 'Tiefe (3D)': ['Text', 'Einfach'], Textkasten: ['Text', 'Einfach'], Farbspiel: ['Text', 'Einfach'], Absatz: ['Text', 'Einfach'], Form: ['Form', 'Einfach'], 'Person freistellen': ['Video', 'Hintergrund entfernen'], 'Chroma-Key': ['Video', 'Hintergrund entfernen'], Maske: ['Video', 'Maske'], 'Verwacklung ausgleichen': ['Video', 'Einfach'], Equalizer: ['Audio', 'Equalizer'], Szenen: ['Video', 'Einfach'], Ton: ['Audio', 'Einfach'], 'Tonunterdrückung': ['Audio', 'Einfach'], 'Lautheit und Schnitt': ['Audio', 'Einfach'], Stimme: ['Audio', 'Stimmeffekte'], Tempo: ['Geschwindigkeit', 'Normal'], Tempokurve: ['Geschwindigkeit', 'Kurve'], 'Animation Einblenden': ['Animation', 'Einblenden'], 'Animation Ausblenden': ['Animation', 'Ausblenden'], 'Animation Kombo': ['Animation', 'Kombo'], Effekte: ['Effekte', 'Einfach'], Filter: ['Anpassen', 'Einfach'], LUT: ['Anpassen', 'Einfach'], Anpassen: ['Anpassen', 'Einfach'], HSL: ['Anpassen', 'HSL'], Kurven: ['Anpassen', 'Kurven'], Farbrad: ['Anpassen', 'Farbrad'], 'Übergang': ['Übergang', 'Einfach'] };
const TAB_ORDER = ['Video', 'Text', 'Form', 'Audio', 'Geschwindigkeit', 'Animation', 'Anpassen', 'Effekte', 'Übergang'];
let propTab = '', propSub = '';
function showProps(t, page = '') { propTab = t; propSub = page; $('inspector').scrollTop = 0; renderInspector(); touch?.props(); }
let band = 0, channel = 'm';

// Farbe für den Greenscreen aus dem unbearbeiteten Bild aufnehmen
let pickFor = 'color';
function startTracking(id) { picking = id; pickFor = 'track'; $('screen').classList.add('picking'); player.refresh(); renderInspector(); renderBox(); }
function startPicking(id) {
  picking = id; pickFor = 'color';
  player.getProject = () => { const p = structuredClone(project()), s = M.findSegment(p, id)?.segment; if (s) { s.chroma = null; s.filter = null; s.adjust = M.defaultAdjust(); s.effects = []; s.grade = null; s.lut = null; } return p; };
  $('screen').classList.add('picking'); player.refresh(); renderInspector();
}
function stopPicking() { picking = null; player.getProject = project; $('screen').classList.remove('picking'); player.refresh(); renderInspector(); }
$('view').addEventListener('click', (e) => {
  if (!picking) return;
  const r = $('view').getBoundingClientRect(), x = Math.floor(((e.clientX - r.left) / r.width) * $('view').width), y = Math.floor(((e.clientY - r.top) / r.height) * $('view').height);
  if (pickFor === 'track') { const id = picking; stopPicking(); track(id, x, y); return; }
  const d = player.ctx.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data, sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += d[i + c];
  const color = '#' + sum.map((v) => Math.round(v / (d.length / 4)).toString(16).padStart(2, '0')).join(''), id = picking;
  stopPicking();
  edit((p) => { const s = M.findSegment(p, id)?.segment; if (s) s.chroma = { ...defaultChroma(), ...s.chroma, color }; });
});
// ---------- Werkzeuge mit Bildanalyse ----------
/** Zeigt eine laufende Arbeit mit Fortschritt; nur eine zur selben Zeit. */
let busy = false;
const work = (title, fn) => guard(async (...a) => {
  if (busy) throw new Error('Es läuft schon eine Berechnung.');
  busy = true; const box = $('live'), text = h('span', {}, title); box.classList.add('busy'); box.replaceChildren(text); box.hidden = false;
  try { return await fn((v) => { text.textContent = `${title}: ${Math.round(Math.max(0, Math.min(1, v)) * 100)} %`; }, ...a); } finally { busy = false; box.classList.remove('busy'); box.hidden = true; if (recorder) showRecording(); }
});
const splitScenes = work('Szenen werden gesucht', async (progress, id) => {
  const s = structuredClone(M.findSegment(project(), id).segment), times = E.sourceToTimeline(s, await findScenes(project().materials[s.materialId], s, progress));
  if (!M.findSegment(project(), id)) return;
  const n = times.length ? edit((p) => E.splitAt(p, id, times.map((t) => M.snapToFrame(t, p.fps)))) : 0;
  toast(n ? (n === 1 ? 'Ein Szenenwechsel gefunden und geteilt' : `${n} Szenenwechsel gefunden und geteilt`) : 'In diesem Clip gibt es keine harten Schnitte.');
});
const stabilize = work('Verwacklung wird gemessen', async (progress, id) => {
  const s = structuredClone(M.findSegment(project(), id).segment);
  if (M.sourceSpan(s) > 180 * US) throw new Error('Das geht für Clips bis drei Minuten. Teile den Clip vorher.');
  const path = await cameraPath(project().materials[s.materialId], s, progress);
  if (path.t.length < 3) throw new Error('Der Clip ist dafür zu kurz.');
  if (M.findSegment(project(), id)) edit((p) => { M.findSegment(p, id).segment.stab = steady(path, 0.5); });
});
/** Folgt dem angeklickten Punkt und schreibt den Weg als Keyframes in den Clip id. */
const track = work('Bewegung wird verfolgt', async (progress, id, x, y) => {
  const p = project(), s = structuredClone(M.findSegment(p, id).segment), W = $('view').width, H = $('view').height, t = player.time;
  const under = M.visibleSegments(p, t).map((v) => v.segment).filter((v) => v.id !== id && v.kind === 'video' && !p.materials[v.materialId].compound).reverse();
  const hit = under.map((v) => [v, toPicture(v, p.materials[v.materialId], t - v.start, x, y, W, H)]).find(([, [u, q]]) => u >= 0 && u <= 1 && q >= 0 && q <= 1);
  if (!hit) throw new Error('An dieser Stelle liegt kein Video, dem der Clip folgen könnte.');
  const [v, [u, q]] = hit, a = Math.max(s.start, v.start), b = Math.min(M.segEnd(s), M.segEnd(v)), ends = [M.toSourceTime(v, a), M.toSourceTime(v, b)].sort((m, n) => m - n);
  if (b <= a) throw new Error('Clip und Video liegen nicht übereinander.');
  const found = await followPoint(p.materials[v.materialId], { u, v: q, at: M.toSourceTime(v, t), from: ends[0], to: ends[1] }, progress);
  if (found.length < 3 || !M.findSegment(project(), id)) throw new Error('Der Punkt ließ sich nicht verfolgen. Nimm eine Stelle mit deutlichem Kontrast.');
  const local0 = t - s.start, offset = [K.valueAt(s, 'x', local0), K.valueAt(s, 'y', local0)], place = (when, uu, vv) => { const [px, py] = fromPicture(v, p.materials[v.materialId], when - v.start, uu, vv, W, H); return [(px / W) * 2 - 1, 1 - (py / H) * 2]; }, zero = place(t, u, q);
  const line = found.map(([src, uu, vv]) => { const when = E.sourceToTimeline(v, [src])[0]; if (when == null) return null; const [px, py] = place(when, uu, vv); return [Math.round(when - s.start), offset[0] + px - zero[0], offset[1] + py - zero[1]]; }).filter((k) => k && k[0] >= 0 && k[0] <= s.duration).sort((m, n) => m[0] - n[0]).filter((k, i, l) => !i || k[0] > l[i - 1][0]);
  const keys = thin(line, 0.004);
  edit((pp) => { const g = M.findSegment(pp, id).segment; g.keyframes.x = keys.map(([time, kx]) => ({ time, value: +kx.toFixed(4), ease: 'linear' })); g.keyframes.y = keys.map(([time, , ky]) => ({ time, value: +ky.toFixed(4), ease: 'linear' })); });
  const seconds = (line.at(-1)[0] - line[0][0]) / US; toast(`Der Clip folgt jetzt ${seconds.toFixed(1).replace('.', ',')} Sekunden lang${seconds < (b - a) / US - 0.3 ? '. Danach war der Punkt nicht mehr zu finden' : ''}`);
});
/** Maske frei Hand zeichnen: Ziehen im Bild, Loslassen schließt die Form. */
const drawMask = (id) => drawArea(id, say('Zieh mit gedrückter Maus um den Bereich, der sichtbar bleiben soll. Esc bricht ab.', 'Zieh mit dem Finger um den Bereich, der sichtbar bleiben soll. Zurück bricht ab.'), (x, points) => { x.mask = { feather: 0.05, invert: false, round: 0, ...x.mask, x: 0, y: 0, w: 1, h: 1, rotation: 0, shape: 'pen', points }; });
function drawArea(id, hint, apply) {
  const s = M.findSegment(project(), id).segment, m = project().materials[s.materialId], f = viewFrame(), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  $('draw')?.remove(); svg.id = 'draw'; svg.append(line); Object.assign(svg.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` }); $('screen').append(svg); toast(hint);
  const points = [], end = () => { svg.remove(); removeEventListener('keydown', cancel, true); }, cancel = (e) => { if (e.key === 'Escape') { e.stopPropagation(); end(); } };
  addEventListener('keydown', cancel, true);
  svg.onpointerdown = (e) => {
    e.stopPropagation(); e.preventDefault(); svg.setPointerCapture(e.pointerId); points.length = 0;
    const add = (ev) => { points.push([ev.clientX - f.left, ev.clientY - f.top]); line.setAttribute('d', `M${points.map((q) => q.join(' ')).join('L')}`); };
    add(e); svg.onpointermove = add;
    svg.onpointerup = () => {
      end(); if (points.length < 8) return toast('Das war zu kurz. Zieh einmal ganz um den Bereich herum.');
      const local = Math.max(0, Math.min(s.duration, player.time - s.start)), step = Math.max(1, Math.floor(points.length / 160)), list = points.filter((_, i) => i % step === 0).map(([x, y]) => { const [u, v] = toPicture(s, m, local, x / f.k, y / f.k, $('view').width, $('view').height); return [+(u * 2 - 1).toFixed(4), +(1 - v * 2).toFixed(4)]; });
      edit((p) => apply(M.findSegment(p, id).segment, list));
    };
  };
}
const LANGUAGES = [['german', 'Deutsch'], ['english', 'Englisch'], ['turkish', 'Türkisch'], ['hungarian', 'Ungarisch'], ['spanish', 'Spanisch'], ['french', 'Französisch'], ['italian', 'Italienisch'], ['portuguese', 'Portugiesisch'], ['dutch', 'Niederländisch'], ['polish', 'Polnisch'], ['czech', 'Tschechisch'], ['romanian', 'Rumänisch'], ['croatian', 'Kroatisch'], ['serbian', 'Serbisch'], ['greek', 'Griechisch'], ['ukrainian', 'Ukrainisch'], ['russian', 'Russisch'], ['arabic', 'Arabisch'], ['hindi', 'Hindi'], ['japanese', 'Japanisch'], ['korean', 'Koreanisch'], ['chinese', 'Chinesisch']];
let ears = null, asked = 0, hush = null;
/** Fragt die Spracherkennung im eigenen Thread. */
function listen(audio, language, task) {
  ears ??= new Worker('/src/engine/captions-worker.js', { type: 'module' });
  return new Promise((ok, no) => {
    const id = ++asked, end = () => { hush = null; ears?.removeEventListener('message', got); ears?.removeEventListener('error', bad); };
    const got = ({ data }) => { if (data.id !== id) return; end(); if (data.error) { console.error(data.error); no(new Error('Die Spracherkennung ist abgebrochen.')); } else ok(data.words); };
    const bad = (e) => { end(); ears?.terminate(); ears = null; console.error(e.message); no(new Error('Die Spracherkennung konnte nicht starten.')); };
    hush = () => { end(); ears.terminate(); ears = null; no(new Error('Die Erkennung wurde abgebrochen.')); };
    ears.addEventListener('message', got); ears.addEventListener('error', bad); ears.postMessage({ id, audio, language, task }, [audio.buffer]);
  });
}
/** Erkannte Wortstücke im Ton eines Projekts, Zeiten in Sekunden. task 'translate' übersetzt ins Englische. */
async function transcribe(progress, p, language, task = 'transcribe') {
  if (!audibleSegments(p).length) throw new Error('Im Projekt ist kein Ton zu hören.');
  if (!$('live').querySelector('button')) $('live').append(h('button', { onclick: () => hush?.() }, 'Abbrechen'));
  const speech = toSpeech(await mixProject(p)), parts = speechParts(speech), words = [];
  for (const [i, [a, b]] of parts.entries()) {
    progress(i / parts.length);
    for (const [k, w] of (await listen(speech.slice(a, b), language, task)).entries()) {
      // Dem letzten Wortstück fehlt manchmal die Zeit; dann schließt es an das vorige an
      const start = w.start ?? (words.length && k ? words.at(-1).end - a / SPEECH_RATE : 0);
      words.push({ text: w.text, first: k === 0, start: start + a / SPEECH_RATE, end: Math.min(b / SPEECH_RATE, (w.end ?? start + 0.3) + a / SPEECH_RATE) });
    }
  }
  return words;
}
const onlyClip = (p, id) => { for (const t of p.tracks) t.segments = t.segments.filter((x) => x.id === id); return p; };
const autoCaptions = work('Sprache wird erkannt', async (progress, language, only, replace, english = false) => {
  const p = structuredClone(project()), s = only && M.findSegment(p, only)?.segment; if (s) onlyClip(p, s.id);
  const share = english && language !== 'english' ? 0.5 : 1, cues = toCues(await transcribe((v) => progress(v * share), p, language)); if (!cues.length) throw new Error('In diesem Ton wurde keine Sprache erkannt.');
  const second = share < 1 ? toCues(await transcribe((v) => progress(0.5 + v / 2), p, language, 'translate'), { max: 44, longest: 5 }) : [];
  const until = s ? M.segEnd(s) : Infinity, from = s ? s.start : 0;
  edit((q) => {
    if (replace) for (const x of q.tracks.flatMap((t) => t.segments).filter((x) => x.caption && x.start < until && M.segEnd(x) > from)) E.removeSegment(q, x.id);
    for (const c of cues) E.addText(q, c.start, { ...c, caption: true, ...captionLook() });
    for (const c of second) E.addText(q, c.start, { ...c, caption: true, translated: true, ...captionLook(), transform: { ...M.defaultTransform(), y: -0.89 }, style: { ...captionLook().style, size: 6, bold: false, color: '#ffe08a' } });
  });
  tab = 'caption'; pages.caption = 'Untertitel hinzufügen'; renderTabs(); renderPanel(); toast(`${cues.length} Untertitel erstellt. Lies sie kurz gegen, einzelne Wörter können falsch sein.`);
});
let voicesList = null;
const speak = work('Text wird gesprochen', async (progress, text, voice, rate, start) => {
  if (!text.trim()) throw new Error('Schreib zuerst einen Text.');
  const m = await Media.probe(await window.host.speak({ text, voice, rate }));
  selected = edit((p) => E.addClip(p, E.addMaterial(p, m), { start: Math.round(start) })).id; changed();
});
const saveSrt = guard(async (list) => { const file = await window.host.saveSrt({ name: project().name, text: writeSrt(list) }); if (file) toast(`Gespeichert: ${file}`); });
const replaceClip = guard(async (id) => {
  const [info] = await window.host.chooseMedia(); if (!info) return;
  const m = await Media.probe(info); if (!edit((p) => E.replaceMedia(p, id, E.addMaterial(p, m)))) throw new Error('Ein Tonclip lässt sich nur durch Ton ersetzen, ein Bild nur durch ein Bild oder Video.');
});
/** Bewegte Sticker als Kachel: Standbild, beim Überfahren in Bewegung. */
function liveSticker(type) {
  const s = LIVE[type], c = h('canvas', { width: 120, height: 120 }), el = h('span', { class: 'thumb' }, c), g = c.getContext('2d'), k = 96 / Math.max(s.w, s.h); let timer;
  const paint = (t) => { g.reset(); g.translate(60, 60); g.scale(k, k); s.draw(g, t % 3, s.w, s.h, s.color ?? '#ffffff', 3); }; paint(1.2);
  el.onpointerenter = () => { let t = 0; clearInterval(timer); timer = setInterval(() => (el.isConnected ? paint((t += 0.04)) : clearInterval(timer)), 40); }; el.onpointerleave = () => { clearInterval(timer); paint(1.2); };
  return el;
}

function row(label, control) { return h('div', { class: 'field' }, h('label', {}, label), control); }

// ---------- Timeline ----------
function laneOrder(p) {
  const main = M.mainTrack(p);
  return [...p.tracks.filter((t) => t.kind !== 'audio' && t !== main).sort((a, b) => M.LAYER[b.kind] + p.tracks.indexOf(b) - M.LAYER[a.kind] - p.tracks.indexOf(a)), main, ...p.tracks.filter((t) => t.kind === 'audio')];
}
function renderTimeline() {
  const p = project(), pps = pxPerSecond();
  const width = Math.max($('scroller').clientWidth, toX(M.projectDuration(p)) + 400);
  $('content').style.width = `${width}px`;
  $('lanes').replaceChildren(...laneOrder(p).map((track) => {
    const lane = h('div', { class: `lane ${track.kind} ${track.main ? 'main' : ''} ${track.hidden || track.muted ? 'off' : ''} ${track.main && !M.projectDuration(p) ? 'vacant' : ''} ${track.locked ? 'locked' : ''}` });
    lane.dataset.track = track.id;
    const flipTrack = (key) => edit((q) => { const t = q.tracks.find((x) => x.id === track.id); t[key] = !t[key]; });
    const toggle = (key, on, off, title) => h('button', { title, 'aria-label': title, 'aria-pressed': String(!!track[key]), onclick: () => flipTrack(key) }, icon(track[key] ? off : on));
    const seen = track.kind !== 'audio', heard = track.kind === 'audio' || track.main, more = h('button', { title: 'Mehr', 'aria-label': 'Mehr zur Spur' }, icon('dots')); more.dataset.opens = '';
    more.onclick = () => openMenu(more, [{ label: 'Spur sperren', on: track.locked, run: () => flipTrack('locked') }, ...(seen ? [{ label: 'Spur ausblenden', on: track.hidden, run: () => flipTrack('hidden') }] : []), ...(heard ? [{ label: 'Spur stumm', on: track.muted, run: () => flipTrack('muted') }] : []), { line: true }, ...(MOBILE && track.main ? [{ label: 'Bild am Abspielkopf als Cover', off: !M.projectDuration(p), run: () => setCover() }] : []), { label: 'Alle Clips der Spur auswählen', off: !track.segments.length || track.locked, run: () => pickMany(track.segments.map((s) => s.id)) }, { label: track.main ? 'Hauptspur leeren' : 'Spur löschen', off: track.locked || !track.segments.length, run: () => edit((q) => { for (const s of track.segments) E.removeSegment(q, s.id); }) }]);
    const cover = track.main ? h('button', { class: `cover ${p.cover ? 'set' : ''}`, title: 'Titelbild der exportierten Datei' }, icon('edit'), 'Cover') : null;
    if (cover) { cover.dataset.opens = ''; if (p.cover) cover.style.backgroundImage = `linear-gradient(#0008,#0008),url(${p.cover.url})`; cover.onclick = () => openMenu(cover, [{ label: 'Bild am Abspielkopf als Cover', off: !M.projectDuration(p), run: () => setCover() }, { label: 'Cover entfernen', off: !p.cover, run: () => edit((q) => { delete q.cover; }) }]); }
    lane.append(h('div', { class: 'lanehead' }, h('div', {}, icon({ video: 'film', audio: 'audio', text: 'text', effect: 'effect' }[track.kind]), toggle('locked', 'unlock', 'lock', 'Spur sperren'), seen ? toggle('hidden', 'eye', 'eyeOff', 'Spur ausblenden') : null, heard ? toggle('muted', 'sound', 'soundOff', 'Spur stumm') : null, more), cover));
    track.segments.forEach((s, i) => {
      lane.append(segmentElement(p, s, pps, track));
      if (track.main && track.segments[i + 1]?.start === M.segEnd(s)) {
        const join = h('button', { class: `join ${s.transitionOut ? 'on' : ''}`, title: s.transitionOut ? TRANSITIONS[s.transitionOut.type] : 'Übergang wählen', onclick: () => { selected = s.id; tab = 'transition'; renderTabs(); propTab = 'Übergang'; changed(); } }, icon('transition'));
        join.style.left = `${toX(M.segEnd(s))}px`;
        lane.append(join);
      }
    });
    return lane;
  }));
  $('zoom').style.setProperty('--p', `${$('zoom').value}%`);
  drawRuler();
  $('playhead').style.left = `${toX(player.time)}px`;
}
const setCover = guard(async () => { const time = Math.round(player.time), data = await renderStill(project(), time, 90); edit((q) => { q.cover = { time, url: pictureUrl(data) }; }); toast('Cover gesetzt. Es steckt als Miniatur in der exportierten Videodatei.'); });
function segmentElement(p, s, pps, track) {
  const w = Math.max(3, (s.duration / US) * pps), m = p.materials[s.materialId];
  const el = h('div', { class: `seg ${s.kind} ${s.shape || (s.kind === 'text' && /^\p{Extended_Pictographic}/u.test(s.text)) ? 'sticker' : ''} ${s.kind === 'effect' && !s.effects.length ? 'look' : ''} ${picked().includes(s.id) ? 'sel' : ''} ${m?.compound ? 'compound' : ''}` });
  if (m?.compound) { el.title = 'Doppelklick öffnet den Verbundclip'; el.ondblclick = () => openCompound(s.id); }
  el.dataset.id = s.id;
  el.style.left = `${toX(s.start)}px`; el.style.width = `${w}px`;
  if (m && !Media.isOffline(m)) decorate(el, s, m, w, (CLIP_HEIGHTS[prefs.videoHeight] ?? CLIP_HEIGHTS.mittel)[track.main ? 0 : 1]);
  const speed = (s.speed !== 1 ? ` · ${+s.speed.toFixed(2)}×` : '') + (s.curve ? ' · Kurve' : '') + (s.reverse ? ' · rückwärts' : '');
  const fx = [FILTERS[s.filter]?.name, ...s.effects.map((e) => EFFECTS[e.type])].filter(Boolean).join(', ');
  el.append(h('span', { class: 'cap' }, (s.kind === 'text' ? (s.shape ? SHAPES[s.shape.type] : s.text) : s.kind === 'effect' ? fx || 'Anpassung' : m?.name ?? '?') + speed, m ? h('em', {}, stamp(s.duration)) : null), h('div', { class: 'grip start' }), h('div', { class: 'grip end' }));
  for (const t of new Set(Object.values(s.keyframes).flat().map((k) => k.time))) { const d = h('i', { class: 'kf' }); d.style.left = `${(t / s.duration) * 100}%`; el.append(d); }
  return el;
}
const CLIP_HEIGHTS = { klein: [56, 40], mittel: [74, 50], groß: [104, 70] };
function decorate(el, s, m, w, H) {
  const c = document.createElement('canvas'), top = 18, wave = m.hasAudio && m.kind === 'video' ? 14 : H > 60 ? 14 : 0;
  c.width = Math.min(4000, Math.ceil(w)); c.style.width = `${w}px`;
  const ctx = c.getContext('2d'), fraction = (x) => M.toSourceTime(s, s.start + (x / c.width) * s.duration) / US;
  const peaksInto = (height, base, color) => Media.waveform(m).then((peaks) => {
    ctx.fillStyle = color;
    for (let x = 0; x < c.width; x++) { const v = Math.min(1, (peaks[Math.floor(fraction(x) * 50)] ?? 0) * s.volume); ctx.fillRect(x, base - v * height, 1, v * height); }
  }).catch(() => {});
  if (m.kind === 'audio') return dressAudio(el, s, m, w, { height: HEIGHTS[prefs.audioHeight] ?? 60, style: prefs.waveStyle, h });
  c.height = H; el.append(c);
  const film = H - top - wave;
  Media.thumbnails(m).then((list) => {
    if (!list.length) return;
    const tw = (list[0].width / list[0].height) * film;
    for (let x = 0; x < c.width; x += tw) ctx.drawImage(list[Math.min(list.length - 1, Math.floor((m.duration ? (fraction(x) * US) / m.duration : 0) * list.length))], x, top, tw, film);
  }).catch(() => {});
  if (wave && m.hasAudio) peaksInto(wave - 2, H, '#33cdd7');
}
function drawRuler() {
  const c = $('ruler'), s = $('scroller'), dpr = devicePixelRatio, w = s.clientWidth;
  c.width = w * dpr; c.height = 24 * dpr; c.style.width = `${w}px`; c.style.height = '24px';
  const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
  const pps = pxPerSecond(), step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((x) => x * pps >= 70) ?? 1200;
  ctx.font = '10px "Segoe UI"'; ctx.fillStyle = '#7f7f8a';
  for (const t of project().markers) { const x = toX(t) - s.scrollLeft; if (x > HEAD - 5) { ctx.fillStyle = '#00c1cd'; ctx.beginPath(); ctx.moveTo(x - 4, 14); ctx.lineTo(x + 4, 14); ctx.lineTo(x, 23); ctx.fill(); } }
  ctx.fillStyle = '#7f7f8a';
  for (let i = Math.floor(toTime(s.scrollLeft) / US / step); toX(i * step * US) - s.scrollLeft < w; i++) {
    const x = toX(i * step * US) - s.scrollLeft, t = i * step;
    if (x < HEAD - 1) continue;
    ctx.fillStyle = '#5c5c60'; ctx.fillRect(x, 5, 1, 13); for (let k = 1; k < 10; k++) ctx.fillRect(x + (k * step * pps) / 10, 5, 1, k === 5 ? 6 : 4); ctx.fillStyle = '#8c8c90';
    ctx.fillText(step < 1 ? `${lang === 'en' ? t.toFixed(1) : t.toFixed(1).replace('.', ',')} s` : `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.round(t % 60)).padStart(2, '0')}`, x + 4, 17);
  }
}
$('scroller').addEventListener('scroll', drawRuler);
new ResizeObserver(() => renderTimeline()).observe($('scroller'));

const timeAt = (e) => toTime(e.clientX - $('content').getBoundingClientRect().left);
function scrub(e) {
  const move = (ev) => player.seek(M.snapToFrame(timeAt(ev), project().fps));
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  unpeek(); addEventListener('pointermove', move); addEventListener('pointerup', up);
  move(e);
}
$('ruler').addEventListener('pointerdown', scrub);
// Freie Fläche über und unter den Spuren: Klick setzt den Abspielkopf, Ziehen wählt aus
$('scroller').addEventListener('pointerdown', (e) => {
  const r = $('scroller').getBoundingClientRect(); if (e.button !== 0 || e.composedPath().includes($('lanes')) || e.target.closest('#ruler,button,#playhead') || e.clientX < r.left + HEAD || e.clientX > r.left + $('scroller').clientWidth || e.clientY > r.top + $('scroller').clientHeight) return;
  lasso(e);
});
$('lanes').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  if (e.target.closest('.lanehead')) return;
  let el = e.target.closest('.seg');
  if (!el || el.closest('.lane.locked')) return lasso(e);
  if (e.target.closest('.vol,.fade')) return shapeSound(e, el);
  if (e.ctrlKey || e.metaKey) { const id = el.dataset.id, now = picked(); return pickMany(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]); }
  if (cutting) { const r = edit((p) => E.splitSegment(p, el.dataset.id, M.snapToFrame(timeAt(e), p.fps))); if (r) { selected = r.id; changed(); } return; }
  const id = el.dataset.id, grip = e.target.classList.contains('grip') ? (e.target.classList.contains('start') ? 'start' : 'end') : null;
  if (!picked().includes(id) && groupOf(id).length > 1) { selected = id; extra = { of: id, ids: groupOf(id).filter((x) => x !== id) }; changed(); el = document.querySelector(`.seg[data-id="${id}"]`); }
  const group = picked().includes(id) ? picked().filter((x) => x !== id) : [];
  if (group.length) { selected = id; extra = { of: id, ids: group }; }
  if (selected !== id) { selected = id; for (const x of document.querySelectorAll('.seg')) x.classList.toggle('sel', x.dataset.id === id); renderInspector(); renderChrome(); if (tab === 'filter') renderPanel(); }
  const s = structuredClone(selection().segment), x0 = e.clientX, y0 = e.clientY, grab = timeAt(e) - s.start;
  let delta = 0, start = s.start, lane = null, above = false, moved = false;
  const snap = (t) => {
    if (!project().snap) return M.snapToFrame(t, project().fps);
    const q = E.snapTime(project(), t, (prefs.snapPx / pxPerSecond()) * US, { ignoreId: id, playhead: player.time });
    $('snapline').hidden = q === t; $('snapline').style.left = `${toX(q)}px`;
    return q === t ? M.snapToFrame(t, project().fps) : q;
  };
  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
    moved = true;
    const live = document.querySelector(`.seg[data-id="${id}"]`);
    live.classList.add('drag');
    if (grip) {
      const edge = grip === 'start' ? s.start : M.segEnd(s);
      delta = snap(Math.max(0, edge + ((ev.clientX - x0) / pxPerSecond()) * US)) - edge;
      const probe = structuredClone(project()), t = E.trimSegment(probe, id, grip, delta);
      const shift = grip === 'start' ? s.duration - t.duration : 0;
      live.style.left = `${toX(s.start + shift)}px`; live.style.width = `${(t.duration / US) * pxPerSecond()}px`;
    } else {
      const raw = Math.max(0, timeAt(ev) - grab), a = snap(raw), b = snap(raw + s.duration) - s.duration;
      start = Math.max(0, Math.abs(a - raw) <= Math.abs(b - raw) ? a : b);
      live.style.left = `${toX(start)}px`; live.style.transform = `translateY(${ev.clientY - y0}px)`;
      live.style.pointerEvents = 'none';
      lane?.classList.remove('drop');
      lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.lane') ?? null;
      above = !lane && ev.clientY < $('lanes').getBoundingClientRect().top;
      lane?.classList.add('drop');
    }
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    $('snapline').hidden = true;
    if (!moved) { if (prefs.clickSeek && !grip) seekTo(e); return; }
    if (grip) edit((p) => E.trimSegment(p, id, grip, delta));
    else edit((p) => {
      if (above) E.moveToNewTrack(p, id, start); else E.moveSegment(p, id, start, lane?.dataset.track);
      const by = start - s.start, rest = group.map((x) => M.findSegment(p, x)).filter((x) => x && !x.track.main && !x.track.locked).sort((a, b) => (b.segment.start - a.segment.start) * Math.sign(by)); // vorn liegende zuerst, damit Platz frei ist
      for (const x of rest) E.moveSegment(p, x.segment.id, x.segment.start + by);
    });
    changed();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
});

/** Setzt den Abspielkopf an die angeklickte Stelle. */
function seekTo(e) { unpeek(); player.seek(M.snapToFrame(Math.min(timeAt(e), M.projectDuration(project())), project().fps)); renderBox(); }
/** Lautstärkelinie und Blendengriffe direkt im Audioclip ziehen. */
function shapeSound(e, el) {
  const id = el.dataset.id, s = structuredClone(M.findSegment(project(), id).segment), line = e.target.closest('.vol'), key = line ? 'volume' : e.target.classList.contains('fadeIn') ? 'fadeIn' : 'fadeOut', top = el.getBoundingClientRect().top, tall = el.offsetHeight, x0 = e.clientX, y0 = e.clientY;
  if (selected !== id) { selected = id; changed(); }
  let moved = false; const tip = $('dragtip');
  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return; moved = true;
    let v; if (line) { v = volumeAt(ev.clientY - top, tall); if (Math.abs(v - 1) < 0.06) v = 1; v = Math.round(v * 100) / 100; }
    else { const by = ((ev.clientX - x0) / pxPerSecond()) * US * (key === 'fadeIn' ? 1 : -1), other = key === 'fadeIn' ? s.fadeOut : s.fadeIn; v = Math.round(Math.max(0, Math.min(s.duration - other, s[key] + by))); }
    edit((p) => { M.findSegment(p, id).segment[key] = v; }, `${id}:${key}`);
    tip.hidden = false; tip.textContent = line ? `${Math.round(v * 100)} %` : `${lang === 'en' ? (v / US).toFixed(1) : (v / US).toFixed(1).replace('.', ',')} s`; tip.style.left = `${ev.clientX + 14}px`; tip.style.top = `${ev.clientY - 12}px`;
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); tip.hidden = true; if (moved) { history.mergeKey = null; changed(); } else if (prefs.clickSeek) seekTo(e); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

/** Rahmen über leerer Fläche aufziehen: wählt alle berührten Clips. Ein Klick setzt den Abspielkopf. */
function lasso(e) {
  const box = $('lasso'), base = $('content').getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let on = false;
  const move = (ev) => { if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; on = true; box.hidden = false; Object.assign(box.style, { left: `${Math.min(x0, ev.clientX) - base.left}px`, top: `${Math.min(y0, ev.clientY) - base.top}px`, width: `${Math.abs(ev.clientX - x0)}px`, height: `${Math.abs(ev.clientY - y0)}px` }); };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    if (!on) { selected = null; player.seek(M.snapToFrame(timeAt(e), project().fps)); changed(); return; }
    const r = box.getBoundingClientRect(); box.hidden = true;
    pickMany([...document.querySelectorAll('.lane:not(.locked) .seg')].filter((x) => { const q = x.getBoundingClientRect(); return q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map((x) => x.dataset.id));
  };
  unpeek(); addEventListener('pointermove', move); addEventListener('pointerup', up);
}

// ---------- Vorschauachse, Werkzeuge, Menüs ----------
// Im Test bleibt die Vorschauachse aus, damit die echte Maus auf dem Bildschirm nichts verstellt
let axis = prefs.axis && !new URLSearchParams(location.search).has('e2e'), cutting = false;
function unpeek() { $('hoverline').hidden = true; if (player.peek != null) { player.peek = null; player.refresh(); } }
$('scroller').addEventListener('pointermove', (e) => {
  const t = timeAt(e), off = !axis || player.playing || e.buttons || e.clientX < $('scroller').getBoundingClientRect().left + HEAD || t > M.projectDuration(project());
  if (off) return unpeek();
  $('hoverline').hidden = false; $('hoverline').style.left = `${toX(t)}px`; player.peek = Math.round(t); player.refresh(); $('box').hidden = true;
});
$('scroller').addEventListener('pointerleave', () => { unpeek(); renderBox(); });
/** Auswahl, sonst der Hauptspur-Clip unter dem Abspielkopf. */
function target() {
  const t = player.time, inside = (s) => s && t > s.start && t < M.segEnd(s), own = selection();
  if (inside(own?.segment)) return own.segment.id;
  const main = M.mainTrack(project()); return main.locked ? null : main.segments.find(inside)?.id ?? null;
}
function trimAtPlayhead(left) {
  const id = target(); if (!id) return toast('Der Abspielkopf muss innerhalb eines Clips stehen.');
  const t = M.snapToFrame(player.time, project().fps), start = M.findSegment(project(), id).segment.start;
  const keep = edit((p) => { const r = E.splitSegment(p, id, t); if (!r) return null; const next = left ? r.id : id; E.removeSegment(p, left ? id : r.id); return next; });
  if (keep) { selected = keep; changed(); if (left) player.seek(M.findSegment(project(), keep).segment.start === t ? t : start); }
}
const soundOn = (s) => s.denoise > 0 || !!+s.hum || s.gate > 0 || s.deess > 0 || s.dry > 0;
const tweak = (fn) => { if (selected) edit((p) => fn(M.findSegment(p, selected).segment)); };
function zoomBy(n) { $('zoom').value = +$('zoom').value + n; $('zoom').oninput(); }
function closeMenu() { $('popup').hidden = true; }
/** Menü unter einem Knopf oder an der Mausstelle. Einträge mit sub klappen seitlich auf. */
function openMenu(anchor, items) {
  const box = $('popup'), key = anchor.id || (anchor.dataset ? anchor.title : ''), r = anchor.getBoundingClientRect?.() ?? { left: anchor.clientX, bottom: anchor.clientY - 4, top: anchor.clientY };
  if (!box.hidden && key && box.dataset.of === key) return closeMenu();
  const entry = (i) => {
    if (i.line) return h('hr');
    const b = h('button', { role: 'menuitem', disabled: !!i.off, onclick: () => { if (i.sub) { if (MOBILE) b.parentElement.classList.toggle('open'); return; } closeMenu(); i.run(); } }, h('span', { class: 'tick' }, i.on ? '✓' : ''), i.plain ? h('span', { class: 'notranslate' }, i.label) : i.label, h('kbd', { class: 'notranslate' }, i.sub ? '›' : i.key ?? ''));
    return i.sub ? h('div', { class: 'more' }, b, h('div', { class: 'popup' }, ...i.sub.map(entry))) : b;
  };
  box.replaceChildren(...items.map(entry));
  box.dataset.of = key; box.hidden = false; box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${r.bottom + 4 + box.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - box.offsetHeight - 4) : r.bottom + 4}px`;
}
addEventListener('pointerdown', (e) => { if (!e.target.closest('#popup,[data-opens]')) closeMenu(); });
/** Maße, Plätze und eigene Vorlagen der Oberfläche. */
const arrangement = { arrange: Layout.clean(stored('anordnung', {})), sizes: stored('flächen', {}), own: stored('anordnungen', {}) };
function setArrange(next) {
  Object.assign(arrangement, next); arrangement.arrange = Layout.clean(arrangement.arrange); store('anordnung', arrangement.arrange); store('anordnungen', arrangement.own);
  Layout.apply(arrangement.arrange); setLayout(arrangement.sizes); renderTimeline();
}
function setLayout(sizes) { arrangement.sizes = sizes; for (const k of ['left', 'right', 'bottom']) if (sizes[k]) document.body.style.setProperty(`--${k}`, `${Math.min(sizes[k], k === 'bottom' ? innerHeight - 340 : (innerWidth - 384) * 0.6)}px`); else document.body.style.removeProperty(`--${k}`); store('flächen', sizes); fitView(); renderBox(); }
const layoutMenu = () => { const now = JSON.stringify([arrangement.arrange, arrangement.sizes]), item = ([label, p], own) => ({ label, plain: own, on: JSON.stringify([Layout.clean(p.arrange), p.sizes]) === now, run: () => setArrange({ arrange: p.arrange, sizes: p.sizes }) }); return [...Object.entries(Layout.PRESETS).map((x) => item(x)), { line: true }, ...Object.entries(arrangement.own).map((x) => item(x, true)), { label: 'Oberfläche anpassen', run: () => settings.open('design') }]; };
const editMenu = () => [{ label: 'Rückgängig', key: keyOf('undo'), off: !history.past.length, run: actions.undo }, { label: 'Wiederholen', key: keyOf('redo'), off: !history.future.length, run: actions.redo }, { line: true }, ...clipMenu().slice(0, 7), { line: true }, { label: 'Alles auswählen', key: keyOf('selectAll'), off: !M.projectDuration(project()), run: pickAll }];
/** Clips, die mit diesem gruppiert sind (samt ihm selbst). */
const groupOf = (id) => { const g = M.findSegment(project(), id)?.segment.group; return g ? project().tracks.flatMap((t) => t.segments).filter((s) => s.group === g).map((s) => s.id) : [id]; };
const clipMenu = () => { const s = selection()?.segment, none = !s; return [{ label: 'Kopieren', key: keyOf('copy'), off: none, run: copy }, { label: 'Ausschneiden', key: keyOf('cut'), off: none, run: () => { copy(); actions.delete(); } }, { label: 'Einfügen', key: keyOf('paste'), off: !clipboard, run: paste }, { label: 'Bearbeitung übertragen', key: keyOf('pasteLook'), off: none || !clipboard, run: pasteLook }, { label: 'Duplizieren', key: keyOf('duplicate'), off: none, run: actions.duplicate }, { label: 'Löschen', key: keyOf('delete'), off: none, run: actions.delete }, { line: true }, { label: 'Gruppieren', key: keyOf('group'), off: picked().length < 2, run: actions.group }, { label: 'Gruppe auflösen', key: keyOf('ungroup'), off: none || !s.group, run: actions.ungroup }, { label: 'Am Abspielkopf teilen', key: keyOf('split'), off: none, run: actions.split }, { label: 'Standbild einfügen', key: keyOf('freeze'), off: s?.kind !== 'video', run: actions.freeze }, { label: 'Rückwärts', on: s?.reverse, off: s?.kind !== 'video' && s?.kind !== 'audio', run: actions.reverse }, { label: 'Ton vom Video lösen', off: s?.kind !== 'video', run: actions.detach }, { label: 'Zuschneiden', off: s?.kind !== 'video' && s?.kind !== 'image', run: actions.crop }, { label: 'Clip ersetzen', off: !s?.materialId, run: () => replaceClip(s.id) }, { line: true }, { label: 'Verbundclip erstellen', key: keyOf('compound'), off: none, run: actions.compound }, { label: 'Mehrkamera-Clip erstellen', off: picked().length < 2, run: () => pro.multicam(picked()) }, ...(project().materials[s?.materialId]?.compound ? [{ label: 'Verbundclip öffnen', run: () => openCompound(s.id) }, { label: 'Verbundclip auflösen', run: actions.unpack }] : [])]; };
const mainMenu = () => [
  { label: 'Datei', sub: [{ label: 'Neues Projekt', key: keyOf('fresh'), run: actions.fresh }, { label: 'Öffnen', key: keyOf('open'), run: actions.open }, { label: 'Speichern', key: keyOf('save'), run: actions.save }, { line: true }, { label: 'Medien importieren', key: keyOf('importMedia'), run: importMedia }, { label: 'Untertitel importieren', run: importSrt }, ...(MOBILE ? [] : [{ label: 'Bildschirm aufnehmen', run: chooseScreen }]), { label: 'Kamera aufnehmen', run: recordCamera }, { label: 'Exportieren', key: keyOf('export'), off: !M.projectDuration(project()), run: () => $('export').click() }] },
  { label: 'Bearbeiten', sub: editMenu() }, ...(MOBILE ? [] : [{ label: 'Layout', sub: layoutMenu() }]),
  { label: 'Mehr', sub: [{ label: 'Projekt ändern', run: () => openProject() }, { label: 'Stimme aufnehmen', run: toggleRecording }, { label: 'Alle Marken entfernen', off: !project().markers.length, run: () => edit((q) => { q.markers = []; }) }] },
  { label: 'Hilfe', sub: [...(MOBILE ? [] : [{ label: 'Tastenkürzel', run: actions.keys }, { label: 'Mit Claude verbinden', run: () => settings.open('claude') }]), { label: 'Nutzungsbedingungen', run: () => settings.open('info') }] }, { label: 'Einstellungen', run: openPrefs }, { label: 'Zurück zur Startseite', run: actions.toHome }, { label: 'Beenden', run: () => window.host.closeWindow() }];
$('lanes').addEventListener('contextmenu', (e) => { const el = e.target.closest('.seg'); if (!el || el.closest('.lane.locked')) return; e.preventDefault(); if (!picked().includes(el.dataset.id)) { selected = el.dataset.id; changed(); } openMenu(e, clipMenu()); });
const inOrder = (test) => project().tracks.filter((t) => !t.locked).flatMap((t) => t.segments).filter(test).sort((a, b) => a.start - b.start).map((s) => s.id);
const pickAll = () => pickMany(inOrder(() => true));

// Projekt ändern und Einstellungen
function openProject() {
  const p = project(), edge = Math.min(p.canvas.width, p.canvas.height), own = $('ratio').value === 'custom';
  $('pName').value = p.name; $('pRatio').replaceChildren(...Object.keys(RATIOS).map((r) => h('option', { value: r }, r)), ...(own ? [h('option', { value: 'custom' }, 'Eigenes')] : [])); $('pRatio').value = $('ratio').value;
  $('pEdge').replaceChildren(...[...new Set([720, 1080, 1440, 2160, edge])].sort((a, b) => a - b).map((n) => h('option', { value: n }, `${n}p`))); $('pEdge').value = edge;
  $('pFps').replaceChildren(...[...new Set([24, 25, 30, 50, 60, p.fps])].sort((a, b) => a - b).map((n) => h('option', { value: n }, `${String(n).replace('.', ',')} Bilder/s`))); $('pFps').value = p.fps;
  $('pFill').value = p.canvas.fill ?? ''; $('pBack').value = p.canvas.background === 'transparent' ? '#000000' : p.canvas.background; $('projectDialog').returnValue = ''; $('projectDialog').showModal();
}
$('projectDialog').onclose = () => {
  if ($('projectDialog').returnValue !== 'ok') return;
  edit((p) => { p.name = $('pName').value.trim() || p.name; p.fps = +$('pFps').value; p.canvas.fill = $('pFill').value; if (p.canvas.background !== 'transparent' || $('pBack').value !== '#000000') p.canvas.background = $('pBack').value; const [a, b] = RATIOS[$('pRatio').value] ?? [p.canvas.width, p.canvas.height], k = +$('pEdge').value / Math.min(a, b); p.canvas.width = Math.round((a * k) / 2) * 2; p.canvas.height = Math.round((b * k) / 2) * 2; });
};
const settings = createSettings({ h, $, mobile: MOBILE, prefs, defaults: PREFS, keymap, lang, save: savePrefs, applied: (k) => applied(k), arrange: () => arrangement, setArrange, toast, ask: (...a) => ask(...a), version: new URLSearchParams(location.search).get('v') ?? '', name: NAME,
  setLang: guard(async (v) => { prefs.lang = v; savePrefs(); if (!inTest) { await flush(true).catch(() => {}); store('zurück', !$('home').hidden ? 'start' : 'editor'); } location.reload(); }) });
const openPrefs = () => settings.open();
/** Wirkt eine geänderte Einstellung sofort aus. */
function applied(k) {
  const is = (...list) => !k || list.includes(k);
  if (is('theme', 'accent', 'uiScale')) { const c = applyTheme(prefs); window.host.look({ ...c, scale: prefs.uiScale / 100, lang }).catch(() => {}); }
  if (is('audioHeight', 'videoHeight')) { const [main, over] = CLIP_HEIGHTS[prefs.videoHeight] ?? CLIP_HEIGHTS.mittel; for (const [n, v] of [['--ah', HEIGHTS[prefs.audioHeight] ?? 60], ['--mh', main], ['--oh', over]]) document.body.style.setProperty(n, `${v}px`); }
  if (is('guides')) $('guides').hidden = !prefs.guides;
  if (k === 'axis') { axis = prefs.axis; unpeek(); }
  if (is('exportEdge', 'exportQuality')) { $('exRes').value = String(prefs.exportEdge); $('exQuality').value = prefs.exportQuality; }
  if (is('keys')) labelTools();
  if (k) { renderTimeline(); renderChrome(); renderBox(); player.refresh(); }
}
/** Hinweise der Werkzeugknöpfe nennen das gültige Kürzel. */
function labelTools() { for (const id of Object.keys(COMMANDS)) { const b = $(id); if (b?.tagName !== 'BUTTON' || !b.title) continue; b.dataset.label ??= b.title.replace(/ \([^)]*\)$/, ''); const k = keyOf(id); b.title = b.dataset.label + (k ? ` (${k})` : ''); b.setAttribute('aria-label', b.title); } }

for (const id of ['tabs', 'props']) $(id).addEventListener('wheel', (e) => { $(id).scrollLeft += e.deltaY; }, { passive: true });

// Flächen verschieben wie im Vorbild; die Mindestmaße stammen aus der Untersuchung
const LIMITS = { left: [340, 900], right: [320, 620], bottom: [200, 700] };
try { for (const [k, v] of Object.entries(arrangement.sizes)) if (LIMITS[k]) document.body.style.setProperty(`--${k}`, `${v}px`); } catch { /* Standardmaße */ }
Layout.apply(arrangement.arrange);
for (const bar of document.querySelectorAll('.split')) bar.addEventListener('pointerdown', (e) => {
  const slot = (s) => { const x = document.querySelector(`[data-slot=${s}]`); return x && !x.hidden ? x : null; }, top = arrangement.arrange.wideAt === 'top';
  const k = bar.dataset.split, el = slot(k === 'bottom' ? 'wide' : k), from = k === 'bottom' ? el.offsetHeight : el.offsetWidth, other = k === 'bottom' ? 0 : slot(k === 'left' ? 'right' : 'left')?.offsetWidth ?? 0;
  const move = (ev) => {
    const max = k === 'bottom' ? innerHeight - 340 : innerWidth - other - 384, by = k === 'left' ? ev.clientX - e.clientX : k === 'right' ? e.clientX - ev.clientX : (e.clientY - ev.clientY) * (top ? -1 : 1);
    const v = Math.round(Math.max(LIMITS[k][0], Math.min(LIMITS[k][1], max, from + by))); document.body.style.setProperty(`--${k}`, `${v}px`);
    arrangement.sizes = { ...arrangement.sizes, [k]: v }; store('flächen', arrangement.sizes);
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up); e.preventDefault();
});

// ---------- Anfassen im Bild ----------
const boxOf = (s) => segmentBox(player.ctx, s, project().materials[s.materialId], player.time, $('view').width, $('view').height);
const inView = (s) => s && ['video', 'image', 'text'].includes(s.kind) && player.time >= s.start && (player.time < M.segEnd(s) || (player.time === M.segEnd(s) && player.time === M.projectDuration(project())));
/** Leinwand im Vorschaufeld: linke obere Ecke und Maßstab. */
function viewFrame() { const v = $('view').getBoundingClientRect(), r = $('screen').getBoundingClientRect(); return { x: v.left - r.left, y: v.top - r.top, k: v.width / $('view').width, left: v.left, top: v.top, w: v.width, h: v.height }; }
function renderBox() {
  const f = viewFrame(), g = $('guides'), el = $('box'), hit = selection(), s = hit?.segment;
  if (!g.hidden) Object.assign(g.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
  const b = !player.playing && !picking && !hit?.track.locked && !hit?.track.hidden && inView(s) ? boxOf(s) : null;
  el.hidden = !b; if (!b) return;
  el.classList.toggle('inside', f.y + (b.y + (b.h / 2) * Math.abs(Math.cos((b.rotation * Math.PI) / 180))) * f.k > $('screen').clientHeight - 30);
  Object.assign(el.style, { left: `${f.x + b.x * f.k}px`, top: `${f.y + b.y * f.k}px`, width: `${b.w * f.k}px`, height: `${b.h * f.k}px`, transform: `translate(-50%,-50%) rotate(${b.rotation}deg)` });
}
new ResizeObserver(() => { fitView(); renderBox(); }).observe($('screen'));
$('screen').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || picking || player.playing) return;
  const f = viewFrame(), at = (ev) => [(ev.clientX - f.left) / f.k, (ev.clientY - f.top) / f.k], [x0, y0] = at(e), grab = e.target.dataset.grab;
  if (!grab) {
    const inside = ({ segment: s, track }) => { if (track.locked || !inView(s)) return false; const b = boxOf(s); if (!b) return false; const a = (-b.rotation * Math.PI) / 180, dx = x0 - b.x, dy = y0 - b.y; return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= b.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= b.h / 2; };
    const list = M.visibleSegments(project(), Math.min(player.time, Math.max(0, M.projectDuration(project()) - 1000))).reverse(), hit = list.find((v) => v.segment.id === selected && inside(v)) ?? list.find(inside);
    if (hit?.segment.id !== selected) { selected = hit?.segment.id ?? null; propTab = ''; changed(); }
    if (!hit) return;
  }
  const s = structuredClone(selection().segment), id = s.id, b = boxOf(s), local = Math.round(player.time - s.start), val = (k) => K.valueAt(s, k, local), W = $('view').width, H = $('view').height;
  const put = (values) => edit((p) => { const q = M.findSegment(p, id).segment; for (const [k, v] of Object.entries(values)) if (q.keyframes[k]?.length) K.setKeyframe(q, k, local, v); else q.transform[k] = v; }, `${id}:bild`);
  let moved = false;
  const move = (ev) => {
    const [x, y] = at(ev); if (!moved && Math.hypot(x - x0, y - y0) * f.k < 3) return; moved = true;
    if (!grab) {
      let nx = val('x') + (2 * (x - x0)) / W, ny = val('y') - (2 * (y - y0)) / H; const near = 7 / f.k;
      const cx = Math.abs((nx * W) / 2) < near, cy = Math.abs((ny * H) / 2) < near; if (cx) nx = 0; if (cy) ny = 0;
      $('centerV').hidden = !cx; $('centerH').hidden = !cy; $('centerV').style.left = `${f.x + f.w / 2}px`; $('centerH').style.top = `${f.y + f.h / 2}px`;
      put({ x: +nx.toFixed(4), y: +ny.toFixed(4) });
    } else if (grab === 'turn') { let r = (Math.atan2(y - b.y, x - b.x) * 180) / Math.PI - 90; if (r <= -180) r += 360; for (const q of [-180, -90, 0, 90, 180]) if (Math.abs(r - q) < 3) r = q; put({ rotation: Math.round(r) }); }
    else put({ scale: +Math.max(0.02, Math.min(5, (val('scale') * Math.hypot(x - b.x, y - b.y)) / Math.max(1, Math.hypot(x0 - b.x, y0 - b.y)))).toFixed(4) });
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); $('centerV').hidden = $('centerH').hidden = true; if (moved) { history.mergeKey = null; changed(); } };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
});

// ---------- Befehle ----------
const actions = {
  split: () => { const id = target(), r = id && edit((p) => E.splitSegment(p, id, M.snapToFrame(player.time, p.fps))); if (r) { selected = r.id; changed(); } else toast('Der Abspielkopf muss innerhalb eines Clips stehen.'); },
  cutLeft: () => trimAtPlayhead(true), cutRight: () => trimAtPlayhead(false),
  reverse: () => tweak((s) => { s.reverse = !s.reverse; }),
  mirror: () => tweak((s) => { s.transform.flipX = !s.transform.flipX; }),
  rotate: () => tweak((s) => { const turn = (v) => { const r = v + 90; return r > 180 ? r - 360 : r; }; if (s.keyframes.rotation) for (const k of s.keyframes.rotation) k.value += 90; else s.transform.rotation = turn(s.transform.rotation); }),
  crop: () => { groups.Zuschnitt = true; groups.Verwandeln = groups.Verwandeln ?? true; showProps('Video', 'Einfach'); [...$('inspector').children].find((d) => [T('Zuschnitt'), 'Zuschnitt'].some((x) => d.textContent.startsWith(x)))?.scrollIntoView({ block: 'start' }); },
  record: () => toggleRecording(),
  magnet: () => { edit((p) => { p.magnet = p.magnet === false; if (p.magnet) E.packMain(p); }); toast(project().magnet ? 'Hauptspurmagnet an: Lücken schließen sich' : 'Hauptspurmagnet aus: Lücken bleiben stehen'); },
  snap: () => edit((p) => { p.snap = !p.snap; }),
  linkage: () => { edit((p) => { p.linkage = p.linkage === false; }); toast(project().linkage ? 'Verknüpfung an: Text, Ton und Effekte wandern mit ihrem Clip' : 'Verknüpfung aus'); },
  axis: () => { axis = !axis; prefs.axis = axis; savePrefs(); unpeek(); renderChrome(); },
  toolMenu: () => openMenu($('toolMenu'), [{ label: 'Auswählen', key: keyOf('toolSelect'), on: !cutting, run: actions.toolSelect }, { label: 'Teilen', key: keyOf('toolCut'), on: cutting, run: actions.toolCut }, { line: true }, { label: 'Alles rechts vom Abspielkopf wählen', run: () => pickMany(inOrder((s) => M.segEnd(s) > player.time)) }, { label: 'Alles links vom Abspielkopf wählen', run: () => pickMany(inOrder((s) => s.start < player.time)) }]),
  layout: () => openMenu($('layout'), layoutMenu()),
  quality: () => openMenu($('quality'), [[1, 'Volle Qualität'], [0.5, 'Halbe Auflösung'], [0.25, 'Viertel, für langsame Geräte']].map(([v, label]) => ({ label, on: prefs.quality === v, run: () => { prefs.quality = v; store('einstellungen', prefs); renderChrome(); player.refresh(); } }))),
  viewZoom: () => openMenu($('viewZoom'), [[0, 'Einpassen'], [0.5, '50 %'], [1.5, '150 %'], [2, '200 %'], [4, '400 %']].map(([v, label]) => ({ label, on: viewZoom === v, run: () => { viewZoom = v; fitView(); renderBox(); } }))),
  ratioMenu: () => openMenu($('ratioMenu'), Object.keys(RATIOS).map((r) => ({ label: r, on: $('ratio').value === r, run: () => { $('ratio').value = r; $('ratio').onchange({ target: $('ratio') }); } })).concat({ line: true }, ...['9:16', '1:1', '16:9'].map((r) => ({ label: `Auto-Zuschnitt auf ${r}`, off: !M.projectDuration(project()), run: () => pro.reframeAll(RATIOS[r]) })))),
  toolSelect: () => { cutting = false; $('lanes').classList.remove('cutting'); renderChrome(); }, toolCut: () => { cutting = true; $('lanes').classList.add('cutting'); renderChrome(); },
  zoomIn: () => zoomBy(6), zoomOut: () => zoomBy(-6),
  full: guard(async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await $('stage').requestFullscreen(); }),
  keys: () => settings.open('tasten'), settings: () => settings.open(), menu: () => openMenu($('menu'), mainMenu()), playerMenu: () => openMenu($('playerMenu'), [
    { label: 'Hilfslinien', on: !$('guides').hidden, run: () => { prefs.guides = $('guides').hidden; savePrefs(); applied('guides'); } }, { label: 'Vorschauachse', on: axis, run: () => actions.axis() }, { line: true }, { label: 'Bild am Abspielkopf exportieren', off: !M.projectDuration(project()), run: () => { $('export').click(); $('exKind').value = 'still'; $('exKind').onchange(); } }]),
  fresh: guard(async () => { closeAll(); if (!(await mayLeave())) return; const d = new Date(), name = `${T('Projekt')} ${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}`; projectPath = null; ownFile = false; await load(M.createProject(inTest ? undefined : name)); saved = ''; goHome(false); changed(); }), toHome: () => goHome(true),
  delete: () => { const ids = picked(); edit((p) => { for (const id of ids) E.removeSegment(p, id); }); },
  duplicate: () => { const r = edit((p) => E.duplicateSegment(p, selected)); if (r) { selected = r.id; changed(); } },
  detach: () => { if (!edit((p) => E.detachAudio(p, selected))) toast('Dieser Clip hat keinen Ton zum Lösen.'); },
  undo: () => { if (history.undo()) changed(); }, redo: () => { if (history.redo()) changed(); },
  fit: () => { const d = M.projectDuration(project()) / US; if (d) $('zoom').value = Math.log((($('scroller').clientWidth - HEAD - 60) / d) / 4) / Math.log(1.055); renderTimeline(); $('scroller').scrollLeft = 0; },
  toStart: () => player.seek(0), play: () => player.toggle(),
  save: guard(async () => {
    if (drafts && !projectPath && M.projectDuration(whole())) await flush();
    const text = JSON.stringify(whole(), null, 1), file = await window.host.saveProject({ path: projectPath, text, name: whole().name });
    if (file) { projectPath = file; ownFile = await window.host.draftIs(file); saved = text; rememberPath(whole()); renderInspector(); toast(`Gespeichert: ${file}`); await remember(); }
  }),
  open: guard(async () => { closeAll(); if (!(await mayLeave())) return; const r = await window.host.openProject(); if (r) await openText(r); }),
};
const mayLeave = async () => { if (!M.projectDuration(whole())) return true; if (drafts && (ownFile || !projectPath)) { await flush(true); return true; } return JSON.stringify(whole(), null, 1) === saved || confirm('Ungespeicherte Änderungen am jetzigen Projekt gehen verloren. Trotzdem weiter?'); };
async function openText(r) {
  const data = JSON.parse(r.text);
  if (data.format === M.FORMAT) { await load(data); projectPath = r.path; ownFile = await window.host.draftIs(r.path); saved = JSON.stringify(project(), null, 1); rememberPath(project()); goHome(false); changed(); await remember(); return; }
  const { project: p, skipped } = importCapCutDraft(data);
  await load(p); projectPath = null; ownFile = false; saved = ''; goHome(false); changed();
  const left = Object.entries(skipped).map(([k, n]) => `${n}× ${k}`).join(', ');
  toast(`CapCut-Entwurf übernommen${left ? `. Nicht übernommen: ${left}` : ''}`);
}
const pictureUrl = (data) => { let s = ''; for (let i = 0; i < data.length; i += 32768) s += String.fromCharCode(...data.subarray(i, i + 32768)); return `data:image/png;base64,${btoa(s)}`; };
/** Nimmt das gespeicherte Projekt mit einem Vorschaubild in die Liste der Startseite auf. */
async function remember() {
  const p = whole(), d = M.projectDuration(p);
  const thumb = d ? await renderStill(p, p.cover?.time ?? Math.min(d - 1, US / 2), 180).then(pictureUrl).catch(() => '') : '';
  await window.host.recentAdd({ path: projectPath, name: p.name, duration: d, thumb });
}
/** Startseite: neues Projekt, letzter Stand und alle gespeicherten Projekte. */
let homeOrder = 'Zuletzt geöffnet';
const goHome = guard(async (on) => {
  const box = $('home'); document.body.classList.toggle('athome', on);
  if (!on) { box.hidden = true; fitView(); renderBox(); return; }
  player.pause(); closeMenu(); closeAll(); if (drafts && M.projectDuration(whole())) await flush(true).catch(() => {});
  const list = await window.host.recentList(), d = M.projectDuration(project()); for (const r of list) r.own = await window.host.draftIs(r.path);
  if (homeOrder === 'Name') list.sort((a, b) => a.name.localeCompare(b.name, 'de')); else if (homeOrder === 'Länge') list.sort((a, b) => b.duration - a.duration);
  const tile = (label, sub, thumb, onclick, extra) => h('div', { class: 'proj' }, h('button', { class: 'shot', title: label, style: thumb ? `background-image:url(${thumb})` : '', onclick }, thumb ? null : icon('film')), h('div', {}, h('span', {}, h('b', {}, label), h('small', {}, sub)), extra ?? null));
  const tiles = list.map((r) => {
    const more = h('button', { class: 'tool', title: `Mehr zu ${r.name}`, 'aria-label': `Mehr zu ${r.name}` }, icon('dots')); more.dataset.opens = '';
    more.onclick = () => openMenu(more, [{ label: 'Öffnen', off: r.missing, run: () => reopen(r) }, { label: 'Umbenennen', off: r.missing, run: guard(async () => { const name = await ask('Projekt umbenennen', 'Name', r.name); if (!name) return; if (r.path === projectPath) { edit((p) => { p.name = name; }); await flush(true); } else await window.host.draftRename({ path: r.path, name }); goHome(true); }) }, { label: 'Duplizieren', off: r.missing, run: guard(async () => { await window.host.draftCopy(r.path); goHome(true); }) }, ...(r.own ? [{ label: say('In den Papierkorb', 'Löschen'), off: r.missing, run: guard(async () => { if (!confirm(say(`„${r.name}“ in den Papierkorb legen? Deine Videos bleiben unberührt.`, `„${r.name}“ endgültig löschen? Deine Videos bleiben unberührt.`))) return; if (r.path === projectPath) { projectPath = null; ownFile = false; await load(M.createProject(T('Neues Projekt'))); saved = ''; await flush(); } await window.host.draftTrash(r.path); goHome(true); }) }] : []), { label: 'Aus der Liste nehmen', run: async () => { await window.host.recentRemove(r.path); goHome(true); } }]);
    return tile(r.name, r.missing ? 'Datei nicht gefunden' : `${d && r.path === projectPath ? 'Gerade geöffnet, ' : ''}${stamp(r.duration).slice(0, 8)}, ${new Date(r.date).toLocaleDateString(LOCALE)}`, r.thumb, () => (d && r.path === projectPath ? goHome(false) : r.missing ? toast('Die Projektdatei liegt nicht mehr an ihrem Ort.') : reopen(r)), more);
  });
  const sort = h('button', { class: 'soft', title: 'Projekte sortieren' }, homeOrder, h('i', { class: 'caret' })); sort.dataset.opens = ''; sort.onclick = () => openMenu(sort, ['Zuletzt geöffnet', 'Name', 'Länge'].map((n) => ({ label: n, on: homeOrder === n, run: () => { homeOrder = n; goHome(true); } })));
  const find = h('input', { type: 'search', placeholder: 'Projekte suchen', 'aria-label': 'Projekte suchen', oninput: () => { const q = find.value.trim().toLowerCase(); for (const x of box.querySelectorAll('.proj')) x.hidden = !x.querySelector('b').textContent.toLowerCase().includes(q); } });
  const current = d && !projectPath ? await renderStill(project(), Math.min(d - 1, US / 2), 180).then(pictureUrl).catch(() => '') : '';
  box.replaceChildren(h('nav', {}, h('button', { 'aria-pressed': 'true' }, icon('home'), 'Start'), h('button', { onclick: actions.open }, icon('open'), 'Projekt öffnen'), h('button', { onclick: openPrefs }, icon('adjust'), 'Einstellungen'), MOBILE ? '' : h('button', { onclick: actions.keys }, icon('keyboard'), 'Tastenkürzel')),
    h('div', { class: 'inner' }, h('button', { class: 'begin', onclick: actions.fresh }, icon('add'), 'Neues Projekt'),
      h('div', { class: 'headline' }, h('h2', {}, 'Projekte'), h('span', {}, list.length ? `${list.length} gespeichert` : ''), find, sort),
      list.length || d ? h('div', { class: 'projs' }, ...(d && !list.some((r) => r.path === projectPath) ? [tile(project().name, 'Noch nicht gespeichert, hier weiterarbeiten', current, () => goHome(false))] : []), ...tiles) : h('p', {}, 'Hier erscheinen deine Projekte, sobald du etwas geschnitten hast. Gespeichert wird von selbst.')));
  box.hidden = false;
});
const reopen = guard(async (r) => { if (await mayLeave()) await openText(await window.host.recentOpen(r.path)); });
let clipboard = null;
Object.assign(actions, {
  group: () => { const ids = picked(); if (ids.length < 2) return toast(say('Wähle mit Strg+Klick mindestens zwei Clips aus.', 'Tipp auf Mehrere und wähle mindestens zwei Clips aus.')); const g = M.newId('g'); edit((p) => { for (const id of ids) M.findSegment(p, id).segment.group = g; }); toast(`${ids.length} Clips gruppiert`); },
  ungroup: () => { const ids = picked().flatMap(groupOf); edit((p) => { for (const id of ids) delete M.findSegment(p, id).segment.group; }); },
  compound: () => {
    const ids = picked(); if (!ids.length) return toast('Wähle zuerst die Clips aus, die zusammengehören sollen.');
    const n = Object.values(project().materials).filter((m) => m.compound).length + 1;
    selected = history.apply((p) => makeCompound(p, ids, T(`Verbundclip ${n}`))).id; changed(); toast('Verbundclip erstellt. Doppelklick öffnet ihn.');
  },
  unpack: () => { const ids = history.apply((p) => breakCompound(p, selected)); if (!ids) return toast('Setz das Tempo erst auf 1× und schalte Rückwärts aus, dann lässt sich der Verbundclip auflösen.'); pickMany(ids); },
  marker: () => edit((p) => { const t = Math.round(player.time), i = p.markers.findIndex((x) => Math.abs(x - t) < US / p.fps / 2); if (i >= 0) p.markers.splice(i, 1); else { p.markers.push(t); p.markers.sort((a, b) => a - b); } }),
  freeze: guard(async () => {
    const s = selection()?.segment, t = M.snapToFrame(player.time, project().fps);
    if (s?.kind !== 'video' || t < s.start || t >= M.segEnd(s)) throw new Error('Wähle einen Videoclip und stell den Abspielkopf auf das gewünschte Bild.');
    const source = project().materials[s.materialId];
    const m = await Media.probe(await window.host.writeAsset({ name: `Standbild ${source.name.replace(/\.[^.]+$/, '')}`, extension: 'png', data: await grabFrame(project(), s, t) }));
    selected = edit((p) => E.insertStill(p, s.id, t, E.addMaterial(p, m))).id; changed();
  }),
});
const copy = () => { const hit = selection(); clipboard = { segment: structuredClone(hit.segment), main: hit.track.main, kind: hit.track.kind, material: project().materials[hit.segment.materialId], lut: project().materials[hit.segment.lut] }; };
const paste = () => { if (!clipboard) return; selected = edit((p) => E.pasteSegment(p, clipboard, Math.round(player.time))).id; changed(); };
/** Überträgt nur das Aussehen und die Tonbearbeitung auf die Auswahl. */
const pasteLook = () => { if (clipboard && selection()) { edit((p) => { if (clipboard.lut) p.materials[clipboard.lut.id] ??= clipboard.lut; E.pasteLook(M.findSegment(p, selected).segment, clipboard.segment); }); toast('Bearbeitung übertragen'); } };

async function load(p) {
  const errors = M.validateProject(p);
  if (errors.length) throw new Error(`Projekt ist beschädigt: ${errors[0]}`);
  M.upgradeProject(p);
  player.pause();
  await Promise.all(Object.values(p.materials).map(Media.link));
  await Media.prepareLuts(p).catch((e) => toast(e.message));
  nest.length = 0; history = new E.History(p); selected = null; player.seek(0); changed(); actions.fit();
}
for (const [id, fn] of Object.entries(actions)) if ($(id)?.tagName === 'BUTTON') $(id).onclick = fn; // nur Knöpfe, nie Flächen mit gleichem Namen
$('zoom').oninput = () => { const s = $('scroller'), off = toX(player.time) - s.scrollLeft; renderTimeline(); s.scrollLeft = toX(player.time) - off; };
$('name').onchange = (e) => edit((p) => { p.name = e.target.value.trim() || T('Neues Projekt'); });
$('ratio').onchange = (e) => edit((p) => { [p.canvas.width, p.canvas.height] = RATIOS[e.target.value]; });

addEventListener('keydown', (e) => {
  if (e.target.closest('input:not([type=range]):not([type=checkbox]),textarea,select,dialog')) return;
  if (!$('home').hidden && !['fresh', 'open', 'settings'].includes(keymap.find(comboOf(e)))) { if (e.key === 'Escape') closeMenu(); return; }
  if (e.key === 'Escape' && picking) return stopPicking();
  if (e.key === 'Escape' && !$('popup').hidden) return closeMenu();
  const combo = comboOf(e); if (!combo) return;
  if (/^[1-9]$/.test(combo) && pro.camera(+combo - 1)) return e.preventDefault();
  const run = commands[keymap.find(combo)]; if (!run) return;
  e.preventDefault(); run();
});
const hop = (n) => player.seek(M.snapToFrame(player.time + (n * US) / project().fps, project().fps));
const toCut = (dir) => { const list = [...new Set([0, ...project().tracks.flatMap((t) => t.segments).flatMap((s) => [s.start, M.segEnd(s)])])].sort((a, b) => (a - b) * dir), near = US / project().fps / 2; const t = list.find((x) => (x - player.time) * dir > near); if (t != null) player.seek(t); };
const onClip = (fn) => () => { if (selected) fn(); };
const commands = Object.assign(Object.fromEntries(Object.keys(COMMANDS).filter((id) => actions[id]).map((id) => [id, () => actions[id]()])), {
  frameBack: () => hop(-1), frameOn: () => hop(1), jumpBack: () => hop(-prefs.nudge), jumpOn: () => hop(prefs.nudge), prevCut: () => toCut(-1), nextCut: () => toCut(1), toEnd: () => player.seek(Infinity),
  delete: onClip(actions.delete), duplicate: onClip(actions.duplicate), ungroup: onClip(actions.ungroup), copy: onClip(copy), cut: onClip(() => { copy(); actions.delete(); }), paste, pasteLook, selectAll: pickAll, importMedia: () => importMedia(),
  export: () => { if (!$('export').disabled) $('export').click(); }, detach: onClip(actions.detach), crop: onClip(actions.crop),
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', guard(async (e) => {
  e.preventDefault();
  const m = project().materials[e.dataTransfer.getData('text/x-material')];
  if (m) {
    if (!e.target.closest('#scroller')) return;
    const lane = e.target.closest('.lane'), overlay = lane && !lane.classList.contains('main') && !lane.classList.contains('audio');
    selected = edit((p) => E.addClip(p, m, { start: M.snapToFrame(timeAt(e), p.fps), overlay, still: prefs.still * US })).id; changed(); return;
  }
  const infos = (await Promise.all([...e.dataTransfer.files].map((f) => window.host.registerMedia(window.host.pathOf(f))))).filter(Boolean);
  if (infos.length && !$('home').hidden) await goHome(false);
  if (infos.length) await addFiles(infos); else toast('Dieses Dateiformat wird nicht unterstützt.');
}));

// ---------- Export ----------
let abort = null;
$('export').onclick = () => { player.pause(); $('exFps').value = String(Math.round(project().fps)); $('exStatus').textContent = ''; $('exProgress').hidden = true; $('exName').value = project().name; exInfo(); $('exportDialog').showModal();
  const p = project(), d = M.projectDuration(p); $('exCover').style.backgroundImage = ''; renderStill(p, p.cover?.time ?? Math.min(player.time, Math.max(0, d - 1)), 360).then((x) => { $('exCover').style.backgroundImage = `url(${pictureUrl(x)})`; }).catch(() => {}); };
function exInfo() { const { width, height } = project().canvas, k = +$('exRes').value / Math.min(width, height), even = (n) => Math.round(n / 2) * 2; $('exInfo').textContent = `Dauer ${stamp(M.projectDuration(project()))}${$('exKind').value === 'audio' ? '' : `, ${even(width * k)} × ${even(height * k)}`}${$('exKind').value === 'gif' ? ', als GIF höchstens 480p und 12 Bilder/s' : ''}`; }
$('exRes').onchange = exInfo;
const exportName = () => $('exName').value.trim() || project().name;
$('exCancel').onclick = () => (abort ? abort.abort(new Error('Export abgebrochen')) : $('exportDialog').close());
$('exportDialog').addEventListener('cancel', (e) => { if (abort) e.preventDefault(); });
$('exStart').onclick = async () => {
  abort = new AbortController();
  $('exStart').disabled = true; $('exCancel').textContent = 'Abbrechen'; $('exProgress').hidden = false; $('exProgress').value = 0; $('exStatus').textContent = 'Wird erstellt …';
  try {
    const kind = $('exKind').value;
    if (kind === 'still') {
      const file = await window.host.exportOpen({ name: exportName(), extension: 'png' });
      if (file) {
        let ok = false;
        try { await window.host.exportWrite({ id: file.id, position: 0, data: await renderStill(project(), player.time, +$('exRes').value) }); ok = true; } finally { await window.host.exportClose({ id: file.id, ok }); }
      }
      $('exStatus').textContent = file ? `Fertig: ${file.file}` : ''; return;
    }
    if (kind === 'gif') {
      const file = await window.host.exportOpen({ name: exportName(), extension: 'gif' });
      if (file) { let ok = false; try { await window.host.exportWrite({ id: file.id, position: 0, data: await exportGif(project(), { shortEdge: Math.min(480, +$('exRes').value), signal: abort.signal, onProgress: (v) => { $('exProgress').value = v; } }) }); ok = true; } finally { await window.host.exportClose({ id: file.id, ok }); } }
      $('exStatus').textContent = file ? `Fertig: ${file.file}` : ''; return;
    }
    const r = await exportVideo({ ...project(), name: exportName() }, { audioOnly: kind === 'audio', shortEdge: +$('exRes').value, fps: +$('exFps').value, quality: $('exQuality').value, codec: $('exCodec').value, signal: abort.signal, onProgress: (v) => { $('exProgress').value = v; } });
    $('exStatus').textContent = r ? `Fertig: ${r.file}${r.codecs.video ? ` (${r.width}×${r.height}, ${r.codecs.video}${r.codecs.audio ? '/' + r.codecs.audio : ''})` : ''}` : '';
  } catch (e) { console.error(e); $('exStatus').textContent = e.message; }
  finally { abort = null; $('exStart').disabled = false; $('exCancel').textContent = 'Schließen'; }
};
$('exKind').onchange = () => { exInfo(); const k = $('exKind').value; $('exRes').disabled = k === 'audio'; $('exFps').disabled = $('exCodec').disabled = k !== 'video'; $('exQuality').disabled = k === 'still' || k === 'gif'; };

const pro = createPro({ h, icon, project, edit, player, work, guard, toast, selection, stamp, drawArea, transcribe, LANGUAGES, renderPanel, select: (id) => { selected = id; changed(); }, show: (t, page) => { tab = t; pages[t] = page; renderTabs(); renderPanel(); },
  poster: (p) => renderStill(p, Math.min(M.projectDuration(p) - 1, US / 2), 180).then(pictureUrl), openDraft: guard(async (path) => { closeAll(); if (await mayLeave()) await openText(await window.host.recentOpen(path)); }) });
applied(); renderTabs(); changed();
const e2e = inTest; let started = Promise.resolve();
if (e2e) window.__test = { settings, keymap, arrangement, setArrange, applied, savePrefs, commands, lang, pro, M, E, K, Media, player, project, edit, addFiles, exportVideo, renderStill, toggleRecording, copy, paste, pasteLook, openCompound, closeCompound, whole, splitScenes, stabilize, track, speak, recordCamera, chooseScreen, drawMask, autoCaptions, loadCutout, paint, makePicture, board, playBoard, addBoard, stopBoard, exportGif, saveSrt, stop: () => recorder?.stop(), isBusy: () => busy || !!recorder, load, addSound, showProps, renderBox, subs: () => Object.keys(PAGES[tab]), picked, pickMany, setCover, addStock, prefs, GROUPS, changed, goHome, remember, flush, useDrafts: (on) => { drafts = on; }, file: () => projectPath, select: (id) => { selected = id; changed(); }, actions, setTab: (t, page) => { tab = t; if (page) pages[t] = page; renderTabs(); renderPanel(); } };
else started = window.host.readAutosave().then(async (text) => {
  if (!text || M.projectDuration(project())) return;
  const p = JSON.parse(text);
  if (!M.projectDuration(p)) return;
  const last = stored('letztes', null), list = await window.host.recentList(), hit = last?.id === p.id && list.find((r) => r.path === last.path && !r.missing);
  if (hit) { await window.host.recentOpen(hit.path); projectPath = hit.path; ownFile = await window.host.draftIs(hit.path); }
  await load(p);
}).catch((e) => console.error(e)).then(async () => {
  const back = stored('zurück', null); localStorage.removeItem('zurück');
  await goHome(back ? back === 'start' : !(prefs.startPage === 'projekt' && M.projectDuration(project()))); if (back) settings.open('allgemein');
  if (prefs.terms < TERMS_VERSION) { await askTerms({ h, $, lang, name: NAME }); prefs.terms = TERMS_VERSION; savePrefs(); }
});
if (!e2e) window.host.onFlush(() => flush(true));

if (MOBILE) touch = startTouch({ $, h, icon, T, K, M, player, prefs, actions, openMenu, closeMenu, clipMenu, selection, picked, edit, changed, drawRuler, toast, stopPicking, goHome, openCompound, isPicking: () => !!picking, isExporting: () => !!abort, endMerge: () => { history.mergeKey = null; }, tab: () => tab, select: (id) => { selected = id; changed(); } });

// ---------- Claude ----------
let paintListener = () => {}; window.host.onImageProgress((v) => paintListener(v));
const callClaude = createClaude({
  project, now: () => player.time, show: (text) => toast(`Claude: ${text}`), fonts: loadFonts, onProgress: (fn) => { paintListener = fn; },
  replace: (fn) => { const empty = !M.projectDuration(project()); history.apply(fn); changed(); if (empty && M.projectDuration(project())) actions.fit(); },
  step: (redo) => { const ok = redo ? history.redo() : history.undo(); if (ok) changed(); return ok; },
  async ready() {
    if (!e2e && prefs.terms < TERMS_VERSION) throw new Error('The user has to accept the terms of use in the editor window first.'); await started;
    if (busy || recorder) throw new Error('The editor is busy with a calculation or a recording of the user. Try again later.');
    closeAll(); if (!$('home').hidden) await goHome(false);
  },
  async openNew(p) {
    if (M.projectDuration(whole())) { if (drafts && (ownFile || !projectPath)) await flush(true); else if (!e2e && JSON.stringify(whole(), null, 1) !== saved) throw new Error('The open project has unsaved changes. Call save_project first or ask the user.'); }
    projectPath = null; ownFile = false; await load(p); saved = ''; changed();
  },
  async save() {
    if (!M.projectDuration(project())) throw new Error('The project is still empty. It is saved with the first clip.');
    await flush(); if (projectPath && !ownFile) { const text = JSON.stringify(whole(), null, 1); await window.host.saveProject({ path: projectPath, text }); saved = text; } return projectPath;
  },
  language: (v) => (LANGUAGES.some(([id]) => id === v) ? v : (() => { throw new Error(`Unknown language "${v}". Valid: ${LANGUAGES.map(([id]) => id).join(', ')}`); })()),
  transcribe: work('Sprache wird erkannt', async (_progress, note, id, language) => transcribe((v) => { _progress(v); note(v); }, onlyClip(structuredClone(project()), id), language)).raw,
  captions: autoCaptions.raw, speak: speak.raw, sound: addSound.raw,
});
window.host.onClaude(async ({ id, tool, args }) => { try { await window.host.claudeAnswer({ id, result: await callClaude(tool, args) }); } catch (e) { console.warn('Claude', tool, e.message); await window.host.claudeAnswer({ id, error: String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }); } });
if (e2e) window.__test.claude = callClaude;
