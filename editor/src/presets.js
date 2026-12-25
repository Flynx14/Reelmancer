// Vorlagen für Text, Formen und Tempokurven.
export const SPEED_CURVES = {
  ramp: { name: 'Anlauf', points: [[0, 0.5], [0.5, 0.7], [1, 3]] },
  fade: { name: 'Ausklang', points: [[0, 3], [0.5, 0.7], [1, 0.5]] },
  hero: { name: 'Heldenmoment', points: [[0, 2.5], [0.35, 2.5], [0.45, 0.4], [0.6, 0.4], [0.7, 2.5], [1, 2.5]] },
  bullet: { name: 'Zeitlupe am Ende', points: [[0, 3], [0.6, 3], [0.7, 0.4], [1, 0.4]] },
  jump: { name: 'Sprünge', points: [[0, 0.6], [0.2, 0.6], [0.28, 4], [0.4, 0.6], [0.6, 0.6], [0.68, 4], [0.8, 0.6], [1, 0.6]] },
};
const anim = (type, duration = 500000) => ({ in: { type, duration }, out: { type: 'fade', duration: 300000 } });
export const TEXT_TEMPLATES = [
  { name: 'Hacker', css: 'font-family:Consolas;font-size:17px;color:#46f08a', style: {size: 14,font: 'Consolas',color: '#46f08a',shadow: false,glow: '#0f8a45',glowSize: 0.3}, anim: { ...anim('decode'), loop: { type: 'glitchy', duration: 2000000 } } },
  { name: 'Tippfehler', css: 'font-family:Consolas;font-size:15px;color:#fff;border-right:2px solid #fff', style: {size: 11,font: 'Consolas',bold: false,shadow: false}, anim: { ...anim('cursor') } },
  { name: 'Klotz', css: 'font-size:24px;font-weight:900;color:#ffe14d;text-shadow:3px 3px 0 #c2410c', style: {size: 22,font: 'Impact',bold: false,color: '#ffe14d',shadow: false,depth: 0.7,depthColor: '#c2410c'}, anim: { ...anim('lettersElastic') } },
  { name: 'Leuchtreklame', css: 'font-size:20px;color:#fff;text-shadow:0 0 8px #19d3ff,0 0 16px #19d3ff', style: {size: 18,glow: '#19d3ff',glowSize: 0.6,shadow: false}, anim: { ...anim('neonOn'), loop: { type: 'neonFlicker', duration: 2000000 } } },
  { name: 'Mitsingen', css: 'font-size:19px;font-weight:700;color:#ffd400', style: {size: 13,color2: '',strokeWidth: 0.5,shadow: false}, anim: { ...anim('fade'), loop: { type: 'karaoke', duration: 2000000 } } },
  { name: 'Umriss', css: 'font-size:23px;font-weight:800;color:transparent;-webkit-text-stroke:1.5px #fff', style: {size: 20,fillAlpha: 0,strokeWidth: 0.25,strokeColor: '#ffffff',shadow: false}, anim: { ...anim('gather') } },
  { name: 'Zeilenbalken', css: 'font-size:17px;font-weight:700;color:#fff;background-color:#e11d48', style: {size: 11,background: '#e11d48',backgroundAlpha: 1,backgroundLines: true,backgroundRound: 0,backgroundPad: 0.3,lineSpacing: 0.45,align: 'left',shadow: false}, anim: { ...anim('linesSide') } },
  { name: 'Sanfter Auftritt', css: 'font-family:Georgia;font-size:20px;font-style:italic;color:#f3e9da', style: {size: 15,font: 'Georgia',bold: false,italic: true,color: '#f3e9da'}, anim: { ...anim('lettersBlur') } },
  { name: 'Neon', css: 'font-size:22px;color:#fff;text-shadow:0 0 6px #ff3fa4,0 0 14px #ff3fa4', style: { size: 18, glow: '#ff3fa4', shadow: false }, anim: { ...anim('fade'), loop: { type: 'pulse', duration: 1500000 } } },
  { name: 'Gold', css: 'font-size:24px;font-weight:700;font-family:Georgia;color:#eebf5a', style: { size: 20, font: 'Georgia', color: '#fff0b8', color2: '#d08a1c' }, anim: anim('blur') },
  { name: 'Schlagzeile', css: 'font-size:21px;font-family:Impact;color:#17120a;background-color:#ffc63a', style: { size: 18, font: 'Impact', bold: false, color: '#17120a', background: '#ffc63a', backgroundAlpha: 1, shadow: false }, anim: anim('left') },
  { name: 'Comic', css: 'font-size:23px;font-family:Impact;color:#ffe14a;-webkit-text-stroke:1px #1a1a1a', style: { size: 24, font: 'Impact', bold: false, color: '#ffe14a', strokeWidth: 0.7, strokeColor: '#1a1a1a' }, anim: anim('pop') },
  { name: 'Bauchbinde', css: 'font-size:15px;color:#fff;align-items:end;justify-items:start;padding:0 0 8px 8px', text: 'Vorname Name\nFunktion', y: -0.65, style: { size: 7, align: 'left', background: '#0b1c21', backgroundAlpha: 0.85, shadow: false }, anim: anim('left') },
  { name: 'Tippen', css: 'font-size:17px;font-family:Consolas;color:#7dffa0', text: 'Es war einmal …', style: { size: 11, font: 'Consolas', bold: false, color: '#7dffa0', shadow: false }, anim: anim('type', 1500000) },
];
/** Texteffekte ändern nur das Aussehen und lassen den Wortlaut stehen. */
export const TEXT_EFFECTS = [
  { name: 'Doppelrand', css: 'color:#fff;-webkit-text-stroke:3px #7c3aed;paint-order:stroke', style: {color: '#ffffff',strokeWidth: 0.5,strokeColor: '#7c3aed',stroke2Width: 0.6,stroke2Color: '#fde047',shadow: false} },
  { name: 'Block blau', css: 'color:#fff;text-shadow:2px 2px 0 #2563eb,3px 3px 0 #2563eb', style: {color: '#ffffff',depth: 0.6,depthColor: '#2563eb',shadow: false} },
  { name: 'Block rot', css: 'color:#ffedd5;text-shadow:2px 2px 0 #b91c1c,3px 3px 0 #b91c1c', style: {color: '#ffedd5',depth: 0.6,depthColor: '#b91c1c',shadow: false} },
  { name: 'Nur Umriss', css: 'color:transparent;-webkit-text-stroke:1.5px #fff', style: {color: '#ffffff',fillAlpha: 0,strokeWidth: 0.22,strokeColor: '#ffffff',shadow: false} },
  { name: 'Harter Schatten', css: 'color:#fff;text-shadow:3px 3px 0 #000', style: {color: '#ffffff',shadow: true,shadowAlpha: 1,shadowBlur: 0,shadowDistance: 0.09,shadowAngle: 45} },
  { name: 'Sonnenuntergang', css: 'background:linear-gradient(90deg,#ff5f6d,#ffc371);color:#ff8a5c', style: {color: '#ff5f6d',color2: '#ffc371',gradientAngle: 0,shadow: false} },
  { name: 'Glas', css: 'color:#ffffff88;-webkit-text-stroke:1px #fff', style: {color: '#ffffff',fillAlpha: 0.35,strokeWidth: 0.12,strokeColor: '#ffffff',shadow: true} },
  { name: 'Weißer Rand', css: 'color:#111;-webkit-text-stroke:3px #fff;paint-order:stroke', style: { color: '#111111', strokeWidth: 0.8, strokeColor: '#ffffff', shadow: false } },
  { name: 'Schwarzer Rand', css: 'color:#fff;-webkit-text-stroke:3px #000;paint-order:stroke', style: { color: '#ffffff', strokeWidth: 0.8, strokeColor: '#000000', shadow: false } },
  { name: 'Eisblau', css: 'color:#aef2ff;text-shadow:0 0 8px #18b8ff', style: { color: '#e4fbff', color2: '#5cc8ff', glow: '#18b8ff' } },
  { name: 'Lava', css: 'color:#ffb02e;text-shadow:0 0 8px #ff3a1e', style: { color: '#ffe05a', color2: '#ff4a1e', glow: '#d81e00' } },
  { name: 'Gift', css: 'color:#b6ff3a;text-shadow:0 0 8px #2fae00', style: { color: '#dcff6a', color2: '#5be000', glow: '#2fae00' } },
  { name: 'Bonbon', css: 'color:#ff6fb5;-webkit-text-stroke:3px #fff;paint-order:stroke', style: { color: '#ff8cc6', color2: '#ff4f9e', strokeWidth: 0.7, strokeColor: '#ffffff', shadow: true } },
  { name: 'Silber', css: 'color:#dfe5ee', style: { color: '#ffffff', color2: '#8b95a5', strokeWidth: 0.15, strokeColor: '#3a4250', shadow: true } },
  { name: 'Lila Nebel', css: 'color:#d7b3ff;text-shadow:0 0 8px #7a3cff', style: { color: '#f3e6ff', color2: '#a56bff', glow: '#7a3cff' } },
  { name: 'Warnung', css: 'color:#ffd400;-webkit-text-stroke:3px #000;paint-order:stroke', style: { color: '#ffd400', strokeWidth: 0.9, strokeColor: '#000000', shadow: false } },
  { name: 'Etikett', css: 'color:#fff;background-color:#d6336c', style: { color: '#ffffff', background: '#d6336c', backgroundAlpha: 1, shadow: false } },
  { name: 'Tafel', css: 'color:#111;background-color:#fff', style: { color: '#111111', background: '#ffffff', backgroundAlpha: 1, shadow: false } },
  { name: 'Schlicht', css: 'color:#fff', style: { color: '#ffffff', shadow: false } },
].map((e) => ({ ...e, style: { color2: '', glow: '', background: '', strokeWidth: 0, ...e.style } }));

/** Gruppen für die Bibliothek. Die Einteilung folgt dem Vorbild, Inhalte und Namen sind eigene. */
export const GROUPS = {
  effect: { Angesagt: ['glow', 'glitch', 'beat', 'leak', 'sparkle', 'ghost'], Klassik: ['blurry', 'zoomblur', 'grain', 'mirror', 'tiles', 'letterbox', 'zoomwave'], Party: ['strobe', 'rgb', 'shake', 'kaleido', 'neon'], Retro: ['vhs', 'film', 'crt', 'pixel'], Natur: ['snow', 'rain', 'ripple', 'wave'], Verzerrung: ['fisheye', 'swirl'], Verbessern: ['skin', 'clean'], Kunst: ['oil', 'sketch', 'poster', 'halftone', 'duotone', 'emboss', 'negative', 'thermal', 'nightcam'] },
  transition: { Angesagt: ['dissolve', 'whip', 'rotzoom', 'burn'], Klassik: ['black', 'white', 'blur', 'zoom'], Kamera: ['slide', 'back', 'push', 'down', 'spin'], Masken: ['circle', 'heart', 'star', 'box', 'clock', 'diagonal', 'wipe'], Muster: ['split', 'blinds', 'checker', 'flip', 'squash'], Störung: ['glitch', 'mosaic', 'whirl', 'water'] },
  filter: { Angesagt: ['warm', 'cinema', 'crystal', 'analog'], Natur: ['meadow', 'coast', 'autumn', 'cool'], Film: ['desert', 'steel', 'matte', 'punch'], Retro: ['seventies', 'polaroid', 'tape', 'faded'], Schwarzweiß: ['mono', 'silver', 'noir', 'graphite'], Nacht: ['night', 'moon', 'neonnight', 'candle'], Porträt: ['soft', 'peach'] },
  in: { Angesagt: ['fade', 'pop', 'focus', 'bounce'], Einfach: ['left', 'right', 'up', 'down', 'rise', 'sink', 'grow', 'shrink', 'type'], Bewegung: ['spin', 'roll', 'swing', 'vortex', 'flipx', 'flipy'], Störung: ['blur', 'flicker', 'tremble', 'stretch', 'squeeze'], Buchstaben: ['letters', 'lettersPop', 'lettersDrop', 'lettersSpin', 'lettersFar', 'lettersFade', 'lettersRandom', 'lettersBlur', 'lettersFlip', 'lettersElastic', 'lettersCenter', 'lettersZoom', 'lettersSpiral'], 'Wörter und Zeilen': ['words', 'wordsPop', 'wordsDrop', 'wordsBlur', 'wordsZoom', 'wordsSide', 'linesUp', 'linesSide'], Besonderes: ['cursor', 'decode', 'gather', 'neonOn'] },
  loop: { Angesagt: ['pulse', 'heartbeat', 'closer', 'away'], Bewegung: ['sway', 'float', 'drift', 'orbit', 'hop', 'turn', 'flip'], Störung: ['shake', 'blink', 'jelly'], Buchstaben: ['wave', 'dance', 'rainbow', 'typing', 'hopping', 'breathe', 'jitter', 'pendulum', 'twirl'], Besonderes: ['glitchy', 'twoTone', 'karaoke', 'neonFlicker'] },
};
export const EMOJIS = [...'😀😂😍😎🤔😱😭😡🥳🤯👍👎👏🙌🙏💪👀🔥⭐✨💯🎉🎵🎬📷💡💥💬🚀🏆🎁🌈🌍🍕🐶🐱', '❤️', '⚡', '✅', '❌', '❓', '⚠️'];

const D = {
  arrow: 'M2 9h12V4l8 8-8 8v-5H2z', bubble: 'M3 4h18v12H11l-6 5 1-5H3z', rect: 'M3 5h18v14H3z', circle: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', star: 'M12 2l3 7 7 .6-5.400 4.700L18.200 22 12 18l-6.200 4 1.600-7.700L2 9.600 9 9z',
  heart: 'M12 21C2 14 2 9 3 7c2-5 7-4 9 0 2-4 7-5 9 0 1 2 1 7-9 14z', check: 'M2 13l3-3 4 4L19 4l3 3L9 20z', cross: 'M5 2l7 7 7-7 3 3-7 7 7 7-3 3-7-7-7 7-3-3 7-7-7-7z', line: 'M2 11h20v2H2z',
};
export function shapeIcon(type) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'shape'); path.setAttribute('d', D[type]); svg.append(path);
  return svg;
}
