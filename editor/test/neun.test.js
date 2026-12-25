// Tonreinigung, Tastenkürzel, Anordnung, Farben und Übersetzung ohne Fenster prüfen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundChain } from '../src/core/voice.js';
import { COMMANDS, Keymap, comboOf } from '../src/shortcuts.js';
import { DEFAULT, PRESETS, SLOTS, clean, swap } from '../src/layout.js';
import { ACCENTS, THEMES, contrast, inkOn } from '../src/theme.js';
import { glyphAt, TEXT_IN, TEXT_LOOP } from '../src/core/animation.js';
import { PATTERNS, WORDS } from '../src/english.js';
import { claudeBridge, zip } from '../main/claude.js';
import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const RATE = 48000, chain = (o) => new SoundChain({ profile: null, strength: 0, split: '', pitch: 0, hum: 0, gate: 0, deess: 0, dry: 0, ...o }, RATE);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const make = (sec, fn) => Float32Array.from({ length: sec * RATE }, (_, i) => fn(i / RATE, i));
const run = (c, d) => { const out = new Float32Array(d.length); for (let i = 0; i + 128 <= d.length; i += 128) out.set(c.process([d.slice(i, i + 128), d.slice(i, i + 128)])[0], i); return out; };
const level = (d, a, b) => Math.sqrt(d.slice(a * RATE, b * RATE).reduce((s, v) => s + v * v, 0) / ((b - a) * RATE));
const tone = (d, f, a, b) => { let s = 0, c = 0; const n = (b - a) * RATE; for (let i = 0; i < n; i++) { const v = d[i + a * RATE], w = (2 * Math.PI * f * i) / RATE; s += v * Math.sin(w); c += v * Math.cos(w); } return (2 * Math.hypot(s, c)) / n; };

test('Netzbrummen verschwindet, die Stimme bleibt', () => {
  const out = run(chain({ hum: 50 }), make(3, (t) => 0.2 * Math.sin(100 * Math.PI * t) + 0.1 * Math.sin(200 * Math.PI * t) + 0.3 * Math.sin(2 * Math.PI * 1000 * t)));
  assert.ok(tone(out, 50, 1, 3) < 0.01, `50 Hz: ${tone(out, 50, 1, 3)}`); assert.ok(tone(out, 100, 1, 3) < 0.01); assert.ok(Math.abs(tone(out, 1000, 1, 3) - 0.3) < 0.01);
});
test('Gate macht Pausen still und lässt Lautes durch', () => {
  const out = run(chain({ gate: 0.6 }), make(4, (t) => (t < 1.5 || t > 3 ? 0.3 * Math.sin(2 * Math.PI * 300 * t) : 0.003 * rnd())));
  assert.ok(level(out, 0.5, 1.4) > 0.2); assert.ok(level(out, 2.4, 2.9) < 0.0005, `Pause: ${level(out, 2.4, 2.9)}`); assert.ok(level(out, 3.2, 3.9) > 0.2);
});
test('Zischlaute werden leiser, Vokale nicht', () => {
  const hiss = make(2, () => rnd() * 0.2).map((v, i, a) => v - (a[i - 1] ?? 0)), s = run(chain({ deess: 0.8 }), hiss), vowel = make(2, (t) => 0.3 * Math.sin(2 * Math.PI * 220 * t) + 0.1 * Math.sin(2 * Math.PI * 880 * t)), v = run(chain({ deess: 0.8 }), vowel);
  assert.ok(level(s, 0.5, 2) < 0.7 * level(hiss, 0.5, 2), `${level(s, 0.5, 2)} von ${level(hiss, 0.5, 2)}`); assert.ok(Math.abs(level(v, 0.5, 2) / level(vowel, 0.5, 2) - 1) < 0.03);
});
test('Raumhall klingt kürzer aus', () => {
  // Kurze Klangstöße mit langem Nachhall
  const burst = (t) => { const x = t % 1; return x < 0.15 ? 1 : 0.5 * Math.exp(-(x - 0.15) * 6); }, wet = make(4, (t) => burst(t) * 0.3 * rnd()), out = run(chain({ dry: 0.9 }), wet);
  const tail = level(out, 2.45, 2.8) / level(wet, 2.45, 2.8), hit = level(out, 2.05, 2.15) / level(wet, 2.05, 2.15); assert.ok(tail < 0.75 * hit, `Nachhall ${tail.toFixed(2)}, Anschlag ${hit.toFixed(2)}`);
});
test('Tastenkürzel lassen sich ändern, doppelte wandern', () => {
  const k = new Keymap(); for (const [id, [, , list]] of Object.entries(COMMANDS)) for (const c of list) assert.equal(k.find(c), id, `${c} ist doppelt vergeben`);
  assert.equal(comboOf({ key: 'b', code: 'KeyB', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }), 'Ctrl+B');
  const before = k.find('Ctrl+D'), was = k.first('split'); assert.equal(before, 'duplicate'); assert.equal(k.replace('split', was, 'Ctrl+D'), 'duplicate'); assert.equal(k.find('Ctrl+D'), 'split'); assert.ok(!k.of('duplicate').includes('Ctrl+D'));
  assert.equal(new Keymap(JSON.parse(JSON.stringify(k.own))).find('Ctrl+D'), 'split'); k.reset(); assert.equal(k.find('Ctrl+D'), 'duplicate'); assert.deepEqual(k.own, {});
});
test('Jede Anordnung enthält alle vier Flächen genau einmal', () => {
  const all = (a) => SLOTS.map((s) => a[s]).sort().join(); for (const p of Object.values(PRESETS)) assert.equal(all(clean(p.layout ?? p.a ?? p[1] ?? p)), all(DEFAULT));
  const s = swap(DEFAULT, 'left', 'right'); assert.equal(s.left, DEFAULT.right); assert.equal(all(s), all(DEFAULT)); assert.equal(all(clean({ left: 'stage', middle: 'stage', right: 'quatsch' })), all(DEFAULT));
});
test('Schrift bleibt auf jeder Akzentfarbe lesbar', () => { for (const c of Object.values(ACCENTS)) assert.ok(contrast(c, inkOn(c)) >= 2.1, c); assert.equal(Object.keys(THEMES).length, 5); });
test('Buchstaben stehen nach dem Einblenden an ihrem Platz', () => {
  for (const type of Object.keys(TEXT_IN)) { const seg = { duration: 3e6, anim: { in: { type, duration: 1e6 }, out: null, loop: null } }; for (const i of [0, 4, 9]) { const g = glyphAt(seg, 1.5e6, i, 10, i > 4 ? 1 : 0, 2, i > 4 ? 1 : 0, 2); assert.ok(Math.abs(g.x) < 0.001 && Math.abs(g.y) < 0.001 && Math.abs(g.alpha - 1) < 0.001 && Math.abs(g.scale - 1) < 0.001 && !g.char, type); } }
  assert.ok(Object.keys(TEXT_LOOP).length >= 13);
});
test('Wörterbuch: keine leeren Einträge, keine deutschen Reste', () => {
  for (const [de, en] of Object.entries(WORDS)) { assert.ok(en?.trim(), `leer: ${de}`); assert.ok(!/[äöüß„]|\b(und|der|die|das|nicht|mit|für)\b/i.test(en.replace(/\bdie\b/g, '')), `deutsch: ${en}`); }
  for (const [re, to] of PATTERNS) assert.ok(re instanceof RegExp && (typeof to === 'string' || typeof to === 'function'));
});
test('Eigenes ZIP hat Verzeichnis und richtige Prüfsummen', () => { const z = zip([['a.txt', Buffer.from('hallo')], ['b/c.txt', Buffer.from('welt'.repeat(50))]]); assert.equal(z.readUInt32LE(0), 0x04034b50); assert.equal(z.readUInt32LE(z.length - 22), 0x06054b50); assert.equal(z.readUInt16LE(z.length - 12), 2); });

test('Falsches Kennwort und abgerissene Verbindungen stürzen den Editor nicht ab', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'claude-')), wrong = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), catcher = (e) => wrong.push(e.message); process.on('uncaughtException', catcher); process.on('unhandledRejection', catcher);
  let calls = 0; const b = claudeBridge({ userData: dir, root: dir, name: 'Test', version: '1', exe: '', exeArgs: [], media: {}, chooseFile: null, window: () => ({ isDestroyed: () => false, webContents: { send: (c, m) => { calls++; setTimeout(() => b.handlers['claude:answer']({ id: m.id, result: 1 }), 150); } } }) });
  try {
    await b.handlers['claude:set'](true); const c = JSON.parse(await fsp.readFile(path.join(dir, 'claude.json'), 'utf8')), open = () => new Promise((r) => { const s = net.connect(c.pipe, () => r(s)); s.on('error', () => {}); }), line = (o) => JSON.stringify(o) + '\n';
    const bad = await open(); let said = ''; bad.on('data', (d) => { said += d; }); bad.write(line({ token: 'falsch' }) + line({ token: c.token }) + line({ id: 1, tool: 'x' })); await wait(150); assert.equal(said, line({ ok: false })); assert.equal(calls, 0);
    const cut = await open(); cut.write(line({ token: c.token }) + line({ id: 1, tool: 'x' })); await wait(50); cut.destroy(); await wait(250); assert.equal(calls, 1);
    const ended = await open(); ended.end(line({ token: c.token }) + line({ id: 1, tool: 'x' })); await wait(300);
    const good = await open(); let heard = ''; good.on('data', (d) => { heard += d; }); good.write(line({ token: c.token }) + line({ id: 7, tool: 'x' })); await wait(300); assert.match(heard, /"id":7,"result":1/); good.destroy();
    assert.deepEqual(wrong, []);
  } finally { await b.stop(); process.off('uncaughtException', catcher); process.off('unhandledRejection', catcher); await fsp.rm(dir, { recursive: true, force: true }); }
});
