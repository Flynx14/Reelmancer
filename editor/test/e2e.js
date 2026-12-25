// Ende-zu-Ende-Test in echtem Electron: erzeugt Testmedien, schneidet, exportiert und prüft die fertige Datei.
import fs from 'node:fs/promises';
import path from 'node:path';
import { runFormate } from './e2e-formate.js';
import { runMehr } from './e2e-mehr.js';
import { runNeu } from './e2e-neu.js';
import { runKi } from './e2e-ki.js';
import { runPro } from './e2e-pro.js';
import { runClaude } from './e2e-claude.js';
import { runNeun } from './e2e-neun.js';

export async function runE2E({ app, win, ROOT, register }) {
  const dir = app.getPath('userData');
  const shots = path.join(ROOT, 'test', 'bilder');
  await fs.mkdir(shots, { recursive: true });
  await fs.mkdir(dir, { recursive: true });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/^INFO:|Erkennung wurde abgebrochen|odml\.pa\.googleapis\.com/.test(e.message)) errors.push(e.message); });
  // odml.pa…: MediaPipe will Nutzungszahlen senden; die Sicherheitsregeln des Fensters sperren das, die Meldung ist der Beleg
  const run = (fn, arg) => win.webContents.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`);
  const shot = async (name) => { const img = await win.webContents.capturePage(); await fs.writeFile(path.join(shots, name), img.toPNG()); };
  let code = 1;
  const timer = setTimeout(() => { console.log('ZEITÜBERSCHREITUNG', errors); app.exit(2); }, 420_000);
  win.webContents.once('did-finish-load', async () => {
    try {
      win.setPosition(-6000, 0); win.showInactive(); // außerhalb des Bildschirms, damit niemand gestört wird
      await run(() => new Promise((r) => { const w = () => (window.__test ? r() : setTimeout(w, 50)); w(); }));

      const part = process.argv.includes('--formate') ? runFormate : process.argv.includes('--mehr') ? runMehr : process.argv.includes('--neu') ? runNeu : process.argv.includes('--ki') ? runKi : process.argv.includes('--pro') ? runPro : process.argv.includes('--claude') ? runClaude : process.argv.includes('--neun') ? runNeun : null;
      if (part) {
        const result = await part({ dir, run, shot, register, win });
        if (errors.length) result.fail.push(`Konsolenfehler: ${errors.join(' | ')}`);
        console.log(JSON.stringify(result, null, 1));
        clearTimeout(timer); app.exit(result.fail.length ? 1 : 0);
        return;
      }

      // Zwei farbige Testvideos mit Ton (440 Hz / 880 Hz)
      const made = await run(async () => {
        const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
        const make = async (color, freq) => {
          const c = new OffscreenCanvas(640, 360), x = c.getContext('2d'), target = new L.BufferTarget();
          const out = new L.Output({ format: new L.Mp4OutputFormat(), target }), q = new L.Quality('high');
          const v = new L.CanvasSource(c, { codec: 'avc', quality: q }), a = new L.AudioBufferSource({ codec: 'aac', quality: q });
          out.addVideoTrack(v, { frameRate: 30 }); out.addAudioTrack(a);
          await out.start();
          const o = new OfflineAudioContext(2, 48000 * 4, 48000), osc = o.createOscillator(), g = o.createGain();
          osc.frequency.value = freq; g.gain.value = 0.4; osc.connect(g).connect(o.destination); osc.start();
          await a.add(await o.startRendering());
          for (let i = 0; i < 120; i++) { x.fillStyle = color; x.fillRect(0, 0, 640, 360); x.fillStyle = '#fff'; x.fillRect(i * 5, 160, 40, 40); await v.add(i / 30, 1 / 30); }
          await out.finalize();
          let s = ''; const b = new Uint8Array(target.buffer);
          for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
          return btoa(s);
        };
        return [await make('#c02020', 440), await make('#2040c0', 880)];
      });
      const files = [];
      for (const [i, b64] of made.entries()) { const f = path.join(dir, `clip${i + 1}.mp4`); await fs.writeFile(f, Buffer.from(b64, 'base64')); files.push(await register(f)); }

      const result = await run(async (infos) => {
        const T = window.__test, S = T.M.US, { E, M } = T, out = {};
        const check = (name, ok, info) => { (out[ok ? 'ok' : 'fail'] ??= []).push(info === undefined ? name : `${name} (${info})`); };
        await T.addFiles(infos);
        const [a, b] = Object.values(T.project().materials);
        check('Medien gelesen', a.width === 640 && a.hasAudio && Math.abs(a.duration - 4 * S) < 0.1 * S, `${a.width}x${a.height}, ${a.duration / S}s`);
        const s1 = T.edit((p) => E.addClip(p, a)), s2 = T.edit((p) => E.addClip(p, b));
        T.edit((p) => E.trimSegment(p, s1.id, 'end', -S));
        T.edit((p) => { E.setSpeed(p, s2.id, 2); M.findSegment(p, s2.id).segment.keepPitch = false; });
        T.edit((p) => E.setTransition(p, s1.id, 'dissolve', S));
        const pip = T.edit((p) => E.addClip(p, b, { overlay: true, start: 0 }));
        T.edit((p) => { const x = M.findSegment(p, pip.id).segment; Object.assign(x.transform, { scale: 0.3, x: 0.6, y: 0.6 }); x.volume = 0; });
        T.edit((p) => E.trimSegment(p, pip.id, 'end', -3 * S));
        const txt = T.edit((p) => E.addText(p, 0, { text: 'Mein Titel', duration: 2 * S, transform: { ...M.defaultTransform(), y: -0.6 } }));
        check('Dauer 3 s + 2 s', Math.abs(M.projectDuration(T.project()) - 5 * S) < 0.1 * S, M.projectDuration(T.project()) / S);
        const px = (ctx, x, y) => [...ctx.getImageData(Math.round(x * ctx.canvas.width), Math.round(y * ctx.canvas.height), 1, 1).data].slice(0, 3);
        const red = (c) => c[0] > 140 && c[2] < 90, blue = (c) => c[2] > 140 && c[0] < 90, mix = (c) => c[0] > 60 && c[2] > 60 && c[0] < 175 && c[2] < 175;
        const look = async (t) => { T.player.seek(t); check(`Vorschau bereit ${t / S}s`, await T.player.settled()); return T.player.ctx; };
        let c = await look(0.5 * S);
        check('Vorschau: Clip 1 rot', red(px(c, 0.1, 0.1)), px(c, 0.1, 0.1)); check('Vorschau: Bild-in-Bild blau', blue(px(c, 0.8, 0.12)), px(c, 0.8, 0.12));
        c = await look(3 * S); check('Vorschau: Überblendung', mix(px(c, 0.1, 0.1)), px(c, 0.1, 0.1));
        c = await look(4.5 * S); check('Vorschau: Clip 2 blau', blue(px(c, 0.1, 0.1)), px(c, 0.1, 0.1));
        await look(1 * S);
        T.select(txt.id); T.actions.fit();
        T.player.play(); const t0 = T.player.time; await new Promise((r) => setTimeout(r, 1000)); T.player.pause();
        check('Wiedergabe läuft in Echtzeit', Math.abs(T.player.time - t0 - S) < 0.25 * S, (T.player.time - t0) / S);

        const began = performance.now();
        const ex = await T.exportVideo(T.project(), { shortEdge: 720, fps: 30 });
        out.export = { ...ex, sekunden: +((performance.now() - began) / 1000).toFixed(1) };
        const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
        const info = await window.host.registerMedia(ex.file), input = new L.Input({ formats: L.ALL_FORMATS, source: new L.UrlSource(info.url) });
        const v = await input.getPrimaryVideoTrack(), au = await input.getPrimaryAudioTrack();
        check('Export 1280x720', (await v.getDisplayWidth()) === 1280 && (await v.getDisplayHeight()) === 720);
        check('Export dauert 5 s', Math.abs((await input.computeDuration()) - 5) < 0.12, await input.computeDuration());
        const sink = new L.CanvasSink(v), at = async (t) => (await sink.getCanvas(t)).canvas.getContext('2d');
        c = await at(0.5); check('Export: rot', red(px(c, 0.1, 0.1)), px(c, 0.1, 0.1)); check('Export: Bild-in-Bild', blue(px(c, 0.8, 0.12)), px(c, 0.8, 0.12));
        c = await at(3); check('Export: Überblendung', mix(px(c, 0.1, 0.1)), px(c, 0.1, 0.1));
        c = await at(4.5); check('Export: blau', blue(px(c, 0.1, 0.1)), px(c, 0.1, 0.1));
        // Tonhöhe über Nulldurchgänge: 440 Hz, dann 880 Hz bei doppeltem Tempo = 1760 Hz
        const freq = async (t) => { let n = 0, len = 0, prev = 0; for await (const { buffer } of new L.AudioBufferSink(au).buffers(t, t + 0.4)) { for (const x of buffer.getChannelData(0)) { if (prev < 0 && x >= 0) n++; prev = x; } len += buffer.duration; } return n / len; };
        const f1 = await freq(1), f2 = await freq(4);
        check('Export: Ton 440 Hz', Math.abs(f1 - 440) < 15, f1.toFixed(0)); check('Export: Ton 1760 Hz', Math.abs(f2 - 1760) < 40, f2.toFixed(0));

        T.edit((p) => { M.findSegment(p, s2.id).segment.keepPitch = true; });
        const ex2 = await T.exportVideo(T.project(), { shortEdge: 360, fps: 30 });
        const in2 = new L.Input({ formats: L.ALL_FORMATS, source: new L.UrlSource((await window.host.registerMedia(ex2.file)).url) }), au2 = await in2.getPrimaryAudioTrack();
        let n = 0, len = 0, prev = 0, peak = 0;
        for await (const { buffer } of new L.AudioBufferSink(au2).buffers(3.7, 4.5)) { for (const x of buffer.getChannelData(0)) { if (prev < 0 && x >= 0) n++; prev = x; peak = Math.max(peak, Math.abs(x)); } len += buffer.duration; }
        check('Export: doppeltes Tempo behält 880 Hz', Math.abs(n / len - 880) < 12 && peak > 0.3 && peak < 0.5, `${(n / len).toFixed(0)} Hz, Pegel ${peak.toFixed(2)}`);

        // Abbruch darf keine Datei hinterlassen
        const ctl = new AbortController(); let stopped = '';
        await T.exportVideo(T.project(), { shortEdge: 480, signal: ctl.signal, onProgress: (x) => { if (x > 0.1) ctl.abort(new Error('Stopp')); } }).catch((e) => { stopped = e.message; });
        check('Abbruch', stopped === 'Stopp', stopped);
        const before = JSON.stringify(T.project()); T.edit((p) => E.removeSegment(p, s1.id)); T.actions.undo();
        check('Rückgängig stellt alles wieder her', JSON.stringify(T.project()) === before);
        await T.load(JSON.parse(before)); check('Projekt neu laden', M.validateProject(T.project()).length === 0 && !T.Media.isOffline(a));
        T.select(s1.id); await look(0.8 * S);
        return out;
      }, files);
      const leftovers = (await fs.readdir(dir)).filter((f) => f.endsWith('.part'));
      (leftovers.length ? (result.fail ??= []) : result.ok).push('Keine Restdateien');

      // Echte Mausbedienung: rechte Kante von Clip 1 nach links ziehen, dann Tasten
      const box = await run(() => { const r = document.querySelector('.lane.main .seg').getBoundingClientRect(); return { x: r.right - 3, y: r.top + 54, d: window.__test.project().tracks[0].segments[0].duration }; });
      const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
      mouse('mouseMove', box.x, box.y); mouse('mouseDown', box.x, box.y);
      for (let i = 1; i <= 6; i++) { mouse('mouseMove', box.x - i * 15, box.y); await new Promise((r) => setTimeout(r, 30)); }
      mouse('mouseUp', box.x - 90, box.y);
      await new Promise((r) => setTimeout(r, 200));
      const after = await run(() => ({ d: window.__test.project().tracks[0].segments[0].duration, bad: window.__test.M.validateProject(window.__test.project()) }));
      (after.d < box.d && !after.bad.length ? result.ok : (result.fail ??= [])).push(`Kante mit der Maus ziehen (${box.d / 1e6}s → ${after.d / 1e6}s)`);
      const keys = async (keyCode, modifiers = []) => { for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers }); await new Promise((r) => setTimeout(r, 150)); };
      const count = () => run(() => window.__test.project().tracks[0].segments.length);
      const n0 = await count(); await keys('B', ['control']); const n1 = await count(); await keys('Delete'); const n2 = await count(); await keys('Z', ['control']); const n3 = await count();
      (n0 === 2 && n1 === 3 && n2 === 2 && n3 === 3 ? result.ok : (result.fail ??= [])).push(`Tasten Strg+B, Entf, Strg+Z (${[n0, n1, n2, n3]})`);
      await new Promise((r) => setTimeout(r, 400));
      await shot('editor.png');
      await run(() => { window.__test.setTab('filter'); window.__test.actions.menu(); }); await new Promise((r) => setTimeout(r, 200)); await shot('filter.png');
      await run(() => { window.__test.actions.menu(); document.getElementById('export').click(); }); await new Promise((r) => setTimeout(r, 200)); await shot('export.png');
      await run(() => { document.getElementById('exportDialog').close(); window.__test.actions.keys(); }); await new Promise((r) => setTimeout(r, 200)); await shot('tasten.png');
      const size = win.getSize(); win.setSize(1120, 660); await run(() => { document.getElementById('prefsDialog').close(); window.__test.select(window.__test.project().tracks[0].segments[0].id); window.__test.setTab('effect'); }); await new Promise((r) => setTimeout(r, 400)); await shot('klein.png'); win.setSize(...size);
      if (errors.length) (result.fail ??= []).push(`Konsolenfehler: ${errors.join(' | ')}`);
      console.log(JSON.stringify(result, null, 1));
      code = result.fail?.length ? 1 : 0;
    } catch (e) { console.log('ABBRUCH', e, errors); }
    clearTimeout(timer);
    await fs.rm(path.join(dir, 'export.mp4'), { force: true });
    app.exit(code);
  });
}
