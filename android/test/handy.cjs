// Prüft die Handy-Oberfläche in einem Chromium-Fenster mit Handymaßen, echten Fingereingaben und dem Java-Server der App.
// Aufruf aus dem Ordner editor: npx electron ../android/test
const { app, BrowserWindow, session } = require('electron');
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const HERE = path.join(__dirname, '..'), HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'reelmancer-handy-')), SHOTS = path.join(__dirname, 'bilder'), CHOICE = path.join(HOME, 'auswahl');
for (const d of [SHOTS, CHOICE]) fs.mkdirSync(d, { recursive: true });
app.setPath('userData', path.join(HOME, 'chromium'));
for (const s of ['use-fake-device-for-media-stream', 'use-fake-ui-for-media-stream']) app.commandLine.appendSwitch(s);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const ok = [], fail = [], errors = [], check = (n, good, info) => { (good ? ok : fail).push(info === undefined ? n : `${n} (${typeof info === 'string' ? info : JSON.stringify(info)})`.slice(0, 500)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let server, win, base, key;
const done = () => { console.log(JSON.stringify({ ok, fail, errors }, null, 1)); server?.stdin.end(); win?.destroy(); app.exit(fail.length || errors.length ? 1 : 0); };
setTimeout(() => { fail.push('ZEITÜBERSCHREITUNG'); done(); }, 110000);

app.whenReady().then(async () => {
  server = spawn('java', ['-cp', path.join(HERE, 'build/pc'), 'app.reelmancer.DesktopHost', path.join(HERE, 'build/assets'), HOME, CHOICE]);
  let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => errors.push(String(d)));
  while (!/BEREIT \d+ \w+/.test(said)) await wait(50);
  const [, port, k] = /BEREIT (\d+) (\w+)/.exec(said); base = `http://127.0.0.1:${port}`; key = k;

  // Der Server selbst: ohne Schlüssel nichts, keine Wege aus dem Ordner, Bereiche stimmen
  const ask = (p, o = {}) => fetch(base + p, { ...o, headers: { cookie: `k=${key}`, ...o.headers } });
  const post = (p, body) => ask(p, { method: 'POST', body });
  check('Ohne Schlüssel gibt der Server nichts heraus', (await fetch(`${base}/src/app.js`)).status === 403 && (await fetch(`${base}/api/info`, { method: 'POST' })).status === 403 && (await ask('/src/app.js', { headers: { cookie: `k=${'0'.repeat(64)}` } })).status === 403);
  check('Fremde Seiten werden abgewiesen', (await post('/api/info')).status === 200 && (await ask('/api/info', { method: 'POST', headers: { origin: 'http://boese.test' } })).status === 403);
  const out = []; for (const p of ['../x.txt', 'a/../../x.txt', '/etc/passwd/../../x', 'C:/Windows/win.ini', '..\\x.txt', '']) { const r = await post(`/api/fs/read?path=${encodeURIComponent(p)}`); if (r.status < 400) out.push(p); }
  check('Kein Weg aus dem App-Ordner', !out.length, out.join(' ') || '6 Versuche');
  const odd = []; for (const p of ['/src/../../../editor/package.json', '/src/%2e%2e/%2e%2e/roh.apk', '/schluessel/passwort.txt']) if ((await ask(p)).status < 400) odd.push(p);
  check('Nur Dateien der Oberfläche', !odd.length, odd.join(' ') || '3 Versuche');
  check('Fremde Adressen holt die App nicht', (await post(`/api/net?url=${encodeURIComponent('https://example.com/')}`)).status === 403 && (await post(`/api/net?url=${encodeURIComponent('http://www.myinstants.com/')}`)).status === 403);
  const big = Buffer.alloc(300000, 0).map((_, i) => i % 251); await post('/api/fs/write?path=Probe/b.wav', big);
  const info = await (await post('/api/media?path=Probe/b.wav')).json(), part = async (r) => { const a = await fetch(info.url, { headers: { cookie: `k=${key}`, range: r } }); return [a.status, a.headers.get('content-range'), Buffer.from(await a.arrayBuffer())]; };
  const r1 = await part('bytes=70000-200000'), r2 = await part('bytes=-10'), r3 = await part('bytes=299999-'), r4 = await part('bytes=300000-');
  check('Dateibereiche stimmen', info.size === 300000 && r1[0] === 206 && r1[2].equals(big.subarray(70000, 200001)) && r2[2].equals(big.subarray(-10)) && r3[2].length === 1 && r4[0] === 416, r1[1]);
  check('Neue Datei nur einmal anlegen', await (await post('/api/fs/create?path=Projekte/a.schnitt')).json() === true && await (await post('/api/fs/create?path=Projekte/a.schnitt')).json() === false); await post('/api/fs/delete?path=Projekte/a.schnitt');

  await session.defaultSession.cookies.set({ url: base, name: 'k', value: key, httpOnly: true, sameSite: 'strict' });
  // Die WebView auf Android gibt Seiten keinen gemeinsam genutzten Speicher; hier ebenso
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => { for (const n of Object.keys(d.responseHeaders)) if (/^cross-origin-(opener|embedder)/i.test(n)) delete d.responseHeaders[n]; cb({ responseHeaders: d.responseHeaders }); });
  win = new BrowserWindow({ x: -6000, y: 0, width: 900, height: 1000, show: false, skipTaskbar: true, webPreferences: { backgroundThrottling: false, sandbox: true } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/^INFO:|odml\.pa/.test(e.message)) errors.push(e.message); });
  await win.loadURL('about:blank'); win.showInactive(); const dbg = win.webContents.debugger; dbg.attach('1.3');
  const cdp = (m, p) => Promise.race([dbg.sendCommand(m, p), wait(8000).then(() => { throw new Error(`${m} antwortet nicht`); })]), size = async (w, hh) => { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: hh, deviceScaleFactor: 2, mobile: true, screenWidth: w, screenHeight: hh }); await wait(300); };
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await size(390, 800);
  const run = (fn, ...a) => win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(a)})`, true);
  const shot = async (n) => { await wait(250); const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, `${n}.png`), Buffer.from(data, 'base64')); };
  const touch = (type, ...pts) => cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const tap = async (x, y) => { await touch('touchStart', [x, y]); await wait(40); await touch('touchEnd'); await wait(200); };
  const drag = async (from, to, hold = 0) => { await touch('touchStart', from); await wait(hold || 20); for (let i = 1; i <= 10; i++) { await touch('touchMove', [from[0] + ((to[0] - from[0]) * i) / 10, from[1] + ((to[1] - from[1]) * i) / 10]); await wait(16); } await touch('touchEnd'); await wait(250); };
  const at = (sel) => run((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, sel);
  const press = async (sel) => { await run((s) => document.querySelector(s)?.scrollIntoView({ block: 'nearest', inline: 'center' }), sel); await wait(120); const r = await at(sel); if (!r || !r.w) throw new Error(`Nicht zu sehen: ${sel}`); await tap(r.cx, r.cy); };
  const go = async (q) => { await win.loadURL(`${base}/src/index.html?name=Reelmancer&v=1.0.0${q}`); await wait(500); };
  const step = async (n, fn) => { try { await fn(); } catch (e) { fail.push(`${n}: ${e.message}`); await shot(`fehler-${fail.length}`).catch(() => {}); } };
  await require('./schritte.cjs')({ go, run, shot, tap, drag, touch, at, press, size, step, check, wait, CHOICE, HOME, fs, path, said: () => said });
  done();
}).catch((e) => { fail.push(e.stack); done(); });
