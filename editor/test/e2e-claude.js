// Verbindung mit Claude: ein echter MCP-Server als eigener Prozess, der über den Kanal den laufenden Editor steuert.
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');

export async function runClaude({ dir, run, shot }) {
  const ok = [], fail = [], check = (name, good, info) => (good ? ok : fail).push(info === undefined ? name : `${name} (${typeof info === 'string' ? info : JSON.stringify(info)})`.slice(0, 500));
  const link = path.join(dir, 'claude.json');
  const server = (extra = {}) => {
    const c = spawn(process.execPath, [path.join(ROOT, 'mcp', 'index.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', REELMANCER_LINK: link, ...extra }, stdio: ['pipe', 'pipe', 'pipe'] }), wait = new Map(), odd = []; let n = 0, log = '';
    c.stderr.on('data', (d) => { log += d; }); readline.createInterface({ input: c.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l); } catch { return odd.push(l); } const w = wait.get(m.id); if (w) { wait.delete(m.id); w(m); } else odd.push(l); });
    const ask = (method, params) => new Promise((done) => { const id = ++n; wait.set(id, done); c.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
    const call = async (name, args = {}) => { const r = await ask('tools/call', { name, arguments: args }), t = r.result?.content?.find((x) => x.type === 'text')?.text; return { bad: !r.result || r.result.isError, text: t ?? r.error?.message, image: r.result?.content?.find((x) => x.type === 'image'), ...(t && !r.result.isError ? { data: JSON.parse(t) } : {}) }; };
    return { c, ask, call, odd, log: () => log, raw: (t) => c.stdin.write(`${t}\n`) };
  };

  // Protokoll
  const s = server(), meta = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } };
  const found = (await s.ask('server/discover', meta)).result; check('Neues Protokoll: server/discover', found?.resultType === 'complete' && found.supportedVersions.includes('2026-07-28') && found.capabilities.tools);
  const listed = (await s.ask('tools/list', meta)).result; check('Werkzeuge gelistet', listed.tools.length >= 17 && listed.resultType === 'complete' && listed.tools.every((t) => /^[\w.-]+$/.test(t.name) && t.inputSchema.type === 'object'), listed.tools.length);
  const strange = await s.ask('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '1999-01-01' } }); check('Unbekannte Version wird gemeldet', strange.error?.code === -32022 && strange.error.data.supported.length > 1);
  const hello = (await s.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result; check('Älteres Protokoll: initialize', hello.protocolVersion === '2025-06-18' && hello.serverInfo.name === 'reelmancer' && !hello.resultType);
  s.raw(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })); check('Unbekannte Methode', (await s.ask('resources/list')).error?.code === -32601);
  s.raw('kein json'); await new Promise((r) => setTimeout(r, 200)); check('Kaputte Zeile ergibt einen Parserfehler', s.odd.length === 1 && JSON.parse(s.odd.pop()).error.code === -32700);

  // Ohne Erlaubnis geht nichts
  const closed = await s.call('get_project'); check('Ausgeschaltet: kein Zugriff', closed.bad && /switch it on/.test(closed.text), closed.text);
  await run(() => window.host.claudeSet(true)); const access = JSON.parse(await fs.readFile(link, 'utf8'));
  const thief = await new Promise((done) => { const x = net.connect(access.pipe, () => x.write('{"token":"falsch"}\n{"id":1,"tool":"get_project"}\n')); let t = ''; x.on('data', (d) => { t += d; }); x.on('close', () => done(t)); x.on('error', () => done(t)); }); check('Falsches Kennwort wird abgewiesen', thief.trim() === '{"ok":false}', thief);

  // Projekt bauen
  const p0 = await s.call('new_project', { name: 'Claude Test', width: 720, height: 1280, fps: 30 }); check('Projekt angelegt', p0.data?.width === 720 && p0.data.height === 1280 && p0.data.name === 'Claude Test', p0.text);
  const files = await run(async () => {
    const L = await import('/node_modules/mediabunny/dist/bundles/mediabunny.mjs'), c = new OffscreenCanvas(640, 360), x = c.getContext('2d'), target = new L.BufferTarget(), out = new L.Output({ format: new L.Mp4OutputFormat(), target }), q = new L.Quality('high'), v = new L.CanvasSource(c, { codec: 'avc', quality: q }), a = new L.AudioBufferSource({ codec: 'aac', quality: q });
    out.addVideoTrack(v, { frameRate: 30 }); out.addAudioTrack(a); await out.start(); const o = new OfflineAudioContext(2, 48000 * 6, 48000), osc = o.createOscillator(), g = o.createGain(); osc.frequency.value = 440; g.gain.setValueAtTime(0.4, 0); g.gain.setValueAtTime(0, 2); g.gain.setValueAtTime(0.4, 4); osc.connect(g).connect(o.destination); osc.start(); await a.add(await o.startRendering());
    for (let i = 0; i < 180; i++) { x.fillStyle = i < 90 ? '#c02020' : '#2040c0'; x.fillRect(0, 0, 640, 360); await v.add(i / 30, 1 / 30); } await out.finalize();
    const p = new OffscreenCanvas(400, 300), y = p.getContext('2d'); y.fillStyle = '#20a040'; y.fillRect(0, 0, 400, 300);
    const b64 = async (u) => { let t = ''; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(t); };
    return [await b64(new Uint8Array(target.buffer)), await b64(new Uint8Array(await (await p.convertToBlob({ type: 'image/png' })).arrayBuffer()))];
  });
  const folder = path.join(dir, 'Medien von Claude'); await fs.mkdir(folder, { recursive: true }); const clip = path.join(folder, 'dreh.mp4'), pic = path.join(folder, 'bild.png'), secret = path.join(folder, 'geheim.txt'); await fs.writeFile(clip, Buffer.from(files[0], 'base64')); await fs.writeFile(pic, Buffer.from(files[1], 'base64')); await fs.writeFile(secret, 'geheim');
  const seen = await s.call('list_media_files', { folder }); check('Ordner zeigt nur Medien', seen.data?.files.length === 2 && !/geheim/.test(seen.text), seen.text);
  const no = await s.call('import_media', { paths: [secret] }); check('Andere Dateien lassen sich nicht einlesen', no.bad, no.text);
  const got = await s.call('import_media', { paths: [clip, pic] }); check('Medien eingelesen', got.data?.media.length === 2 && Math.abs(got.data.media[0].duration - 6) < 0.1, got.text); const [mv, mp] = got.data?.media ?? [{}, {}];
  const wrong = await s.call('edit', { operations: [{ op: 'add_clip', media: mv.id }, { op: 'add_text', text: 'x', start: 0, style: { size: 'riesig' } }] }); const empty = await s.call('get_project'); check('Ein Fehler ändert nichts', wrong.bad && /Operation 2/.test(wrong.text) && empty.data.duration === 0, wrong.text);
  const e1 = await s.call('edit', { label: 'Rohschnitt', operations: [
    { op: 'add_clip', media: mv.id, as: 'film', filter: 'warm', volume: 0.8 }, { op: 'split', clip: '@film', at: 3, as: 'zwei' }, { op: 'add_clip', media: pic, duration: 2, as: 'bild', scale: 1.2 }, { op: 'transition', clip: '@film', type: 'dissolve', duration: 0.5 },
    { op: 'add_text', text: 'HALLO CLAUDE', start: 0, duration: 2, as: 'titel', y: 0.6, style: { size: 14, color: '#ffee00', stroke2Width: 0.1, depth: 0.2 }, animation: { in: { type: 'letters', duration: 0.5 } } }, { op: 'keyframes', clip: '@titel', property: 'scale', points: [{ time: 0, value: 1 }, { time: 2, value: 1.3, ease: 'ease-out' }] },
    { op: 'add_shape', shape: 'star', start: 5, duration: 2, color: '#ff00ff', y: -0.6 }, { op: 'add_effect', effect: 'grain', start: 1, duration: 1, amount: 0.3 }, { op: 'marker', time: 3 }] });
  check('Schnitt in einem Zug', !e1.bad && e1.data.results.length === 9 && Math.abs(e1.data.duration - 8) < 0.15, e1.text);
  const full = await s.call('get_project', { detail: 'full' }), all = full.data?.tracks.flatMap((t) => t.clips) ?? []; check('Projekt zeigt alles', all.length === 6 && all.some((c) => c.transition?.type === 'dissolve') && all.some((c) => c.keyframes?.scale.length === 2) && all.some((c) => c.style?.size === 14 && c.animation?.in.type === 'letters'), full.text);
  const back = await s.call('undo'), none = await s.call('get_project'); check('Ein Rückgängig nimmt alles zurück', back.data?.steps === 1 && none.data.duration === 0); await s.call('undo', { redo: true });
  const look = await s.call('preview_frames', { times: [1, 4, 7] }); check('Bilder zum Prüfen', look.image?.mimeType === 'image/jpeg' && look.image.data.length > 5000, look.text ?? 'ok'); if (look.image) await fs.writeFile(path.join(ROOT, 'test', 'bilder', 'claude-bilder.jpg'), Buffer.from(look.image.data, 'base64'));
  const film = all.find((c) => c.kind === 'video')?.id, quiet = await s.call('analyze_clip', { clip: film, what: 'silence' }); check('Pausen gefunden', quiet.data?.silence.some(([a, b]) => a > 1.8 && a < 2.4 && b > 2.7), quiet.text);
  const cut = await s.call('edit', { operations: [{ op: 'cut_ranges', clip: film, ranges: quiet.data?.silence ?? [] }] }); check('Pausen geschnitten', cut.data?.results[0].removed >= 1 && cut.data.duration < 7.6, cut.text);
  const fx = await s.call('add_sound_effect', { type: 'whoosh', start: 1 }); check('Soundeffekt', fx.data?.clips.length === 1 && fx.data.clips[0].start === 1, fx.text);
  const sets = await s.call('edit', { operations: [{ op: 'set', clip: film, upscale: 2, noise: 0.5, hum: '50', gate: 0.4, deess: 0.3, dry: 0.4, denoise: 0.5, opacity: 0.9, adjust: { contrast: 0.2 }, effects: [{ type: 'glow', amount: 0.4 }], crop: { l: 0.1 }, background: 'blur' }] }), one = await s.call('get_project', { clip: film }); check('Alle Bereiche einstellbar', !sets.bad && one.data.upscale === 2 && one.data.hum === '50' && one.data.background?.type === 'blur', one.text);
  for (const c of listed.tools.find((t) => t.name === 'list_options').inputSchema.properties.category.enum) { const r = await s.call('list_options', { category: c }); if (r.bad || !Object.keys(r.data?.[c] ?? {}).length) check(`Liste ${c}`, false, r.text); } check('Alle Listen gefüllt', true);
  const bad = await s.call('get_project', { quatsch: 1 }); check('Unbekannte Angabe wird erklärt', bad.bad && /quatsch/.test(bad.text));

  // Export ohne Nachfrage, nie überschreiben
  const x1 = await s.call('export_video', { name: 'Claude Test', height: 480 }), x2 = await s.call('export_video', { name: 'Claude Test', height: 480 }); let r1 = x1, r2 = x2; for (let i = 0; i < 5 && r1.data?.status; i++) r1 = await s.call('check_job', { job: r1.data.job }); for (let i = 0; i < 5 && r2.data?.status; i++) r2 = await s.call('check_job', { job: r2.data.job });
  const size = async (f) => (f ? (await fs.stat(f).catch(() => ({ size: 0 }))).size : 0); check('Zwei Exporte, zwei Dateien', await size(r1.data?.file) > 10000 && await size(r2.data?.file) > 10000 && r1.data.file !== r2.data.file && /Exporte/.test(r1.data.file), [r1.text, r2.text]);
  await run(() => { window.__test.setTab?.('text'); }); await new Promise((r) => setTimeout(r, 300)); await shot('claude-projekt.png');

  // Erweiterung für Claude Desktop
  const bundle = await run(() => window.host.claudeBundle()), zip = await fs.readFile(bundle), out = path.join(dir, 'entpackt'); await fs.mkdir(out, { recursive: true }); await fs.copyFile(bundle, path.join(out, 'x.zip'));
  await new Promise((r) => spawn('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${path.join(out, 'x.zip')}' -DestinationPath '${out}'`], { windowsHide: true }).on('close', r));
  const manifest = JSON.parse(await fs.readFile(path.join(out, 'manifest.json'), 'utf8').catch(() => '{}')); check('Erweiterung lässt sich entpacken', zip.length > 5000 && manifest.manifest_version === '0.3' && manifest.tools.length === listed.tools.length);
  const packed = spawn(process.execPath, [path.join(out, 'server', 'index.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...manifest.server?.mcp_config.env }, stdio: ['pipe', 'pipe', 'inherit'] }); const reply = await new Promise((done) => { readline.createInterface({ input: packed.stdout }).once('line', (l) => done(JSON.parse(l))); packed.on('close', () => done({})); packed.stdin.write('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_project","arguments":{}}}\n'); }); packed.stdin.end(); check('Server aus der Erweiterung arbeitet', /Claude Test/.test(reply.result?.content?.[0].text ?? ''));
  await run(() => { document.getElementById('toast').hidden = true; window.__test.settings.open('claude'); }); await new Promise((r) => setTimeout(r, 400)); await shot('claude-einstellungen.png');

  await run(() => window.host.claudeSet(false)); const off = await s.call('get_project'); check('Ausschalten trennt sofort', off.bad, off.text); check('Neues Kennwort nach dem Ausschalten', JSON.parse(await fs.readFile(link, 'utf8')).token !== access.token);
  const gone = new Promise((r) => s.c.on('close', (c) => r(c))); s.c.stdin.end(); check('Server endet mit der Verbindung', await gone === 0); check('Nur Protokoll auf der Ausgabe', !s.odd.length, s.odd.join(' '));
  return { ok, fail };
}
