// Zweiter Ende-zu-Ende-Teil: Bild, WAV, Zuschnitt, Maske, Filterspur, alle Übergänge, weitere Codecs, Hochformat.
import fs from 'node:fs/promises';
import path from 'node:path';

function wav(freq, seconds) {
  const rate = 44100, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 12000), 44 + i * 2);
  return b;
}

export async function runFormate({ dir, run, shot, register }) {
  const png = async (color, name) => {
    const b64 = await run(async (c) => {
      const o = new OffscreenCanvas(400, 400), x = o.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 400, 400);
      const b = new Uint8Array(await (await o.convertToBlob()).arrayBuffer()); return btoa(String.fromCharCode(...b));
    }, color);
    const f = path.join(dir, name); await fs.writeFile(f, Buffer.from(b64, 'base64')); return register(f);
  };
  await new Promise((r) => setTimeout(r, 300)); await shot('start.png');
  const files = [await png('#d02020', 'rot.png'), await png('#2040d0', 'blau.png')];
  const w = path.join(dir, 'ton.wav'); await fs.writeFile(w, wav(500, 8)); files.push(await register(w));

  const result = await run(async (infos) => {
    const T = window.__test, S = T.M.US, { E, M } = T, out = { ok: [], fail: [] };
    const check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
    for (const t of ['audio', 'text', 'sticker', 'effect', 'transition', 'caption', 'filter', 'adjust', 'media']) for (const page of (T.setTab(t), T.subs())) { T.setTab(t, page); check(`Leerer Reiter ${t}, ${page}`, !/null|undefined|NaN/.test(document.body.innerText)); }
    await T.addFiles(infos);
    const [red, blue, tone] = Object.values(T.project().materials);
    check('Bilder und WAV gelesen', red.kind === 'image' && tone.kind === 'audio' && Math.abs(tone.duration - 8 * S) < 1000, `${red.kind}, ${tone.kind}, ${tone.duration / S}s`);
    const px = (ctx, x, y) => [...ctx.getImageData(Math.floor(x * ctx.canvas.width), Math.floor(y * ctx.canvas.height), 1, 1).data].slice(0, 3);
    const isRed = (c) => c[0] > 150 && c[2] < 90, isBlue = (c) => c[2] > 150 && c[0] < 90, isBlack = (c) => Math.max(...c) < 30;
    const seg = (id, fn) => T.edit((p) => fn(M.findSegment(p, id).segment));
    const look = async (t) => { T.player.seek(t); if (!(await T.player.settled())) check(`Vorschau ${t}`, false); return T.player.ctx; };

    // Zuschnitt und Masken auf dem ersten Bild
    const a = T.edit((p) => E.addClip(p, red)), b = T.edit((p) => E.addClip(p, blue));
    let c = await look(S); check('Bild füllt die quadratische Leinwand', isRed(px(c, 0.05, 0.05)) && c.canvas.width === c.canvas.height);
    seg(a.id, (s) => { s.crop.l = 0.5; }); c = await look(S);
    check('Zuschnitt links', isBlack(px(c, 0.25, 0.5)) && isRed(px(c, 0.75, 0.5)));
    seg(a.id, (s) => { s.crop.l = 0; s.mask = { shape: 'circle', x: 0, y: 0, w: 0.5, h: 0.5, feather: 0, invert: false }; }); c = await look(S);
    check('Kreismaske', isRed(px(c, 0.5, 0.5)) && isBlack(px(c, 0.1, 0.1)) && isBlack(px(c, 0.3, 0.3)));
    seg(a.id, (s) => { s.mask.invert = true; }); c = await look(S);
    check('Maske umgekehrt', isBlack(px(c, 0.5, 0.5)) && isRed(px(c, 0.1, 0.1)));
    seg(a.id, (s) => { s.mask = { shape: 'rect', x: 0.5, y: 0.5, w: 0.5, h: 0.5, feather: 0.5, invert: false }; }); c = await look(S);
    const soft = px(c, 0.5, 0.25)[0];
    check('Rechteckmaske oben rechts mit weicher Kante', isBlack(px(c, 0.25, 0.75)) && px(c, 0.75, 0.25)[0] > 150 && soft > 40 && soft < 180, soft);
    T.select(a.id); await new Promise((r) => setTimeout(r, 200)); out.masked = true;

    // Grüne Fläche in zwei Helligkeiten mit rotem Quadrat für den Greenscreen-Test
    const oc = new OffscreenCanvas(400, 400), ox = oc.getContext('2d');
    ox.fillStyle = '#12b83a'; ox.fillRect(0, 0, 400, 400); ox.fillStyle = '#0c8a2b'; ox.fillRect(0, 0, 400, 80); ox.fillStyle = '#d02020'; ox.fillRect(150, 150, 100, 100);
    window.__green = btoa(String.fromCharCode(...new Uint8Array(await (await oc.convertToBlob()).arrayBuffer())));

    // Export mit Maske muss der Vorschau entsprechen
    const tone1 = T.edit((p) => E.addClip(p, tone, { start: 0 })); T.edit((p) => E.trimSegment(p, tone1.id, 'end', -2 * S));
    seg(tone1.id, (s) => { s.fadeIn = 2 * S; });
    const open = async (file) => new L.Input({ formats: L.ALL_FORMATS, source: new L.UrlSource((await window.host.registerMedia(file)).url) });
    for (const codec of ['avc', 'hevc', 'av1']) {
      const r = await T.exportVideo(T.project(), { shortEdge: 480, fps: 25, codec });
      const input = await open(r.file), v = await input.getPrimaryVideoTrack(), ctx = (await new L.CanvasSink(v).getCanvas(1)).canvas.getContext('2d');
      check(`Export ${codec} → ${r.codecs.video}`, r.frames === 150 && Math.abs((await input.computeDuration()) - 6) < 0.1 && isBlack(px(ctx, 0.25, 0.75)) && px(ctx, 0.75, 0.25)[0] > 150 && Math.abs(px(ctx, 0.5, 0.25)[0] - soft) < 25, `${r.width}x${r.height}`);
      if (codec === 'avc') {
        const level = async (t) => { let m = 0; for await (const { buffer } of new L.AudioBufferSink(await input.getPrimaryAudioTrack()).buffers(t, t + 0.05)) for (const x of buffer.getChannelData(0)) m = Math.max(m, Math.abs(x)); return m; };
        const l1 = await level(1), l3 = await level(3), l49 = await level(4.98);
        check('Einblenden des Tons', l1 / l3 > 0.4 && l1 / l3 < 0.6, (l1 / l3).toFixed(2));
        check('Kein Aussetzer an der Abschnittsgrenze', Math.abs(l49 - l3) < 0.03, `${l3.toFixed(3)} / ${l49.toFixed(3)}`);
      }
    }

    // Alle Übergänge: vorher rot, hinterher blau, in der Mitte weder Fehler noch leeres Projekt
    seg(a.id, (s) => { s.mask = null; });
    const { TRANSITIONS } = await import('/src/engine/compositor.js');
    for (const type of Object.keys(TRANSITIONS)) {
      T.edit((p) => E.setTransition(p, a.id, type, S));
      const before = px(await look(2.4 * S), 0.9, 0.5), mid = px(await look(3 * S - 100000), 0.1, 0.5), after = px(await look(3.6 * S), 0.1, 0.5);
      check(`Übergang ${type}`, isRed(before) && isBlue(after), `Mitte ${mid}`);
    }
    T.setTab('transition'); out.uebergang = true;
    // Filterspur über allem
    T.setTab('filter'); T.select(null); await look(0.5 * S);
    [...document.querySelectorAll('#panel .card')].find((x) => x.textContent.includes('Schwarzweiß')).click();
    c = await look(0.6 * S); const g = px(c, 0.5, 0.5);
    check('Filterspur Schwarzweiß', Math.max(...g) - Math.min(...g) < 6 && T.project().tracks.some((t) => t.kind === 'effect'), g);
    document.getElementById('ratio').value = '9:16'; document.getElementById('ratio').dispatchEvent(new Event('change'));
    const r = await T.exportVideo(T.project(), { shortEdge: 360, fps: 30 }); check('Hochformat', r.width === 360 && r.height === 640, `${r.width}x${r.height}`);
    check('Projekt gültig', M.validateProject(T.project()).length === 0);
    const old = JSON.parse(JSON.stringify(T.project())); for (const t of old.tracks) for (const s of t.segments) { delete s.crop; delete s.mask; }
    await T.load(old); T.select(a.id); check('Älteres Projekt ohne Zuschnitt lädt', Math.max(...px(await look(2 * S), 0.5, 0.5)) > 40);
    T.edit((p) => { p.canvas.width = p.canvas.height = 1080; const s = M.findSegment(p, a.id).segment; s.mask = { shape: 'circle', x: 0, y: 0, w: 0.6, h: 0.6, feather: 0.1, invert: false }; });
    await look(2 * S);
    document.getElementById('inspector').scrollTop = 420;
    return out;
  }, files);
  const gf = path.join(dir, 'gruen.png');
  await fs.writeFile(gf, Buffer.from(await run(() => window.__green), 'base64'));
  const green = await run(async (info) => {
    const T = window.__test, { E, M } = T, S = M.US, out = { ok: [], fail: [] };
    await T.load(M.createProject()); await T.addFiles([info]);
    const m = Object.values(T.project().materials)[0];
    T.edit((p) => { p.canvas.background = '#2040d0'; });
    const g = T.edit((p) => E.addClip(p, m)); T.select(g.id); T.actions.fit(); T.player.seek(S); await T.player.settled();
    [...document.querySelectorAll('#inspector details')].find((d) => d.textContent.startsWith('Chroma-Key')).querySelector('input[type=checkbox]').click();
    await T.player.settled();
    const v = document.getElementById('view'), r = v.getBoundingClientRect();
    const px = (ctx, x, y) => [...ctx.getImageData(Math.floor(x * ctx.canvas.width), Math.floor(y * ctx.canvas.height), 1, 1).data].slice(0, 3);
    const raw = px(T.player.ctx, 0.1, 0.5);
    v.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * 0.1, clientY: r.top + r.height * 0.5 }));
    await T.player.settled();
    const color = M.findSegment(T.project(), g.id).segment.chroma?.color;
    const test = (ctx) => { const a = px(ctx, 0.1, 0.5), b = px(ctx, 0.5, 0.1), c = px(ctx, 0.5, 0.5); return { ok: a[2] > 180 && a[1] < 90 && b[2] > 180 && b[1] < 90 && c[0] > 180 && c[2] < 60, info: [a, b, c].join(' | ') }; };
    const add = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(`${name} (${info})`);
    add('Farbe aus dem Bild', raw[1] > 160 && color === '#12b83a', color);
    const live = test(T.player.ctx); add('Greenscreen in der Vorschau', live.ok, live.info);
    const ex = await T.exportVideo(T.project(), { shortEdge: 480, fps: 25 }), L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
    const input = new L.Input({ formats: L.ALL_FORMATS, source: new L.UrlSource((await window.host.registerMedia(ex.file)).url) });
    const done = test((await new L.CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(1)).canvas.getContext('2d')); add('Greenscreen im Export', done.ok, done.info);
    return out;
  }, await register(gf));
  result.ok.push(...green.ok); result.fail.push(...green.fail);
  await new Promise((r) => setTimeout(r, 300));
  await shot('greenscreen.png');
  return result;
}
