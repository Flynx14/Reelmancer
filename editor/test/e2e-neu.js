// Vierter Ende-zu-Ende-Teil: Verbundclips, Bildanalyse, Buchstaben, Equalizer, Vorlesen, GIF, Aufnahme, Entwürfe.
import fs from 'node:fs/promises';
import path from 'node:path';

export async function runNeu({ dir, run, shot, register }) {
  const made = await run(async () => {
    const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
    const text = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
    const film = async (frames, draw, tone) => {
      const c = new OffscreenCanvas(640, 360), x = c.getContext('2d'), target = new L.BufferTarget(), out = new L.Output({ format: new L.Mp4OutputFormat(), target }), q = new L.Quality('high'), v = new L.CanvasSource(c, { codec: 'avc', quality: q });
      out.addVideoTrack(v, { frameRate: 30 }); const a = tone ? new L.AudioBufferSource({ codec: 'aac', quality: q }) : null; if (a) out.addAudioTrack(a); await out.start();
      if (a) { const o = new OfflineAudioContext(2, 1600 * frames, 48000), osc = o.createOscillator(), g = o.createGain(); osc.frequency.value = tone; g.gain.value = 0.3; osc.connect(g).connect(o.destination); osc.start(); await a.add(await o.startRendering()); }
      for (let i = 0; i < frames; i++) { draw(x, i); await v.add(i / 30, 1 / 30); }
      await out.finalize(); return text(new Uint8Array(target.buffer));
    };
    // Musterbild mit vielen Flecken, daraus ein verwackeltes und ein geschnittenes Video
    const big = new OffscreenCanvas(800, 480), b = big.getContext('2d'); let seed = 5; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    b.fillStyle = '#405060'; b.fillRect(0, 0, 800, 480); for (let i = 0; i < 160; i++) { b.fillStyle = `hsl(${r() * 360} 60% ${20 + r() * 60}%)`; b.fillRect(r() * 780, r() * 460, 15 + r() * 50, 15 + r() * 50); }
    const shake = (i) => [Math.round(14 * Math.sin(i * 1.3) + 6 * Math.sin(i * 2.9)), Math.round(10 * Math.cos(i * 1.7))];
    const wackel = await film(60, (x, i) => { const [dx, dy] = shake(i); x.drawImage(big, -80 + dx, -60 + dy); });
    const szenen = await film(90, (x, i) => { x.fillStyle = ['#c02020', '#20a040', '#2040c0'][Math.floor(i / 30)]; x.fillRect(0, 0, 640, 360); x.fillStyle = '#fff'; x.fillRect(i * 6, 150, 40, 40); });
    const lauf = await film(90, (x, i) => { x.drawImage(big, -80, -60); x.fillStyle = '#fff'; x.fillRect(100 + i * 4, 160, 40, 40); x.fillStyle = '#000'; x.fillRect(112 + i * 4, 172, 16, 16); }, 440);
    return { wackel, szenen, lauf };
  });
  const files = {}; for (const [name, data] of Object.entries(made)) { const f = path.join(dir, `${name}.mp4`); await fs.writeFile(f, Buffer.from(data, 'base64')); files[name] = await register(f); }

  const result = await run(async (f) => {
    const T = window.__test, { E, M, K } = T, S = M.US, out = { ok: [], fail: [] };
    const check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.stack ?? e.message); } };
    const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
    const px = (ctx, x, y) => [...ctx.getImageData(Math.floor(x * ctx.canvas.width), Math.floor(y * ctx.canvas.height), 1, 1).data].slice(0, 3);
    const all = (ctx) => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
    const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s / (a.length / 4) / 3; };
    const seg = (id, fn) => T.edit((p) => fn(M.findSegment(p, id).segment));
    const get = (id) => M.findSegment(T.project(), id)?.segment;
    const look = async (t) => { T.player.seek(t); if (!(await T.player.settled())) throw new Error(`Vorschau ${t / S}s wird nicht fertig`); return T.player.ctx; };
    const fresh = async (...infos) => { await T.load(M.createProject()); await T.addFiles(infos); return Object.values(T.project().materials); };
    const open = async (file) => new L.Input({ formats: L.ALL_FORMATS, source: new L.UrlSource((await window.host.registerMedia(file)).url) });
    const sound = async (file) => { const parts = [], tr = await (await open(file)).getPrimaryAudioTrack(); for await (const { buffer } of new L.AudioBufferSink(tr).buffers()) parts.push(...buffer.getChannelData(0)); return parts; };
    const hz = (d, a, b) => { let k = 0, prev = 0; for (let i = Math.floor(a * 48000); i < Math.floor(b * 48000); i++) { if (prev < 0 && d[i] >= 0) k++; prev = d[i]; } return k / (b - a); };
    const rms = (d, a, b) => { let s = 0; const from = Math.floor(a * 48000), to = Math.floor(b * 48000); for (let i = from; i < to; i++) s += d[i] ** 2; return Math.sqrt(s / (to - from)); };
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn, what, ms = 20000) => { for (let i = 0; i < ms / 50; i++) { if (await fn()) return; await pause(50); } throw new Error(`Wartezeit: ${what}`); };
    const frameOf = async (file, t) => { const tr = await (await open(file)).getPrimaryVideoTrack(), c = (await new L.CanvasSink(tr, { width: T.player.canvas.width, height: T.player.canvas.height, fit: 'fill' }).getCanvas(t)).canvas, x = new OffscreenCanvas(c.width, c.height).getContext('2d'); x.drawImage(c, 0, 0); return x; };

    await step('Verbundclip', async () => {
      const [a, b] = await fresh(f.szenen, f.lauf), one = T.edit((p) => E.addClip(p, a)), two = T.edit((p) => E.addClip(p, b)), text = T.edit((p) => E.addText(p, 0.5 * S, { text: 'INNEN' })); T.edit((p) => { M.findSegment(p, text.id).segment.duration = 4 * S; });
      const before = []; for (const t of [0.6, 1.4, 4]) before.push(all(await look(t * S)).slice());
      const plain = await T.exportVideo(T.project(), {}), tone = await sound(plain.file);
      T.pickMany([one.id, two.id, text.id]); T.actions.compound(); const c = M.mainTrack(T.project()).segments[0], m = T.project().materials[c.materialId];
      check('Verbundclip ersetzt die Clips', T.project().tracks.flatMap((t) => t.segments).length === 1 && m.compound.tracks.length === 2 && Math.abs(c.duration - 6 * S) < 20000 && m.hasAudio, c.duration / S);
      check('Projekt mit Verbundclip ist gültig', !M.validateProject(T.project()).length, M.validateProject(T.project()).join('; '));
      const gap = []; for (const [i, t] of [0.6, 1.4, 4].entries()) gap.push(+diff(before[i], all(await look(t * S))).toFixed(2)); check('Verbundclip sieht genauso aus', Math.max(...gap) < 2, gap);
      const ex = await T.exportVideo(T.project(), {}), d = await sound(ex.file); check('Verbundclip im Export: Bild', diff(all(await frameOf(plain.file, 1.4)), all(await frameOf(ex.file, 1.4))) < 3); check('Verbundclip im Export: Ton', Math.abs(hz(d, 3.5, 5.5) - 440) < 4 && Math.abs(rms(d, 3.5, 5.5) / rms(tone, 3.5, 5.5) - 1) < 0.05, hz(d, 3.5, 5.5));
      seg(c.id, (s) => { s.speed = 2; s.duration = 3 * S; }); const fast = all(await look(0.7 * S)); check('Verbundclip mit doppeltem Tempo', diff(before[1], fast) < 3, diff(before[1], fast).toFixed(2)); T.actions.undo();
      const saved = JSON.parse(JSON.stringify(T.project())); await T.load(saved); check('Verbundclip überlebt Speichern und Laden', diff(before[2], all(await look(4 * S))) < 2);
      T.openCompound(c.id); check('Verbundclip geöffnet', T.project().tracks.flatMap((t) => t.segments).length === 3 && !document.getElementById('crumb').hidden);
      T.edit((p) => E.removeSegment(p, text.id)); check('Gesichert wird das ganze Projekt', T.whole().tracks.flatMap((t) => t.segments).length === 1 && T.whole().materials[m.id].compound.tracks.flatMap((t) => t.segments).length === 2);
      T.closeCompound(); check('Änderung kommt außen an', document.getElementById('crumb').hidden && diff(before[1], all(await look(1.4 * S))) > 0.05 && get(c.id).duration === m.duration, get(c.id).duration);
      T.actions.undo(); check('Änderung ist ein Schritt zurück', diff(before[1], all(await look(1.4 * S))) < 0.05);
      T.select(c.id); T.actions.compound(); const outer = M.mainTrack(T.project()).segments[0]; check('Verbundclip im Verbundclip', outer.id !== c.id && diff(before[1], all(await look(1.4 * S))) < 2);
      T.select(outer.id); T.actions.unpack(); T.select(M.mainTrack(T.project()).segments[0].id); T.actions.unpack(); check('Verbundclip aufgelöst', T.project().tracks.flatMap((t) => t.segments).length === 3 && diff(before[1], all(await look(1.4 * S))) < 2);
      T.select(M.mainTrack(T.project()).segments[0].id); T.actions.compound(); T.player.seek(0); T.player.play(); await pause(900); T.player.pause(); check('Verbundclip läuft in der Vorschau', T.player.time > 0.4 * S, (T.player.time / S).toFixed(2));
    });

    await step('Szenen', async () => {
      const [a] = await fresh(f.szenen), g = T.edit((p) => E.addClip(p, a)); await T.splitScenes(g.id);
      const cuts = M.mainTrack(T.project()).segments.map((s) => +(s.start / S).toFixed(2)); check('Szenen erkannt und geteilt', String(cuts) === '0,1,2', cuts);
    });

    await step('Verwacklung', async () => {
      const [a] = await fresh(f.wackel), g = T.edit((p) => E.addClip(p, a));
      const unrest = async () => { const { shiftBetween } = await import('/src/engine/analyse.js'); let sum = 0, prev = null; for (let i = 20; i < 32; i++) { const c = new OffscreenCanvas(160, 90), x = c.getContext('2d'); x.drawImage((await look(Math.round((i + 0.5) * S / 30))).canvas, 0, 0, 160, 90); const d = x.getImageData(0, 0, 160, 90).data, gray = Float32Array.from({ length: 14400 }, (_, k) => d[k * 4]); if (prev) sum += Math.hypot(...shiftBetween(prev, gray, 160, 90, 10)); prev = gray; } return sum / 11; };
      const was = await unrest(); await T.stabilize(g.id); const now = await unrest(); check('Verwacklung wird kleiner', get(g.id).stab && now < was * 0.35, `${was.toFixed(2)} auf ${now.toFixed(2)}`);
      const edge = [px(T.player.ctx, 0.005, 0.5), px(T.player.ctx, 0.995, 0.5), px(T.player.ctx, 0.5, 0.01), px(T.player.ctx, 0.5, 0.99)]; check('Keine schwarzen Ränder', edge.every((c) => Math.max(...c) > 15), edge.join(' / '));
    });

    await step('Verfolgen', async () => {
      const [a] = await fresh(f.lauf); T.edit((p) => E.addClip(p, a)); const t = T.edit((p) => E.addText(p, 0, { text: 'X' })); seg(t.id, (s) => { s.duration = 3 * S; }); T.player.seek(0); T.select(t.id);
      const { width: W, height: H } = T.player.canvas; await T.track(t.id, W * (120 / 640), H * 0.5); const s = get(t.id), x = (time) => K.valueAt(s, 'x', time) * 320;
      check('Clip folgt dem Punkt', s.keyframes.x?.length >= 2 && Math.abs(x(2.5 * S) - x(0) - 300) < 12 && Math.abs(K.valueAt(s, 'y', 2.5 * S)) < 0.03, `${(x(2.5 * S) - x(0)).toFixed(0)} statt 300, ${s.keyframes.x?.length} Keyframes`);
    });

    await step('Buchstaben, Bogen, Wortfarbe', async () => {
      await fresh(); const { TEXT_IN, TEXT_LOOP } = await import('/src/core/animation.js'), t = T.edit((p) => E.addText(p, 0, { text: 'Hallo schöne Welt' })), plain = all(await look(0.3 * S)).slice(), dead = [];
      const { duration } = get(t.id);
      for (const k of Object.keys(TEXT_IN)) { seg(t.id, (s) => { s.anim = { in: { type: k, duration: S }, out: null, loop: null }; }); if (diff(plain, all(await look(0.3 * S))) < 0.2) dead.push(k); if (diff(plain, all(await look(1.2 * S))) > 0.6) dead.push(`${k} endet falsch`); }
      for (const k of Object.keys(TEXT_LOOP)) { seg(t.id, (s) => { s.anim = { in: null, out: null, loop: { type: k, duration: S } }; }); let moved = 0; for (const x of [0.3, 0.47, 0.71, 0.95, 1.33, 1.46, 1.58, 1.75, 2.05, 2.17, 2.35, 2.6, 2.8]) { moved = Math.max(moved, diff(plain, all(await look(x * S)))); if (moved >= 0.05) break; } if (moved < 0.05) dead.push(k); } // manche flackern nur zeitweise
      check('Alle Buchstaben-Animationen wirken und enden sauber', !dead.length, dead.join(', ') || 'ja');
      seg(t.id, (s) => { s.anim = { in: null, out: null, loop: null }; s.style.bend = 60; }); const bent = all(await look(0.3 * S)).slice(); seg(t.id, (s) => { s.style.bend = -60; }); check('Text auf dem Bogen', diff(plain, bent) > 0.3 && diff(bent, all(await look(0.3 * S))) > 0.3);
      seg(t.id, (s) => { s.style.bend = 0; s.style.highlight = '#ff0000'; }); const red = (d) => { let n = 0, x = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 60 && d[i + 2] < 60) { n++; x += (i / 4) % T.player.canvas.width; } return n ? x / n : -1; };
      const early = red(all(await look(0.05 * duration))), late = red(all(await look(0.95 * duration))); check('Hervorgehobenes Wort wandert', early > 0 && late > early + 50, `${early.toFixed(0)}, ${late.toFixed(0)}`);
    });

    await step('Sticker, Masken, Hintergrund', async () => {
      const { LIVE } = await import('/src/engine/live-stickers.js'), dead = [], [a] = await fresh(f.lauf);
      for (const [type, s] of Object.entries(LIVE)) { await T.load(M.createProject()); const g = T.edit((p) => E.addText(p, 0, { text: '', shape: { type, w: s.w, h: s.h, round: 0 }, style: { ...M.defaultTextStyle(), color: '#ffffff' } })); const one = all(await look(0.4 * S)).slice(), two = all(await look(1.55 * S)).slice(); if (diff(one, new Uint8ClampedArray(one.length)) < 0.05 && diff(two, new Uint8ClampedArray(two.length)) < 0.05) dead.push(`${type} leer`); if (!['ring', 'underline'].includes(type) && diff(one, two) < 0.02) dead.push(`${type} steht`); void g; }
      check(`Alle ${Object.keys(LIVE).length} bewegten Sticker bewegen sich`, !dead.length, dead.join(', ') || 'ja');
      const [m] = await fresh(f.lauf), g = T.edit((p) => E.addClip(p, m)); seg(g.id, (s) => { s.mask = { shape: 'pen', x: 0, y: 0, w: 1, h: 1, feather: 0, invert: false, rotation: 0, round: 0, points: [[-0.5, 0.5], [0, 0.5], [0, -0.5], [-0.5, -0.5]] }; }); const c = await look(0);
      check('Stiftmaske', Math.max(...px(c, 0.3, 0.6)) > 15 && Math.max(...px(c, 0.7, 0.5)) < 5 && Math.max(...px(c, 0.1, 0.5)) < 5); seg(g.id, (s) => { s.mask = { ...s.mask, shape: 'text', text: 'III', w: 0.8, h: 0.8 }; }); const d = all(await look(0)); let on = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 45) on++; check('Textmaske', on / (d.length / 4) > 0.04 && on / (d.length / 4) < 0.5, (on / (d.length / 4)).toFixed(2));
      seg(g.id, (s) => { s.mask = null; s.transform.scale = 0.5; s.back = { type: 'color', color: '#00ff00' }; }); check('Eigene Hintergrundfarbe', px(await look(0), 0.05, 0.05)[1] > 240); seg(g.id, (s) => { s.back = { type: 'blur' }; }); check('Eigener unscharfer Hintergrund', Math.max(...px(await look(0), 0.05, 0.05)) > 20);
      void a;
    });

    await step('Bildverbesserung', async () => {
      const { process } = await import('/src/engine/gl.js'), noise = (base, k) => { const c = new OffscreenCanvas(200, 120), x = c.getContext('2d'), d = x.createImageData(200, 120); let s = 9; for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const n = (s / 1073741823.5 - 1) * k; d.data.set([base[0] + n, base[1] + n, base[2] + n, 255], i); } x.putImageData(d, 0, 0); return c; };
      const rough = (c) => { const x = new OffscreenCanvas(200, 120).getContext('2d'); x.drawImage(c, 0, 0); const d = x.getImageData(20, 20, 160, 80).data; let m = 0, q = 0, n = d.length / 4; for (let i = 0; i < d.length; i += 4) { m += d[i]; q += d[i] ** 2; } return Math.sqrt(q / n - (m / n) ** 2); };
      const grain = noise([90, 110, 130], 20), was = rough(grain), now = rough(process(grain, 200, 120, [{ name: 'clean', amount: 1 }], 0)); check('Bildrauschen sinkt', now < was * 0.6, `${was.toFixed(1)} auf ${now.toFixed(1)}`);
      const face = noise([205, 150, 125], 14), sky = noise([90, 130, 200], 14); const f1 = rough(process(face, 200, 120, [{ name: 'skin', amount: 1 }], 0)), f2 = rough(process(sky, 200, 120, [{ name: 'skin', amount: 1 }], 0)); check('Haut wird glatt, Himmel bleibt', f1 < rough(face) * 0.6 && f2 > rough(sky) * 0.9, `${f1.toFixed(1)}, ${f2.toFixed(1)}`);
    });

    await step('Ton', async () => {
      const [m] = await fresh(f.lauf), g = T.edit((p) => E.addClip(p, m)), level = async () => rms(await sound((await T.exportVideo(T.project(), {})).file), 0.5, 2.5), base = await level();
      seg(g.id, (s) => { s.eq = [0, 0, 0, 0, -12, 0, 0, 0, 0, 0]; }); const low = await level(); check('Equalizer senkt 440 Hz ab', low < base * 0.45, (low / base).toFixed(2)); seg(g.id, (s) => { s.eq = null; });
      const { VOICES } = await import('/src/engine/audio.js'), quiet = []; for (const v of ['megaphone', 'under', 'cave', 'tremolo']) { seg(g.id, (s) => { s.voice = v; }); const r = (await level()) / base; if (!(r > 0.05 && r < 4)) quiet.push(`${v} ${r.toFixed(2)}`); } check('Neue Stimmeffekte klingen', VOICES.cave && !quiet.length, quiet.join(', ') || 'ja');
      seg(g.id, (s) => { s.voice = 'karaoke'; }); const k = (await level()) / base; check('Gesang dämpfen löscht die Mitte', k < 0.25, k.toFixed(2)); seg(g.id, (s) => { s.voice = ''; });
      T.select(g.id); T.showProps('Audio', 'Equalizer'); check('Equalizer in den Eigenschaften', document.getElementById('inspector').textContent.includes('Equalizer'));
    });

    await step('Zeitlupe', async () => {
      const [m] = await fresh(f.szenen), g = T.edit((p) => E.addClip(p, m)); seg(g.id, (s) => { s.speed = 0.25; s.duration = 4 * S; }); const film = async () => (await T.exportVideo(T.project(), {})).file, step = async (x) => { const list = []; let prev = null; for (let i = 20; i < 29; i++) { const d = all(await frameOf(x, (i + 0.5) / 30)).slice(); if (prev) list.push(diff(prev, d)); prev = d; } list.sort((m, n) => m - n);  return list[2] / list.at(-1); }; const a = await step(await film()); seg(g.id, (s) => { s.smooth = true; }); const b = await step(await film()); check('Geglättete Zeitlupe hat keine stehenden Bilder', a < 0.4 && b > a * 1.8, `${a.toFixed(2)}, ${b.toFixed(2)}`);
    });

    await step('Vorlesen', async () => {
      await fresh(); const voices = await window.host.voices(); check('Stimmen von Windows', voices.length > 0 && voices[0].lang, voices.map((v) => v.name).join(', '));
      await T.speak('Hallo, das ist ein Test.', voices[0].id, 1, S); const s = T.project().tracks.flatMap((t) => t.segments).find((x) => x.kind === 'audio'); check('Text wird zum Tonclip', s?.start === S && s.duration > 0.8 * S, s && (s.duration / S).toFixed(2));
    });

    await step('Dateien', async () => {
      const { parseSrt, writeSrt } = await import('/src/core/srt.js'), cues = [{ start: 1200000, duration: 1500000, text: 'Eins\nZwei' }, { start: 3 * S, duration: S, text: 'Drei' }], back = parseSrt(writeSrt(cues)); check('Untertitel schreiben und lesen', back.length === 2 && back[0].text === 'Eins\nZwei' && back[0].start === 1200000 && back[0].duration === 1500000, JSON.stringify(back[0]));
      const [m, n] = await fresh(f.szenen, f.lauf), g = T.edit((p) => E.addClip(p, m)); seg(g.id, (s) => { s.adjust.saturation = -1; }); T.edit((p) => E.replaceMedia(p, g.id, p.materials[n.id])); check('Clip ersetzt, Einstellungen bleiben', get(g.id).materialId === n.id && get(g.id).adjust.saturation === -1); T.actions.undo();
      seg(g.id, (s) => { s.adjust.saturation = 0; s.duration = 1.5 * S; }); const gif = await T.exportGif(T.project(), { shortEdge: 180 }), dec = new ImageDecoder({ data: gif, type: 'image/gif' }); await dec.tracks.ready; const count = dec.tracks.selectedTrack.frameCount, img = (await dec.decode({ frameIndex: 2 })).image, x = new OffscreenCanvas(img.displayWidth, img.displayHeight).getContext('2d'); x.drawImage(img, 0, 0); img.close(); const red = px(x, 0.9, 0.1), late = (await dec.decode({ frameIndex: count - 2 })).image; x.drawImage(late, 0, 0); late.close(); const green = px(x, 0.9, 0.1);
      check('GIF mit richtigen Farben', count === 18 && x.canvas.height === 180 && red[0] > 150 && red[1] < 80 && green[1] > 120 && green[0] < 80, `${count} Bilder, ${red}, ${green}`);
    });

    await step('Bildschirmaufnahme', async () => {
      await fresh(); await T.chooseScreen(); const list = document.querySelectorAll('#screenList button'); check('Eigenes Fenster zur Auswahl', list.length > 0, list.length); if (!list.length) { document.getElementById('screenDialog').close(); return; }
      document.getElementById('screenSound').checked = false; list[0].click(); await until(() => !document.getElementById('live').hidden, 'Aufnahme startet'); await pause(1800); T.stop(); await until(() => M.projectDuration(T.project()) > 0, 'Aufnahme landet in der Timeline'); const m = Object.values(T.project().materials)[0]; check('Aufnahme in der Timeline', m.duration > 0.8 * S && m.width > 200, `${(m.duration / S).toFixed(1)} s, ${m.width}×${m.height}`);
    });

    await step('Entwürfe', async () => {
      T.useDrafts(true); try {
        await T.load(M.createProject('Probe')); const t = T.edit((p) => E.addText(p, 0, { text: 'Entwurf' })); await T.flush(); const file = T.file(); check('Neues Projekt speichert sich selbst', !!file && (await window.host.draftIs(file)), file?.split('\\').pop()); void t;
        await T.goHome(true); check('Entwurf steht auf der Startseite', document.querySelectorAll('#home .proj').length >= 1); const click = async (sel) => { document.querySelector(sel).click(); await pause(700); };
        await click('.begin'); check('Neues Projekt öffnet einen leeren Editor', document.getElementById('home').hidden && !M.projectDuration(T.project()));
        await T.goHome(true); await window.host.draftTrash(file); check('In den Papierkorb', !(await window.host.recentList()).some((r) => r.path === file)); await T.goHome(false);
      } finally { T.useDrafts(false); }
    });

    await step('Seiten der Bibliothek', async () => {
      const [m] = await fresh(f.lauf), g = T.edit((p) => E.addClip(p, m)), t = T.edit((p) => E.addText(p, 0, { text: 'Probe Text' })); await look(0.5 * S); T.select(t.id); T.setTab('text', 'Vorlesen'); T.showProps('Animation', 'Einblenden'); void g;
    });
    return out;
  }, files);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(500); await shot('neu-text.png');
  await run(() => { const T = window.__test; T.select(T.M.mainTrack(T.project()).segments[0].id); T.setTab('sticker', 'Bewegt'); T.edit((p) => { T.M.findSegment(p, T.M.mainTrack(p).segments[0].id).segment.eq = [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]; }); T.showProps('Audio', 'Equalizer'); }); await wait(400); await shot('neu-ton.png');
  await run(() => { const T = window.__test; T.actions.compound(); T.openCompound(T.M.mainTrack(T.project()).segments[0].id); T.setTab('media', 'Aufnehmen'); T.select(T.M.mainTrack(T.project()).segments[0].id); T.showProps('Video', 'Einfach'); }); await wait(700); await shot('neu-verbund.png'); await run(() => window.__test.closeCompound());
  return result;
}
