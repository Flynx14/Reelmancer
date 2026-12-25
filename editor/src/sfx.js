// Selbst berechnete Soundeffekte (48 kHz, mono). Jede Funktion liefert den Pegel zur Zeit t in Sekunden.
const TAU = 2 * Math.PI, sin = (f, t) => Math.sin(TAU * f * t);
const noise = () => Math.random() * 2 - 1;
export const SOUNDS = {
  whoosh: { name: 'Wusch', length: 0.7, make: () => { let y = 0; return (t) => { const e = Math.sin((Math.PI * t) / 0.7) ** 2; y += (noise() - y) * (0.04 + 0.4 * e); return y * e * 1.3; }; } },
  pop: { name: 'Plopp', length: 0.18, make: () => { let p = 0; return (t) => { p += (300 + 900 * t / 0.18) / 48000; return Math.sin(TAU * p) * Math.exp(-t * 22) * 0.9; }; } },
  click: { name: 'Klick', length: 0.08, make: () => (t) => (noise() * 0.5 + sin(2200, t)) * Math.exp(-t * 130) * 0.7 },
  ding: { name: 'Glocke', length: 1.6, make: () => (t) => (sin(1318, t) + 0.5 * sin(2637, t) * Math.exp(-t * 3) + 0.25 * sin(3951, t) * Math.exp(-t * 6)) * Math.exp(-t * 3) * 0.45 },
  boom: { name: 'Einschlag', length: 1.4, make: () => { let p = 0, y = 0; return (t) => { p += (38 + 90 * Math.exp(-t * 14)) / 48000; y += (noise() - y) * 0.08; return (Math.sin(TAU * p) * Math.exp(-t * 3) + y * Math.exp(-t * 9)) * 0.85; }; } },
  riser: { name: 'Anstieg', length: 2, make: () => { let p = 0, y = 0; return (t) => { p += (180 * 6 ** (t / 2)) / 48000; y += (noise() - y) * (0.05 + t * 0.2); return (Math.sin(TAU * p) * 0.35 + y * 0.6) * (t / 2) ** 2 * Math.min(1, (2 - t) * 60); }; } },
  heart: { name: 'Herzschlag', length: 1.7, make: () => (t) => [0, 0.26, 0.85, 1.11].reduce((s, a, i) => (t < a ? s : s + Math.sin(TAU * 52 * (t - a)) * Math.exp(-(t - a) * 17) * (i % 2 ? 0.65 : 0.95)), 0) },
  laser: { name: 'Laser', length: 0.4, make: () => { let p = 0; return (t) => { p += (1800 * Math.exp(-t * 9) + 120) / 48000; return (Math.sin(TAU * p) + 0.3 * Math.sign(Math.sin(TAU * p))) * Math.exp(-t * 7) * 0.5; }; } },
  coin: { name: 'Münze', length: 0.6, make: () => (t) => Math.sign(sin(t < 0.08 ? 988 : 1319, t)) * 0.22 * Math.exp(-Math.max(0, t - 0.08) * 7) },
  correct: { name: 'Richtig', length: 0.8, make: () => (t) => [523, 659, 784].reduce((s, f, i) => (t < i * 0.1 ? s : s + sin(f, t) * Math.exp(-(t - i * 0.1) * 6)), 0) * 0.3 },
  shutter: { name: 'Kamera', length: 0.25, make: () => (t) => noise() * (Math.exp(-t * 90) + (t > 0.11 ? Math.exp(-(t - 0.11) * 70) * 0.8 : 0)) * 0.6 },
  typing: { name: 'Tippen', length: 1.1, make: () => (t) => { const f = t % 0.13; return (noise() * 0.6 + sin(1400 + 500 * Math.floor(t / 0.13) % 700, f)) * Math.exp(-f * 170) * 0.5; } },
  clock: { name: 'Uhr', length: 2, make: () => (t) => { const f = t % 0.5; return (sin(Math.floor(t / 0.5) % 2 ? 1500 : 2100, f) + noise() * 0.3) * Math.exp(-f * 110) * 0.6; } },
  drumroll: { name: 'Trommelwirbel', length: 2, make: () => { let y = 0; return (t) => { const f = t % 0.055; y += (noise() - y) * 0.5; return (y * 0.8 + sin(185, f) * 0.6) * Math.exp(-f * 28) * (0.25 + t * 0.35); }; } },
  reverse: { name: 'Sog', length: 1.2, make: () => { let y = 0; return (t) => { y += (noise() - y) * 0.35; return y * Math.exp((t - 1.2) * 5) * 1.1; }; } },
  water: { name: 'Tropfen', length: 0.35, make: () => { let p = 0; return (t) => { p += (500 + 1500 * t) / 48000; return Math.sin(TAU * p) * Math.sin(Math.min(1, t * 60) * 1.57) * Math.exp(-t * 14) * 0.7; }; } },
  static: { name: 'Störung', length: 0.7, make: () => (t) => (Math.sin(t * 131) + Math.sin(t * 57) > 0.2 ? noise() * 0.35 : Math.sign(sin(90, t)) * 0.1) },
  error: { name: 'Falsch', length: 0.6, make: () => (t) => (t % 0.3 < 0.22 ? Math.sign(sin(150, t)) * 0.22 + sin(150, t) * 0.3 : 0) * Math.min(1, (0.6 - t) * 40) },
};
export function renderSound(type) {
  const { length, make } = SOUNDS[type], f = make(), out = new Float32Array(Math.round(length * 48000));
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, f(i / 48000)));
  const fade = 240; for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}
