// Dritter Ende-zu-Ende-Teil: Effekte, Animationen, Farbe, Tempokurven, Rückwärts, Ton, Sticker, Komfort.
import fs from 'node:fs/promises';
import path from 'node:path';

export async function runMehr({ dir, run, shot, register }) {
  const made = await run(async () => {
    const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
    const text = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
    // 4 s, 640×360: weißes Quadrat wandert mit 150 Bildpunkten je Sekunde; Ton 300 Hz, ab 2 s 900 Hz
    const c = new OffscreenCanvas(640, 360), x = c.getContext('2d'), target = new L.BufferTarget(), out = new L.Output({ format: new L.Mp4OutputFormat(), target }), q = new L.Quality('high');
    const v = new L.CanvasSource(c, { codec: 'avc', quality: q }), a = new L.AudioBufferSource({ codec: 'aac', quality: q });
    out.addVideoTrack(v, { frameRate: 30 }); out.addAudioTrack(a); await out.start();
    const o = new OfflineAudioContext(2, 48000 * 4, 48000), osc = o.createOscillator(), g = o.createGain(); osc.frequency.value = 300; osc.frequency.setValueAtTime(900, 2); g.gain.value = 0.3; osc.connect(g).connect(o.destination); osc.start();
    await a.add(await o.startRendering());
    for (let i = 0; i < 120; i++) { x.fillStyle = '#c02020'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#fff'; x.fillRect(i * 5, 160, 40, 40); await v.add(i / 30, 1 / 30); }
    await out.finalize();
    // Bild mit Verlauf und Kanten
    const p = new OffscreenCanvas(480, 270), y = p.getContext('2d'), grad = y.createLinearGradient(0, 0, 480, 270); grad.addColorStop(0, '#f0b040'); grad.addColorStop(0.5, '#3070a0'); grad.addColorStop(1, '#103020');
    y.fillStyle = grad; y.fillRect(0, 0, 480, 270); y.fillStyle = '#fff'; y.fillRect(300, 60, 60, 60); y.fillStyle = '#d02020'; y.fillRect(60, 150, 90, 70);
    return { clip: text(new Uint8Array(target.buffer)), bild: text(new Uint8Array(await (await p.convertToBlob()).arrayBuffer())) };
  });
  const put = async (name, data) => { const f = path.join(dir, name); await fs.writeFile(f, data); return register(f); };
  // Ton mit Rauschen: 1 s Rauschen, 2 s Ton + Rauschen, 1,5 s Stille, 1 s Ton
  const rate = 48000, n = rate * 5.5, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  let seed = 7;
  for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; const t = i / rate, noise = t < 3 || t > 4.5 ? (seed / 1073741823.5 - 1) * 0.04 : 0, tone = (t > 1 && t < 3) || t > 4.5 ? Math.sin(2 * Math.PI * 700 * t) * 0.3 : 0; wav.writeInt16LE(Math.round((noise + tone) * 32767), 44 + i * 2); }
  let cube = 'TITLE "Umkehr"\nLUT_3D_SIZE 2\n';
  for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) cube += `${1 - r} ${1 - g} ${1 - b}\n`;
  const files = { clip: await put('lauf.mp4', Buffer.from(made.clip, 'base64')), bild: await put('verlauf.png', Buffer.from(made.bild, 'base64')), ton: await put('rauschen.wav', wav), lut: await put('umkehr.cube', cube) };

  const result = await run(async (f) => {
    const T = window.__test, { E, M } = T, S = M.US, out = { ok: [], fail: [] };
    const check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.stack ?? e.message); } };
    const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
    const px = (ctx, x, y) => [...ctx.getImageData(Math.floor(x * ctx.canvas.width), Math.floor(y * ctx.canvas.height), 1, 1).data].slice(0, 3);
    const all = (ctx) => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
    const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s / (a.length / 4) / 3; };
    const seg = (id, fn) => T.edit((p) => fn(M.findSegment(p, id).segment));
    const get = (id) => M.findSegment(T.project(), id).segment;
    const look = async (t) => { T.player.seek(t); if (!(await T.player.settled())) throw new Error(`Vorschau ${t / S}s wird nicht fertig`); return T.player.ctx; };
    const fresh = async (...infos) => { await T.load(M.createProject()); await T.addFiles(infos); return Object.values(T.project().materials); };
    const open = async (file) => new L.Input({ formats: L.ALL_FORMATS, source: new L.UrlSource((await window.host.registerMedia(file)).url) });
    const sound = async (file) => { const parts = [[], []], tr = await (await open(file)).getPrimaryAudioTrack(); for await (const { buffer } of new L.AudioBufferSink(tr).buffers()) for (const c of [0, 1]) parts[c].push(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)).slice()); return Float32Array.from(parts[0].flatMap((x) => [...x])); };
    const hz = (d, a, b) => { let k = 0, prev = 0; const from = Math.floor(a * 48000), to = Math.floor(b * 48000); for (let i = from; i < to; i++) { if (prev < 0 && d[i] >= 0) k++; prev = d[i]; } return k / (b - a); };
    const rms = (d, a, b) => { let s = 0; const from = Math.floor(a * 48000), to = Math.floor(b * 48000); for (let i = from; i < to; i++) s += d[i] ** 2; return Math.sqrt(s / (to - from)); };
    const press = (label) => { const b = [...document.querySelectorAll('#inspector button')].find((x) => x.textContent.includes(label)); if (!b) throw new Error(`Knopf „${label}“ fehlt`); b.click(); };
    const until = async (fn, what) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`Wartezeit: ${what}`); };
    const square = (ctx) => { const w = ctx.canvas.width; let a = -1, b = -1; for (let i = 0; i < w; i++) { const c = px(ctx, (i + 0.5) / w, 0.5); if (c[1] > 150) { if (a < 0) a = i; b = i; } } return a < 0 ? null : (((a + b + 1) / 2) / w) * 640 - 20; };

    await step('Effekte', async () => {
      const [m] = await fresh(f.bild), g = T.edit((p) => E.addClip(p, m)), { EFFECTS } = await import('/src/engine/gl.js'), dull = [];
      const plain = all(await look(S)).slice();
      for (const type of Object.keys(EFFECTS).filter((k) => k !== 'skin' && k !== 'clean')) { // die beiden prüft e2e-neu.js
        seg(g.id, (s) => { s.effects = [{ type, amount: 0.8 }]; });
        let best = 0; for (const t of [0.5, 0.95, 1.31]) best = Math.max(best, diff(plain, all(await look(t * S))));
        if (best < 1) dull.push(`${type} ${best.toFixed(2)}`);
      }
      check(`Alle ${Object.keys(EFFECTS).length} Effekte verändern das Bild`, !dull.length, dull.join(', ') || 'ja');
      seg(g.id, (s) => { s.effects = [{ type: 'pixel', amount: 0 }]; }); check('Effekt mit Stärke 0 lässt das Bild unverändert', diff(plain, all(await look(S))) < 1.5, diff(plain, all(T.player.ctx)).toFixed(2));
      seg(g.id, (s) => { s.effects = [{ type: 'mirror', amount: 1 }, { type: 'poster', amount: 0.5 }]; }); const c = await look(S);
      check('Effekte lassen sich stapeln', diff(plain, all(c)) > 3 && Math.abs(px(c, 0.2, 0.9)[2] - px(c, 0.8, 0.9)[2]) < 12);
    });

    await step('Animationen', async () => {
      const [m] = await fresh(f.bild), g = T.edit((p) => E.addClip(p, m)), { ANIM_IN, ANIM_LOOP, TEXT_IN, TEXT_LOOP } = await import('/src/core/animation.js'), plain = all(await look(1.5 * S)).slice(), dull = [];
      for (const type of Object.keys(ANIM_IN).filter((k) => k !== 'type')) {
        seg(g.id, (s) => { s.anim = { in: { type, duration: S }, out: { type, duration: S }, loop: null }; });
        const a = diff(plain, all(await look(0.2 * S))), b = diff(plain, all(await look(2.85 * S))), mid = diff(plain, all(await look(1.5 * S)));
        if (a < 3 || b < 3 || mid > 0.5) dull.push(`${type} ${a.toFixed(1)}/${b.toFixed(1)}/${mid.toFixed(1)}`);
      }
      for (const type of Object.keys(ANIM_LOOP)) { seg(g.id, (s) => { s.anim = { in: null, out: null, loop: { type, duration: 2 * S } }; }); if (diff(plain, all(await look(0.52 * S))) < 0.5) dull.push(type); }
      check('Alle Animationen wirken am Anfang, am Ende und dauerhaft', !dull.length, dull.join(', ') || 'ja');
    });

    await step('Farbe', async () => {
      const [m] = await fresh(f.bild), g = T.edit((p) => E.addClip(p, m)), { defaultGrade } = await import('/src/core/color.js'), at = async () => { const c = await look(S); return { rot: px(c, 0.2, 0.68), blau: px(c, 0.55, 0.42), weiss: px(c, 0.69, 0.33) }; };
      const a = await at(); seg(g.id, (s) => { s.grade = defaultGrade(); }); const b = await at();
      check('Neutrale Farbkorrektur ändert nichts', ['rot', 'blau', 'weiss'].every((k) => a[k].every((v, i) => Math.abs(v - b[k][i]) <= 3)), JSON.stringify([a, b]));
      seg(g.id, (s) => { s.grade.hsl[0] = [0, -1, 0]; }); const c = await at();
      check('Rot entsättigen trifft nur Rot', Math.max(...c.rot) - Math.min(...c.rot) < 12 && c.blau.every((v, i) => Math.abs(v - a.blau[i]) <= 3), `${a.rot} → ${c.rot}`);
      seg(g.id, (s) => { s.grade = defaultGrade(); s.grade.curves.m = [[0, 1], [1, 0]]; }); const d = await at();
      check('Farbkurve kehrt um', d.weiss.every((v) => v < 8) && Math.abs(d.rot[0] - (255 - a.rot[0])) < 6, d.rot);
      const lut = await (T.Media.addLut(f.lut).then(() => ({ id: M.newId('m'), kind: 'lut', path: f.lut.path, name: f.lut.name, duration: 0, width: 0, height: 0 })));
      T.edit((p) => { E.addMaterial(p, lut); Object.assign(M.findSegment(p, g.id).segment, { grade: null, lut: lut.id }); }); const e = await at();
      check('LUT-Datei kehrt um', e.weiss.every((v) => v < 8) && Math.abs(e.rot[0] - (255 - a.rot[0])) < 6, e.rot);
      seg(g.id, (s) => { s.lutStrength = 0; }); check('LUT-Stärke 0', (await at()).weiss.every((v) => v > 247));
      const saved = JSON.parse(JSON.stringify(T.project())); await T.load(saved); seg(g.id, (s) => { s.lutStrength = 1; }); check('LUT überlebt Speichern und Laden', (await at()).weiss.every((v) => v < 8));
      T.edit((p) => { p.canvas.width = 1080; p.canvas.height = 1920; Object.assign(M.findSegment(p, g.id).segment, { lut: null }); });
      const dark = px(await look(S), 0.5, 0.1); T.edit((p) => { p.canvas.fill = 'blur'; }); const lit = px(await look(S), 0.1, 0.1);
      check('Unscharfer Hintergrund füllt die Ränder', Math.max(...dark) < 5 && Math.max(...lit) > 40, lit);
    });

    await step('Masken und Übergänge', async () => {
      const [m] = await fresh(f.bild), g = T.edit((p) => E.addClip(p, m)), { MASKS } = await import('/src/engine/compositor.js'), bad = [];
      for (const shape of Object.keys(MASKS).filter((k) => k !== 'pen' && k !== 'text')) { seg(g.id, (s) => { s.mask = { shape, x: 0, y: 0, w: 0.5, h: 0.5, feather: 0, invert: false, rotation: 0, round: 0 }; }); const c = await look(S); if (Math.max(...px(c, 0.5, 0.52)) < 20 || Math.max(...px(c, 0.02, 0.03)) > 5) bad.push(shape); }
      check('Alle Masken schneiden aus', !bad.length, bad.join(', ') || 'ja');
    });

    await step('Tempokurve und Rückwärts', async () => {
      const [m] = await fresh(f.clip), g = T.edit((p) => E.addClip(p, m)), points = [[0, 1], [1, 3]];
      seg(g.id, (s) => { s.curve = points; });
      // Halbe Länge: Fläche 0,75 von 2 → 37,5 % der Quelle
      const want = 0.375 * m.duration / S * 150, live = square(await look(m.duration / 2)); check('Tempokurve in der Vorschau', Math.abs(live - want) < 14, `${live} statt ${want}`);
      const ex = await T.exportVideo(T.project(), { shortEdge: 360, fps: 30 }), v = await (await open(ex.file)).getPrimaryVideoTrack(), done = square((await new L.CanvasSink(v).getCanvas(m.duration / 2 / S)).canvas.getContext('2d'));
      check('Tempokurve im Export', Math.abs(done - want) < 14, done);
      const d = await sound(ex.file); check('Ton folgt der Kurve bei gleicher Tonhöhe', Math.abs(hz(d, 0.6, 1.8) - 300) < 12 && Math.abs(hz(d, 3, 3.8) - 900) < 25, `${hz(d, 0.6, 1.8).toFixed(0)} / ${hz(d, 3, 3.8).toFixed(0)} Hz`);
      const right = T.edit((p) => E.splitSegment(p, g.id, 2 * S)); const cut = square(await look(2.5 * S)); T.actions.undo(); const same = square(await look(2.5 * S));
      check('Teilen ändert den Verlauf der Kurve nicht', right && Math.abs(cut - same) < 8, `${cut} / ${same}`);
      seg(g.id, (s) => { s.curve = null; s.reverse = true; });
      const r1 = square(await look(0.5 * S)), exp = (m.duration / S - 0.5) * 150; check('Rückwärts in der Vorschau', Math.abs(r1 - exp) < 14, `${r1} statt ${exp}`);
      const e2 = await T.exportVideo(T.project(), { shortEdge: 360, fps: 30 }), k = new L.CanvasSink(await (await open(e2.file)).getPrimaryVideoTrack()), pos = [];
      for (const t of [0.5, 1.5, 2.5, 3.5]) pos.push(square((await k.getCanvas(t)).canvas.getContext('2d')));
      check('Rückwärts im Export', pos.every((x, i) => Math.abs(x - (m.duration / S - 0.5 - i) * 150) < 14), pos.join(', '));
      const back = await sound(e2.file); check('Ton läuft im Export rückwärts', Math.abs(hz(back, 0.5, 1.5) - 900) < 20 && Math.abs(hz(back, 2.5, 3.5) - 300) < 12, `${hz(back, 0.5, 1.5).toFixed(0)} / ${hz(back, 2.5, 3.5).toFixed(0)} Hz`);
      const l = T.edit((p) => E.splitSegment(p, g.id, S)), q1 = square(await look(0.5 * S)), q2 = square(await look(1.5 * S)); check('Rückwärts geteilt bleibt richtig', l && Math.abs(q1 - exp) < 14 && Math.abs(q2 - (exp - 150)) < 14, `${q1}, ${q2}`);
    });

    await step('Ton', async () => {
      const [m] = await fresh(f.ton), g = T.edit((p) => E.addClip(p, m, { start: 0 })), { VOICES } = await import('/src/engine/audio.js');
      const make = async () => { const r = await T.exportVideo(T.project(), { audioOnly: true }); return { r, d: await sound(r.file) }; };
      const { r, d } = await make(); check('Nur-Ton-Export', r.file.endsWith('.m4a') && !r.codecs.video && Math.abs(d.length / 48000 - 5.5) < 0.1, r.file.split('.').pop());
      seg(g.id, (s) => { s.denoise = 1; }); const e = (await make()).d;
      const drop = 20 * Math.log10(rms(e, 0.3, 0.8) / rms(d, 0.3, 0.8)), keep = 20 * Math.log10(rms(e, 1.5, 2.5) / rms(d, 1.5, 2.5)); check('Rauschminderung senkt Rauschen und lässt den Ton stehen', drop < -10 && Math.abs(keep) < 1.5, `${drop.toFixed(1)} dB Rauschen, ${keep.toFixed(1)} dB Ton`);
      const late = [d, e].map((x) => { let i = 4 * 48000; while (Math.abs(x[i]) < 0.15 && i < x.length) i++; return i / 48; }); check('Rauschminderung verschiebt den Ton nicht', Math.abs(late[0] - late[1]) < 8, `${(late[1] - late[0]).toFixed(1)} ms`);
      const quiet = []; for (const voice of Object.keys(VOICES)) { seg(g.id, (s) => { s.denoise = 0; s.voice = voice; }); const x = (await make()).d; let delta = 0; const from = 48000 * 1.5; for (let i = 0; i < 48000; i++) delta += (x[from + i] - d[from + i]) ** 2; if (Math.sqrt(delta / 48000) < 0.01 || rms(x, 1.5, 2.5) < 0.01) quiet.push(voice); }
      check('Alle Stimmeffekte wirken', !quiet.length, quiet.join(', ') || 'ja');
      seg(g.id, (s) => { s.voice = 'echo'; s.denoise = 0.5; }); T.player.seek(0); T.player.play(); await new Promise((x) => setTimeout(x, 900)); check('Vorschau mit Rauschminderung und Echo läuft', T.player.playing && T.player.time > 0.5 * S, T.player.worklet); T.player.pause();
      seg(g.id, (s) => { s.voice = ''; s.denoise = 0; }); T.select(g.id); press('Lautheit angleichen'); await until(() => get(g.id).volume !== 1, 'Lautheit'); check('Lautheit angeglichen', /LUFS/.test(document.getElementById('toast').textContent), document.getElementById('toast').textContent);
      press('Stille herausschneiden'); await until(() => M.projectDuration(T.project()) < 5 * S, 'Stille'); const left = T.project().tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.segments); check('Stille herausgeschnitten', left.length === 2 && !M.validateProject(T.project()).length && Math.abs(M.projectDuration(T.project()) - 4.2 * S) < 0.15 * S, `${left.length} Teile, ${M.projectDuration(T.project()) / S}s`);
    });

    await step('Sticker und Vorlagen', async () => {
      await fresh(f.bild); const bad = [];
      for (const [tab, min] of [['text', 10], ['sticker', 40]]) {
        T.setTab(tab); const names = T.subs().flatMap((page) => { T.setTab(tab, page); return [...document.querySelectorAll('#panel .card, #panel .emojis button')].map((_, i) => [page, i]); }); if (names.length < min) bad.push(`${tab}: ${names.length}`);
        for (const [page, i] of names) {
          await T.load(M.createProject()); T.setTab(tab, page);
          const b = [...document.querySelectorAll('#panel .card, #panel .emojis button')][i]; b.click(); const c = await look(1.5 * S), d = all(c); let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > 90) n++;
          if (n < 200) bad.push(`${b.textContent || b.getAttribute('aria-label')} ${n}`);
        }
      }
      check('Alle Vorlagen, Formen und Emojis sind sichtbar', !bad.length, bad.join(', ') || 'ja');
    });

    await step('Komfort', async () => {
      const [m, pic] = await fresh(f.clip, f.bild), g = T.edit((p) => E.addClip(p, m)); T.select(g.id); T.player.seek(2 * S); await T.player.settled();
      T.actions.freeze(); await until(() => Object.values(T.project().materials).length === 3, 'Standbild'); await new Promise((r) => setTimeout(r, 100));
      const list = M.mainTrack(T.project()).segments; check('Standbild eingefügt', list.length === 3 && list[1].kind === 'image' && !M.validateProject(T.project()).length, list.map((s) => s.kind)); const x = square(await look(3 * S)); check('Standbild zeigt das richtige Bild', Math.abs(x - 300) < 12, x);
      T.player.seek(S); T.actions.marker(); T.player.seek(2 * S); T.actions.marker(); T.actions.marker(); check('Marken setzen und entfernen', T.project().markers.length === 1 && T.project().markers[0] === S);
      T.select(g.id); seg(g.id, (s) => { s.effects = [{ type: 'vhs', amount: 0.4 }]; }); T.copy(); T.player.seek(M.projectDuration(T.project())); T.paste(); check('Kopieren und Einfügen', M.mainTrack(T.project()).segments.length === 4 && M.mainTrack(T.project()).segments[3].effects[0]?.type === 'vhs' && !M.validateProject(T.project()).length);
      const o = T.edit((p) => E.addClip(p, pic)); T.select(o.id); T.pasteLook(); check('Bearbeitung übertragen', get(o.id).effects[0]?.type === 'vhs' && get(o.id).kind === 'image');
      const still = await T.renderStill(T.project(), S, 360), img = await createImageBitmap(new Blob([still], { type: 'image/png' })); check('Einzelbild als PNG', img.width === 640 && img.height === 360, `${img.width}x${img.height}`);
      const before = Object.keys(T.project().materials).length; await T.toggleRecording(); await new Promise((r) => setTimeout(r, 900)); await T.toggleRecording(); await until(() => Object.keys(T.project().materials).length > before, 'Aufnahme');
      const rec = Object.values(T.project().materials).at(-1); check('Stimme aufnehmen', rec.kind === 'audio' && rec.duration > 0.4 * S && rec.duration < 2 * S, `${rec.duration / S}s`);
    });

    await step('Werkzeuge', async () => {
      const [m, pic] = await fresh(f.clip, f.bild), a = T.edit((p) => E.addClip(p, m)), b = T.edit((p) => E.addClip(p, pic)), txt = T.edit((p) => E.addText(p, 5 * S)), len = (id) => get(id).duration / S;
      T.select(a.id); T.player.seek(3 * S); T.actions.cutRight(); check('Rechts löschen, Text wandert verknüpft mit', len(a.id) === 3 && get(b.id).start === 3 * S && Math.abs(get(txt.id).start - (5 * S - (m.duration - 3 * S))) < 2, `${len(a.id)}s, Text bei ${get(txt.id).start / S}s`);
      T.player.seek(S); T.actions.cutLeft(); const first = M.mainTrack(T.project()).segments[0]; check('Links löschen', first.duration === 2 * S && first.sourceStart === S && T.player.time === 0, `${first.duration / S}s ab ${first.sourceStart / S}s`);
      T.select(first.id); T.actions.mirror(); T.actions.rotate(); T.actions.reverse(); check('Spiegeln, Drehen, Umkehren', get(first.id).transform.flipX && get(first.id).transform.rotation === 90 && get(first.id).reverse);
      T.actions.magnet(); T.edit((p) => E.removeSegment(p, first.id)); check('Magnet aus: Lücke bleibt', get(b.id).start === 2 * S && !M.validateProject(T.project()).length); const gap = px(await look(S), 0.5, 0.5); check('Lücke zeigt den Hintergrund', Math.max(...gap) < 5, gap);
      T.actions.magnet(); check('Magnet an: Lücke geschlossen', get(b.id).start === 0 && !M.validateProject(T.project()).length);
      T.select(b.id); await look(S); const v = document.getElementById('view'), r = v.getBoundingClientRect(), fire = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, buttons: 1, clientX: x, clientY: y })), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const drag = (el, x0, y0, x1, y1) => { fire(el, 'pointerdown', x0, y0); fire(window, 'pointermove', x1, y1); fire(window, 'pointerup', x1, y1); };
      drag(v, cx, cy, cx + r.width * 0.2, cy - r.height * 0.1); check('Im Bild verschieben', Math.abs(get(b.id).transform.x - 0.4) < 0.01 && Math.abs(get(b.id).transform.y - 0.2) < 0.01, `${get(b.id).transform.x}, ${get(b.id).transform.y}`);
      const n = T.project(); T.actions.undo(); check('Verschieben ist ein Schritt zurück', get(b.id).transform.x === 0 && n);
      const grab = (k) => document.querySelector(`[data-grab=${k}]`), h = grab('se').getBoundingClientRect(), hx = h.left + h.width / 2, hy = h.top + h.height / 2; drag(grab('se'), hx, hy, cx + (hx - cx) / 2, cy + (hy - cy) / 2); check('An der Ecke skalieren', Math.abs(get(b.id).transform.scale - 0.5) < 0.02, get(b.id).transform.scale);
      const box = document.getElementById('box'), bb = box.getBoundingClientRect(); check('Rahmen sitzt auf dem Bild', !box.hidden && Math.abs(bb.width - r.width / 2) < 6 && Math.abs(bb.left + bb.width / 2 - cx) < 2, `${bb.width.toFixed(0)} von ${r.width.toFixed(0)}`);
      drag(grab('turn'), cx, bb.bottom, cx - 100, cy); check('Am Griff drehen', get(b.id).transform.rotation === 90, get(b.id).transform.rotation);
      T.actions.axis(); T.player.seek(0); const sc = document.getElementById('scroller'), s = sc.getBoundingClientRect(), segBox = document.querySelector('.lane.main .seg').getBoundingClientRect();
      sc.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: segBox.left + 20, clientY: s.top + 40 })); check('Vorschauachse zeigt die Stelle unter der Maus', T.player.peek > 0 && T.player.time === 0, T.player.peek); T.actions.axis(); check('Vorschauachse aus', T.player.peek === null);
      const { SOUNDS } = await import('/src/sfx.js'), before = T.project().tracks.flatMap((t) => t.segments).length; for (const k of Object.keys(SOUNDS)) await T.addSound(k);
      const sounds = T.project().tracks.flatMap((t) => t.segments).length - before; check(`Alle ${Object.keys(SOUNDS).length} Soundeffekte`, sounds === Object.keys(SOUNDS).length && !M.validateProject(T.project()).length, sounds);
      const mix = await sound((await T.exportVideo(T.project(), { audioOnly: true })).file); check('Soundeffekte sind im Export zu hören', rms(mix, 0, 0.5) > 0.02, rms(mix, 0, 0.5).toFixed(3));
      T.setTab('caption'); document.querySelector('#panel .import').click(); check('Untertitel in der Liste', document.querySelectorAll('.captions button').length === 1);
      T.select(null); T.setTab('adjust'); document.querySelector('#panel .card').click(); check('Anpassung als Spur', T.project().tracks.some((t) => t.kind === 'effect' && t.segments.length) && document.querySelector('#props [aria-selected=true]').textContent === 'Anpassen');
    });

    // Neu in 0.5
    await step('Farben und Farbräder', async () => {
      const { defaultGrade } = await import('/src/core/color.js'), [pic] = await fresh(f.bild), a = T.edit((p) => E.addClip(p, pic)), flat = all(await look(0)).slice(), weak = [];
      for (const k of ['tint', 'highlights', 'shadows', 'whites', 'blacks', 'brilliance', 'sharpen', 'clarity', 'grain', 'fade']) { seg(a.id, (s) => { s.adjust = { ...M.defaultAdjust(), [k]: 0.8 }; }); const d = diff(flat, all(await look(0))); if (d < 0.25) weak.push(`${k} ${d.toFixed(2)}`); }
      check('Alle zehn neuen Farbregler wirken', !weak.length, weak.join(', ') || 'ja');
      seg(a.id, (s) => { s.off = { adjust: true }; }); check('Häkchen aus: Regler ohne Wirkung', diff(flat, all(await look(0))) < 0.5);
      seg(a.id, (s) => { s.adjust = M.defaultAdjust(); s.off = {}; });
      const mean = (d, c) => { let n = 0; for (let i = c; i < d.length; i += 4) n += d[i]; return n / (d.length / 4); }, dull = [];
      for (let i = 0; i < 4; i++) { seg(a.id, (s) => { s.grade = defaultGrade(); s.grade.wheels[i] = [0, -0.8, 0]; }); const d = all(await look(0)), more = mean(d, 0) - mean(flat, 0) - (mean(d, 2) - mean(flat, 2)); if (more < 1) dull.push(`${i}: ${more.toFixed(1)}`); }
      check('Alle vier Farbräder färben nach Rot', !dull.length, dull.join(', ') || 'ja');
      seg(a.id, (s) => { s.off = { wheels: true }; }); check('Farbrad abgeschaltet', diff(flat, all(await look(0))) < 0.5);
      seg(a.id, (s) => { s.off = {}; s.grade = null; });
      T.select(a.id); T.showProps('Anpassen', 'Farbrad'); const disc = document.querySelector('.disc'), r = disc.getBoundingClientRect(), fire = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, detail: 1, clientX: x, clientY: y }));
      fire(disc, 'pointerdown', r.left + r.width / 2, r.top + r.height / 2); fire(window, 'pointermove', r.left + r.width / 2, r.top + 4); fire(window, 'pointerup', r.left + r.width / 2, r.top + 4);
      check('Farbrad mit der Maus ziehen', get(a.id).grade?.wheels[0][1] < -0.8 && !document.getElementById('inspector').dataset.dragging, JSON.stringify(get(a.id).grade?.wheels[0]));
      T.actions.undo(); check('Farbrad ist ein Schritt zurück', !get(a.id).grade?.wheels?.[0][1]);
    });
    await step('Alle Übergänge, Filter und Gruppen', async () => {
      const { TRANSITIONS, FILTERS } = await import('/src/engine/compositor.js'), { EFFECTS } = await import('/src/engine/gl.js'), { ANIM_IN, ANIM_LOOP, TEXT_IN, TEXT_LOOP } = await import('/src/core/animation.js');
      const [pic, clip] = await fresh(f.bild, f.clip), a = T.edit((p) => E.addClip(p, pic)), b = T.edit((p) => E.addClip(p, clip)), end = get(a.id).duration, plain = all(await look(end - 100000)).slice(), dead = [];
      for (const k of Object.keys(TRANSITIONS)) { T.edit((p) => E.setTransition(p, a.id, k, S)); const at = M.segEnd(get(a.id)), one = all(await look(at - 300000)).slice(), two = all(await look(at + 300000)).slice(); if (diff(one, plain) < 0.5 && diff(two, one) < 0.5) dead.push(k); }
      check(`Alle ${Object.keys(TRANSITIONS).length} Übergänge sind sichtbar`, !dead.length, dead.join(', ') || 'ja'); T.edit((p) => E.setTransition(p, a.id, null));
      const same = []; for (const k of Object.keys(FILTERS)) { seg(a.id, (s) => { s.filter = k; }); if (diff(all(await look(S)), plain) < 0.5) same.push(k); } seg(a.id, (s) => { s.filter = null; }); check(`Alle ${Object.keys(FILTERS).length} Filter wirken`, !same.length, same.join(', ') || 'ja');
      const lost = Object.entries({ effect: EFFECTS, transition: TRANSITIONS, filter: FILTERS, in: { ...ANIM_IN, ...TEXT_IN }, loop: { ...ANIM_LOOP, ...TEXT_LOOP } }).flatMap(([k, all]) => { const listed = Object.values(T.GROUPS[k]).flat(); return [...Object.keys(all).filter((x) => !listed.includes(x)), ...listed.filter((x) => !all[x])].map((x) => `${k}:${x}`); }); check('Jede Kachel liegt in einer Gruppe', !lost.length, lost.join(', ') || 'ja');
    });
    await step('Lage und Ausrichten', async () => {
      const { segmentBox } = await import('/src/engine/compositor.js'), [pic] = await fresh(f.bild), a = T.edit((p) => E.addClip(p, pic)); seg(a.id, (s) => { s.transform.scale = 0.5; s.transform.sx = 0.5; }); T.select(a.id); const c = await look(0);
      check('Breite und Höhe getrennt', Math.max(...px(c, 0.35, 0.5)) < 5 && Math.max(...px(c, 0.45, 0.5)) > 20, `${px(c, 0.35, 0.5)} / ${px(c, 0.45, 0.5)}`);
      T.showProps('Video', 'Einfach'); for (const [n, ok] of [['Links ausrichten', (t) => Math.abs(t.x + 0.75) < 0.01], ['Unten ausrichten', (t) => Math.abs(t.y + 0.5) < 0.01], ['Waagerecht mittig ausrichten', (t) => Math.abs(t.x) < 0.01], ['Oben ausrichten', (t) => Math.abs(t.y - 0.5) < 0.01], ['Rechts ausrichten', (t) => Math.abs(t.x - 0.75) < 0.01], ['Senkrecht mittig ausrichten', (t) => Math.abs(t.y) < 0.01]]) { document.querySelector(`#inspector [aria-label="${n}"]`).click(); const { x, y } = get(a.id).transform; check(n, ok({ x, y }), `${x}, ${y}`); }
      T.player.seek(S); document.querySelector('#inspector .headtools [aria-label="Keyframe setzen"]').click(); check('Gruppen-Keyframe setzt Größe, Lage und Drehung', ['scale', 'x', 'y', 'rotation'].every((k) => get(a.id).keyframes[k]?.length === 1));
      T.player.seek(0); document.querySelector('#inspector .headtools [aria-label="Nächster Keyframe"]').click(); check('Zum nächsten Keyframe springen', T.player.time === S, T.player.time);
      document.querySelector('#inspector [aria-label="Verwandeln zurücksetzen"]').click(); check('Gruppe zurücksetzen', get(a.id).transform.scale === 1 && get(a.id).transform.sx === 1 && !get(a.id).keyframes.x?.length);
    });
    await step('Auswahl, Voreinstellungen, Cover, Bibliothek', async () => {
      const [pic, clip] = await fresh(f.bild, f.clip), a = T.edit((p) => E.addClip(p, pic)), b = T.edit((p) => E.addClip(p, clip)), t1 = T.edit((p) => E.addText(p, 0)), t2 = T.edit((p) => E.addText(p, 4 * S)); T.select(a.id);
      const el = (id) => document.querySelector(`.seg[data-id="${id}"]`), ev = (target, type, x, y, more) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, ...more }));
      ev(el(t1.id), 'pointerdown', el(t1.id).getBoundingClientRect().left + 8, el(t1.id).getBoundingClientRect().top + 8, { ctrlKey: true }); check('Strg+Klick wählt dazu', T.picked().length === 2 && document.querySelectorAll('.seg.sel').length === 2, T.picked().length);
      T.pickMany([t1.id, t2.id]); await new Promise((r) => setTimeout(r, 60)); const r = el(t1.id).getBoundingClientRect(), before = [get(t1.id).start, get(t2.id).start]; ev(el(t1.id), 'pointerdown', r.left + 20, r.top + 8); ev(window, 'pointermove', r.left + 60, r.top + 8); ev(window, 'pointermove', r.left + 160, r.top + 8); ev(window, 'pointerup', r.left + 160, r.top + 8);
      const by = [get(t1.id).start - before[0], get(t2.id).start - before[1]]; check('Mehrere Clips gemeinsam verschieben', by[0] > 0 && Math.abs(by[0] - by[1]) < 50000 && !M.validateProject(T.project()).length, by);
      T.actions.group(); T.select(a.id); const q = el(t2.id).getBoundingClientRect(); ev(el(t2.id), 'pointerdown', q.left + 8, q.top + 8); ev(window, 'pointerup', q.left + 8, q.top + 8); check('Gruppe wird gemeinsam ausgewählt', T.picked().length === 2 && T.picked().includes(t1.id), T.picked().length);
      T.actions.ungroup(); check('Gruppe aufgelöst', !get(t1.id).group && !get(t2.id).group); T.pickMany([t1.id, t2.id]);
      T.actions.delete(); check('Mehrere Clips gemeinsam löschen', !M.findSegment(T.project(), t1.id) && !M.findSegment(T.project(), t2.id)); T.actions.undo(); check('und in einem Schritt zurück', !!M.findSegment(T.project(), t1.id) && !!M.findSegment(T.project(), t2.id));
      seg(a.id, (s) => { s.adjust.saturation = -1; }); T.select(a.id); T.showProps('Anpassen', 'Einfach'); const press = (box, label) => [...document.querySelectorAll(`${box} button`)].find((x) => x.textContent.trim() === label).click();
      press('#propsfoot', 'Auf alle anwenden'); check('Farben auf alle anwenden', get(b.id).adjust.saturation === -1);
      press('#propsfoot', 'Als Voreinstellung speichern'); await new Promise((r) => setTimeout(r, 50)); document.getElementById('askValue').value = 'Grau'; document.querySelector('#askDialog [value=ok]').click(); await new Promise((r) => setTimeout(r, 80));
      seg(b.id, (s) => { s.adjust.saturation = 0; }); T.select(b.id); T.setTab('adjust', 'Deine Voreinstellungen'); document.querySelector('#panel .card').click(); check('Eigene Voreinstellung speichern und anwenden', get(b.id).adjust.saturation === -1 && document.querySelector('#panel .card').textContent.includes('Grau'));
      T.setTab('filter', 'Filterbibliothek'); document.querySelector('#panel .star').click(); T.setTab('filter', 'Gespeichert'); check('Mit dem Stern gemerkt', document.querySelectorAll('#panel .card').length === 1);
      T.setTab('text', 'Texteffekte'); T.select(t1.id); const old = JSON.stringify(get(t1.id).style); [...document.querySelectorAll('#panel .card')].at(-1).click(); check('Texteffekt färbt den Text um', JSON.stringify(get(t1.id).style) !== old);
      T.player.seek(S); await T.setCover(); check('Cover gesetzt', T.project().cover?.time === S && T.project().cover.url.startsWith('data:image/png'));
      const out = await T.exportVideo(T.project(), {}), tags = await (await open(out.file)).getMetadataTags(); check('Cover steckt in der Videodatei', tags.images?.length === 1 && tags.images[0].data.length > 500, tags.images?.[0]?.mimeType);
      const count = Object.keys(T.project().materials).length; await T.addStock('dawn'); check('Hintergrund aus der Bibliothek', Object.keys(T.project().materials).length === count + 1 && !M.validateProject(T.project()).length);
      const big = document.getElementById('view').width; T.prefs.quality = 0.5; T.changed(); await look(0); check('Halbe Vorschauqualität', document.getElementById('view').width === big / 2, document.getElementById('view').width); T.prefs.quality = 1; T.changed();
      document.getElementById('menu').click(); check('Menü mit Untermenüs', document.querySelectorAll('#popup>.more').length === 5); document.getElementById('menu').click();
      check('Name', document.querySelector('.brand').textContent === 'Reelmancer' && document.title.includes('Reelmancer'), document.title);
    });

    await step('Startseite', async () => {
      const [pic] = await fresh(f.bild); T.edit((p) => { p.name = 'Ferien'; E.addClip(p, pic); }); const file = f.bild.path.replace(/[^\\/]+$/, 'ferien.schnitt'), text = JSON.stringify(T.project(), null, 1);
      await window.host.saveProject({ path: file, text, name: 'Ferien' }); await window.host.recentAdd({ path: file, name: 'Ferien', duration: 3 * S, thumb: '' }); await window.host.recentAdd({ path: 'C:/fremd.schnitt', name: 'fremd', duration: 1 });
      await T.load(M.createProject()); await T.goHome(true); const cards = [...document.querySelectorAll('#home .proj')]; check('Startseite listet nur eigene gespeicherte Projekte', cards.length === 1 && cards[0].textContent.includes('Ferien') && !document.getElementById('home').hidden, cards.length);
      cards[0].querySelector('.shot').click(); for (let i = 0; i < 60 && !document.getElementById('home').hidden; i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 400));
      check('Projekt von der Startseite öffnen', document.getElementById('home').hidden && T.project().name === 'Ferien' && M.mainTrack(T.project()).segments.length === 1);
      check('Vorschaubild in der Projektliste', (await window.host.recentList())[0].thumb.length > 500); let refused = false; await window.host.recentOpen('C:/fremd.schnitt').catch(() => { refused = true; }); check('Fremde Pfade werden abgelehnt', refused);
      await window.host.recentRemove(file); check('Eintrag entfernen lässt die Datei liegen', !(await window.host.recentList()).length && (await window.host.saveProject({ path: file, text, name: 'x' })) === file); await window.host.recentAdd({ path: file, name: 'Ferien', duration: 3 * S, thumb: '' }); await T.remember();
    });

    // Aufbau für die Bilder
    await step('Aufbau', async () => {
      const [m, clip] = await fresh(f.bild, f.clip); const g = T.edit((p) => E.addClip(p, m)); T.edit((p) => E.addClip(p, clip));
      T.edit((p) => { const s = M.findSegment(p, g.id).segment; s.effects = [{ type: 'film', amount: 0.5 }]; s.curve = null; E.addText(p, 0, { text: '🎬', style: { ...M.defaultTextStyle(), size: 30 }, transform: { ...M.defaultTransform(), x: 0.6, y: 0.5 } }); p.markers.push(S, 2 * S); });
      T.select(g.id); T.actions.fit(); T.setTab('effect'); await look(1.2 * S);
    });
    return out;
  }, files);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(400); await shot('effekte.png');
  const hide = () => run(() => { document.getElementById('toast').hidden = true; });
  await run(() => { const T = window.__test; T.setTab('sticker'); T.showProps('Anpassen', 'HSL'); }); await hide(); await wait(200); await shot('farbe.png');
  await run(() => { const T = window.__test, s = T.M.mainTrack(T.project()).segments[1]; T.edit((p) => { T.M.findSegment(p, s.id).segment.curve = [[0, 2.5], [0.35, 2.5], [0.45, 0.4], [0.6, 0.4], [0.7, 2.5], [1, 2.5]]; }); T.select(s.id); T.setTab('text', 'Textvorlagen'); T.showProps('Geschwindigkeit', 'Kurve'); }); await wait(300); await shot('tempo.png');
  for (const [name, tab, page, props, sub] of [['farbrad.png', 'transition', 'Übergänge', 'Anpassen', 'Farbrad'], ['animation.png', 'text', 'Texteffekte', 'Animation', 'Einblenden'], ['medien.png', 'media', 'Importieren', 'Video', 'Einfach'], ['maske.png', 'media', 'Bibliothek', 'Video', 'Maske'], ['kurven.png', 'text', 'Text hinzufügen', 'Anpassen', 'Kurven']]) { await run(({ tab, page, props, sub }) => { const T = window.__test; T.select(T.M.mainTrack(T.project()).segments[0].id); T.setTab(tab, page); T.showProps(props, sub); document.getElementById('toast').hidden = true; }, { tab, page, props, sub }); await wait(250); await shot(name); }
  await run(() => { const T = window.__test; T.select(T.M.mainTrack(T.project()).segments[1].id); });
  await run(() => { const T = window.__test; T.setTab('audio', 'Soundeffekte'); T.showProps('Audio', 'Stimmeffekte'); }); await wait(200); await shot('audio.png');
  await run(() => { window.__test.setTab('transition'); window.__test.showProps('Geschwindigkeit', 'Kurve'); }); await wait(100);
  await run(() => window.__test.goHome(true)); await wait(300); await shot('startseite.png'); await run(() => window.__test.goHome(false)); await wait(100);
  // Kurvenpunkt mit der Maus ziehen
  const drag = await run(() => { const T = window.__test, r = document.querySelector('.curve').getBoundingClientRect(), id = T.M.mainTrack(T.project()).segments[1].id; return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.25, id }; });
  await run(({ x, y }) => { const c = document.querySelector('.curve'), ev = (t, target, dx, dy) => target.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, detail: 1, clientX: x + dx, clientY: y + dy })); ev('pointerdown', c, 0, 0); ev('pointermove', window, 0, -10); ev('pointermove', window, 0, -20); ev('pointerup', window, 0, -20); }, drag);
  const pts = await run((id) => window.__test.M.findSegment(window.__test.project(), id).segment.curve, drag.id);
  (pts.length === 7 && pts[3][1] > 2 ? result.ok : result.fail).push(`Kurvenpunkt mit der Maus setzen und ziehen (${JSON.stringify(pts[3])})`);
  return result;
}
