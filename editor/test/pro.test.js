import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/core/model.js';
import * as E from '../src/core/edit.js';
import { bodyBox, framing, toKeyframes } from '../src/core/person.js';
import { cutsFor, fillerWords, pickMoments, repeatedWords } from '../src/core/words.js';
import { audioLag, loudestCamera, makeMulticam, switchCamera } from '../src/core/multicam.js';
import { autoAdjust, matchCurves, spread } from '../src/core/match.js';
import { PitchShifter, SoundChain, VoiceSplit, soundNeeds } from '../src/core/voice.js';

const S = M.US, W = 256;
const words = (text, step = 0.4) => text.split(' ').map((t, i) => ({ text: t, start: i * step, end: i * step + 0.3 }));
const video = (id, sec) => ({ id, kind: 'video', name: id, path: `C:/${id}.mp4`, duration: sec * S, width: 1920, height: 1080, hasAudio: true });
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const energy = (d, from = 0) => Math.sqrt(d.slice(from).reduce((s, v) => s + v * v, 0) / (d.length - from));

test('Lage der Person: Mitte, Kopf und leeres Bild', () => {
  const m = new Float32Array(W * W), dot = (x, y) => { m[y * W + x] = 1; };
  for (let y = 40; y < 80; y++) for (let x = 0; x < W; x++) if ((x - 160) ** 2 + (y - 60) ** 2 < 400) dot(x, y);
  for (let y = 80; y < 92; y++) for (let x = 152; x < 168; x++) dot(x, y);
  for (let y = 92; y < 220; y++) for (let x = 120; x < 200; x++) dot(x, y);
  const b = bodyBox(m, W); assert.ok(Math.abs(b.x - 160 / 256) < 0.02 && Math.abs(b.headX - 160 / 256) < 0.02, JSON.stringify(b));
  assert.ok(Math.abs(b.top - 40 / 256) < 0.02 && Math.abs(b.bottom - 220 / 256) < 0.02); assert.ok(Math.abs(b.headY - 62 / 256) < 0.05 && b.headR > 0.05 && b.headR < 0.12, JSON.stringify(b));
  assert.equal(bodyBox(new Float32Array(W * W), W), null);
});

test('Bildausschnitt folgt, deckt die Leinwand und springt am Schnitt', () => {
  const canvas = { width: 1080, height: 1920 }, material = { width: 1920, height: 1080 }, track = Array.from({ length: 41 }, (_, i) => [i * 0.1 * S, i < 20 ? 0.3 : 0.7, 0.5, 0.5]), line = framing(track, { canvas, material, cuts: [2 * S] });
  const cover = canvas.height / (material.height * (canvas.width / material.width)); assert.ok(line.every((p) => Math.abs(p[3] - cover) < 1e-6));
  assert.ok(line[5][1] > 0 && line[35][1] < 0); const wide = canvas.width * cover; for (const [, x] of framing([[0, 0, 0.5, 0], [S, 1, 0.5, 0]], { canvas, material })) assert.ok(Math.abs(x * canvas.width / 2) <= (wide - canvas.width) / 2 + 1e-6);
  const k = toKeyframes(line, [2 * S]); assert.ok(k.x.length <= 6, k.x.length); assert.ok(k.x.some((p) => p.ease === 'hold' && p.time < 2 * S)); assert.ok(k.x.every((p, i) => !i || p.time > k.x[i - 1].time));
});

test('Füllwörter hängen an der Sprache, Wiederholungen werden erkannt', () => {
  assert.deepEqual(fillerWords(words('Ähm, er geht um das Haus'), 'german'), [0]); assert.deepEqual(fillerWords(words('Um, you know it works'), 'english'), [0, 1, 2]);
  assert.deepEqual(repeatedWords(words('ich will ich will heute los los')), [0, 1, 5]); assert.deepEqual(repeatedWords(words('das ist gut')), []);
});

test('Schnitte aus Wörtern und Pausen überlappen nicht', () => {
  const w = [{ text: 'a', start: 1, end: 1.3 }, { text: 'äh', start: 1.5, end: 1.8 }, { text: 'b', start: 4, end: 4.3 }], c = cutsFor(w, [1], { pause: 0.6, from: 0, to: 6 });
  assert.ok(c.every(([a, b], i) => b > a && (!i || a > c[i - 1][1])), JSON.stringify(c)); const gone = (t) => c.some(([a, b]) => t > a && t < b);
  assert.ok(gone(1.65) && gone(3) && gone(5.5) && gone(0.3)); assert.ok(!gone(1.15) && !gone(4.15), JSON.stringify(c)); assert.deepEqual(cutsFor(w, [], {}), []);
});

test('Lebhafte Stellen werden gefunden und überlappen nicht', () => {
  const peaks = Float32Array.from({ length: 50 * 120 }, (_, i) => { const t = i / 50; return (t > 40 && t < 50) || (t > 90 && t < 100) ? 0.8 * (0.6 + 0.4 * Math.sin(i)) : 0.05; }), m = pickMoments(peaks, { length: 15, count: 2 });
  assert.equal(m.length, 2); assert.ok(m[0][0] < 48 && m[0][1] > 42 && m[1][0] < 98 && m[1][1] > 92, JSON.stringify(m)); assert.ok(m[1][0] >= m[0][1]); assert.deepEqual(pickMoments(peaks.slice(0, 500), { length: 30 }), [[0, 10]]);
});

test('Mehrkamera: Versatz, Aufbau und Wechsel', () => {
  const base = Float32Array.from({ length: 2000 }, () => (rnd() > 0.93 ? rnd() : 0.02)), a = base.slice(100, 1500), b = Float32Array.from(base.slice(0, 1600), (v) => v * 0.5 + rnd() * 0.01), { lag, score } = audioLag(a, b);
  assert.ok(Math.abs(lag - 2) < 0.03, lag); assert.ok(score > 0.5, score);
  const p = M.createProject(), ids = [video('a', 28), video('b', 32)].map((m) => E.addClip(p, E.addMaterial(p, m)).id), cam = makeMulticam(p, ids, [0, 2]); assert.ok(cam); assert.deepEqual(M.validateProject(p), []);
  assert.equal(cam.cam.angles.length, 2); assert.equal(M.mainTrack(p).segments.length, 1); assert.equal(p.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.segments).length, 1);
  const before = M.toSourceTime(cam, cam.start + 5 * S), right = switchCamera(p, cam.id, cam.start + 5 * S, 1); assert.equal(right.materialId, 'b'); assert.equal(right.sourceStart, before + 2 * S); assert.equal(M.mainTrack(p).segments.length, 2); assert.deepEqual(M.validateProject(p), []);
  const loud = [0, 1].map((k) => Float32Array.from({ length: 1000 }, (_, i) => ((i < 500) === (k === 0) ? 0.7 : 0.05))), cuts = loudestCamera(loud, [0, 0], 0, 20); assert.deepEqual(cuts.map((c) => c[1]), [0, 1]); assert.ok(Math.abs(cuts[1][0] - 10) < 1.1);
});

test('Farbabgleich nähert die Verteilung an, Ausgleich hellt Dunkles auf', () => {
  const pic = (f) => { const d = new Uint8ClampedArray(4000); for (let i = 0; i < 1000; i++) { const v = i / 999; [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]] = f(v).map((x) => x * 255); d[i * 4 + 3] = 255; } return d; }, dark = spread(pic((v) => [v * 0.5, v * 0.5, v * 0.6])), warm = spread(pic((v) => [v, v * 0.8, v * 0.6])), c = matchCurves(dark, warm);
  for (const k of ['r', 'g', 'b']) assert.ok(c[k].every(([x, y], i) => x >= 0 && x <= 1 && y >= 0 && y <= 1 && (!i || (x > c[k][i - 1][0] && y >= c[k][i - 1][1]))), JSON.stringify(c[k])); assert.ok(c.r.find(([x]) => x > 0.25 && x < 0.35)[1] > 0.5, JSON.stringify(c.r));
  assert.ok(autoAdjust(pic((v) => [v * 0.4, v * 0.4, v * 0.4])).brightness > 0.1); assert.ok(autoAdjust(pic((v) => [v, v * 0.8, v * 0.6])).temperature < 0);
});

test('Tonhöhe ändert sich um die eingestellten Halbtöne', () => {
  const n = 48000, tone = Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5), [out] = new PitchShifter(12).process([tone, tone]), power = (f) => { let a = 0, b = 0; for (let i = 8000; i < n; i++) { a += out[i] * Math.cos((2 * Math.PI * f * i) / 48000); b += out[i] * Math.sin((2 * Math.PI * f * i) / 48000); } return Math.hypot(a, b); };
  const near = Math.max(...[-40, -20, 0, 20, 40].map((d) => power(880 + d))); assert.ok(near > 5 * power(440), `${near} gegen ${power(440)}`); assert.ok(energy(out, 8000) > 0.2 && energy(out, 8000) < 0.45);
});

test('Stimme trennen: Mitte bleibt, breite Musik geht zurück', () => {
  const n = 96000, voice = Float32Array.from({ length: n }, (_, i) => (i % 14400 < 7200 ? Math.sin((2 * Math.PI * 600 * i) / 48000) * 0.3 : 0)), l = Float32Array.from({ length: n }, () => (rnd() - 0.5) * 0.3), r = Float32Array.from({ length: n }, () => (rnd() - 0.5) * 0.3);
  const run = (keep, a, b) => energy(new VoiceSplit(keep).process([a, b])[0], 48000), mix = [voice.map((v, i) => v + l[i]), voice.map((v, i) => v + r[i])];
  assert.ok(run('voice', l, r) < 0.35 * energy(l), `${run('voice', l, r) / energy(l)}`); assert.ok(run('music', l, r) > 0.7 * energy(l)); assert.ok(run('voice', ...mix) > 0.5 * energy(voice), `${run('voice', ...mix) / energy(voice)}`);
  assert.equal(soundNeeds({ denoise: 0, split: '', pitch: 0 }), null); const c = new SoundChain({ strength: 0, split: 'voice', pitch: 3 }); assert.equal(c.stages.length, 2); assert.ok(c.latency > 1200);
});
