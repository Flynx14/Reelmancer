// Verbindung mit Claude: ein benannter Kanal auf diesem Rechner, geschützt durch ein zufälliges Kennwort.
// Der MCP-Server (mcp/index.js) liest beides aus claude.json im Benutzerordner und reicht Aufrufe hierher durch.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';

/** Kleines ZIP-Archiv ohne fremde Bausteine; mehr braucht eine .mcpb-Datei nicht. */
export function zip(files) {
  const parts = [], index = []; let at = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), body = zlib.deflateRawSync(data), head = Buffer.alloc(26); // ab „benötigte Version"
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); head.writeUInt16LE(8, 4); head.writeUInt16LE(0, 6); head.writeUInt16LE(0x5821, 8); head.writeUInt32LE(zlib.crc32(data), 10); head.writeUInt32LE(body.length, 14); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, n, body);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10); index.push(Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), head, tail, n); at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(18); end.writeUInt16LE(files.length, 4); end.writeUInt16LE(files.length, 6); end.writeUInt32LE(dir.length, 8); end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, dir, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

export function claudeBridge({ userData, root, name, version, exe, exeArgs, media, window: win, chooseFile }) {
  const file = path.join(userData, 'claude.json'), waiting = new Map(), clients = new Set(); let server = null, state = null, trouble = '';
  const load = () => { if (state) return state; try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { state = null; } if (!/^[0-9a-f]{64}$/.test(state?.token ?? '')) state = { on: false, token: randomBytes(32).toString('hex') }; return state; };
  const save = async () => { await fsp.mkdir(userData, { recursive: true }); await fsp.writeFile(file, JSON.stringify({ on: state.on, token: state.token, pipe: state.pipe, exe, args: exeArgs }, null, 1), { mode: 0o600 }); };
  const same = (a) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(state.token); return x.length === y.length && timingSafeEqual(x, y); };

  function serve(socket) {
    let known = false, refused = false; const reply = (m) => { if (socket.writable) socket.write(`${JSON.stringify(m)}\n`); };
    socket.on('error', () => {}); socket.on('close', () => clients.delete(socket));
    const timer = setTimeout(() => { if (!known) socket.destroy(); }, 3000);
    // Das Zeilenlesen meldet Fehler der Verbindung noch einmal selbst; ohne eigene Behandlung stürzt der Editor dabei ab
    readline.createInterface({ input: socket, crlfDelay: Infinity }).on('error', () => {}).on('line', async (line) => {
      if (refused) return; let m; try { m = JSON.parse(line); } catch { return socket.destroy(); }
      if (!known) { clearTimeout(timer); if (!same(m?.token)) { refused = true; reply({ ok: false }); return socket.end(); } known = true; clients.add(socket); return reply({ ok: true, version }); }
      const id = randomUUID();
      try {
        const w = win(); if (!w || w.isDestroyed()) throw new Error('The editor window is closed.');
        const result = await new Promise((done, fail) => { waiting.set(id, { done, fail }); w.webContents.send('claude:call', { id, tool: m.tool, args: m.args ?? {} }); }); reply({ id: m.id, result });
      } catch (e) { reply({ id: m.id, error: e.message }); }
    });
  }
  async function start() {
    load(); if (!state.on || server) return; state.pipe = `\\\\.\\pipe\\reelmancer-${randomBytes(8).toString('hex')}`; trouble = '';
    const s = net.createServer(serve); await new Promise((done, fail) => { s.once('error', fail); s.listen(state.pipe, done); }); server = s; await save();
  }
  async function stop() { const s = server; server = null; for (const c of clients) c.destroy(); clients.clear(); if (s) await new Promise((r) => s.close(r)); for (const w of waiting.values()) w.fail(new Error('The connection was switched off.')); waiting.clear(); }

  const script = path.join(root, 'mcp', 'index.js'), env = { ELECTRON_RUN_AS_NODE: '1', REELMANCER_LINK: file }, id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const quote = (t) => `'${t.replace(/'/g, "''")}'`;
  const handlers = {
    'claude:state': () => { load(); return { on: state.on, clients: clients.size, trouble, config: JSON.stringify({ mcpServers: { [id]: { command: exe, args: [script], env } } }, null, 2), command: `claude mcp add --scope user --env ELECTRON_RUN_AS_NODE=1 --env ${quote(`REELMANCER_LINK=${file}`)} --transport stdio ${id} '--' ${quote(exe)} ${quote(script)}` }; },
    'claude:set': async (on) => { load(); state.on = on === true; if (state.on) await start(); else { await stop(); state.token = randomBytes(32).toString('hex'); await save(); } return state.on; },
    'claude:bundle': async () => {
      const target = await chooseFile(`${name}.mcpb`); if (!target) return null;
      const { TOOLS, INSTRUCTIONS } = await import('../mcp/tools.js'), read = (f) => fsp.readFile(path.join(root, 'mcp', f));
      const manifest = { manifest_version: '0.3', name: id, display_name: name, version, description: `Edit videos in ${name} with Claude`, long_description: INSTRUCTIONS, author: { name }, server: { type: 'node', entry_point: 'server/index.js', mcp_config: { command: 'node', args: ['${__dirname}/server/index.js'], env: { REELMANCER_LINK: file } } }, tools: TOOLS.map((t) => ({ name: t.name, description: t.description.split('\n')[0] })), compatibility: { platforms: ['win32'], runtimes: { node: '>=18.0.0' } } };
      await fsp.writeFile(target, zip([['manifest.json', Buffer.from(JSON.stringify(manifest, null, 2))], ['server/package.json', Buffer.from('{"type":"module"}')], ['server/index.js', await read('index.js')], ['server/tools.js', await read('tools.js')]])); return target;
    },
    'claude:answer': ({ id: key, result, error }) => { const w = waiting.get(key); if (!w) return; waiting.delete(key); if (error) w.fail(new Error(error)); else w.done(result); },
    /** Mediendateien eines Ordners oder einzelne Dateien; alles andere bleibt unsichtbar. */
    'claude:media': async ({ folder, files }) => {
      if (!load().on) throw new Error('The connection is switched off.');
      const full = (p) => { if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error(`Not an absolute path: ${p}`); return path.normalize(p); };
      if (files) return Promise.all(files.map(async (f) => { const r = await media.register(full(f)); if (!r) throw new Error(`Not found or not a supported media file: ${f}`); return r; }));
      const dir = full(folder), names = await fsp.readdir(dir, { withFileTypes: true }).catch(() => { throw new Error(`Folder not found: ${folder}`); });
      return Promise.all(names.filter((d) => d.isFile() && media.isMedia(d.name)).slice(0, 500).map(async (d) => { const p = path.join(dir, d.name), s = await fsp.stat(p); return { path: p, size_mb: +(s.size / 1048576).toFixed(1), modified: s.mtime.toISOString().slice(0, 16) }; }));
    },
  };
  return { handlers, start: () => start().catch((e) => { trouble = e.message; console.error(e); }), stop };
}
