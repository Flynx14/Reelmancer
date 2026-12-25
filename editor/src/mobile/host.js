// Auf dem Handy gibt es kein Electron. Diese Datei stellt dieselben Funktionen bereit wie main/preload.cjs
// und spricht dafür mit dem kleinen Server der App (android/java/app/reelmancer/Server.java).
import { FORMAT } from '../core/model.js';
import { FILE, LIST, SITE, WEEK, parseBoard, soundName } from '../core/board.js';
import { imageUrl, readAnswer } from '../core/bilddienst.js';

const api = async (name, query = {}, body = null) => {
  const r = await fetch(`/api/${name}?${new URLSearchParams(query)}`, { method: 'POST', body }).catch(() => { throw new Error('Die App antwortet nicht mehr. Starte sie neu.'); });
  if (!r.ok) throw new Error((await r.text()) || `Fehler ${r.status}`);
  return r;
};
const call = async (...a) => (await api(...a)).json();
const readText = async (path) => (await api('fs/read', { path })).text();
const writeText = (path, text) => call('fs/write', { path }, text);
const register = (path) => call('media', { path });

const DRAFTS = 'Projekte', RECENT = 'projekte.json', AUTOSAVE = 'autosave.json', CACHE = 'Zwischenspeicher';
const plainName = (name) => String(name ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'Projekt';
const isDraft = (file) => typeof file === 'string' && file.startsWith(`${DRAFTS}/`) && file.endsWith('.schnitt');
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 23).replace('.', '-');
const assetPath = (name, extension, folder = 'Aufnahmen') => `${folder}/${String(name).replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'Datei'} ${stamp()}.${extension}`;

const recents = async () => { try { const list = JSON.parse(await readText(RECENT)); return Array.isArray(list) ? list : []; } catch { return []; } };
// Die Liste wird gelesen, geändert und zurückgeschrieben; zwei Änderungen dürfen sich nicht überholen
let queue = Promise.resolve();
const changeRecents = (fn) => (queue = queue.catch(() => {}).then(async () => writeText(RECENT, JSON.stringify(fn(await recents())))));

async function newDraft(name) {
  for (let i = 1; i < 10000; i++) { const file = `${DRAFTS}/${plainName(name)}${i > 1 ? ` ${i}` : ''}.schnitt`; if (await call('fs/create', { path: file })) return file; }
  throw new Error('Im Projektordner ist kein Name mehr frei.');
}
const addRecent = ({ path, name, duration, thumb }) => changeRecents((list) => [{ path, name: String(name).slice(0, 120), duration: +duration || 0, thumb: String(thumb ?? '').startsWith('data:image/png;base64,') ? thumb : '', date: Date.now() }, ...list.filter((r) => r.path !== path)].slice(0, 40));
const removeRecent = (file) => changeRecents((list) => list.filter((r) => r.path !== file));

/** Abfrage über die App, weil diese beiden Dienste keine Anfragen aus fremden Seiten erlauben. */
async function net(url) {
  const r = await api('net', { url }), status = +r.headers.get('x-status'), more = { 'content-type': r.headers.get('content-type'), 'retry-after': r.headers.get('x-retry-after'), 'content-length': r.headers.get('content-length') };
  return { status, ok: status >= 200 && status < 300, headers: { get: (n) => more[n] ?? null }, text: () => r.text(), arrayBuffer: () => r.arrayBuffer() };
}

// ---------- Soundboard ----------
const sounds = new Map(); let nextPage = 1, allSounds = false, cached = null, working = Promise.resolve();
const loadSite = (url) => net(url).catch(() => { throw new Error('Myinstants ist gerade nicht erreichbar. Prüfe die Internetverbindung.'); });
async function boardStep() {
  await (cached ??= readText(`${CACHE}/sounds.json`).then((t) => { const c = JSON.parse(t); if (Date.now() - c.time < WEEK) { for (const s of c.list) if (FILE.test(s.file)) sounds.set(s.file, s); allSounds = sounds.size > 0; } }).catch(() => {}));
  if (!allSounds) {
    const r = await loadSite(`${SITE}${LIST}?page=${nextPage}`);
    if (r.status === 404 && nextPage > 1) allSounds = true;
    else {
      if (!r.ok) throw new Error(`Myinstants antwortet mit Fehler ${r.status}.`);
      const list = parseBoard(await r.text()); if (!list.length && nextPage === 1) throw new Error('Die Seite von Myinstants hat sich geändert, die Sounds lassen sich nicht lesen.');
      for (const s of list) if (!sounds.has(s.file)) sounds.set(s.file, s);
      if (!list.length || ++nextPage > 500) allSounds = true;
    }
    if (allSounds) await writeText(`${CACHE}/sounds.json`, JSON.stringify({ time: Date.now(), list: [...sounds.values()] }));
  }
  return { list: [...sounds.values()], complete: allSounds };
}
async function boardSound({ file, keep }) {
  if (!sounds.has(file)) throw new Error('Unbekannter Sound');
  const base = soundName(file), stored = `${CACHE}/${base}`;
  if (!(await call('fs/stat', { path: stored }))?.size) {
    const r = await loadSite(SITE + file); if (!r.ok) throw new Error('Diesen Sound gibt es bei Myinstants nicht mehr.');
    if (!/^(audio|application\/octet-stream)/.test(r.headers.get('content-type') ?? '')) throw new Error('Das ist keine passende Tondatei.');
    await call('fs/write', { path: stored }, await r.arrayBuffer());
  }
  if (!keep) return register(stored);
  await call('fs/copy', { from: stored, to: `Soundboard/${base}` }); return register(`Soundboard/${base}`);
}

// ---------- KI-Bilder ----------
let painting = false;
async function makeImage({ prompt, format }) {
  const text = String(prompt ?? '').trim().slice(0, 1500);
  if (!text) throw new Error('Beschreib zuerst das Bild.');
  if (painting) throw new Error('Es wird schon ein Bild erstellt.');
  painting = true;
  try {
    const r = await net(imageUrl(text, format, Math.floor(Math.random() * 2 ** 31))).catch(() => { throw new Error('Der Bilddienst antwortet nicht. Prüfe die Internetverbindung.'); });
    const a = await readAnswer(r); if (a.wait) return { wait: a.wait };
    const path = assetPath(text, a.extension, 'KI-Bilder'); await call('fs/write', { path }, a.data);
    return { info: await register(path) };
  } finally { painting = false; }
}

const OUT = { mp4: 'video/mp4', m4a: 'audio/mp4', png: 'image/png', gif: 'image/gif', srt: 'application/x-subrip' };
const published = new Map(); // offene Ausgaben, die danach geteilt werden können
const open = async (name, extension) => { const file = await call('out/open', { name: plainName(name), ext: extension, type: OUT[extension] }); published.set(file.id, OUT[extension]); return file; };
const exportWrite = ({ id, position, data }) => call('out/write', { id, pos: position }, data);
async function exportClose({ id, ok }) {
  const uri = await call('out/close', { id, ok }), type = published.get(id); published.delete(id);
  if (ok && uri && type) dispatchEvent(new CustomEvent('exported', { detail: { uri, type } }));
}
const onlyPc = async () => { throw new Error('Das geht nur in der Windows-Version.'); };

const host = {
  mobile: true,
  chooseMedia: () => call('pick', { kind: 'media' }),
  registerMedia: (path) => (typeof path === 'string' && !/^[a-z]:[\\/]|^\//i.test(path) ? register(path) : Promise.resolve(null)), // Pfade vom PC gibt es hier nicht
  pathOf: () => null,
  async openProject() {
    const [info] = await call('pick', { kind: 'project' }); if (!info) return null;
    const text = await (await fetch(info.url)).text(); let data; try { data = JSON.parse(text); } catch { throw new Error('Das ist keine Projektdatei.'); }
    if (data?.format !== FORMAT) return { path: info.path, text }; // CapCut-Entwurf
    const path = await newDraft(data.name); await writeText(path, text); return { path, text };
  },
  async saveProject({ path, text, name }) {
    const file = path || await newDraft(name); if (!isDraft(file)) throw new Error('Unbekannte Projektdatei');
    await writeText(file, text); return file;
  },
  async recentList() {
    const files = await call('fs/list', { path: DRAFTS }), list = (await recents()).map((r) => ({ ...r, missing: !files.some((f) => `${DRAFTS}/${f.name}` === r.path) }));
    for (const f of files) { const path = `${DRAFTS}/${f.name}`; if (isDraft(path) && f.size && !list.some((r) => r.path === path)) list.push({ path, name: f.name.slice(0, -8), duration: 0, thumb: '', date: f.date, missing: false }); }
    return list;
  },
  recentAdd: async (r) => { if (isDraft(r.path)) await addRecent(r); },
  recentRemove: removeRecent,
  recentOpen: async (path) => ({ path, text: await readText(path) }),
  draftNew: newDraft,
  draftIs: async (file) => isDraft(file),
  async draftCopy(file) {
    const p = JSON.parse(await readText(file)); p.name = `${p.name} Kopie`; p.id = `p_${crypto.randomUUID().slice(0, 12)}`;
    const to = await newDraft(p.name); await writeText(to, JSON.stringify(p, null, 1));
    const from = (await recents()).find((r) => r.path === file); await addRecent({ path: to, name: p.name, duration: from?.duration, thumb: from?.thumb }); return to;
  },
  async draftRename({ path, name }) {
    const p = JSON.parse(await readText(path)); p.name = String(name).slice(0, 120); await writeText(path, JSON.stringify(p, null, 1));
    await changeRecents((list) => list.map((r) => (r.path === path ? { ...r, name: p.name } : r)));
  },
  async draftTrash(file) { if (!isDraft(file)) throw new Error('Nur Projekte aus dem Projektordner lassen sich hier löschen.'); await call('fs/delete', { path: file }); await removeRecent(file); },
  closeWindow: () => call('quit'),
  look: ({ back }) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(back.slice(i, i + 2), 16)); return call('look', { color: back, dark: r * 0.3 + g * 0.59 + b * 0.11 < 128 }); },
  fonts: async () => ['sans-serif', 'sans-serif-medium', 'sans-serif-light', 'sans-serif-thin', 'sans-serif-black', 'sans-serif-condensed', 'sans-serif-smallcaps', 'serif', 'monospace', 'serif-monospace', 'casual', 'cursive'],
  claudeState: onlyPc, claudeSet: onlyPc, claudeBundle: onlyPc, claudeAnswer: onlyPc, onClaude() {}, pathInfo: onlyPc,
  onFlush: (fn) => { window.flushNow = fn; },
  writeAutosave: (text) => writeText(AUTOSAVE, text),
  readAutosave: () => readText(AUTOSAVE).catch(() => null),
  chooseLut: async () => (await call('pick', { kind: 'lut' }))[0] ?? null,
  async writeAsset({ name, extension, data }) { const path = assetPath(name, extension); await call('fs/write', { path }, data); return register(path); },
  async openSrt() { const [info] = await call('pick', { kind: 'srt' }); return info ? (await fetch(info.url)).text() : null; },
  async saveSrt({ name, text }) {
    const file = await open(name, 'srt'); let ok = false;
    try { await exportWrite({ id: file.id, position: 0, data: `\uFEFF${text}` }); ok = true; } finally { await exportClose({ id: file.id, ok }); }
    return file.file;
  },
  voices: () => call('voices'),
  async speak({ text, voice, rate }) { const path = assetPath(`Vorgelesen ${String(text).slice(0, 24)}`, 'wav'); await call('speak', { path, voice: voice ?? '', rate: 3 ** ((+rate || 0) / 10) }, String(text).slice(0, 20000)); return register(path); },
  boardMore: () => (working = working.catch(() => {}).then(boardStep)), boardSound,
  makeImage, openGemini: () => call('gemini'),
  hasLocalImages: async () => false, makeLocalImage: onlyPc, stopImage: async () => {}, onImageProgress() {},
  screens: onlyPc, chooseScreen: onlyPc,
  async assetOpen({ name, extension }) { return call('out/open', { path: assetPath(name, extension) }); },
  exportOpen: ({ name, extension }) => open(name || 'Video', extension), exportWrite, exportClose,
  share: ({ uri, type }) => call('share', { uri, type }),
};
if (!window.host) { window.host = host; document.documentElement.classList.add('mobile'); }
