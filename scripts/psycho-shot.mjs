// Capturas de lado de Psycho con el brazo en poses dadas: node scripts/psycho-shot.mjs <salida-prefijo> <nivel0|1|2|3|stow>... (requiere build)
// Cada pose se fija con la sesión (elevator = nivel) y se espera a que el brazo llegue; vista de lado, frente a la derecha.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const prefix = process.argv[2] ?? 'shots/psycho';
const viewArg = process.argv.find((a) => a.startsWith('--view='));
const VIEW = viewArg ? viewArg.slice(7).split(',').map(Number) : [-0.1, 0.55, 2.1]; // cx, cy, distancia
const poses = process.argv.slice(3).filter((a) => !a.startsWith('--'));
const port = 4297;
mkdirSync('shots', { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:${port}/`);
await page.waitForFunction(() => !!(window.app && window.app.start), null, { timeout: 30000 });
await page.evaluate(() => { app.menu.useRobot('cad:psycho'); app.start({ mode: 'practice', player: 0 }); });
await page.waitForTimeout(5000);
await page.evaluate(() => { const r = app.session.robots[0]; r.phys.teleport(-3.2, -0.2, 0); });
for (const pose of poses) {
  const level = pose === 'stow' ? -1 : Number(pose);
  if (level >= 0) {
    await page.evaluate((l) => { const m = app.session.robots[0].mech; m.stowed = false; m.target = l; }, level);
    // El navegador sin GPU simula despacio: espera a que el brazo llegue (hasta 60 s)
    await page.waitForFunction(() => app.session.robots[0].mech.atTarget, null, { timeout: 60000 }).catch(() => {});
  }
  await page.waitForTimeout(300);
  await page.evaluate(([cx, cy, dist]) => {
    const r = app.session.robots[0];
    const p = r.phys.position();
    const c = app.cam; c.setMode('free');
    c.camera.position.set(p.x + cx, cy, p.z + dist);
    c.orbit.target.set(p.x + cx, cy, p.z); c.orbit.update();
  }, VIEW);
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => { const m = app.session.robots[0].mech; return { angle: +(m.angle * 180 / Math.PI).toFixed(1), height: +m.height.toFixed(3) }; });
  console.log(pose, JSON.stringify(info));
  await page.screenshot({ path: `${prefix}-${pose}.png` });
}
console.log(errors.length ? errors.join('\n') : 'ok');
await browser.close(); server.kill();
