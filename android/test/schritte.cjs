// Die einzelnen Prüfungen für handy.cjs: importieren, schneiden, ziehen, Text, Blätter, Export, Aufnahme, Neustart.
module.exports = async ({ go, run, shot, tap, drag, touch, at, press, size, step, check, wait, CHOICE, HOME, fs, path, said }) => {
  await go('&e2e');
  const state = () => run(() => { const T = window.__test, p = T.project(); return { time: T.player.time / 1e6, picked: T.picked(), scroll: document.getElementById('scroller').scrollLeft, zoom: +document.getElementById('zoom').value, segs: p.tracks.flatMap((t) => t.segments.map((s) => ({ id: s.id, kind: s.kind, start: s.start / 1e6, dur: s.duration / 1e6, scale: s.transform?.scale, x: s.transform?.x, turn: s.transform?.rotation }))) }; });
  const of = (st, id) => st.segs.find((s) => s.id === id), seg = (id) => at(`.seg[data-id="${id}"]`), back = () => run(() => window.goBack());
  const openTab = async (i) => { await press(`#tabs button:nth-child(${i})`); if (!(await run(() => document.body.classList.contains('sheet-library')))) await press(`#tabs button:nth-child(${i})`); };
  const empty = async () => { const sc = await at('#scroller'); await tap(sc.x + 150, sc.y + sc.h - 12); };
  const cards = async (n) => { for (let i = 0; i < 40 && (await run(() => document.querySelectorAll('#panel .card').length)) < n; i++) await wait(100); };

  await step('Testvideos', async () => {
    const made = await run(async () => {
      const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs');
      const make = async (w, h, color, freq) => {
        const c = new OffscreenCanvas(w, h), x = c.getContext('2d'), target = new L.BufferTarget(), out = new L.Output({ format: new L.Mp4OutputFormat(), target }), q = new L.Quality('medium');
        const v = new L.CanvasSource(c, { codec: 'avc', quality: q }), a = new L.AudioBufferSource({ codec: 'aac', quality: q });
        out.addVideoTrack(v, { frameRate: 30 }); out.addAudioTrack(a); await out.start();
        const o = new OfflineAudioContext(2, 48000 * 4, 48000), osc = o.createOscillator(); osc.frequency.value = freq; osc.connect(o.destination); osc.start(); await a.add(await o.startRendering());
        for (let i = 0; i < 120; i++) { x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect((i * w) / 130, h * 0.4, w / 12, w / 12); await v.add(i / 30, 1 / 30); }
        await out.finalize(); let s = ''; const b = new Uint8Array(target.buffer); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s);
      };
      return [await make(720, 1280, '#a83232', 440), await make(1280, 720, '#2f55b8', 880)];
    });
    made.forEach((b, i) => fs.writeFileSync(path.join(CHOICE, `Clip ${i + 1}.mp4`), Buffer.from(b, 'base64')));
  });

  await step('Importieren', async () => {
    await shot('1-leer'); await press('#tabs button:nth-child(1)');
    check('Blatt mit Medien öffnet sich', await run(() => document.body.classList.contains('sheet-library') && document.getElementById('panel').offsetHeight > 150)); await shot('2-medien-leer');
    await press('#panel .import'); await cards(2);
    const list = await run(() => Object.values(window.__test.project().materials).map((m) => `${m.path} ${m.width}x${m.height}`).join());
    check('Videos kommen aus der Auswahl', list === 'content://test/Clip 1.mp4 720x1280,content://test/Clip 2.mp4 1280x720', list); await wait(500); await shot('3-medien');
    await press('#panel .card'); check('Tippen fügt ein und schließt das Blatt', (await state()).segs.length === 1 && !(await run(() => document.body.classList.contains('sheet-library'))));
    await openTab(1); await press('#panel .grid .card:nth-child(2)'); await wait(900); await shot('4-geschnitten'); check('Zwei Clips liegen in der Timeline', (await state()).segs.length === 2);
    check('Die Seite ist nicht breiter als der Bildschirm', await run(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth));
  });

  let a, b;
  await step('Timeline', async () => {
    await run(() => window.__test.actions.fit()); await wait(300); let st = await state(); [a, b] = st.segs.map((s) => s.id); const r = await seg(b);
    await tap(r.x + r.w / 2, r.cy); st = await state(); check('Tippen wählt den Clip und setzt den Abspielkopf', st.picked[0] === b && Math.abs(st.time - 6) < 0.15, st.time);
    await shot('5-ausgewaehlt'); await empty(); check('Tippen auf leere Fläche hebt die Auswahl auf', !(await state()).picked.length);
    await run(() => { const z = document.getElementById('zoom'); z.value = 75; z.oninput(); document.getElementById('scroller').scrollLeft = 0; }); await wait(200);
    const before = await state(), y = (await seg(a)).cy; await drag([300, y], [80, y]); await wait(400); st = await state();
    check('Wischen verschiebt nur die Timeline', st.scroll > 120 && JSON.stringify(st.segs) === JSON.stringify(before.segs), st.scroll);
    await run(() => { document.getElementById('scroller').scrollLeft = 0; }); await wait(300);
    const ru = await at('#ruler'); await drag([80, ru.y + 12], [240, ru.y + 12]);
    const want = await run((x) => { const r = document.getElementById('content').getBoundingClientRect(); return (x - r.left - 44) / (4 * 1.055 ** +document.getElementById('zoom').value); }, 240); st = await state(); check('Ziehen am Lineal spult', Math.abs(st.time - want) < 0.06, [st.time, want]);
    const f = await seg(a); await touch('touchStart', [120, f.cy], [220, f.cy]); for (let i = 1; i <= 8; i++) { await touch('touchMove', [120 + i * 4, f.cy], [220 - i * 4, f.cy]); await wait(20); } await touch('touchEnd'); await wait(200);
    const z = (await state()).zoom; check('Zwei Finger zoomen', z < 70, z);
  });

  await step('Ziehen', async () => {
    await run(() => { window.__test.actions.fit(); window.__test.edit((p) => { p.magnet = false; }); }); await wait(200);
    let r = await seg(b); await drag([r.cx, r.cy], [r.cx + 60, r.cy], 420); let st = await state(); check('Halten und Ziehen verschiebt den Clip', of(st, b).start > 4.5, of(st, b).start); await shot('6-verschoben');
    r = await seg(b); await tap(r.cx, r.cy); const g = await at(`.seg[data-id="${b}"] .grip.start`), was = of(await state(), b); await drag([g.cx, g.cy], [g.cx + 40, g.cy]); st = await state();
    check('Griff kürzt den Clip', of(st, b).dur < was.dur - 0.5 && Math.abs(of(st, b).start + of(st, b).dur - was.start - was.dur) < 0.05, [was.dur, of(st, b).dur]);
    await press('#undo'); check('Rückgängig', Math.abs(of(await state(), b).dur - was.dur) < 0.001);
    r = await seg(a); await tap(r.x + r.w / 2, r.cy); await press('#split'); st = await state(); check('Teilen', st.segs.length === 3, st.segs.length);
    await empty(); await press('#mMany'); for (const s of (await state()).segs) { const q = await seg(s.id); await tap(q.cx, q.cy); } check('Mehrere auswählen', (await state()).picked.length === 3, (await state()).picked.length); await press('#mMany'); await empty();
  });

  await step('Text und Vorschau', async () => {
    await run(() => document.getElementById('toStart').click()); await openTab(3); await shot('7-text'); await press('#panel .card'); await wait(300);
    check('Text öffnet sein Blatt', await run(() => document.body.classList.contains('sheet-props') && !!document.querySelector('#inspector textarea'))); await shot('8-textblatt');
    const id = (await state()).picked[0], t0 = of(await state(), id), box = await at('#box');
    await drag([box.cx, box.cy], [box.cx + 30, box.cy + 50]); let st = await state(); check('Ziehen im Bild verschiebt den Text', Math.abs(of(st, id).x - t0.x) > 0.05, [t0.x, of(st, id).x]);
    const m = await at('#box'); await touch('touchStart', [m.cx - 30, m.cy], [m.cx + 30, m.cy]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [m.cx - 30 - i * 3, m.cy - i * 2], [m.cx + 30 + i * 3, m.cy + i * 2]); await wait(20); } await touch('touchEnd'); await wait(200);
    st = await state(); check('Zwei Finger vergrößern und drehen', of(st, id).scale > t0.scale * 1.4 && of(st, id).turn > 8, [of(st, id).scale, of(st, id).turn]); await shot('9-gedreht');
    check('Zurück-Taste schließt das Blatt', await back() === true && await run(() => !document.body.classList.contains('sheet-props')));
  });

  await step('Blätter und Menüs', async () => {
    const wide = []; for (let i = 1; i <= 9; i++) { await openTab(i); await wait(350); await shot(`blatt-${i}`); const w = await run(() => { const p = document.getElementById('panel'); return p.scrollWidth - p.clientWidth; }); if (w > 1) wide.push([i, w]); }
    check('Kein Blatt läuft seitlich über', !wide.length, wide); await back();
    await run((id) => { document.querySelector(`.seg[data-id="${id}"]`).scrollIntoView({ block: 'center' }); }, a); await wait(200); const q = await seg(a); await tap(q.cx, q.cy); await press('#mEdit'); await wait(300); await shot('10-eigenschaften');
    const over = await run(() => { const p = document.getElementById('inspector'); return p.scrollWidth - p.clientWidth; }); check('Eigenschaften passen in die Breite', over <= 1, over); await back();
    await press('#mMore'); await shot('11-mehr'); check('Zurück schließt das Menü', await back() && await run(() => document.getElementById('popup').hidden)); await press('#menu'); await press('#popup .more button'); await shot('12-menue'); check('Untermenü klappt auf', await run(() => document.querySelector('#popup .more.open .popup button').offsetHeight > 30)); await back();
    for (const p of ['allgemein', 'bearbeiten', 'timeline', 'vorschau', 'design', 'info']) { await run((x) => window.__test.settings.open(x), p); await wait(150); await shot(`einstellung-${p}`); }
    check('Einstellungen ohne PC-Seiten', await run(() => window.__test.settings.pages.join()) === 'allgemein,bearbeiten,timeline,vorschau,design,info'); await back();
  });

  await step('Export', async () => {
    await press('#export'); await shot('13-export'); await run(() => { document.getElementById('exRes').value = '480'; document.getElementById('exName').value = 'Handytest: 1/2'; }); await press('#exStart');
    const status = () => run(() => document.getElementById('exStatus').textContent); for (let i = 0; i < 300 && !/^Fertig/.test(await status()); i++) await wait(200); const text = await status(); await shot('14-fertig');
    const file = path.join(HOME, 'oeffentlich', 'Handytest 12.mp4'); check('Export liegt im öffentlichen Ordner', fs.existsSync(file) && fs.statSync(file).size > 20000, text);
    await press('#exShare'); check('Teilen meldet die Datei', /TEILEN content:\/\/test-out\/Handytest 12\.mp4 video\/mp4/.test(said())); await back();
    fs.copyFileSync(file, path.join(CHOICE, 'Export.mp4')); const r = await run(async () => { const list = await window.host.chooseMedia(), m = await window.__test.Media.probe(list.find((x) => x.name === 'Export.mp4')); return [m.width, m.height, m.duration / 1e6, m.hasAudio, window.__test.M.projectDuration(window.__test.project()) / 1e6]; });
    check('Exportiertes Video ist lesbar', Math.min(r[0], r[1]) === 480 && Math.abs(r[2] - r[4]) < 0.1 && r[3], r); fs.rmSync(path.join(CHOICE, 'Export.mp4'));
  });

  // Ohne gemeinsam genutzten Speicher, so wie in der WebView
  await step('KI auf dem Gerät', async () => {
    const wav = path.join(CHOICE, 'Sprache.wav'); require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${wav}'); $s.Speak('Hello, this is a test. The phone writes the captions.'); $s.Dispose()`]);
    const r = await run(async () => {
      const T = window.__test, list = await window.host.chooseMedia(), m = await T.Media.probe(list.find((x) => x.name === 'Sprache.wav'));
      const t = T.M.createTrack('audio'), s = T.M.createSegment('audio', { materialId: m.id, start: 0, duration: m.duration, sourceStart: 0 }); t.segments.push(s); T.edit((p) => { p.materials[m.id] = m; p.tracks.push(t); }); const t0 = performance.now(); await T.autoCaptions('english', s.id, true);
      return [crossOriginIsolated, Math.round(performance.now() - t0), T.project().tracks.flatMap((t) => t.segments).filter((q) => q.caption).map((q) => q.text?.text ?? q.text).join(' ')];
    });
    check('Untertitel ohne gemeinsamen Speicher', r[0] === false && /test/i.test(r[2]), r); await shot('14b-untertitel');
  });

  const lastMaterial = () => run(() => Object.values(window.__test.project().materials).at(-1));
  await step('Aufnahme', async () => { await run(async () => { await window.__test.toggleRecording(); await new Promise((r) => setTimeout(r, 1200)); window.__test.stop(); }); await wait(1500); const m = await lastMaterial(); check('Stimme aufnehmen', /^Aufnahmen\/Aufnahme .*\.wav$/.test(m.path) && m.duration > 5e5, m.path); });
  await step('Kamera', async () => { await run(() => { window.__test.recordCamera(); }); await wait(3500); await run(() => window.__test.stop()); await wait(2500); const m = await lastMaterial(); check('Kamera aufnehmen', /^Aufnahmen\/Kamera /.test(m.path) && m.kind === 'video', m.path); });

  await step('Quer und Tablet', async () => {
    await size(800, 360); await shot('15-quer'); await openTab(5); await wait(600); await shot('16-quer-blatt'); const s = await run(() => [document.getElementById('screen').offsetHeight, document.getElementById('scroller').offsetHeight, document.body.scrollWidth - innerWidth]); check('Quer passt alles', s[0] > 60 && s[1] > 60 && s[2] <= 0, s); await back();
    await size(1280, 800); await shot('17-tablet'); check('Tablet zeigt alle Flächen', await run(() => !document.body.classList.contains('phone') && !!document.querySelector('#library #tabs') && document.querySelector('aside').offsetWidth > 200 && !!document.querySelector('#tools #undo'))); await size(390, 800);
  });

  // Wie beim Nutzer: ohne Testschalter
  await step('Erster Start', async () => {
    const old = fs.existsSync(path.join(HOME, 'app', 'Projekte')) ? fs.readdirSync(path.join(HOME, 'app', 'Projekte')).length : 0;
    await go(''); await wait(800); await shot('18-bedingungen'); check('Bedingungen beim ersten Start', await run(() => document.getElementById('termsDialog').open)); check('Erster Start auf Englisch', await run(() => document.documentElement.lang === 'en' && /Projects/.test(document.getElementById('home').innerText))); await press('#termsDialog .primary'); await wait(300); await shot('19-start');
    await press('.begin'); await wait(400); await openTab(1); await press('#panel .import'); await cards(2); await press('#panel .card'); await wait(2600);
    const dir = path.join(HOME, 'app', 'Projekte'), files = fs.readdirSync(dir); check('Projekt speichert sich selbst', files.length > old && files.some((f) => /^Proje[ck]t \d/.test(f)) && fs.statSync(path.join(dir, files[0])).size > 500, files);
    await run(() => window.goSleep()); await wait(400); await go(''); await wait(1200); await shot('20-projekte'); check('Projekt steht nach Neustart auf der Startseite', await run(() => document.querySelectorAll('.proj').length > 0 && !document.getElementById('termsDialog').open));
    await press('.proj .shot'); await wait(900); check('Projekt lässt sich fortsetzen', await run(() => document.getElementById('home').hidden && document.querySelectorAll('.seg').length === 1 && !document.querySelector('.card.offline')));
    const first = await back(); await wait(900); check('Zurück führt zur Startseite und dann hinaus', first === true && await run(() => !document.getElementById('home').hidden) && await back() === false);
    await press('.proj .tool'); await shot('21-projektmenue'); const labels = await run(() => [...document.querySelectorAll('#popup button')].map((x) => x.textContent).join('|')); check('Menü nennt Löschen beim Namen', /Delete/.test(labels) && !/recycle/i.test(labels), labels);
  });

  await step('Englisch', async () => {
    await go('&e2e'); await run(() => { window.__test.prefs.lang = 'en'; window.__test.savePrefs(); }); await go('&e2e'); await openTab(3); await press('#panel .card'); await openTab(1); await press('#panel .import'); await cards(2); await press('#panel .card');
    const r = await run(async () => {
      const T = window.__test, { missing } = await import('/src/i18n.js'), wait = (ms) => new Promise((r) => setTimeout(r, ms)); 
      for (const t of ['media', 'audio', 'text', 'sticker', 'effect', 'transition', 'caption', 'filter', 'adjust']) { T.setTab(t); await wait(60); for (const b of [...document.querySelectorAll('#subs button')]) { b.click(); await wait(40); } }
      for (const s of T.project().tracks.flatMap((x) => x.segments)) { T.select(s.id); await wait(50); } for (const p of ['allgemein', 'bearbeiten', 'timeline', 'vorschau', 'design', 'info']) { T.settings.open(p); await wait(60); } document.getElementById('prefsDialog').close();
      document.getElementById('mMore').click(); await wait(50); window.goBack(); T.actions.menu(); await wait(50); window.goBack(); document.getElementById('mMany').click(); await wait(60); document.getElementById('mMany').click(); const tools = document.getElementById('tools').innerText.replace(/\s+/g, ' '); return [[...missing].filter((t) => !/^New project$|^Position [XY]$|\((Space|Ctrl|⇧)|Sprache\.wav|Clip \d|Aufnahme|Kamera \d|Sophone|Hello/.test(t)), tools, document.documentElement.lang];
    });
    check('Englisch ohne deutsche Reste', r[2] === 'en' && !r[0].length, r); await shot('22-englisch');
  });
};
