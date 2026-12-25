// Baut die Android-App ohne Gradle, nur mit JDK und den drei Paketen des Android-SDK.
//   node bauen.mjs web     Oberfläche zusammenstellen und den Server für Tests am PC übersetzen
//   node bauen.mjs         zusätzlich die fertige, signierte APK nach ./ausgabe schreiben
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), EDITOR = path.join(HERE, '..', 'editor'), BUILD = path.join(HERE, 'build'), SDK = path.join(HERE, '..', 'android-sdk');
const pkg = JSON.parse(fs.readFileSync(path.join(EDITOR, 'package.json'), 'utf8')), at = (...p) => path.join(BUILD, ...p);
const run = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 }); } catch (e) { throw new Error(`${path.basename(cmd)}: ${e.stdout ?? ''}${e.stderr ?? e.message}`); } };
const fresh = (dir) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); return dir; };
const files = (dir, end) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(end)).map((f) => path.join(dir, f));

// ---------- Oberfläche ----------
const web = fresh(at('assets'));
fs.cpSync(path.join(EDITOR, 'src'), path.join(web, 'src'), { recursive: true });
fs.cpSync(path.join(EDITOR, 'ki'), path.join(web, 'ki'), { recursive: true });
fs.mkdirSync(path.join(web, 'node_modules/mediabunny/dist/bundles'), { recursive: true });
fs.copyFileSync(path.join(EDITOR, 'node_modules/mediabunny/dist/bundles/mediabunny.mjs'), path.join(web, 'node_modules/mediabunny/dist/bundles/mediabunny.mjs'));
const index = path.join(web, 'src/index.html'), before = fs.readFileSync(index, 'utf8');
const after = before
  .replace('<title></title>', '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,interactive-widget=resizes-content">\n<title></title>')
  .replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="mobile/mobile.css">')
  .replace('<script type="module" src="app.js">', '<script type="module" src="mobile/host.js"></script>\n<script type="module" src="app.js">');
if (after.split('mobile/').length !== 3 || !after.includes('viewport')) throw new Error('index.html hat sich geändert, die Einträge fürs Handy passen nicht mehr.');
fs.writeFileSync(index, after);

const shared = files(path.join(HERE, 'java'), '.java').filter((f) => /[\\/](Host|Server|Json)\.java$/.test(f));
run('javac', ['--release', '11', '-encoding', 'UTF-8', '-Xlint:all,-options', '-d', fresh(at('pc')), ...shared, ...files(path.join(HERE, 'desktop'), '.java')]);
console.log('Oberfläche und Testserver fertig');
if (process.argv[2] === 'web') process.exit(0);

// ---------- APK ----------
const find = (dir, name) => { const hit = fs.existsSync(dir) && fs.readdirSync(dir, { recursive: true }).find((f) => path.basename(f) === name); if (!hit) throw new Error(`${name} fehlt in ${dir}`); return path.join(dir, hit); };
const jar = find(path.join(SDK, 'platform-36'), 'android.jar'), tools = path.join(SDK, 'build-tools-36'), aapt2 = find(tools, 'aapt2.exe'), zipalign = find(tools, 'zipalign.exe'), d8 = find(tools, 'd8.jar'), apksigner = find(tools, 'apksigner.jar');
const [major, minor, patch] = pkg.version.split('.').map(Number), code = major * 10000 + minor * 100 + patch;

run(aapt2, ['compile', '--dir', path.join(HERE, 'res'), '-o', at('res.zip')]);
run(aapt2, ['link', '-o', at('roh.apk'), '-I', jar, '--manifest', path.join(HERE, 'AndroidManifest.xml'), '-A', web, '--java', fresh(at('gen')), '--min-sdk-version', '29', '--target-sdk-version', '36', '--version-code', String(code), '--version-name', pkg.version, '-0', '.onnx', at('res.zip')]);
run('javac', ['--release', '11', '-encoding', 'UTF-8', '-Xlint:all,-options,-deprecation', '-classpath', jar, '-d', fresh(at('klassen')), ...files(path.join(HERE, 'java'), '.java'), ...files(at('gen'), '.java')]);
run('java', ['-cp', d8, 'com.android.tools.r8.D8', '--release', '--min-api', '29', '--lib', jar, '--output', fresh(at('dex')), ...files(at('klassen'), '.class')]);
run('jar', ['ufM', at('roh.apk'), '-C', at('dex'), 'classes.dex']);
run(zipalign, ['-f', '-P', '16', '4', at('roh.apk'), at('gerade.apk')]);

// Eigener Schlüssel. Nur mit ihm lassen sich spätere Versionen über die alte installieren, darum nie löschen.
const secret = path.join(HERE, 'schluessel'), store = path.join(secret, 'reelmancer.p12'), word = path.join(secret, 'passwort.txt');
if (!fs.existsSync(store)) {
  fs.mkdirSync(secret, { recursive: true }); fs.writeFileSync(word, randomBytes(24).toString('hex'));
  run('keytool', ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass:file', word, '-alias', 'reelmancer', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000', '-dname', 'CN=Reelmancer']);
}
const out = path.join(HERE, 'ausgabe', `${pkg.productName}-${pkg.version}.apk`); fs.mkdirSync(path.dirname(out), { recursive: true });
run('java', ['-jar', apksigner, 'sign', '--ks', store, '--ks-pass', `file:${word}`, '--ks-key-alias', 'reelmancer', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true', '--out', out, at('gerade.apk')]);
console.log(run('java', ['-jar', apksigner, 'verify', '--verbose', out]).split('\n').slice(0, 5).join('\n'));
run(zipalign, ['-c', '-P', '16', '4', out]);
console.log(`${out}  ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
