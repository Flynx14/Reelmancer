// Soundboard: liest die Soundliste von Myinstants und holt einen Sound erst, wenn der Nutzer ihn anklickt.
import fsp from 'node:fs/promises';
import path from 'node:path';

import { FILE, LIST, SITE, WEEK, parseBoard, soundName } from '../src/core/board.js';
export { parseBoard };

export function soundboard({ cacheDir, targetDir, register }) {
  const known = new Map(), listFile = path.join(cacheDir, 'liste.json'); let next = 1, complete = false, loaded = null;
  const load = async (url) => { let r; try { r = await fetch(url, { signal: AbortSignal.timeout(20000) }); } catch { throw new Error('Myinstants ist gerade nicht erreichbar. Prüfe die Internetverbindung.'); } return r; };
  const cached = () => (loaded ??= fsp.readFile(listFile, 'utf8').then((t) => { const c = JSON.parse(t); if (Date.now() - c.time < WEEK) { for (const s of c.list) if (FILE.test(s.file)) known.set(s.file, s); complete = known.size > 0; } }).catch(() => {}));
  const state = () => ({ list: [...known.values()], complete });
  let working = Promise.resolve();
  const step = async () => {
    await cached(); if (complete) return state();
    const r = await load(`${SITE}${LIST}?page=${next}`);
    if (r.status === 404 && next > 1) complete = true;
    else {
      if (!r.ok) throw new Error(`Myinstants antwortet mit Fehler ${r.status}.`);
      const list = parseBoard(await r.text()); if (!list.length && next === 1) throw new Error('Die Seite von Myinstants hat sich geändert, die Sounds lassen sich nicht lesen.');
      for (const s of list) if (!known.has(s.file)) known.set(s.file, s);
      if (!list.length || ++next > 500) complete = true;
    }
    if (complete) { await fsp.mkdir(cacheDir, { recursive: true }); await fsp.writeFile(listFile, JSON.stringify({ time: Date.now(), list: [...known.values()] })); }
    return state();
  };
  return {
    /** Die nächste Seite der Liste; immer nur eine Anfrage zur selben Zeit. */
    'board:more': () => (working = working.catch(() => {}).then(step)),
    /** keep: in den Videoordner legen, damit das Projekt die Datei behält. */
    'board:sound': async ({ file, keep }) => {
      if (!known.has(file)) throw new Error('Unbekannter Sound');
      const base = soundName(file), stored = path.join(cacheDir, base);
      if (!(await fsp.stat(stored).catch(() => null))?.size) {
        const r = await load(SITE + file); if (!r.ok) throw new Error('Diesen Sound gibt es bei Myinstants nicht mehr.');
        if (+r.headers.get('content-length') > 30e6 || !/^(audio|application\/octet-stream)/.test(r.headers.get('content-type') ?? '')) throw new Error('Das ist keine passende Tondatei.');
        await fsp.mkdir(cacheDir, { recursive: true }); await fsp.writeFile(`${stored}.tmp`, Buffer.from(await r.arrayBuffer())); await fsp.rename(`${stored}.tmp`, stored);
      }
      if (!keep) return register(stored);
      const to = path.join(targetDir(), 'Soundboard', base); await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.copyFile(stored, to);
      return register(to);
    },
  };
}
