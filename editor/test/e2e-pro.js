// Sechster Ende-zu-Ende-Teil: Personenfunktionen, Entfernen, Zeitlupe, Schneiden nach Text, Mehrkamera und Shorts.
export async function runPro({ run, shot }) {
  const all = { ok: [], fail: [], notes: [] }, take = (r) => { for (const k of ['ok', 'fail', 'notes']) all[k].push(...(r[k] ?? [])); };
  take(await run(async () => {
    const T = window.__test, { E, M, pro } = T, S = M.US, out = { ok: [], fail: [], notes: [] }, check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
    const person = (x, cx, cy, k) => {
      x.save(); x.translate(cx, cy); x.scale(k, k); x.translate(-320, -320);
      x.fillStyle = '#7a2f3a'; x.beginPath(); x.moveTo(110, 660); x.bezierCurveTo(120, 470, 220, 440, 270, 425); x.lineTo(370, 425); x.bezierCurveTo(420, 440, 520, 470, 530, 660); x.fill();
      x.fillStyle = '#c98f6e'; x.fillRect(275, 350, 90, 100); x.fillStyle = '#e0a884'; x.beginPath(); x.ellipse(320, 265, 92, 122, 0, 0, 7); x.fill();
      x.fillStyle = '#3a2618'; x.beginPath(); x.ellipse(320, 190, 104, 78, 0, Math.PI, 0); x.fill(); x.fillRect(216, 188, 22, 90); x.fillRect(402, 188, 22, 90);
      for (const e of [282, 358]) { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(e, 258, 16, 9, 0, 0, 7); x.fill(); x.fillStyle = '#2b1a10'; x.beginPath(); x.arc(e, 258, 7, 0, 7); x.fill(); x.fillRect(e - 20, 234, 40, 6); }
      x.strokeStyle = '#a86a50'; x.lineWidth = 5; x.beginPath(); x.moveTo(320, 262); x.lineTo(311, 302); x.lineTo(327, 304); x.stroke(); x.strokeStyle = '#a03f44'; x.lineWidth = 9; x.beginPath(); x.arc(320, 318, 28, 0.35, 2.8); x.stroke(); x.restore();
    };
    // Video schreiben: draw(x, t) je Bild, sound(t) je Abtastwert
    const film = async (name, seconds, draw, sound, w = 640, hh = 360) => {
      const c = new OffscreenCanvas(w, hh), x = c.getContext('2d'), target = new L.BufferTarget(), o = new L.Output({ format: new L.Mp4OutputFormat(), target }), q = new L.Quality('high'), v = new L.CanvasSource(c, { codec: 'avc', quality: q }), a = sound && new L.AudioBufferSource({ codec: 'aac', quality: q });
      o.addVideoTrack(v, { frameRate: 30 }); if (a) o.addAudioTrack(a); await o.start();
      if (a) { const b = new AudioBuffer({ length: Math.round(48000 * seconds), numberOfChannels: 2, sampleRate: 48000 }); for (const k of [0, 1]) { const d = b.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] = sound(i / 48000, k); } await a.add(b); }
      for (let i = 0; i < seconds * 30; i++) { draw(x, i / 30); await v.add(i / 30, 1 / 30); } await o.finalize();
      const f = await window.host.assetOpen({ name, extension: 'mp4' }); await window.host.exportWrite({ id: f.id, position: 0, data: new Uint8Array(target.buffer) }); await window.host.exportClose({ id: f.id, ok: true }); return T.Media.probe(await window.host.registerMedia(f.file));
    };
    Object.assign((window.__pro = {}), { film, person, check, out });
    const px = (x, y) => { const c = T.player.ctx; return [...c.getImageData(Math.floor(x * c.canvas.width), Math.floor(y * c.canvas.height), 1, 1).data].slice(0, 3); }, view = () => { const c = T.player.ctx; return c.getImageData(0, 0, c.canvas.width, c.canvas.height).data; }, far = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 16) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s / (a.length / 16) / 3; };
    window.__pro.px = px; window.__pro.view = view; window.__pro.far = far;
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.stack ?? e.message); } }; window.__pro.step = step;
    const walk = await film('Gang', 4, (x, t) => { x.fillStyle = '#7fa8c9'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#5b8f4d'; x.fillRect(0, 300, 640, 60); person(x, 150 + t * 85, 205, 0.5); }); window.__pro.walk = walk;
    const fresh = async (m, w = 640, hh = 360) => { const p = M.createProject(); p.canvas.width = w; p.canvas.height = hh; await T.load(p); const s = T.edit((q) => E.addClip(q, E.addMaterial(q, structuredClone(m)))); T.player.seek(s.start + 1.5 * S); await T.player.settled(); return s.id; }; window.__pro.fresh = fresh;
    const seg = (id) => M.findSegment(T.project(), id).segment; window.__pro.seg = seg;
    await T.loadCutout();
    await step('Auto-Zuschnitt', async () => {
      const id = await fresh(walk, 360, 640); await pro.reframe(id); const k = seg(id).keyframes; check('Auto-Zuschnitt setzt einen Weg', k.x?.length >= 2 && k.x[0].value > k.x.at(-1).value, k.x?.map((p) => p.value).join(' '));
      let hit = 0; for (const t of [0.3, 1.5, 2.7, 3.7]) { T.player.seek(t * S); await T.player.settled(); const c = T.player.ctx, d = view(), w = c.canvas.width, row = Math.floor(c.canvas.height * 0.9) * w; let sum = 0, n = 0; for (let x = 0; x < w; x++) { const i = (row + x) * 4; if (d[i] > 90 && d[i + 1] < 90) { sum += x; n++; } } if (n && Math.abs(sum / n / w - 0.5) < 0.17) hit++; else out.notes.push(`Zuschnitt bei ${t}: ${n ? (sum / n / w).toFixed(2) : 'niemand'}`); }
      check('Die Person bleibt in der Mitte', hit >= 3, `${hit} von 4`); const e = px(0.02, 0.02); check('Kein schwarzer Rand', e[0] + e[1] + e[2] > 200, `${e}`);
    });
    await step('Personeneffekte', async () => {
      const id = await fresh(walk), clean = view(), edge = px(0.03, 0.1);
      const set = async (fn) => { T.edit((q) => fn(M.findSegment(q, id).segment)); await T.player.settled(); return view(); };
      const types = Object.keys((await import('./engine/gl.js')).BODY), dead = []; for (const type of types) { const d = await set((x) => { x.body = { type, amount: 0.8, color: '#ff40a0' }; }); if (far(clean, d) < 0.4) dead.push(type); }
      check(`Alle ${types.length} Körpereffekte wirken`, !dead.length, dead.join(' ') || undefined);
      await set((x) => { x.body = { type: 'bodyColor', amount: 1, color: '#00ff00' }; }); const b = px(0.03, 0.1), m = px(0.43, 0.9); check('Der Hintergrundeffekt lässt die Person stehen', b[1] > 200 && b[0] < 60 && m[0] > m[1], `${b} / ${m}`);
      const lit = await set((x) => { x.body = null; x.light = { x: -0.8, y: 0.4, power: 1, dark: 0.4, color: '#ffd9a8' }; }); check('Neues Licht dunkelt die Umgebung ab', far(clean, lit) > 5 && px(0.95, 0.1)[2] < edge[2] - 20);
      const skin = await set((x) => { x.light = null; x.beauty = { smooth: 1, white: 1, rosy: 0, slim: 0, tall: 0, head: 0 }; }); check('Hautretusche wirkt nur auf die Person', far(clean, skin) > 0.1 && Math.abs(px(0.03, 0.1)[2] - edge[2]) < 3, far(clean, skin).toFixed(2));
      const thin = await set((x) => { x.beauty = { smooth: 0, white: 0, rosy: 0, slim: 1, tall: 0, head: 0 }; }), red = (d) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 95 && d[i + 1] < 75 && d[i + 2] < 85) n++; return n; }; check('Schlanker macht die Figur schmaler', red(thin) < red(clean) * 0.93, `${red(clean)} auf ${red(thin)}`);
      const back = await set((x) => { x.beauty = null; }); check('Ohne Retusche ist alles wie vorher', far(clean, back) < 0.5);
    });
    return out;
  }));
  await run(async () => { const T = window.__test, { M } = T, s = T.project().tracks.flatMap((t) => t.segments)[0]; T.edit((q) => { Object.assign(M.findSegment(q, s.id).segment, { body: { type: 'bodyNeon', amount: 0.9, color: '#ff3fa4' } }); }); T.pick?.(s.id); await T.player.settled(); });
  await shot('pro-koerpereffekt.png');
  take(await run(async () => {
    const T = window.__test, { E, M, pro } = T, S = M.US, { film, px, view, far, step, fresh, seg } = window.__pro, out = { ok: [], fail: [], notes: [] }, check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    await step('Entfernen', async () => {
      const m = await film('Logo', 3, (x, t) => { x.fillStyle = '#4a7a9c'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#ffffff'; x.fillRect(480, 40, 90, 50); x.fillStyle = '#d03030'; x.beginPath(); x.arc(80 + t * 160, 250, 30, 0, 7); x.fill(); }), id = await fresh(m), near = (c, want) => c.every((v, i) => Math.abs(v - want[i]) < 28);
      T.edit((q) => { M.findSegment(q, id).segment.erase = { points: [[0.4, 0.95], [0.9, 0.95], [0.9, 0.4], [0.4, 0.4]], plate: null }; }); await T.player.settled(); check('Entfernen füllt mit der Umgebung', near(px(0.82, 0.18), [74, 122, 156]), `${px(0.82, 0.18)}`);
      T.edit((q) => { M.findSegment(q, id).segment.erase = { points: [[-1, 0], [1, 0], [1, -0.95], [-1, -0.95]], plate: null }; }); await pro.plate(id); await T.player.settled(); check('Leerer Hintergrund löscht Bewegtes', !!seg(id).erase.plate && near(px((80 + 1.5 * 160) / 640, 250 / 360), [74, 122, 156]), `${px((80 + 1.5 * 160) / 640, 250 / 360)}`);
      check('Hintergrundbild steht nicht in der Mediathek', !T.project().materials[seg(id).erase.plate] || T.project().materials[seg(id).erase.plate].hidden === true); const still = await createImageBitmap(new Blob([await T.renderStill(T.project(), 1.5 * S, 360)])), q = new OffscreenCanvas(640, 360).getContext('2d'); q.drawImage(still, 0, 0, 640, 360); const g = [...q.getImageData(320, 250, 1, 1).data].slice(0, 3); check('Der Export zeigt dieselbe leere Stelle', near(g, [74, 122, 156]), `${g}`);
    });
    await step('Flimmern', async () => {
      const m = await film('Flimmern', 2, (x, t) => { const v = Math.round(110 + (Math.round(t * 30) % 2 ? 22 : -22)); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(0, 0, 640, 360); }), id = await fresh(m), span = async () => { const l = []; for (let i = 20; i < 28; i++) { T.player.seek(Math.round((i * S) / 30) + 2000); await T.player.settled(); l.push(px(0.5, 0.5)[0]); } return Math.max(...l) - Math.min(...l); };
      const before = await span(); await pro.flicker(id); const after = await span(); check('Flimmern geht zurück', before > 25 && after < before * 0.4, `${before} auf ${after}`);
    });
    await step('Verbessern und Unschärfe', async () => {
      const id = await fresh(window.__pro.walk), clean = view(); T.edit((q) => { M.findSegment(q, id).segment.enhance = 1; }); await T.player.settled(); check('Verbessern schärft', far(clean, view()) > 0.05, far(clean, view()).toFixed(2));
      T.edit((q) => { const x = M.findSegment(q, id).segment; x.enhance = 0; x.keyframes.x = [{ time: 0, value: -1, ease: 'linear' }, { time: 3 * S, value: 2, ease: 'linear' }]; }); await T.player.settled(); const sharp = view(); T.edit((q) => { M.findSegment(q, id).segment.motionBlur = 1; }); await T.player.settled(); check('Bewegungsunschärfe wirkt nur bei Bewegung', far(sharp, view()) > 0.2);
      T.edit((q) => { M.findSegment(q, id).segment.keyframes = {}; }); await T.player.settled(); check('Ohne Bewegung bleibt das Bild scharf', far(clean, view()) < 0.5, far(clean, view()).toFixed(2));
      await pro.balance(id); check('Automatischer Ausgleich stellt Regler', Object.values(seg(id).adjust).some((v) => v)); const other = T.edit((q) => E.addClip(q, E.addMaterial(q, structuredClone(window.__pro.walk)))); T.edit((q) => { M.findSegment(q, other.id).segment.adjust.brightness = 0; }); await pro.matchTo(id, other.id); check('Farbabgleich schreibt Kurven', !!seg(id).grade?.curves.r);
    });
    await step('Zeitlupe', async () => {
      const m = await film('Ball', 1, (x, t) => { x.fillStyle = '#203040'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#ffffff'; x.fillRect(Math.round(t * 10) * 40 + 40, 150, 60, 60); }), run = async (smooth) => { const id = await fresh(m); T.edit((q) => { E.setSpeed(q, id, 0.25); M.findSegment(q, id).segment.smooth = smooth; }); const f = await (await T.exportVideo(T.project(), { shortEdge: 360, fps: 30 })).file; return T.Media.probe(await window.host.registerMedia(f)); };
      const r = await run('flow'); check('Zeitlupe mit berechneter Bewegung exportiert', Math.abs(r.duration / S - 4) < 0.15, r.duration / S);
      const { Flow } = await import('./engine/flow.js'), pic = (at) => { const c = new OffscreenCanvas(640, 360), x = c.getContext('2d'); x.fillStyle = '#203040'; x.fillRect(0, 0, 640, 360); for (let i = 0; i < 8; i++) { x.fillStyle = `hsl(${i * 45} 80% 60%)`; x.fillRect(at + (i % 4) * 24, 130 + Math.floor(i / 4) * 40, 24, 40); } return { canvas: c, timestamp: at }; }, mid = new Flow().between(pic(200), pic(248), 0.5), c = new OffscreenCanvas(640, 360).getContext('2d'); c.drawImage(mid, 0, 0); const d = (x, y) => [...c.getImageData(x, y, 1, 1).data].slice(0, 3), want = pic(224).canvas.getContext('2d');
      let bad = 0; for (let i = 0; i < 8; i++) { const x = 224 + (i % 4) * 24 + 12, y = 130 + Math.floor(i / 4) * 40 + 20, a = d(x, y), b = [...want.getImageData(x, y, 1, 1).data]; if (a.some((v, k) => Math.abs(v - b[k]) > 45)) bad++; } check('Das Zwischenbild liegt auf halbem Weg', bad <= 2, `${bad} von 8 Feldern falsch`);
    });
    await step('Mehrkamera', async () => {
      const beats = [0.7, 1.1, 2.3, 2.9, 4.2, 4.6, 5.9], hit = (t) => beats.reduce((s, b) => s + (t > b && t < b + 0.12 ? Math.sin(t * 5000) * 0.6 * (1 - (t - b) / 0.12) : 0), 0), a = await film('Links', 6, (x) => { x.fillStyle = '#c02020'; x.fillRect(0, 0, 640, 360); }, (t) => hit(t)), b = await film('Rechts', 6, (x) => { x.fillStyle = '#2040c0'; x.fillRect(0, 0, 640, 360); }, (t) => hit(t + 0.5) * 0.7);
      const p = M.createProject(); p.canvas.width = 640; p.canvas.height = 360; await T.load(p); const ids = [a, b].map((m) => T.edit((q) => E.addClip(q, E.addMaterial(q, m))).id); await pro.multicam(ids); const cam = M.mainTrack(T.project()).segments[0];
      check('Kameras werden am Ton ausgerichtet', cam?.cam && Math.abs((cam.cam.angles[1].offset - cam.cam.angles[0].offset) / S + 0.5) < 0.05, cam?.cam?.angles.map((x) => x.offset / S).join(' '));
      T.player.seek(cam.start + 2 * S); await T.player.settled(); const red = px(0.5, 0.5); document.body.focus(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true })); T.player.seek(cam.start + 2.5 * S); await T.player.settled(); const blue = px(0.5, 0.5); check('Taste 2 wechselt die Kamera', red[0] > 150 && blue[2] > 150 && M.mainTrack(T.project()).segments.length === 2, `${red} / ${blue}`); check('Projekt bleibt gültig', !M.validateProject(T.project()).length, M.validateProject(T.project()).join(' '));
    });
    await step('Tonhöhe und Trennen im Export', async () => {
      const m = await film('Ton', 2, (x) => { x.fillStyle = '#333'; x.fillRect(0, 0, 640, 360); }, (t) => Math.sin(t * 2 * Math.PI * 440) * 0.4), id = await fresh(m); T.edit((q) => { M.findSegment(q, id).segment.pitch = 12; }); const { mixProject } = await import('./engine/audio.js'), mix = await mixProject(T.project()), d = mix[0], power = (f) => { let a = 0, b = 0; for (let i = 24000; i < 72000; i++) { a += d[i] * Math.cos((2 * Math.PI * f * i) / 48000); b += d[i] * Math.sin((2 * Math.PI * f * i) / 48000); } return Math.hypot(a, b); };
      check('Tonhöhe steigt um eine Oktave', Math.max(...[860, 870, 880, 890, 900].map(power)) > 4 * power(440)); T.edit((q) => { const x = M.findSegment(q, id).segment; x.pitch = 0; x.split = 'voice'; x.studio = true; }); const v = await mixProject(T.project()); check('Stimme trennen liefert Ton', v[0].some((x) => Math.abs(x) > 0.001) && v[0].every(Number.isFinite));
      T.player.seek(0); await T.player.play(); await new Promise((r) => setTimeout(r, 600)); T.player.pause(); check('Vorschau spielt mit Tonkette', T.player.time > 0.2 * S);
    });
    return out;
  }));
  take(await run(async () => window.__pro.out.fail.length ? { fail: window.__pro.out.fail.splice(0) } : {}));
  take(await run(async () => {
    const T = window.__test, { E, M, pro } = T, S = M.US, out = { ok: [], fail: [], notes: [] }, check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`);
    try {
      const p = M.createProject(); await T.load(p); const voice = (await window.host.voices()).find((v) => v.lang.startsWith('de')) ?? (await window.host.voices())[0], german = voice.lang.startsWith('de'), language = german ? 'german' : 'english';
      await T.speak(german ? 'Heute zeige ich euch meinen Garten. Heute zeige ich euch meinen Garten. Dort wachsen viele Tomaten.' : 'Today I will show you my garden. Today I will show you my garden. There are many tomatoes.', voice.id, 1, 0);
      const clip = T.project().tracks.flatMap((t) => t.segments).find((s) => s.kind === 'audio'), long = clip.duration; await pro.readClip(clip.id, language); out.notes.push(`Text: ${pro.script.words.map((w) => w.text).join(' ')}`);
      check('Text des Clips steht in der Liste', document.querySelectorAll('.script .word').length === pro.script.words.length && pro.script.words.length > 10, pro.script.words.length);
      const twice = [...document.querySelectorAll('#panel button')].find((b) => /^Wiederholungen/.test(b.textContent)); check('Wiederholung wird gefunden', twice && !twice.disabled, twice?.textContent); twice.click(); await new Promise((r) => setTimeout(r, 50)); window.__cut = { id: clip.id, long, language };
    } catch (e) { check('Nach Text schneiden', false, e.stack ?? e.message); }
    return out;
  }));
  await shot('pro-text.png');
  take(await run(async () => {
    const T = window.__test, { E, M, pro } = T, S = M.US, out = { ok: [], fail: [], notes: [] }, check = (name, ok, info) => out[ok ? 'ok' : 'fail'].push(info === undefined ? name : `${name} (${info})`), { long, language } = window.__cut ?? {};
    try {
      document.getElementById('cutText').click(); const left = T.project().tracks.flatMap((t) => t.segments).filter((s) => s.kind === 'audio').reduce((n, s) => n + s.duration, 0); check('Markierte Wörter sind herausgeschnitten', left < long * 0.8 && left > long * 0.3, `${(long / S).toFixed(1)} auf ${(left / S).toFixed(1)} s`);
      await T.autoCaptions(language, null, true, true); const c = T.project().tracks.flatMap((t) => t.segments).filter((s) => s.caption), en = c.filter((s) => s.translated); out.notes.push(`Übersetzt: ${en.map((s) => s.text).join(' ')}`); check('Zweisprachige Untertitel', language === 'english' || (en.length && c.length > en.length && /garden/i.test(en.map((s) => s.text).join(' '))), `${c.length - en.length} und ${en.length}`);
    } catch (e) { check('Schneiden und Übersetzen', false, e.stack ?? e.message); }
    try {
      const { film, person } = window.__pro, m = await film('Lang', 24, (x, t) => { x.fillStyle = '#7fa8c9'; x.fillRect(0, 0, 640, 360); person(x, t < 12 ? 180 : 460, 205, 0.5); }, (t) => (t > 14 && t < 20 ? Math.sin(t * 900) * 0.5 * (0.6 + 0.4 * Math.sin(t * 9)) : Math.sin(t * 900) * 0.02)), p = M.createProject(); await T.load(p); T.edit((q) => { E.addMaterial(q, m); }); Object.assign(pro.shorts, { source: m.id, length: 8, count: 1, captions: false }); await pro.makeShorts('german');
      const made = pro.shorts.made; check('Short liegt auf der lebhaften Stelle', made.length === 1 && made[0].from > 8 && made[0].to > 17, JSON.stringify(made.map((x) => [x.from, x.to]))); const text = await window.host.recentOpen(made[0].path), q = JSON.parse(text.text ?? text); check('Short ist ein gültiges Hochformat-Projekt', q.canvas.height > q.canvas.width && !M.validateProject(q).length, M.validateProject(q).join(' '));
    } catch (e) { check('Shorts', false, e.stack ?? e.message); }
    return out;
  }));
  return all;
}
