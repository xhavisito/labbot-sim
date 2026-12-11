// Prueba de humo en navegador real: genera un video sintético, lo carga, calibra, marca 4 robots,
// corre el seguimiento y revisa que se detecte la Línea de Autónomo del rojo 1 (y de nadie más).
// Requiere `npm run build` antes. En la nube: CHROMIUM_PATH=/opt/pw-browsers/chromium
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'shots');
mkdirSync(out, { recursive: true });
const video = join(out, 'test.webm');
execFileSync(join(root, 'scripts/make-test-video.sh'), [video]);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = createServer((req, res) => {
  const p = join(root, 'dist', req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(readFileSync(p));
}).listen(0);
const port = srv.address().port;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`http://localhost:${port}/`);
await page.setInputFiles('#file', video);
await page.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);

const res = await page.evaluate(async () => {
  const a = window.visionApp;
  // Esquinas de la cancha en el video (px): 4 en el orden de la app.
  if (!a.calibrate([[20, 6.5], [620, 6.5], [620, 473.5], [20, 473.5]])) return { error: 'calibración' };
  a.setMatchStart(0);
  const v = document.querySelector('video');
  v.currentTime = 0.05;
  await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
  const picks = { r1: [546.7, 273.2], r2: [546.7, 206.5], b1: [93.3, 206.5], b2: [93.3, 273.2] };
  const teams = { r1: 3478, r2: 111, b1: 222, b2: 333 };
  for (const id in picks) { a.setTeam(id, teams[id]); if (!a.pick(id, ...picks[id])) return { error: 'pick ' + id }; }
  await a.run();
  return {
    events: a.events.map((e) => ({ robot: e.robot, kind: e.kind, t: e.t })),
    samples: Object.fromEntries(a.slots.map((s) => [s.id, s.track.length])),
    last: Object.fromEntries(a.slots.map((s) => [s.id, s.track.at(-1)])),
    okRatio: Object.fromEntries(a.slots.map((s) => [s.id, s.track.filter((p) => p.ok).length / s.track.length])),
  };
});
console.log(JSON.stringify(res));
await page.screenshot({ path: join(out, 'analisis.png') });
await browser.close();
srv.close();

const fail = (m) => { console.error('FALLA:', m); process.exit(1); };
if (res.error) fail(res.error);
const lines = res.events.filter((e) => e.kind === 'line').map((e) => e.robot);
if (lines.join() !== 'r1') fail(`línea de autónomo esperada solo para r1, salió: ${lines}`);
if (Math.abs(res.last.r1.x - 1.2) > 0.25) fail(`r1 debía terminar cerca de X=1.2, terminó en ${res.last.r1.x}`);
if (Math.abs(res.last.b1.x + 2.7) > 0.25) fail(`b1 debía terminar cerca de X=−2.7, terminó en ${res.last.b1.x}`);
for (const id of ['r1', 'r2', 'b1', 'b2']) if (res.okRatio[id] < 0.9) fail(`${id} con seguimiento bajo: ${res.okRatio[id]}`);
if (errors.length) fail('errores de consola: ' + errors.join(' | '));
console.log('OK');
