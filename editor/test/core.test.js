import test from 'node:test';
import { speechParts, toCues } from '../src/core/captions.js';
import { LOCAL_SIZES, buildArgs, findModel, pickDevice, readProgress } from '../main/bilder-lokal.js';
import { SIZES, imageUrl, readAnswer } from '../main/bilder.js';
import { parseBoard } from '../main/soundboard.js';
import assert from 'node:assert/strict';
import * as M from '../src/core/model.js';
import * as E from '../src/core/edit.js';
import * as K from '../src/core/keyframes.js';
import { evalCurve, parseCube } from '../src/core/color.js';
import { SpectralGate, LATENCY, fft } from '../src/core/denoise.js';
import { animationAt } from '../src/core/animation.js';
import { importCapCutDraft } from '../src/core/capcut-import.js';

const S = M.US;
const video = (id, sec = 10) => ({ id, kind: 'video', name: id, path: `C:/${id}.mp4`, duration: sec * S, width: 1920, height: 1080, hasAudio: true });
function project(n = 3) {
  const p = M.createProject('Test');
  const segs = [];
  for (let i = 0; i < n; i++) segs.push(E.addClip(p, E.addMaterial(p, video('v' + i))));
  return { p, segs };
}
const ok = (p) => assert.deepEqual(M.validateProject(p), []);
const starts = (p) => M.mainTrack(p).segments.map((s) => s.start / S);

test('Hauptspur bleibt beim Hinzufügen, Löschen und Umordnen lückenlos', () => {
  const { p, segs } = project();
  assert.deepEqual(starts(p), [0, 10, 20]);
  E.moveSegment(p, segs[2].id, 0);
  assert.equal(M.mainTrack(p).segments[0].id, segs[2].id);
  E.removeSegment(p, segs[0].id);
  assert.deepEqual(starts(p), [0, 10]);
  ok(p);
});

test('Teilen erhält Quellzeit und Gesamtdauer, auch bei Tempo 2x', () => {
  const { p, segs } = project(1);
  E.setSpeed(p, segs[0].id, 2);
  assert.equal(segs[0].duration, 5 * S);
  const right = E.splitSegment(p, segs[0].id, 2 * S);
  assert.equal(right.sourceStart, 4 * S);
  assert.equal(segs[0].duration + right.duration, 5 * S);
  assert.notEqual(right.id, segs[0].id);
  assert.equal(E.splitSegment(p, right.id, right.start), null);
  ok(p);
});

test('Trimmen respektiert Quellgrenzen und Nachbarn', () => {
  const { p, segs } = project(2);
  E.trimSegment(p, segs[0].id, 'start', 3 * S);
  assert.deepEqual([segs[0].sourceStart, segs[0].duration, segs[1].start], [3 * S, 7 * S, 7 * S]);
  E.trimSegment(p, segs[0].id, 'start', -9 * S);
  assert.deepEqual([segs[0].sourceStart, segs[0].duration], [0, 10 * S]);
  E.trimSegment(p, segs[0].id, 'end', 5 * S);
  assert.equal(segs[0].duration, 10 * S);
  const a = E.addText(p, 0), b = E.addText(p, 4 * S);
  assert.equal(M.findSegment(p, a.id).track, M.findSegment(p, b.id).track);
  E.trimSegment(p, a.id, 'end', 9 * S);
  assert.equal(M.segEnd(a), 4 * S);
  ok(p);
});

test('Überlappende Segmente bekommen eine eigene Spur, Lücken bleiben', () => {
  const { p } = project(1);
  const a = E.addText(p, 0), b = E.addText(p, S);
  assert.notEqual(M.findSegment(p, a.id).track.id, M.findSegment(p, b.id).track.id);
  E.moveSegment(p, a.id, 8 * S);
  assert.equal(a.start, 8 * S);
  const pip = E.addClip(p, p.materials.v0, { overlay: true, start: 2 * S });
  assert.equal(pip.start, 2 * S);
  E.moveSegment(p, pip.id, 0, M.mainTrack(p).id);
  assert.equal(M.mainTrack(p).segments[0].id, pip.id);
  ok(p);
});

test('Falsche Spurart und gesperrte Ziele werden abgelehnt', () => {
  const { p } = project(1);
  const a = E.addText(p, 0);
  E.moveSegment(p, a.id, 2 * S, M.mainTrack(p).id);
  assert.equal(M.findSegment(p, a.id).track.kind, 'text');
  ok(p);
});

test('Ton lösen lässt die Lautstärke erhalten und stellt das Video stumm', () => {
  const { p, segs } = project(1);
  segs[0].volume = 0.5;
  const audio = E.detachAudio(p, segs[0].id);
  assert.equal(audio.volume, 0.5);
  assert.equal(segs[0].volume, 0);
  assert.equal(E.detachAudio(p, segs[0].id), null);
  ok(p);
});

test('Keyframes: Interpolation, Easing und Teilen ohne Sprung', () => {
  const s = M.createSegment('video', { duration: 4 * S });
  K.setKeyframe(s, 'scale', 0, 1);
  K.setKeyframe(s, 'scale', 4 * S, 2);
  assert.equal(K.valueAt(s, 'scale', 2 * S), 1.5);
  assert.equal(K.valueAt(s, 'x', 2 * S), 0);
  const [l, r] = K.splitKeyframes(s, S);
  assert.equal(l.scale.at(-1).value, 1.25);
  assert.equal(r.scale[0].value, 1.25);
  assert.equal(r.scale.at(-1).time, 3 * S);
  assert.ok(Math.abs(K.bezier(0.42, 0, 0.58, 1, 0.5) - 0.5) < 1e-6);
});

test('Übergang läuft mittig über die Schnittkante', () => {
  const { p, segs } = project(2);
  assert.equal(E.setTransition(p, segs[1].id, 'dissolve'), false);
  assert.ok(E.setTransition(p, segs[0].id, 'dissolve', S));
  const tr = M.activeTransition(M.mainTrack(p), 10 * S);
  assert.equal(tr.progress, 0.5);
  assert.equal(M.activeTransition(M.mainTrack(p), 10.6 * S), null);
});

test('Rückgängig und Wiederholen, Ziehbewegungen werden zusammengefasst', () => {
  const h = new E.History(M.createProject());
  h.apply((p) => E.addMaterial(p, video('a')));
  const id = h.apply((p) => E.addText(p, 0)).id;
  for (let i = 1; i <= 5; i++) h.apply((p) => E.moveSegment(p, id, i * S), 'drag');
  assert.equal(M.findSegment(h.project, id).segment.start, 5 * S);
  h.undo();
  assert.equal(M.findSegment(h.project, id).segment.start, 0);
  h.redo();
  assert.equal(M.findSegment(h.project, id).segment.start, 5 * S);
  h.apply(() => {});
  assert.equal(h.past.length, 3);
});

test('Einrasten', () => {
  const { p } = project(2);
  assert.equal(E.snapTime(p, 10.05 * S, 0.1 * S), 10 * S);
  assert.equal(E.snapTime(p, 10.5 * S, 0.1 * S), 10.5 * S);
});

test('Zufällige Bearbeitungen verletzen nie die Regeln des Modells', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const { p } = project(4);
  for (let i = 0; i < 4000; i++) {
    const all = p.tracks.flatMap((t) => t.segments);
    const s = all[rnd(all.length || 1)];
    const t = rnd(40 * S);
    switch (rnd(9)) {
      case 0: if (all.length < 40) E.addText(p, t); break;
      case 1: if (all.length < 40) E.addClip(p, p.materials['v' + rnd(4)], { start: t, overlay: rnd(2) === 1 }); break;
      case 2: s && E.moveSegment(p, s.id, t, p.tracks[rnd(p.tracks.length)].id); break;
      case 3: s && E.trimSegment(p, s.id, rnd(2) ? 'start' : 'end', rnd(6 * S) - 3 * S); break;
      case 4: s && E.splitSegment(p, s.id, s.start + rnd(s.duration)); break;
      case 5: s && all.length > 5 && E.removeSegment(p, s.id); break;
      case 6: s && E.setSpeed(p, s.id, [0.5, 1, 1.7, 3][rnd(4)]); break;
      case 7: s && E.duplicateSegment(p, s.id); break;
      case 8: s && E.detachAudio(p, s.id); break;
    }
    const errors = M.validateProject(p);
    assert.deepEqual(errors, [], `Schritt ${i}`);
    for (const x of p.tracks.flatMap((q) => q.segments)) {
      if (x.kind !== 'video' && x.kind !== 'audio') continue;
      assert.ok(x.sourceStart >= 0 && x.sourceStart + M.sourceSpan(x) <= p.materials[x.materialId].duration + 200, `Quellbereich, Schritt ${i}`);
    }
  }
});

test('CapCut-Entwurf: Clips, Text, Ton und Tempo werden übernommen, Unbekanntes gemeldet', () => {
  const draft = {
    fps: 30, canvas_config: { width: 1080, height: 1920 },
    materials: {
      videos: [{ id: 'm1', type: 'video', path: 'C:/a.mp4', material_name: 'a.mp4', duration: 8 * S, width: 1080, height: 1920, has_audio: true }],
      audios: [{ id: 'm2', path: 'C:/b.mp3', name: 'b', duration: 20 * S }],
      texts: [{ id: 'm3', content: JSON.stringify({ text: 'Hallo' }), text_color: '#ff0000' }],
      speeds: [{ id: 'sp', speed: 2 }],
    },
    tracks: [
      { type: 'video', segments: [{ material_id: 'm1', target_timerange: { start: 0, duration: 4 * S }, source_timerange: { start: 0, duration: 8 * S }, speed: 2, volume: 1, clip: { alpha: 0.5, scale: { x: 1.2, y: 1.2 }, rotation: 10, transform: { x: 0.1, y: 0.2 }, flip: {} } }] },
      { type: 'audio', segments: [{ material_id: 'm2', target_timerange: { start: S, duration: 2 * S }, source_timerange: { start: 0, duration: 2 * S }, speed: 1, volume: 0.3 }] },
      { type: 'text', segments: [{ material_id: 'm3', target_timerange: { start: 0, duration: S }, clip: { transform: { x: 0, y: -0.7 }, scale: { x: 1, y: 1 } } }] },
      { type: 'effect', segments: [{ material_id: 'zz', target_timerange: { start: 0, duration: S } }] },
    ],
  };
  const { project: p, skipped } = importCapCutDraft(draft, 'Import');
  ok(p);
  const [v] = M.mainTrack(p).segments;
  assert.deepEqual([v.speed, v.opacity, v.transform.scale, v.transform.y], [2, 0.5, 1.2, 0.2]);
  assert.equal(p.tracks.find((t) => t.kind === 'text').segments[0].text, 'Hallo');
  assert.equal(p.tracks.find((t) => t.kind === 'audio').segments[0].volume, 0.3);
  assert.deepEqual(skipped, { effect: 1 });
});

test('Tempo ohne Tonhöhenänderung hält Frequenz, Länge und Pegel', async () => {
  const { Stretcher } = await import('../src/core/stretch.js');
  const read = async (from, n) => { const c = Float32Array.from({ length: n }, (_, i) => (from + i < 0 ? 0 : 0.5 * Math.sin((2 * Math.PI * 440 * (from + i)) / 48000))); return [c, c.slice()]; };
  for (const speed of [0.5, 0.8, 1.5, 2, 4]) {
    const s = new Stretcher({ read, start: 4800, speed }), out = new Float32Array(96000);
    for (let i = 0; i < 96000; i += 9600) out.set((await s.pull(9600))[0], i); // in Stücken wie beim Export
    let n = 0, low = 1;
    for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 && out[i] >= 0) n++;
    for (let i = 4800; i + 480 < out.length; i += 480) low = Math.min(low, Math.max(...out.subarray(i, i + 480)));
    assert.ok(Math.abs(n / 2 - 440) < 3, `${speed}x: ${n / 2} Hz`);
    assert.ok(low > 0.4, `${speed}x: Pegel fällt auf ${low}`);
  }
});

test('SRT wird mit Zeiten in Mikrosekunden gelesen', async () => {
  const { parseSrt } = await import('../src/core/srt.js');
  assert.deepEqual(parseSrt('1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hallo</i>\r\nWelt\r\n\r\n2\r\nkaputt\r\n'), [{ start: 1_500_000, duration: 1_500_000, text: 'Hallo\nWelt' }]);
});

test('Tempokurve: gleiche Gesamtlänge, stetig, Teilen erhält die Quellzeit', () => {
  const { p, segs } = project(1), s = segs[0];
  s.curve = [[0, 3], [0.5, 0.5], [1, 2]];
  assert.equal(M.toSourceTime(s, 0), 0); assert.equal(M.toSourceTime(s, s.duration), 10 * S);
  const times = [1, 3.3, 5, 7.7, 9.5].map((x) => x * S), before = times.map((x) => M.toSourceTime(s, x));
  E.splitSegment(p, s.id, 4.2 * S); ok(p);
  const after = times.map((x) => M.toSourceTime(M.mainTrack(p).segments.find((q) => x >= q.start && x < M.segEnd(q)), x));
  before.forEach((v, i) => assert.ok(Math.abs(v - after[i]) < 2000, `${v} / ${after[i]}`));
});
test('Rückwärts: Teilen und Kürzen zeigen weiter dieselben Quellbilder', () => {
  const { p, segs } = project(1), s = segs[0];
  s.reverse = true; assert.equal(M.toSourceTime(s, 0), 10 * S);
  const right = E.splitSegment(p, s.id, 4 * S);
  assert.equal(M.toSourceTime(s, S), 9 * S); assert.equal(M.toSourceTime(right, 5 * S), 5 * S);
  E.trimSegment(p, right.id, 'start', S); assert.equal(M.toSourceTime(right, right.start), 5 * S);
  E.trimSegment(p, s.id, 'end', -S); assert.equal(M.toSourceTime(s, 2 * S), 8 * S); ok(p);
});
test('Stille schneiden, Marken umrechnen, Einfügen und Standbild', () => {
  const { p, segs } = project(1), s = segs[0], peaks = Float32Array.from({ length: 501 }, (_, i) => (i < 50 || (i > 200 && i < 300) || i >= 450 ? 0 : 0.5));
  const ranges = E.silentRanges(peaks, s); assert.equal(ranges.length, 3); assert.equal(E.cutRanges(p, s.id, ranges), 3); ok(p);
  assert.ok(Math.abs(M.projectDuration(p) - 6.4 * S) < 0.1 * S, String(M.projectDuration(p) / S));
  const q = project(1), c = q.segs[0]; E.setSpeed(q.p, c.id, 2); assert.ok(Math.abs(E.sourceToTimeline(c, [4 * S])[0] - 2 * S) <= 1);
  c.reverse = true; assert.ok(Math.abs(E.sourceToTimeline(c, [4 * S])[0] - 3 * S) <= 1);
  c.reverse = false; E.insertStill(q.p, c.id, 2 * S, E.addMaterial(q.p, { id: 'i', kind: 'image', path: 'i.png', name: 'i', duration: 0 })); assert.deepEqual(starts(q.p), [0, 2, 4]); ok(q.p);
  E.pasteSegment(q.p, { segment: c, main: true, kind: 'video' }, 99 * S); assert.equal(M.mainTrack(q.p).segments.length, 4); ok(q.p);
});
test('Farbkurve schwingt nicht über, LUT-Dateien werden geprüft', () => {
  const pts = [[0, 0], [0.4, 0.9], [0.6, 0.92], [1, 1]];
  let prev = 0; for (let i = 0; i <= 100; i++) { const v = evalCurve(pts, i / 100); assert.ok(v >= prev - 1e-9 && v <= 1 + 1e-9); prev = v; }
  const good = 'LUT_3D_SIZE 2\n' + Array(8).fill('0 0.5 1').join('\n'); assert.deepEqual([...parseCube(good).data.slice(0, 4)], [0, 128, 255, 255]);
  assert.throws(() => parseCube('LUT_3D_SIZE 2\n0 0 0')); assert.throws(() => parseCube('Quatsch'));
});
test('Rauschminderung ohne Rauschprofil gibt den Ton nur verzögert zurück', () => {
  const n = 9600, x = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.07) * 0.5), g = new SpectralGate(new Float32Array(513), 1), [l] = g.process([x, x]);
  for (let i = LATENCY + 1024; i < n; i++) assert.ok(Math.abs(l[i] - x[i - LATENCY]) < 1e-4, `${i}`);
  const re = Float64Array.from({ length: 1024 }, () => Math.random()), im = new Float64Array(1024), was = re.slice(); fft(re, im); fft(re, im, true); assert.ok(re.every((v, i) => Math.abs(v - was[i]) < 1e-9));
});
test('Animation ist in der Mitte neutral und am Rand unsichtbar', () => {
  const s = M.createSegment('image', { anim: { in: { type: 'fade', duration: S }, out: { type: 'left', duration: S }, loop: null } });
  assert.equal(animationAt(s, 0).alpha, 0); assert.deepEqual(animationAt(s, 1.5 * S), { x: 0, y: 0, scale: 1, rotation: 0, alpha: 1, blur: 0, reveal: 1, sx: 1, sy: 1 }); assert.ok(animationAt(s, 2.9 * S).x < -1);
});

test('Ohne Magnet bleiben Lücken auf der Hauptspur, mit Magnet schließen sie sich', () => {
  const p = M.createProject(), m = { id: 'v', kind: 'video', duration: 4 * M.US, path: 'v', hasAudio: false }; E.addMaterial(p, m);
  const [a, b, c] = [0, 1, 2].map(() => E.addClip(p, m));
  p.magnet = false; E.removeSegment(p, b.id);
  assert.deepEqual([a.start, c.start], [0, 8 * M.US]); assert.deepEqual(M.validateProject(p), []);
  E.trimSegment(p, c.id, 'start', M.US); assert.equal(c.start, 9 * M.US);
  E.moveSegment(p, c.id, 5 * M.US); assert.equal(c.start, 5 * M.US);
  const d = E.addClip(p, m, { start: 2 * M.US }); assert.deepEqual(M.validateProject(p), []); assert.ok(d.start >= M.segEnd(a) || a.start >= M.segEnd(d));
  assert.equal(E.setTransition(p, M.mainTrack(p).segments.at(-1).id, 'dissolve'), false);
  p.magnet = true; E.packMain(p); assert.equal(M.projectDuration(p), 11 * M.US); assert.deepEqual(M.validateProject(p), []);
});
test('Verknüpfung nimmt Text und Ton mit dem Hauptspur-Clip mit', () => {
  const p = M.createProject(), m = { id: 'v', kind: 'video', duration: 4 * M.US, path: 'v', hasAudio: false }; E.addMaterial(p, m);
  const a = E.addClip(p, m), b = E.addClip(p, m), x = E.addText(p, 5 * M.US), first = E.addText(p, 0);
  E.withLinkage(p, (q) => E.trimSegment(q, a.id, 'end', -2 * M.US));
  assert.equal(b.start, 2 * M.US); assert.equal(M.findSegment(p, x.id).segment.start, 3 * M.US); assert.equal(first.start, 0);
  E.withLinkage(p, (q) => E.moveSegment(q, x.id, 6 * M.US)); assert.equal(M.findSegment(p, x.id).segment.start, 6 * M.US);
  E.withLinkage(p, (q) => E.moveSegment(q, b.id, 0)); assert.equal(M.findSegment(p, first.id).segment.start, 4 * M.US);
  assert.deepEqual(M.validateProject(p), []);
});

test('Untertitel: Wörter werden zu ausgewogenen Zeilen, Pausen und Satzenden trennen', () => {
  const words = (text, from, step = 0.4) => text.split(' ').map((t, i) => ({ text: ' ' + t, start: from + i * step, end: from + i * step + 0.3 }));
  const cues = toCues([...words('Heute zeige ich euch meinen neuen Garten.', 1), ...words('Dort wachsen', 4), ...words('Tomaten', 7)]);
  assert.deepEqual(cues.map((c) => c.text), ['Heute zeige ich euch', 'meinen neuen Garten.', 'Dort wachsen', 'Tomaten']);
  assert.ok(cues.every((c, i) => c.words.length === c.text.split(' ').length && (!i || cues[i - 1].start + cues[i - 1].duration <= c.start)));
  assert.equal(toCues([{ text: ' Hallo', start: 0, end: 0.4 }, { text: '!', start: 0.4, end: 0.5 }])[0].text, 'Hallo!'); assert.deepEqual(toCues([]), []);
});
test('Sprachstücke: höchstens 28 Sekunden, Schnitt in der Pause, Stille fällt weg', () => {
  const d = new Float32Array(16000 * 70); for (let i = 0; i < d.length; i++) { const s = i / 16000; if (s < 40 && !(s > 20 && s < 20.5)) d[i] = 0.3 * Math.sin(i / 5); }
  const parts = speechParts(d); assert.ok(parts.every(([a, b]) => b - a <= 28 * 16000 && b > a)); assert.ok(Math.abs(parts[0][1] / 16000 - 20.25) < 0.3); assert.ok(parts.at(-1)[1] <= 16000 * 69 && parts.at(-1)[0] < 16000 * 40);
});
test('Soundboard: Listenseite wird gelesen, fremde Adressen fallen weg', () => {
  const item = (file, name) => `<div class="instant"><div class="circle small-button-background" style="background-color:#00FF00;"></div><button class="small-button" onclick="play('${file}', 'loader-1', 'x-1')" title="Play"></button><a href="/en/instant/x-1/" class="instant-link link-secondary">${name}</a></div>`;
  assert.deepEqual(parseBoard(item('/media/sounds/a.mp3', 'Tom &amp; &#x27;Co&#39;') + item('https://example.org/b.mp3', 'fremd') + item('/media/sounds/../../x.mp3', 'raus') + item('/media/sounds/c.exe', 'Programm')), [{ file: '/media/sounds/a.mp3', name: "Tom & 'Co'", color: '#00FF00' }]);
});

test('KI-Bild: Adresse, Größen und Antworten des Dienstes', async () => {
  const u = new URL(imageUrl('rotes Auto? & #1/2', '9:16', 7)); assert.equal(u.hostname, 'image.pollinations.ai'); assert.equal(decodeURIComponent(u.pathname), '/prompt/rotes Auto? & #1/2'); assert.equal(u.searchParams.get('height'), '1024'); assert.equal(u.searchParams.get('safe'), 'true');
  for (const [w, h] of Object.values(SIZES)) assert.ok(w * h <= 768 * 768);
  assert.deepEqual(await readAnswer(new Response('', { status: 402, headers: { 'retry-after': '12' } })), { wait: 12 }); assert.deepEqual(await readAnswer(new Response('', { status: 429 })), { wait: 45 });
  await assert.rejects(readAnswer(new Response('', { status: 400 })), /abgelehnt/); await assert.rejects(readAnswer(new Response('<html>', { headers: { 'content-type': 'text/html' } })), /kein Bild/);
  assert.equal((await readAnswer(new Response('x', { headers: { 'content-type': 'image/jpeg' } }))).extension, 'jpg');
});

test('KI-Bild auf dem PC: Modellordner, Aufruf und Fortschritt', () => {
  assert.equal(findModel('/a/editor', () => false), null); assert.ok(findModel('/a/editor', () => true).endsWith('Bildmodell'));
  const args = buildArgs('/m', { prompt: '--kein "Schalter"', format: '9:16', seed: 5, reference: '/b.png', output: '/o.png' });
  assert.equal(args[args.indexOf('-p') + 1], '--kein "Schalter"'); assert.equal(args[args.indexOf('-H') + 1], '1344'); assert.equal(args[args.indexOf('-r') + 1], '/b.png'); assert.ok(!buildArgs('/m', { prompt: 'x', format: '1:1', seed: 1, output: 'o' }).includes('-r'));
  for (const [w, h] of Object.values(LOCAL_SIZES)) assert.ok(w % 16 === 0 && h % 16 === 0);
  assert.equal(pickDevice('Vulkan0\tIntel(R) HD Graphics 630\nVulkan1\tNVIDIA GeForce GTX 1070\nCPU\tIntel'), 'Vulkan1'); assert.equal(pickDevice('CPU\tIntel'), null);
  assert.equal(readProgress('|====> | 3/4 - 5.2s/it'), 0.75); assert.equal(readProgress('loading 120/398'), null);
});
