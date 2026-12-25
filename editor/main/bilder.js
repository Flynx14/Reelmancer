// KI-Bilder: schickt die Beschreibung an den kostenlosen Dienst Pollinations und legt das Bild im Videoordner ab.
import fsp from 'node:fs/promises';
import path from 'node:path';

import { SIZES, imageUrl, readAnswer } from '../src/core/bilddienst.js';
export { SIZES, imageUrl, readAnswer };

const GEMINI = 'https://gemini.google.com/app';

export function images({ targetDir, register, openExternal }) {
  let running = false;
  return {
    'image:make': async ({ prompt, format }) => {
      const text = String(prompt ?? '').trim().slice(0, 1500);
      if (!text) throw new Error('Beschreib zuerst das Bild.');
      if (running) throw new Error('Es wird schon ein Bild erstellt.');
      running = true;
      try {
        let r; try { r = await fetch(imageUrl(text, format, Math.floor(Math.random() * 2 ** 31)), { signal: AbortSignal.timeout(120000) }); } catch { throw new Error('Der Bilddienst antwortet nicht. Prüfe die Internetverbindung.'); }
        const a = await readAnswer(r); if (a.wait) return { wait: a.wait };
        const dir = path.join(targetDir(), 'KI-Bilder'), name = text.replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 40).trim() || 'Bild';
        await fsp.mkdir(dir, { recursive: true });
        const file = path.join(dir, `${name} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.${a.extension}`);
        await fsp.writeFile(file, a.data);
        return { info: await register(file) };
      } finally { running = false; }
    },
    'image:gemini': () => openExternal(GEMINI),
  };
}
