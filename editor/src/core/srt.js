// SubRip-Untertitel lesen.
const time = (h, m, s, ms) => ((+h * 60 + +m) * 60 + +s) * 1_000_000 + +ms.padEnd(3, '0') * 1000;

const clock = (us) => { const ms = Math.round(us / 1000), z = (n, k = 2) => String(n).padStart(k, '0'); return `${z(Math.floor(ms / 3600000))}:${z(Math.floor(ms / 60000) % 60)}:${z(Math.floor(ms / 1000) % 60)},${z(ms % 1000, 3)}`; };
export const writeSrt = (cues) => cues.map((c, i) => `${i + 1}\n${clock(c.start)} --> ${clock(c.start + c.duration)}\n${c.text}\n`).join('\n');

export function parseSrt(text) {
  const cues = [];
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = /(\d+):(\d+):(\d+)[,.](\d{1,3})\s*-->\s*(\d+):(\d+):(\d+)[,.](\d{1,3})/.exec(lines[i]);
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (!m || !body) continue;
    const start = time(m[1], m[2], m[3], m[4]), end = time(m[5], m[6], m[7], m[8]);
    if (end > start) cues.push({ start, duration: end - start, text: body });
  }
  return cues;
}
