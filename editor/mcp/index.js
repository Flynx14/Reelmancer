// MCP server over stdio. Passes tool calls to the running editor through a local named pipe.
// Speaks the stateless protocol 2026-07-28 and the older versions with an initialize handshake.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { INSTRUCTIONS, TOOLS } from './tools.js';

const MODERN = '2026-07-28', LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const LINK = process.env.REELMANCER_LINK || path.join(process.env.APPDATA ?? '', 'Reelmancer', 'claude.json');
const INFO = { name: 'reelmancer', title: 'Reelmancer', version: '1.0.0' };
const log = (...a) => process.stderr.write(`${a.join(' ')}\n`);
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
class Refused extends Error { constructor(code, message, data) { super(message); this.code = code; this.data = data; } }

// ---------- Verbindung zum Editor ----------
let link = null, count = 0; const open = new Map();
const readLink = () => { try { return JSON.parse(fs.readFileSync(LINK, 'utf8')); } catch { return null; } };
function dial(c) {
  return new Promise((done, fail) => {
    const s = net.connect(c.pipe), timer = setTimeout(() => s.destroy(new Error('Zeit abgelaufen')), 4000); let greeted = false;
    s.on('connect', () => s.write(`${JSON.stringify({ token: c.token })}\n`));
    readline.createInterface({ input: s, crlfDelay: Infinity }).on('error', () => {}).on('line', (l) => {
      let m; try { m = JSON.parse(l); } catch { return; }
      if (!greeted) { clearTimeout(timer); if (!m.ok) return s.destroy(new Error('Der Editor hat die Verbindung abgelehnt.')); greeted = true; return done(s); }
      const w = open.get(m.id); if (!w) return; open.delete(m.id); if (m.error) w.fail(new Error(m.error)); else w.done(m.result);
    });
    s.on('error', fail);
    s.on('close', () => { clearTimeout(timer); if (link?.socket === s) link = null; fail(new Error('Verbindung geschlossen')); for (const [id, w] of open) if (w.socket === s) { open.delete(id); w.fail(new Error('The editor was closed while it was working.')); } });
  });
}
async function connect() {
  if (link) return link.ready;
  const mine = {}; link = mine;
  mine.ready = (async () => {
    let c = readLink();
    if (!c?.on) throw new Error('The editor does not allow control yet. Ask the user to open Reelmancer, go to Settings > Connect to Claude and switch it on.');
    try { return (mine.socket = await dial(c)); } catch { /* läuft vermutlich nicht */ }
    if (!c.exe || !fs.existsSync(c.exe)) throw new Error('Reelmancer is not running. Ask the user to start it.');
    log('Starte den Editor'); const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    spawn(c.exe, c.args ?? [], { detached: true, stdio: 'ignore', env }).unref();
    for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 500)); c = readLink(); if (!c?.on) continue; try { return (mine.socket = await dial(c)); } catch { /* noch nicht bereit */ } }
    throw new Error('Reelmancer did not start in time. Ask the user to open it.');
  })();
  try { return await mine.ready; } catch (e) { if (link === mine) link = null; throw e; }
}
async function callEditor(tool, args) {
  const socket = await connect(), id = ++count;
  return new Promise((done, fail) => { open.set(id, { done, fail, socket }); socket.write(`${JSON.stringify({ id, tool, args })}\n`); });
}

// ---------- Protokoll ----------
const cancelled = new Set();
const check = (tool, args) => { const { properties = {}, required = [] } = tool.inputSchema; for (const k of required) if (args[k] === undefined) return `Missing argument "${k}".`; for (const k of Object.keys(args)) if (!properties[k]) return `Unknown argument "${k}". Allowed: ${Object.keys(properties).join(', ') || 'none'}.`; return null; };
async function handle(method, params) {
  if (method === 'server/discover') return { supportedVersions: [MODERN, ...LEGACY], capabilities: { tools: {} }, instructions: INSTRUCTIONS, ttlMs: 3600000, cacheScope: 'public', _meta: { 'io.modelcontextprotocol/serverInfo': INFO } };
  if (method === 'initialize') return { protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: INFO, instructions: INSTRUCTIONS };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS, ttlMs: 3600000, cacheScope: 'public' };
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name); if (!tool) throw new Refused(-32602, `Unknown tool: ${params.name}`);
    const args = params.arguments ?? {}; if (typeof args !== 'object' || Array.isArray(args)) throw new Refused(-32602, 'arguments must be an object');
    const wrong = check(tool, args); if (wrong) return { content: [{ type: 'text', text: wrong }], isError: true };
    try {
      const { image, ...rest } = (await callEditor(tool.name, args)) ?? {}, content = [];
      if (image) content.push({ type: 'image', data: image.data, mimeType: image.mimeType });
      if (Object.keys(rest).length || !image) content.push({ type: 'text', text: JSON.stringify(rest) });
      return { content, isError: false };
    } catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
  }
  throw new Refused(-32601, `Method not found: ${method}`);
}
async function receive(line) {
  let m; try { m = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') { if (m?.id != null && m.method === undefined && (m.result !== undefined || m.error)) return; return send({ jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'Invalid request' } }); }
  const params = m.params ?? {};
  if (m.id === undefined) { if (m.method === 'notifications/cancelled') cancelled.add(params.requestId); return; }
  try {
    const version = params._meta?.['io.modelcontextprotocol/protocolVersion'];
    if (version && version !== MODERN && !LEGACY.includes(version)) throw new Refused(-32022, 'Unsupported protocol version', { supported: [MODERN, ...LEGACY], requested: version });
    const result = await handle(m.method, params);
    if (!cancelled.delete(m.id)) send({ jsonrpc: '2.0', id: m.id, result: version === MODERN || m.method === 'server/discover' ? { resultType: 'complete', ...result } : result });
  } catch (e) { if (!cancelled.delete(m.id)) send({ jsonrpc: '2.0', id: m.id, error: { code: e.code ?? -32603, message: e.message, ...(e.data ? { data: e.data } : {}) } }); }
}
const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', (l) => { if (l.trim()) receive(l); });
input.on('close', () => process.exit(0));
process.stdout.on('error', () => process.exit(0));
