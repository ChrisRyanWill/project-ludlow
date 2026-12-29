import { build } from 'esbuild'; import fs from 'node:fs'; import { createHash } from 'node:crypto';
const v = fs.readFileSync('VERSION', 'utf8').trim(), src = ['app/src/room.js', 'app/src/main.js', 'app/src/two.js', 'app/src/pair.js', 'app/src/carry.js', 'app/src/crypto.js', 'app/src/ludlow-crypto.js', 'app/web/index.html', 'app/web/style.css', 'apk/AndroidManifest.xml', 'apk/src/org/projectludlow/test/MainActivity.java', 'build/warehouse.json'].map((f) => fs.readFileSync(f)).join('');
const id = `${v}-${createHash('sha256').update(src).digest('hex').slice(0, 7)}`;
fs.mkdirSync('build/assets', { recursive: true });
await build({ entryPoints: ['app/src/main.js'], bundle: true, minify: true, format: 'iife', platform: 'browser', target: 'chrome80', outfile: 'build/assets/app.js', define: { __BUILD__: JSON.stringify(id), global: 'globalThis' }, legalComments: 'eof', logLevel: 'error' });
fs.writeFileSync('build/assets/data.js', `window.LUDLOW={warehouse:${fs.readFileSync('build/warehouse.json', 'utf8')},wasm:"${fs.readFileSync('zk/semaphore-6.wasm').toString('base64')}",zkey:"${fs.readFileSync('zk/semaphore-6.zkey').toString('base64')}"};`);
for (const f of ['index.html', 'style.css']) fs.copyFileSync('app/web/' + f, 'build/assets/' + f);
fs.writeFileSync('build/ID', id); console.log(id, fs.readdirSync('build/assets').map((f) => f + ' ' + fs.statSync('build/assets/' + f).size).join(', '));
