// KI-Bilder auf dem eigenen PC: startet stable-diffusion.cpp mit dem Modell FLUX.2 klein. Nichts geht ins Netz.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const PARTS = { program: 'programm/sd-cli.exe', model: 'flux-2-klein-4b-Q4_0.gguf', text: 'Qwen3-4B-Q4_0.gguf', vae: 'flux2-vae.safetensors' };
/** Rund ein Megapixel, durch 16 teilbar. */
export const LOCAL_SIZES = { '16:9': [1344, 768], '9:16': [768, 1344], '1:1': [1024, 1024], '4:3': [1152, 864], '4:5': [896, 1120] };

/** Der Modellordner liegt neben dem Programmordner, damit die 5 GB nicht bei jedem Packen kopiert werden. */
export function findModel(root, exists = fs.existsSync) {
  for (const up of ['..', '../../..']) { const dir = path.resolve(root, up, 'Bildmodell'); if (Object.values(PARTS).every((f) => exists(path.join(dir, f)))) return dir; }
  return null;
}
export function buildArgs(dir, { prompt, format, seed, reference, output, device }) {
  const [w, h] = LOCAL_SIZES[format] ?? LOCAL_SIZES['16:9'], at = (k) => path.join(dir, PARTS[k]);
  return ['--diffusion-model', at('model'), '--llm', at('text'), '--vae', at('vae'), '-p', prompt, '--cfg-scale', '1.0', '--steps', '4', '-W', String(w), '-H', String(h), '--seed', String(seed), '--offload-to-cpu', '--vae-tiling', ...(device ? ['--backend', device.toLowerCase()] : []), ...(reference ? ['-r', reference] : []), '-o', output];
}
/** Wählt aus der Geräteliste die eigenständige Grafikkarte; eingebaute Intel-Grafik ist zu langsam. */
export function pickDevice(list) {
  const cards = [...list.matchAll(/^(Vulkan\d+)\t(.+)$/gm)].map(([, id, name]) => ({ id, name }));
  return (cards.find((c) => /NVIDIA|GeForce|RTX|GTX/i.test(c.name)) ?? cards.find((c) => /Radeon|AMD|Arc/i.test(c.name)) ?? cards[0])?.id ?? null;
}
/** Letzter Schritt „2/4“ aus der Ausgabe → Anteil; das Laden der Gewichte zählt nicht mit. */
export function readProgress(text) { const m = [...text.matchAll(/\b([0-4])\/4\b/g)].at(-1); return m ? Number(m[1]) / 4 : null; }

export function localImages({ root, targetDir, register, isKnown, send }) {
  let child = null, stopped = false, device;
  const findDevice = (dir) => new Promise((ok) => execFile(path.join(dir, PARTS.program), ['--list-devices'], { cwd: path.join(dir, 'programm'), windowsHide: true, timeout: 20000 }, (_e, out, err) => ok(pickDevice(`${out}\n${err}`.replace(/\r/g, '')))));
  return {
    'image:local': () => !!findModel(root),
    'image:stop': () => { if (child) { stopped = true; child.kill(); } },
    'image:makeLocal': async ({ prompt, format, reference }) => {
      const text = String(prompt ?? '').trim().slice(0, 1500), dir = findModel(root);
      if (!text) throw new Error('Beschreib zuerst das Bild.');
      if (!dir) throw new Error('Das Bildmodell fehlt.');
      if (child) throw new Error('Es wird schon ein Bild erstellt.');
      if (reference && !isKnown(reference)) throw new Error('Die Vorlage gehört nicht zum Projekt.');
      const folder = path.join(targetDir(), 'KI-Bilder'), name = text.replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 40).trim() || 'Bild';
      await fsp.mkdir(folder, { recursive: true });
      const output = path.join(folder, `${name} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`);
      device ??= await findDevice(dir);
      stopped = false; let log = '';
      const code = await new Promise((ok, no) => {
        child = spawn(path.join(dir, PARTS.program), buildArgs(dir, { prompt: text, format, seed: Math.floor(Math.random() * 2 ** 31), reference, output, device }), { cwd: path.join(dir, 'programm'), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const read = (d) => { log = (log + d).slice(-6000); const p = readProgress(String(d)); if (p !== null) send(p); };
        child.stdout.on('data', read); child.stderr.on('data', read); child.on('error', no); child.on('close', ok);
      }).finally(() => { child = null; });
      if (stopped) { await fsp.rm(output, { force: true }); return { stopped: true }; }
      if (code === 0xc0000135 || code === -1073741515) throw new Error('Windows fehlt die Visual-C++-Laufzeit von Microsoft. Installiere sie und versuch es noch einmal.');
      if (code !== 0 || !fs.existsSync(output)) { console.error(log); throw new Error(/out of (device )?memory|OutOfDeviceMemory|failed to allocate/i.test(log) ? 'Der Speicher der Grafikkarte reicht gerade nicht. Schließ andere Programme und versuch es noch einmal.' : 'Das Bild konnte nicht erstellt werden.'); }
      return { info: await register(output) };
    },
  };
}
