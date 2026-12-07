// Capturas de Psycho escupiendo la Muestra a media trayectoria en N1/N2/N3 (vista de lado desde +x): node scripts/psycho-eject-shot.mjs <prefijo> (requiere build)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const prefix = process.argv[2] ?? 'shots/psycho-eject';
const port = 4296;
mkdirSync('shots', { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:${port}/`);
await page.waitForFunction(() => !!(window.app && window.app.start), null, { timeout: 30000 });
const WELL_X = { 1: 3.297, 2: 2.55, 3: 1.878 }; // centro de cada pozo (Cámara roja, x), z de la pared en 2.9
for (const level of [1, 2, 3]) {
  await page.evaluate(() => { app.menu.useRobot('cad:psycho'); app.start({ mode: 'practice', player: 0 }); });
  await page.waitForTimeout(4000);
  await page.evaluate(([l, x]) => {
    const r = app.session.robots[0];
    r.phys.teleport(-x, -(2.9 - 0.335 - 0.45), -Math.PI / 2);
    r.mech.stowed = false; r.mech.target = l;
  }, [level, WELL_X[level]]);
  await page.waitForFunction(() => app.session.robots[0].mech.atTarget, null, { timeout: 60000 }).catch(() => {});
  // Suelta y congela la simulación cuando la Muestra ya recorrió ~12 cm hacia la Cámara
  await page.evaluate(() => {
    const s = app.session; const r = s.robots[0];
    const ev = [];
    const ok = r.mech.release('sample', ev);
    window.__rel = { ok, z0: null };
    const orig = s.step.bind(s);
    s.step = (...a) => {
      orig(...a);
      const p = s.pieces.list.find((q) => q.lastRobot === r.index && q.state.at === 'field');
      if (!p) return;
      const t = p.body.translation();
      if (window.__rel.z0 === null) window.__rel.z0 = t.z;
      if (Math.abs(t.z - window.__rel.z0) > 0.1) { s.step = () => {}; window.__rel.frozen = true; }
    };
  });
  await page.waitForFunction(() => window.__rel.frozen, null, { timeout: 60000 }).catch(() => {});
  await page.evaluate(() => {
    const r = app.session.robots[0]; const p = r.phys.position();
    const c = app.cam; c.setMode('free');
    c.camera.position.set(p.x + 1.7, 1.25, p.z + 1.3);
    c.orbit.target.set(p.x - 0.05, 0.55, p.z - 0.55); c.orbit.update();
  });
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => { const s = app.session; const r = s.robots[0]; const p = s.pieces.list.find((q) => q.lastRobot === r.index && q.state.at === 'field'); const v = p?.body.linvel(); return { ok: window.__rel.ok, v: v && [v.x, v.y, v.z].map((x) => +x.toFixed(2)) }; });
  console.log(level, JSON.stringify(info));
  await page.screenshot({ path: `${prefix}-n${level}.png` });
}
console.log(errors.length ? errors.join('\n') : 'ok');
await browser.close(); server.kill();
