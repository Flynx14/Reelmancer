import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, protocol, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { soundboard } from './soundboard.js';
import { images } from './bilder.js';
import { localImages } from './bilder-lokal.js';
import { claudeBridge } from './claude.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).productName; // einzige Stelle für den Programmnamen
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const E2E = process.argv.includes('--e2e');
const MEDIA = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif',
};
const EXTRA = { '.cube': 'text/plain' }; // Farb-LUTs
const STATIC = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.tflite': 'application/octet-stream' };
// Nur mit diesen Kopfzeilen darf die Spracherkennung mehrere Prozessorkerne nutzen
const ISOLATED = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin' };

if (E2E) for (const s of ['use-fake-device-for-media-stream', 'use-fake-ui-for-media-stream']) app.commandLine.appendSwitch(s);
const ENGLISH = { Untertitel: 'Captions', Medien: 'Media', 'Farb-LUT': 'Colour LUT', 'Projekt oder CapCut-Entwurf': 'Project or CapCut draft', Projekt: 'Project', Ton: 'Sound', Bild: 'Picture' }; let english = false;
const tr = (t) => (english && ENGLISH[t]) || t; // Dateidialoge kommen von hier, alles andere übersetzt das Fenster
if (E2E) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // Tests laufen auch hinter anderen Fenstern
if (E2E) app.setPath('userData', path.join(app.getPath('temp'), 'schnitt-e2e-' + process.pid));

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

// Nur ausdrücklich angemeldete Mediendateien sind für die Oberfläche lesbar.
const tokens = new Map();
async function register(file) {
  const type = MEDIA[path.extname(file).toLowerCase()] ?? EXTRA[path.extname(file).toLowerCase()];
  if (!type) return null;
  const stat = await fsp.stat(file).catch(() => null);
  if (!stat?.isFile()) return null;
  for (const [token, m] of tokens) if (m.file === file) { m.size = stat.size; return describe(token, m); }
  const token = randomUUID();
  const entry = { file, type, size: stat.size };
  tokens.set(token, entry);
  return describe(token, entry);
}
const describe = (token, m) => ({ url: `app://app/media/${token}`, path: m.file, name: path.basename(m.file), type: m.type, size: m.size });

function serveMedia(request, token) {
  const m = tokens.get(token);
  if (!m) return new Response('Nicht gefunden', { status: 404 });
  const headers = { 'content-type': m.type, 'accept-ranges': 'bytes', ...ISOLATED };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  let start = 0, end = m.size - 1, status = 200;
  if (range) {
    if (range[1]) { start = +range[1]; if (range[2]) end = Math.min(end, +range[2]); }
    else if (range[2]) start = Math.max(0, m.size - +range[2]);
    if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${m.size}` } });
    status = 206;
    headers['content-range'] = `bytes ${start}-${end}/${m.size}`;
  }
  headers['content-length'] = String(m.size ? end - start + 1 : 0);
  const stream = fs.createReadStream(m.file, { start, end: Math.max(end, 0) });
  stream.on('error', () => {});
  return new Response(Readable.toWeb(stream), { status, headers });
}

async function serveStatic(pathname) {
  const file = path.resolve(ROOT, '.' + decodeURIComponent(pathname));
  const allowed = [path.join(ROOT, 'src'), path.join(ROOT, 'ki'), path.join(ROOT, 'node_modules', 'mediabunny', 'dist')].some((d) => file.startsWith(d + path.sep));
  const type = STATIC[path.extname(file)];
  if (!allowed || !type) return new Response('Nicht erlaubt', { status: 403 });
  try { return new Response(await fsp.readFile(file), { headers: { 'content-type': type, ...ISOLATED } }); }
  catch { return new Response('Nicht gefunden', { status: 404 }); }
}

let win;
const exportsOpen = new Map();

async function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, text, 'utf8');
  await fsp.rename(tmp, file);
}
const autosaveFile = () => path.join(app.getPath('userData'), 'autosave.json');

// Projektliste der Startseite. Geöffnet wird nur, was der Nutzer selbst geöffnet oder gespeichert hat.
const known = new Set();
const recentFile = () => path.join(app.getPath('userData'), 'projekte.json');
const recents = async () => { try { const list = JSON.parse(await fsp.readFile(recentFile(), 'utf8')); return Array.isArray(list) ? list : []; } catch { return []; } };

/** Ordner der automatisch angelegten Projekte. */
const homeDir = () => (E2E ? app.getPath('userData') : process.env.REELMANCER_ORDNER || path.join(app.getPath('videos'), NAME)); // die Variable ist für Tests
const draftDir = () => path.join(homeDir(), 'Projekte');
const isDraft = (file) => path.dirname(path.resolve(file)) === path.resolve(draftDir());
const listed = async (file) => { if (typeof file !== 'string' || path.extname(file) !== '.schnitt') throw new Error('Keine Projektdatei'); if (!known.has(file) && !isDraft(file) && !(await recents()).some((r) => r.path === file)) throw new Error('Das Projekt steht nicht in der Liste.'); };
const plainName = (name) => String(name ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'Projekt';
/** Legt eine neue, leere Projektdatei an; der Name bekommt bei Bedarf eine Nummer. */
async function newDraft(name) {
  await fsp.mkdir(draftDir(), { recursive: true });
  for (let i = 1; i < 10000; i++) {
    const file = path.join(draftDir(), `${plainName(name)}${i > 1 ? ` ${i}` : ''}.schnitt`);
    try { await (await fsp.open(file, 'wx')).close(); known.add(file); return file; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('Im Projektordner ist kein Name mehr frei.');
}

/** Freier Dateiname mit Zeitstempel im Ordner des Programms. */
async function assetPath(name, extension) {
  const dir = homeDir(); await fsp.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 23).replace('.', '-');
  return path.join(dir, `${String(name).replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40)} ${stamp}.${extension}`);
}
// Vorlesen übernimmt Windows selbst; das Skript liegt neben dieser Datei
const speech = (...args) => new Promise((done, fail) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'main', 'vorlesen.ps1'), ...args], { windowsHide: true, timeout: 120000, maxBuffer: 1e6 }, (e, out) => (e ? fail(new Error('Windows konnte den Text nicht vorlesen.')) : done(out))));
let screenChoice = null;

let fontNames = null;
const handlers = {
  'speech:voices': async () => (await speech('-Liste')).split(/\r?\n/).filter(Boolean).map((l) => { const [id, name, lang] = l.split('|'); return { id, name, lang }; }),
  'speech:speak': async ({ text, voice, rate }) => {
    const source = path.join(app.getPath('temp'), `vorlesen-${randomUUID()}.txt`), file = await assetPath(`Vorgelesen ${String(text).slice(0, 24)}`, 'wav');
    await fsp.writeFile(source, String(text).slice(0, 20000), 'utf8');
    try { await speech('-TextDatei', source, '-Ziel', file, '-Stimme', String(voice ?? ''), '-Tempo', String(+rate || 1)); } finally { await fsp.rm(source, { force: true }); }
    return register(file);
  },
  // Bildschirmaufnahme: erst wählt der Nutzer in der App ein Fenster, nur dieses wird freigegeben
  'screen:sources': async () => (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 240, height: 150 } })).filter((s) => !E2E || s.name === NAME).map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL() })),
  'screen:choose': ({ id, sound }) => { screenChoice = { id: String(id), sound: !!sound }; },
  'asset:open': async ({ name, extension }) => {
    if (!['mp4', 'webm'].includes(extension)) throw new Error('Unbekannter Dateityp');
    const file = await assetPath(name, extension), id = randomUUID();
    exportsOpen.set(id, { file, part: file + '.part', handle: await fsp.open(file + '.part', 'w') });
    return { id, file };
  },
  'srt:save': async ({ name, text }) => {
    const r = E2E ? { filePath: path.join(app.getPath('userData'), 'untertitel.srt') } : await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('videos'), `${plainName(name)}.srt`), filters: [{ name: tr('Untertitel'), extensions: ['srt'] }] });
    if (r.canceled) return null;
    await writeAtomic(r.filePath, '\uFEFF' + text); return r.filePath;
  },
  'draft:new': async (name) => newDraft(name),
  'draft:is': (file) => typeof file === 'string' && isDraft(file),
  'draft:copy': async (file) => {
    await listed(file);
    const p = JSON.parse(await fsp.readFile(file, 'utf8')); p.name = `${p.name} Kopie`; p.id = `p_${randomUUID().slice(0, 12)}`;
    const to = await newDraft(p.name); await writeAtomic(to, JSON.stringify(p, null, 1));
    const from = (await recents()).find((r) => r.path === file); await handlers['recent:add']({ path: to, name: p.name, duration: from?.duration, thumb: from?.thumb });
    return to;
  },
  'draft:rename': async ({ path: file, name }) => {
    await listed(file);
    const p = JSON.parse(await fsp.readFile(file, 'utf8')); p.name = String(name).slice(0, 120); await writeAtomic(file, JSON.stringify(p, null, 1));
    await writeAtomic(recentFile(), JSON.stringify((await recents()).map((r) => (r.path === file ? { ...r, name: p.name } : r))));
  },
  // In den Papierkorb, nie endgültig; nur Dateien aus dem eigenen Projektordner
  'draft:trash': async (file) => { await listed(file); if (!isDraft(file)) throw new Error('Nur Projekte aus dem Projektordner lassen sich hier löschen.'); await shell.trashItem(path.resolve(file)).catch((e) => { if (fs.existsSync(file)) throw e; }); await handlers['recent:remove'](file); },
  // Entwürfe im Projektordner erscheinen auch dann, wenn die Liste sie noch nicht kennt
  'recent:list': async () => {
    const list = await Promise.all((await recents()).map(async (r) => ({ ...r, missing: !(await fsp.stat(r.path).catch(() => null)) })));
    for (const name of await fsp.readdir(draftDir()).catch(() => [])) {
      const file = path.join(draftDir(), name);
      if (path.extname(name) !== '.schnitt' || list.some((r) => r.path === file)) continue;
      const stat = await fsp.stat(file).catch(() => null);
      if (stat?.isFile() && stat.size) list.push({ path: file, name: path.basename(name, '.schnitt'), duration: 0, thumb: '', date: stat.mtimeMs, missing: false });
    }
    return list;
  },
  'recent:add': async ({ path: file, name, duration, thumb }) => {
    if (!known.has(file)) return;
    await writeAtomic(recentFile(), JSON.stringify([{ path: file, name: String(name).slice(0, 120), duration: +duration || 0, thumb: String(thumb ?? '').startsWith('data:image/png;base64,') ? thumb : '', date: Date.now() }, ...(await recents()).filter((r) => r.path !== file)].slice(0, 40)));
  },
  'recent:remove': async (file) => writeAtomic(recentFile(), JSON.stringify((await recents()).filter((r) => r.path !== file))), // nur der Eintrag, nie die Datei
  'recent:open': async (file) => {
    await listed(file);
    const text = await fsp.readFile(file, 'utf8').catch(() => { throw new Error('Die Projektdatei liegt nicht mehr an ihrem Ort.'); });
    known.add(file); return { path: file, text };
  },
  'media:choose': async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: tr('Medien'), extensions: Object.keys(MEDIA).map((e) => e.slice(1)) }] });
    return (await Promise.all(r.filePaths.map(register))).filter(Boolean);
  },
  'media:register': (file) => (typeof file === 'string' ? register(file) : null),
  'lut:choose': async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: tr('Farb-LUT'), extensions: ['cube'] }] });
    return r.canceled ? null : register(r.filePaths[0]);
  },
  // Aufnahmen und Standbilder landen sichtbar im Videoordner
  'asset:write': async ({ name, extension, data }) => {
    if (!['png', 'wav'].includes(extension)) throw new Error('Unbekannter Dateityp');
    const file = await assetPath(name, extension);
    await fsp.writeFile(file, data, { flag: 'wx' });
    return register(file);
  },
  'project:open': async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: tr('Projekt oder CapCut-Entwurf'), extensions: ['schnitt', 'json'] }] });
    if (r.canceled) return null;
    known.add(r.filePaths[0]); return { path: r.filePaths[0], text: await fsp.readFile(r.filePaths[0], 'utf8') };
  },
  'project:save': async ({ path: file, text, name }) => {
    if (!file) {
      const r = await dialog.showSaveDialog(win, { defaultPath: `${name || tr('Projekt')}.schnitt`, filters: [{ name: tr('Projekt'), extensions: ['schnitt'] }] });
      if (r.canceled) return null;
      file = r.filePath;
    }
    else if (!E2E && !known.has(file)) throw new Error('Unbekannte Projektdatei');
    if (path.extname(file) !== '.schnitt') throw new Error('Projekte werden als .schnitt gespeichert.');
    await writeAtomic(file, text); known.add(file);
    return file;
  },
  'fonts:list': () => (fontNames ??= new Promise((done, fail) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object Drawing.Text.InstalledFontCollection).Families.Name'], { windowsHide: true, timeout: 60000, encoding: 'utf8' }, (e, out) => { if (e) { fontNames = null; fail(new Error('Die Schriften ließen sich nicht lesen.')); } else done(out.split(/\r?\n/).map((x) => x.replace(/^\uFEFF/, '').trim()).filter(Boolean)); }))),
  'window:look': ({ back, symbol, scale, lang }) => { english = lang === 'en'; const hex = /^#[0-9a-f]{6}$/i, k = Math.max(0.8, Math.min(1.5, +scale || 1)); win.webContents.setZoomFactor(k); if (hex.test(back) && hex.test(symbol)) { win.setBackgroundColor(back); win.setTitleBarOverlay({ color: back, symbolColor: symbol, height: Math.round(35 * k) }); } },
  'window:close': () => { setTimeout(() => win.close()); },
  'autosave:write': (text) => writeAtomic(autosaveFile(), text),
  // Beim ersten Start den letzten Stand der Vorgängerversion übernehmen (nur lesen)
  'autosave:read': async () => {
    const read = (file) => fsp.readFile(file, 'utf8').catch(() => null), own = await read(autosaveFile());
    if (own || E2E) return own;
    for (const name of ['Blendwerk', 'Schnittwerk']) {
      const text = await read(path.join(app.getPath('appData'), name, 'autosave.json'));
      try { if (JSON.parse(text)?.tracks.some((track) => track.segments.length)) return text; } catch { /* unlesbar: nächster Vorgänger */ }
    }
    return null;
  },
  'srt:open': async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: tr('Untertitel'), extensions: ['srt'] }] });
    return r.canceled ? null : fsp.readFile(r.filePaths[0], 'utf8');
  },
  'export:open': async ({ name, extension, auto }) => {
    if (!['mp4', 'm4a', 'png', 'gif'].includes(extension)) throw new Error('Unbekanntes Exportformat');
    let file = null;
    if (auto) { // ohne Nachfrage: eigener Ordner, immer ein freier Name
      const dir = path.join(homeDir(), 'Exporte'); await fsp.mkdir(dir, { recursive: true });
      for (let i = 1; !file || fs.existsSync(file) || fs.existsSync(`${file}.part`); i++) file = path.join(dir, `${plainName(name)}${i > 1 ? ` ${i}` : ''}.${extension}`);
    } else if (E2E) file = path.join(app.getPath('userData'), `export.${extension}`);
    if (!file) {
      const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('videos'), `${name || 'Video'}.${extension}`), filters: [{ name: tr({ mp4: 'Video', m4a: 'Ton', png: 'Bild', gif: 'GIF' }[extension]), extensions: [extension] }] });
      if (r.canceled) return null;
      file = r.filePath;
    }
    const id = randomUUID();
    // Erst in eine Nebendatei schreiben, damit ein Abbruch kein altes Video zerstört.
    exportsOpen.set(id, { file, part: file + '.part', handle: await fsp.open(file + '.part', 'w') });
    return { id, file };
  },
  'export:write': async ({ id, position, data }) => {
    const e = exportsOpen.get(id);
    if (!e) throw new Error('Export ist nicht offen');
    await e.handle.write(data, 0, data.byteLength, position);
  },
  'export:close': async ({ id, ok }) => {
    const e = exportsOpen.get(id);
    if (!e) return;
    exportsOpen.delete(id);
    await e.handle.close();
    if (ok) await fsp.rename(e.part, e.file); else await fsp.rm(e.part, { force: true });
  },
};

app.whenReady().then(async () => {
  Object.assign(handlers, soundboard({ cacheDir: path.join(app.getPath('userData'), 'soundboard'), targetDir: homeDir, register }), images({ targetDir: homeDir, register, openExternal: (url) => shell.openExternal(url) }), localImages({ root: ROOT, targetDir: homeDir, register, isKnown: (file) => [...tokens.values()].some((m) => m.file === file && m.type.startsWith('image/')), send: (v) => win?.webContents.send('image:progress', v) }));
  app.on('before-quit', () => handlers['image:stop']());
  const isMedia = (name) => !!MEDIA[path.extname(name).toLowerCase()];
  const claude = claudeBridge({ userData: app.getPath('userData'), root: ROOT, name: NAME, version: VERSION, exe: process.execPath, exeArgs: app.isPackaged ? [] : [ROOT], window: () => win, media: { isMedia, register: (file) => (isMedia(file) ? register(file) : null) },
    chooseFile: async (name) => { if (E2E) return path.join(app.getPath('userData'), name); const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), name), filters: [{ name: 'Claude Desktop', extensions: ['mcpb'] }] }); return r.canceled ? null : r.filePath; } });
  Object.assign(handlers, claude.handlers); app.on('before-quit', () => claude.stop());
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    return url.pathname.startsWith('/media/') ? serveMedia(request, url.pathname.slice(7)) : serveStatic(url.pathname);
  });
  session.defaultSession.setPermissionRequestHandler((_wc, perm, done) => done(['fullscreen', 'media', 'display-capture'].includes(perm))); // Vollbild, Mikrofon, Kamera, Bildschirm; es läuft nur der eigene Code
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, done) => {
    const pick = screenChoice; screenChoice = null;
    const source = pick && (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).find((s) => s.id === pick.id);
    if (source) done({ video: source, ...(pick.sound ? { audio: 'loopback' } : {}) }); else done({});
  });
  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, arg) => {
      if (!event.senderFrame?.url.startsWith('app://app/')) throw new Error('Unzulässiger Absender');
      return fn(arg);
    });
  }
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1120, minHeight: 660, show: !E2E, backgroundColor: '#1c1c1c', titleBarStyle: 'hidden', titleBarOverlay: { color: '#1c1c1c', symbolColor: '#d9d9d9', height: 35 }, title: NAME, skipTaskbar: E2E,
    webPreferences: { preload: path.join(ROOT, 'main', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setMenu(null);
  // Vor dem Schließen den letzten Stand sichern, höchstens vier Sekunden lang
  let closing = false;
  win.on('close', (e) => { if (closing || E2E) return; e.preventDefault(); closing = true; const end = () => win.destroy(); ipcMain.once('flushed', end); setTimeout(end, 4000); win.webContents.send('flush'); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (E2E) {
    const { runE2E } = await import('../test/e2e.js');
    runE2E({ app, win, ROOT, register });
  }
  await win.loadURL(`app://app/src/index.html?name=${encodeURIComponent(NAME)}&v=${VERSION}${E2E ? '&e2e' : ''}`);
  await claude.start();
});
app.on('window-all-closed', () => app.quit());
