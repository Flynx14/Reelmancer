// Ein-, Ausgangs- und Daueranimationen. Ergebnis ist ein Versatz, der zusätzlich zur Lage des Segments gilt.
import { US } from './model.js';

export const ANIM_IN = { fade: 'Einblenden', left: 'Von links', right: 'Von rechts', up: 'Von unten', down: 'Von oben', grow: 'Aufzoomen', shrink: 'Heranfallen', pop: 'Aufspringen', spin: 'Eindrehen', blur: 'Scharfstellen', type: 'Schreibmaschine',
  rise: 'Aufsteigen', sink: 'Absinken', flipx: 'Umklappen', flipy: 'Aufklappen', bounce: 'Abprallen', swing: 'Einschwingen', roll: 'Hereinrollen', flicker: 'Flackern', tremble: 'Zittern', stretch: 'Breitziehen', squeeze: 'Hochziehen', vortex: 'Strudel', focus: 'Heranzoomen' };
export const ANIM_LOOP = { pulse: 'Pulsieren', sway: 'Pendeln', float: 'Schweben', shake: 'Zittern', turn: 'Drehen',
  heartbeat: 'Herzschlag', blink: 'Blinken', jelly: 'Wackelpudding', drift: 'Hin und her', orbit: 'Kreisen', hop: 'Hüpfen', flip: 'Wenden', closer: 'Langsam näher', away: 'Langsam weg' };

// Nur für Text: jeder Buchstabe oder jedes Wort bewegt sich einzeln
export const TEXT_IN = { letters: 'Buchstaben steigen', lettersPop: 'Buchstaben springen', lettersDrop: 'Buchstaben fallen', lettersSpin: 'Buchstaben drehen', lettersFar: 'Buchstaben fliegen', words: 'Wort für Wort', wordsPop: 'Wörter springen',
  lettersFade: 'Buchstaben einblenden', lettersRandom: 'Bunt gemischt', lettersBlur: 'Buchstaben scharfstellen', lettersFlip: 'Buchstaben klappen', lettersElastic: 'Buchstaben federn', lettersCenter: 'Aus der Mitte', lettersZoom: 'Buchstaben heranfallen', lettersSpiral: 'Buchstabenwirbel',
  wordsDrop: 'Wörter fallen', wordsBlur: 'Wörter scharfstellen', wordsZoom: 'Wörter einschlagen', wordsSide: 'Wörter von der Seite', linesUp: 'Zeilen steigen', linesSide: 'Zeilen im Wechsel',
  cursor: 'Schreibmaschine mit Strich', decode: 'Entschlüsseln', gather: 'Zusammenziehen', neonOn: 'Neonröhre' };
export const TEXT_LOOP = { wave: 'Welle', dance: 'Tanzen', rainbow: 'Regenbogen', typing: 'Nachleuchten',
  hopping: 'Hüpfende Buchstaben', breathe: 'Atmen', jitter: 'Nervös', pendulum: 'Pendelnde Buchstaben', twirl: 'Buchstaben wenden', glitchy: 'Bildstörung', twoTone: 'Farbwechsel', karaoke: 'Karaoke', neonFlicker: 'Defekte Neonröhre' };
/** Gruppen, die es nur bei Text gibt. */
export const TEXT_GROUPS = new Set(['Buchstaben', 'Wörter und Zeilen', 'Besonderes']);
const rnd = (i, k = 0) => { const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const SIGNS = 'ABCDEFGHKLMNPRSTUXYZ0123456789#%&?';
/** Versatz eines Buchstabens (in Schriftgrößen). i von n, word von words, line von lines. */
export function glyphAt(seg, local, i, n, word, words, line = 0, lines = 1) {
  const a = seg.anim, g = { x: 0, y: 0, scale: 1, sx: 1, rotation: 0, alpha: 1, hue: null, light: 0, blur: 0, char: null, cursor: false, second: 0 };
  const pose = (type, k) => {
    const mid = (n - 1) / 2, order = type.startsWith('words') ? word / Math.max(1, words) : type.startsWith('lines') ? line / Math.max(1, lines) : type === 'lettersRandom' || type === 'neonOn' ? rnd(i) : type === 'lettersCenter' ? Math.abs(i - mid) / Math.max(1, mid) : i / Math.max(1, n);
    const wait = type.startsWith('lines') && lines === 1 ? 0 : 0.7, q = Math.max(0, Math.min(1, (k - order * wait) / (1 - wait))), e = out3(q); // eine einzelne Zeile nutzt die ganze Dauer
    if (type === 'letters' || type === 'words') { g.y += (1 - e) * 0.7; g.alpha *= q; }
    else if (type === 'lettersPop' || type === 'wordsPop') g.scale *= Math.max(0, back(q)) * (q > 0 ? 1 : 0);
    else if (type === 'lettersDrop' || type === 'wordsDrop') { g.y -= (1 - e) * 1.6; g.alpha *= Math.min(1, q * 2); }
    else if (type === 'lettersSpin') { g.rotation -= (1 - e) * 200; g.scale *= e; g.alpha *= q; }
    else if (type === 'lettersFar') { g.x += (1 - e) * (i % 2 ? 6 : -6); g.y += (1 - e) * ((i % 3) - 1) * 4; g.alpha *= q; }
    else if (type === 'lettersFade' || type === 'lettersRandom') g.alpha *= q;
    else if (type === 'lettersBlur' || type === 'wordsBlur') { g.blur += (1 - e) * 0.35; g.alpha *= q; g.x -= (1 - e) * 0.15; }
    else if (type === 'lettersFlip') { g.sx *= Math.max(0.001, Math.sin((q * Math.PI) / 2)); g.alpha *= Math.min(1, q * 3); }
    else if (type === 'lettersElastic') { const s = q <= 0 ? 0 : 1 + 2 ** (-9 * q) * Math.sin((q * 9 - 0.75) * 2.0944); g.y += (1 - s) * 1.1; g.alpha *= Math.min(1, q * 4); }
    else if (type === 'lettersCenter') { g.scale *= 0.3 + 0.7 * e; g.alpha *= q; g.x += (mid - i) * 0.25 * (1 - e); }
    else if (type === 'lettersZoom' || type === 'wordsZoom') { g.scale *= 1 + (1 - e) * 2.2; g.alpha *= Math.min(1, q * 1.6); g.blur += (1 - e) * 0.12; }
    else if (type === 'lettersSpiral') { const r = (1 - e) * 4, w = (1 - e) * 7 + i; g.x += Math.cos(w) * r; g.y += Math.sin(w) * r; g.rotation += (1 - e) * 300; g.alpha *= q; }
    else if (type === 'wordsSide') { g.x += (1 - e) * 2.4; g.alpha *= q; }
    else if (type === 'linesUp') { g.y += (1 - e) * 1.1; g.alpha *= q; }
    else if (type === 'linesSide') { g.x += (1 - e) * (line % 2 ? 7 : -7); g.alpha *= Math.min(1, q * 1.5); }
    else if (type === 'cursor') { const at = k * (n + 1); g.alpha *= i < at - 0.5 ? 1 : 0; g.cursor = i === Math.max(0, Math.min(n - 1, Math.floor(at - 0.5))); }
    else if (type === 'decode') { if (q < 1) { g.char = SIGNS[Math.floor(rnd(i, Math.floor(local / 50000)) * SIGNS.length)]; g.alpha *= Math.min(1, k * 4) * (0.45 + 0.55 * q); } }
    else if (type === 'gather') { const z = out3(k); g.x += (i - mid) * 0.9 * (1 - z); g.alpha *= Math.min(1, k * 1.6); }
    else if (type === 'neonOn') { g.alpha *= q >= 1 ? 1 : q <= 0 ? 0.08 : rnd(i, Math.floor(local / 45000)) > 0.5 ? 1 : 0.15; }
  };
  const length = (d) => Math.min(d, seg.duration / 2);
  if (TEXT_IN[a?.in?.type] && local < length(a.in.duration)) pose(a.in.type, local / length(a.in.duration));
  if (TEXT_IN[a?.out?.type] && seg.duration - local < length(a.out.duration)) pose(a.out.type, (seg.duration - local) / length(a.out.duration));
  if (TEXT_LOOP[a?.loop?.type]) {
    const type = a.loop.type, t = local / a.loop.duration, p = 2 * Math.PI * (t - i * 0.07), f = t - Math.floor(t);
    if (type === 'wave') g.y -= 0.22 * Math.sin(p);
    else if (type === 'dance') { g.rotation += 12 * Math.sin(p * 2 + i); g.y -= 0.1 * Math.abs(Math.sin(p * 2)); }
    else if (type === 'rainbow') g.hue = (((t * 360 - i * 24) % 360) + 360) % 360;
    else if (type === 'typing') g.light = Math.exp(-((((t % 1) * (n + 6) - i - 3) / 1.6) ** 2));
    else if (type === 'hopping') { const q = f * (n + 4) - i; if (q > 0 && q < 2) g.y -= 0.45 * Math.sin((q * Math.PI) / 2); }
    else if (type === 'breathe') g.scale *= 1 + 0.12 * Math.sin(p);
    else if (type === 'jitter') { const s = Math.floor(local / 70000); g.x += (rnd(i, s) - 0.5) * 0.09; g.y += (rnd(i, s + 9) - 0.5) * 0.09; g.rotation += (rnd(i, s + 5) - 0.5) * 9; }
    else if (type === 'pendulum') g.rotation += 16 * Math.sin(2 * Math.PI * t + i * 0.5);
    else if (type === 'twirl') { const q = f * (n + 6) - i; if (q > 0 && q < 4) g.sx *= Math.cos((q * Math.PI) / 2) || 0.001; }
    else if (type === 'glitchy') { const s = Math.floor(local / 60000); if (rnd(3, s) > 0.62) { g.x += (rnd(line, s) - 0.5) * 0.5; if (rnd(i, s) > 0.7) g.hue = rnd(i, s + 2) > 0.5 ? 182 : 332; if (rnd(i, s + 4) > 0.88) g.char = SIGNS[Math.floor(rnd(i, s + 6) * SIGNS.length)]; } }
    else if (type === 'twoTone') g.second = 0.5 - 0.5 * Math.cos(p);
    else if (type === 'karaoke') g.second = Math.max(0, Math.min(1, f * 1.15 * n - i));
    else if (type === 'neonFlicker') { const s = Math.floor(local / 60000); if (i === Math.floor(rnd(1, Math.floor(t)) * n) && rnd(i, s) > 0.45) g.alpha *= 0.18; }
  }
  return g;
}
export const movesGlyphs = (seg) => !!(TEXT_IN[seg.anim?.in?.type] || TEXT_IN[seg.anim?.out?.type] || TEXT_LOOP[seg.anim?.loop?.type]);

const out3 = (t) => 1 - (1 - t) ** 3;
const back = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

// k läuft von 0 (weg) bis 1 (da)
function pose(type, k, s) {
  const e = out3(k), rest = 1 - e;
  if (type === 'fade') s.alpha *= k;
  else if (type === 'left') { s.x -= rest * 2; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'right') { s.x += rest * 2; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'up') { s.y -= rest * 1.2; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'down') { s.y += rest * 1.2; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'grow') { s.scale *= 0.3 + 0.7 * e; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'shrink') { s.scale *= 1 + rest * 1.5; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'pop') s.scale *= Math.max(0, back(k));
  else if (type === 'spin') { s.rotation -= rest * 180; s.scale *= 0.2 + 0.8 * e; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'blur') { s.blur += rest; s.alpha *= Math.min(1, k * 1.5); }
  else if (type === 'rise') { s.y -= rest * 0.35; s.alpha *= k; }
  else if (type === 'sink') { s.y += rest * 0.35; s.alpha *= k; }
  else if (type === 'flipx') { s.sx *= Math.sin((k * Math.PI) / 2); s.alpha *= Math.min(1, k * 3); }
  else if (type === 'flipy') { s.sy *= Math.sin((k * Math.PI) / 2); s.alpha *= Math.min(1, k * 3); }
  else if (type === 'bounce') s.y += Math.abs(Math.cos(k * Math.PI * 1.5)) * (1 - k) ** 1.5 * 1.6;
  else if (type === 'swing') { s.rotation += 40 * Math.cos(k * 14) * (1 - k) ** 2; s.alpha *= Math.min(1, k * 3); }
  else if (type === 'roll') { s.x -= rest * 2; s.rotation -= rest * 360; }
  else if (type === 'flicker') s.alpha *= k < 0.85 ? k * (Math.floor(k * 12) % 2 ? 1 : 0.2) : k;
  else if (type === 'tremble') { s.x += Math.sin(k * 55) * rest * 0.18; s.y += Math.cos(k * 47) * rest * 0.12; s.alpha *= Math.min(1, k * 2.5); }
  else if (type === 'stretch') { s.sx *= 1 + rest * 2.5; s.alpha *= Math.min(1, k * 1.5); }
  else if (type === 'squeeze') { s.sy *= 1 + rest * 2.5; s.alpha *= Math.min(1, k * 1.5); }
  else if (type === 'vortex') { s.rotation += rest * 540; s.scale *= Math.max(0.01, e); s.blur += rest * 0.4; }
  else if (type === 'focus') { s.scale *= 1 + rest * 0.8; s.blur += rest * 0.7; s.alpha *= Math.min(1, k * 2); }
  else if (type === 'type') s.reveal = Math.min(s.reveal, k);
}

export function animationAt(seg, local) {
  const s = { x: 0, y: 0, scale: 1, rotation: 0, alpha: 1, blur: 0, reveal: 1, sx: 1, sy: 1 }, a = seg.anim;
  if (!a) return s;
  const length = (d) => Math.min(d, seg.duration / 2);
  if (a.in && local < length(a.in.duration)) pose(a.in.type, Math.max(0, local / length(a.in.duration)), s);
  if (a.out && seg.duration - local < length(a.out.duration)) pose(a.out.type, Math.max(0, (seg.duration - local) / length(a.out.duration)), s);
  if (a.loop) {
    const t = local / a.loop.duration, w = Math.sin(2 * Math.PI * t);
    if (a.loop.type === 'pulse') s.scale *= 1 + 0.08 * w;
    else if (a.loop.type === 'sway') s.rotation += 8 * w;
    else if (a.loop.type === 'float') s.y += 0.05 * w;
    else if (a.loop.type === 'turn') s.rotation += 360 * t;
    else if (a.loop.type === 'heartbeat') { const f = t % 1, hit = (at) => Math.exp(-(((f - at) / 0.06) ** 2)); s.scale *= 1 + 0.14 * (hit(0.1) + 0.7 * hit(0.3)); }
    else if (a.loop.type === 'blink') s.alpha *= 0.6 + 0.4 * Math.cos(2 * Math.PI * t);
    else if (a.loop.type === 'jelly') { s.sx *= 1 + 0.09 * w; s.sy *= 1 - 0.09 * w; }
    else if (a.loop.type === 'drift') s.x += 0.08 * w;
    else if (a.loop.type === 'orbit') { s.x += 0.06 * w; s.y += 0.1 * Math.cos(2 * Math.PI * t); }
    else if (a.loop.type === 'hop') s.y += 0.16 * Math.abs(Math.sin(Math.PI * 2 * t));
    else if (a.loop.type === 'flip') s.sx *= Math.cos(2 * Math.PI * t);
    else if (a.loop.type === 'closer') s.scale *= 1 + 0.3 * Math.min(1, local / seg.duration);
    else if (a.loop.type === 'away') s.scale *= 1.3 - 0.3 * Math.min(1, local / seg.duration);
    else if (a.loop.type === 'shake') { const q = (local / US) * 60; s.x += 0.008 * Math.sin(q * 1.7); s.y += 0.008 * Math.sin(q * 2.3 + 1); }
  }
  return s;
}
