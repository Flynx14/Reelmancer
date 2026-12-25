// Farbwelt der Oberfläche: Grundton und Akzentfarbe. Alles Weitere leitet style.css daraus ab.
const base = { deep: '#1c1c1c', cut: '#070709', pane: '#262626', head: '#303030', card: '#3b3b3b', field: '#1c1c1c', lift: '#3b3b3b', chip: '#4f4f4f', line: '#3b3b3b', track: '#292929', text: '#ececec', soft: '#d9d9d9', dim: '#b4b4b6', faint: '#8c8c90', knob: '#ffffff', needle: '#ffffff' };
export const THEMES = {
  dunkel: { name: 'Dunkel', dark: true, colors: base },
  schwarz: { name: 'Schwarz', dark: true, colors: { ...base, deep: '#000000', cut: '#000000', pane: '#0f0f11', head: '#17171a', card: '#232327', field: '#000000', lift: '#26262b', chip: '#34343b', line: '#2a2a2f', track: '#141417' } },
  nacht: { name: 'Nachtblau', dark: true, colors: { ...base, deep: '#0d1424', cut: '#060a14', pane: '#141d31', head: '#1a2540', card: '#24314f', field: '#0c1322', lift: '#26345a', chip: '#33446d', line: '#2a3858', track: '#172138', text: '#e9eefb', soft: '#d2dbf0', dim: '#a9b6d4', faint: '#7f8db0' } },
  pflaume: { name: 'Pflaume', dark: true, colors: { ...base, deep: '#1b1220', cut: '#0c070f', pane: '#261a2d', head: '#30223a', card: '#3f2d4b', field: '#190f1e', lift: '#432f50', chip: '#553d65', line: '#432f50', track: '#291c31', text: '#f3eaf6', soft: '#e2d4e8', dim: '#bfaec7', faint: '#94829d' } },
  hell: { name: 'Hell', dark: false, colors: { deep: '#cfd3d9', cut: '#c2c7ce', pane: '#f4f5f7', head: '#e7e9ed', card: '#dcdfe5', field: '#ffffff', lift: '#d5d9e0', chip: '#c6cbd4', line: '#c9cdd5', track: '#e6e8ec', text: '#1b1e24', soft: '#2c313a', dim: '#4a515d', faint: '#6a717d', knob: '#2c313a', needle: '#11151c' } },
};
export const ACCENTS = { Türkis: '#00c1cd', Blau: '#3d8bff', Violett: '#9a6bff', Pink: '#f0559d', Rot: '#f0503c', Orange: '#f28c28', Gelb: '#e8bd2b', Grün: '#35b66b' };

const channel = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const luminance = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel((n >> 16) / 255) + 0.7152 * channel(((n >> 8) & 255) / 255) + 0.0722 * channel((n & 255) / 255); };
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, t) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), [x, y] = [p(a), p(b)]; return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`; };
/** Schrift auf der Akzentfarbe: Weiß, solange es lesbar bleibt. */
export const inkOn = (accent) => (contrast(accent, '#ffffff') >= 2.1 ? '#ffffff' : '#101214');
/** Akzent als Schriftfarbe auf dem Untergrund: so weit abdunkeln oder aufhellen, bis er lesbar ist. */
export function readable(accent, ground, dark) { let c = accent; for (let i = 0; i < 12 && contrast(c, ground) < 4; i++) c = mix(c, dark ? '#ffffff' : '#000000', 0.12); return c; }

export function applyTheme({ theme, accent }, root = document.documentElement) {
  const t = THEMES[theme] ?? THEMES.dunkel, a = /^#[0-9a-f]{6}$/i.test(accent ?? '') ? accent : ACCENTS.Türkis;
  for (const [k, v] of Object.entries(t.colors)) root.style.setProperty(`--${k}`, v);
  root.style.setProperty('--lamp', a); root.style.setProperty('--lamp-hi', mix(a, '#ffffff', 0.2)); root.style.setProperty('--lamp-ink', inkOn(a)); root.style.setProperty('--lamp-text', readable(a, t.colors.pane, t.dark));
  root.style.colorScheme = t.dark ? 'dark' : 'light';
  return { back: t.colors.deep, symbol: t.colors.soft };
}
