// Fünfter Ende-zu-Ende-Teil: Spracherkennung und Freistellen, beides ohne Netz mit den mitgelieferten Modellen.
export async function runKi({ run, shot }) {
  const result = await run(async () => {
    const T = window.__test, { E, M } = T, S = M.US, out = { ok: [], fail: [], notes: [] };
    const check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.stack ?? e.message); } };
    const segs = () => T.project().tracks.flatMap((t) => t.segments), cues = () => segs().filter((s) => s.caption).sort((a, b) => a.start - b.start);
    check('Mehrere Prozessorkerne sind freigegeben', window.crossOriginIsolated);
    await step('Untertitel', async () => {
      await T.load(M.createProject());
      const voice = (await window.host.voices()).find((v) => v.lang.startsWith('de')) ?? (await window.host.voices())[0], german = voice.lang.startsWith('de');
      const text = german ? 'Heute zeige ich euch meinen neuen Garten. Dort wachsen Tomaten und viele bunte Blumen.' : 'Today I will show you my new garden. There are tomatoes and many colorful flowers.';
      await T.speak(text, voice.id, 1, 2 * S);
      const clip = segs().find((s) => s.kind === 'audio'), t0 = performance.now(); await T.autoCaptions(german ? 'german' : 'english', null, true);
      const list = cues(), said = list.map((s) => s.text).join(' '); out.notes.push(`${voice.name}: "${said}" in ${((performance.now() - t0) / 1000).toFixed(1)} s für ${(clip.duration / S).toFixed(1)} s Ton`);
      const plain = (x) => x.toLowerCase().replace(/[^\p{L} ]/gu, '').split(/\s+/), want = plain(text), got = new Set(plain(said)), hit = want.filter((w) => got.has(w)).length;
      check('Gesprochener Text wird erkannt', hit / want.length >= 0.7, `${hit} von ${want.length} Wörtern`);
      check('Mehrere Untertitel, keiner überlappt', list.length >= 2 && list.every((s, i) => !i || list[i - 1].start + list[i - 1].duration <= s.start + 1), list.length);
      check('Untertitel liegen auf dem Ton', list[0].start >= clip.start - 0.3 * S && list[0].start < clip.start + 1.2 * S && M.segEnd(list.at(-1)) <= M.segEnd(clip) + 0.8 * S, `${list[0].start / S} bis ${M.segEnd(list.at(-1)) / S}, Ton ab ${clip.start / S}`);
      check('Jedes Wort hat seine Zeit', list.every((s) => s.words?.length === s.text.split(/\s+/).length && s.words.every(([a, b], i) => b > a && (!i || a >= s.words[i - 1][0]))));
      const n = list.length, t1 = performance.now(); await T.autoCaptions(german ? 'german' : 'english', clip.id, true); out.notes.push(`zweiter Lauf ${((performance.now() - t1) / 1000).toFixed(1)} s`); check('Erneuter Lauf ersetzt statt zu verdoppeln', cues().length === n, `${cues().length} statt ${n}`);
      // Abbrechen lässt alles, wie es war
      const run = T.autoCaptions(german ? 'german' : 'english', null, true); await new Promise((r) => setTimeout(r, 700)); document.querySelector('#live button').click(); await run; check('Abbrechen geht und ändert nichts', cues().length === n && !T.isBusy() && document.getElementById('live').hidden);
      T.player.seek(list[0].start + 0.5 * S); await T.player.settled();
    });
    return out;
  });
  await shot('ki-untertitel.png');
  const second = await run(async () => {
    const T = window.__test, { E, M } = T, out = { ok: [], fail: [] };
    const check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    try {
      // Gezeichnete Person vor blauem Hintergrund, darunter eine grüne Fläche
      const make = async (draw) => { const c = new OffscreenCanvas(640, 640), x = c.getContext('2d'); draw(x); const file = await window.host.writeAsset({ name: 'Probe', extension: 'png', data: new Uint8Array(await (await c.convertToBlob()).arrayBuffer()) }); return T.Media.probe(file); };
      const person = await make((x) => {
        x.fillStyle = '#7fa8c9'; x.fillRect(0, 0, 640, 640);
        x.fillStyle = '#7a2f3a'; x.beginPath(); x.moveTo(110, 640); x.bezierCurveTo(120, 470, 220, 440, 270, 425); x.lineTo(370, 425); x.bezierCurveTo(420, 440, 520, 470, 530, 640); x.fill();
        x.fillStyle = '#c98f6e'; x.fillRect(275, 350, 90, 100); x.fillStyle = '#e0a884'; x.beginPath(); x.ellipse(320, 265, 92, 122, 0, 0, 7); x.fill();
        x.fillStyle = '#3a2618'; x.beginPath(); x.ellipse(320, 190, 104, 78, 0, Math.PI, 0); x.fill(); x.fillRect(216, 188, 22, 90); x.fillRect(402, 188, 22, 90);
        for (const e of [282, 358]) { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(e, 258, 16, 9, 0, 0, 7); x.fill(); x.fillStyle = '#2b1a10'; x.beginPath(); x.arc(e, 258, 7, 0, 7); x.fill(); x.fillRect(e - 20, 234, 40, 6); }
        x.strokeStyle = '#a86a50'; x.lineWidth = 5; x.beginPath(); x.moveTo(320, 262); x.lineTo(311, 302); x.lineTo(327, 304); x.stroke(); x.strokeStyle = '#a03f44'; x.lineWidth = 9; x.beginPath(); x.arc(320, 318, 28, 0.35, 2.8); x.stroke();
      }), green = await make((x) => { x.fillStyle = '#00c040'; x.fillRect(0, 0, 640, 640); });
      const p = M.createProject(); p.canvas.width = 640; p.canvas.height = 640; await T.load(p);
      T.edit((q) => E.addClip(q, E.addMaterial(q, green))); const s = T.edit((q) => E.addClip(q, E.addMaterial(q, person), { overlay: true, start: 0 }));
      T.player.seek(1e6); await T.player.settled();
      const px = (x, y) => [...T.player.ctx.getImageData(Math.floor(x * T.player.ctx.canvas.width), Math.floor(y * T.player.ctx.canvas.height), 1, 1).data].slice(0, 3), isGreen = (c) => c[1] > 150 && c[0] < 70 && c[2] < 110;
      check('Vorher verdeckt der Hintergrund alles', !isGreen(px(0.05, 0.1)));
      await T.loadCutout(); T.edit((q) => { M.findSegment(q, s.id).segment.cutout = { edge: 0.5, soft: 0.3, invert: false }; }); await T.player.settled();
      check('Hintergrund ist weg', isGreen(px(0.05, 0.1)) && isGreen(px(0.95, 0.1)), `${px(0.05, 0.1)}`); check('Person bleibt stehen', !isGreen(px(0.5, 0.45)) && !isGreen(px(0.5, 0.85)), `${px(0.5, 0.45)} / ${px(0.5, 0.85)}`);
      window.__s = s.id;
    } catch (e) { check('Freistellen', false, e.stack ?? e.message); }
    return out;
  });
  await shot('ki-freistellen.png');
  const third = await run(async () => {
    const T = window.__test, { M } = T, out = { ok: [], fail: [] }, check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    try {
      T.edit((q) => { M.findSegment(q, window.__s).segment.cutout.invert = true; }); await T.player.settled();
      const c = T.player.ctx, d = [...c.getImageData(c.canvas.width >> 1, Math.floor(c.canvas.height * 0.45), 1, 1).data]; check('Umkehren nimmt die Person heraus', d[1] > 150 && d[0] < 70, `${d.slice(0, 3)}`);
      T.edit((q) => { M.findSegment(q, window.__s).segment.cutout.invert = false; });
      const file = await (await T.exportVideo(T.project(), { shortEdge: 480, fps: 25 })).file;
      const m = await T.Media.probe(await window.host.registerMedia(file)), [t] = await T.Media.thumbnails(m), x = t.getContext('2d'), g = [...x.getImageData(Math.floor(t.width * 0.05), Math.floor(t.height * 0.1), 1, 1).data], h = [...x.getImageData(t.width >> 1, Math.floor(t.height * 0.45), 1, 1).data];
      check('Export stellt genauso frei', g[1] > 140 && g[0] < 90 && !(h[1] > 150 && h[0] < 70), `${g.slice(0, 3)} / ${h.slice(0, 3)}`);
    } catch (e) { check('Freistellen im Export', false, e.stack ?? e.message); }
    return out;
  });
  for (const r of [second, third]) { result.ok.push(...r.ok); result.fail.push(...r.fail); }
  return result;
}
