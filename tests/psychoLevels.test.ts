/**
 * Psycho (CAD del 7-dic, `EnsambleGeneral 4.STEP`): el brazo nunca pasa de 90° y sube solo lo necesario para cada nivel,
 * soltando la Muestra con los rodillos (sin tirarla desde atrás). Los ángulos de N1/N2/N3 son SUPUESTOS calculados con la
 * geometría real de la Cámara (ver `docs/cad-import.md`).
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as F from '../src/config/field';
import { armTip, clawOf, posAngle, posDir, rollerFrameTilt, seatX } from '../src/config/robot';
import { robotSpec } from '../src/config/robotIds';
import { GameSession } from '../src/game/GameSession';
import { emptyInput } from '../src/input/InputManager';
import { initRapier } from '../src/physics/PhysicsWorld';
import { camPose } from './camPose';

beforeAll(async () => {
  await initRapier();
});

const spec = () => robotSpec('cad:psycho');
const LEVELS = [1, 2, 3] as const;

describe('Psycho: brazo ≤ 90° y un ángulo por nivel', () => {
  it('cada nivel queda a menos de 90° del piso y más alto cuanto más alto el nivel', () => {
    const s = spec();
    const floor = posAngle(s, 0);
    const angs = LEVELS.map((l) => posAngle(s, l));
    for (const a of angs) {
      expect(Math.abs(a - floor)).toBeLessThanOrEqual(Math.PI / 2);
      expect(posDir(s, 1)).toBe(-1); // la garra llega por delante de la pared (de reversa), sin pasar por arriba
    }
    // Xhavi (8-dic): N1 = 25°, N2 = 50°, N3 = 70° que sube el brazo desde la pose del piso
    [25, 50, 70].forEach((g, i) => expect(((floor - angs[i]) * 180) / Math.PI).toBeCloseTo(g, 1));
    // Más alto el nivel → el brazo más levantado (la punta sube) y más cerca de la horizontal
    const tipY = LEVELS.map((_l, i) => armTip(s.arm, angs[i]).y);
    expect(tipY[0]).toBeLessThan(tipY[1]);
    expect(tipY[1]).toBeLessThan(tipY[2]);
    for (const l of LEVELS) expect(s.elevatorHeights[l]).toBeCloseTo(tipY[l - 1], 2);
  });

  it('recorriendo todos los niveles el brazo nunca se aleja más de 90° de la pose del piso', () => {
    const s = spec();
    const floor = posAngle(s, 0);
    const g = new GameSession({ player: 0, preload: true, specs: [s] });
    const m = g.player.mech;
    let worst = 0;
    for (const e of [1, 2, 3, 0, 3, 1, 0, 2, 0] as const) {
      for (let i = 0; i < 1.5 * 120; i++) {
        g.setInput({ ...emptyInput(), elevator: e });
        g.step();
        worst = Math.max(worst, Math.abs(m.angle - floor));
      }
    }
    expect(worst).toBeLessThanOrEqual(Math.PI / 2);
  });
});

describe('Psycho anota en N1, N2 y N3 disparando la Muestra con los rodillos', () => {
  for (const level of LEVELS) {
    for (const lat of [0, 0.08, -0.08]) {
      it(`N${level} con ${lat * 100} cm de lado, parado a spitRange de la pared`, () => {
        const s = spec();
        const range = s.intake!.spitRange!;
        expect(s.intake!.spitSpeed!).toBeGreaterThanOrEqual(2.5);
        const w = F.camaraWells()[level];
        const g = new GameSession({ player: 0, preload: true, specs: [s] });
        // Punta sobre el centro del pozo, `spitRange` más atrás (como la IA)
        const tipX = Math.abs(armTip(s.arm, posAngle(s, level)).x);
        const zc = Math.min((w.z0 + w.z1) / 2 - tipX - range, F.CAMARA_Z_RED[0] - s.length / 2 - 0.015);
        const [x, z, hd] = camPose('red', (w.x0 + w.x1) / 2 + lat, zc);
        g.player.phys.teleport(x, z, hd + Math.PI);
        for (let i = 0; i < 3 * 120; i++) {
          g.setInput({ ...emptyInput(), elevator: level });
          g.step();
        }
        const h = g.player.phys.heading();
        const hacia = { x: -Math.cos(h), z: Math.sin(h) }; // el robot llega de reversa: la Cámara queda detrás
        let vHacia = 0;
        let vMax = 0;
        for (let i = 0; i < 0.4 * 120; i++) {
          g.setInput({ ...emptyInput(), elevator: level, releaseSample: true });
          g.step();
          for (const p of g.pieces.list) {
            if (p.lastRobot !== g.player.index || p.state.at !== 'field') continue;
            const v = p.body.linvel();
            vHacia = Math.max(vHacia, v.x * hacia.x + v.z * hacia.z);
            vMax = Math.max(vMax, Math.hypot(v.x, v.y, v.z));
          }
        }
        // Sale disparada (≥ 2.5 m/s) con velocidad horizontal hacia la Cámara
        expect(vMax).toBeGreaterThanOrEqual(2.5);
        expect(vHacia).toBeGreaterThan(0.5);
        for (let i = 0; i < 1.5 * 120; i++) {
          g.setInput({ ...emptyInput(), elevator: level });
          g.step();
        }
        expect(g.practiceCount.red).toBeGreaterThanOrEqual(1);
      }, 60_000);
    }
  }
});

/** Flechas de la garra `GRA` del GLB (las 4 de 31 cm de los costados), en el sistema del brazo del CAD: centro (x, y), z y ángulo del eje en el plano xy. */
function glbRods(): Array<{ x: number; y: number; z: number; ang: number }> {
  const b = readFileSync('public/robots/psycho.glb');
  const jl = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jl).toString());
  const bin = 20 + jl + 8;
  const arm = j.nodes.find((n: { name: string }) => n.name === 'brazo');
  const out: Array<{ x: number; y: number; z: number; ang: number }> = [];
  for (const c of arm.children as number[]) {
    const nd = j.nodes[c];
    if (nd.name !== 'GRA' || nd.mesh === undefined) continue;
    const acc = j.accessors[j.meshes[nd.mesh].primitives[0].attributes.POSITION];
    const bv = j.bufferViews[acc.bufferView];
    const off = b.byteOffset + bin + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const v = new Float32Array(b.buffer.slice(off, off + acc.count * 12));
    const n = acc.count;
    let mx = 0, my = 0, mz = 0;
    for (let i = 0; i < n; i++) { mx += v[3 * i]; my += v[3 * i + 1]; mz += v[3 * i + 2]; }
    mx /= n; my /= n; mz /= n;
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) { const dx = v[3 * i] - mx, dy = v[3 * i + 1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i < n; i++) { const u = (v[3 * i] - mx) * Math.cos(ang) + (v[3 * i + 1] - my) * Math.sin(ang); lo = Math.min(lo, u); hi = Math.max(hi, u); }
    if (hi - lo > 0.25 && Math.abs(mz) > 0.05) out.push({ x: mx, y: my, z: mz, ang });
  }
  return out;
}

describe('Psycho: los rodillos van concéntricos con las flechas del CAD', () => {
  it('las 4 flechas del GLB coinciden con model.rollerRods (posición en la caja y eje vertical de la caja)', () => {
    const s = spec();
    const rods = s.model!.rollerRods!;
    const stow = s.model!.stowAngle!;
    const delta = rollerFrameTilt(s);
    const L = s.arm.length;
    const tip = { x: L * Math.cos(stow), y: L * Math.sin(stow) };
    const flechas = glbRods();
    expect(flechas).toHaveLength(4);
    for (const r of flechas) {
      const rx = r.x - tip.x; // el GLB trae el brazo con el origen en el pivote
      const ry = r.y - tip.y;
      const bx = rx * Math.cos(delta) + ry * Math.sin(delta); // al sistema de la caja
      const by = -rx * Math.sin(delta) + ry * Math.cos(delta);
      const axis = r.ang - delta; // eje de la flecha en el sistema de la caja: vertical
      expect(Math.abs(Math.cos(axis))).toBeLessThan(0.01);
      expect(Math.min(...rods.x.map((x) => Math.abs(x - bx)))).toBeLessThan(0.004);
      expect(Math.abs(Math.abs(r.z) - rods.z)).toBeLessThan(0.002);
      expect(by).toBeGreaterThan(rods.y[0]);
      expect(by).toBeLessThan(rods.y[1]);
    }
  });

  for (const level of LEVELS) {
    it(`N${level}: el eje del rodillo dibujado (vertical de la caja, girada con el brazo) es paralelo a las flechas del CAD girado con el brazo`, () => {
      const s = spec();
      const a = posAngle(s, level);
      // Eje del rodillo dibujado: la vertical de la caja, que con el brazo en `a` gira (a − pose de piso)
      const dibujado = Math.PI / 2 + (a - posAngle(s, 0));
      // Flechas del CAD: su ángulo en el CAD más lo que gira el brazo desde la pose del CAD (a − stowAngle)
      for (const r of glbRods()) {
        const flecha = r.ang + (a - s.model!.stowAngle!);
        expect(Math.abs(Math.sin(dibujado - flecha))).toBeLessThan(0.01);
      }
    });
  }
});

describe('Psycho: la Muestra retenida queda sentada y rígida con la garra', () => {
  for (const e of [0, 1, 2, 3] as const) {
    it(`${e === 0 ? 'piso' : 'N' + e}: su centro está dentro de la caja, centrado entre los rodillos, y su giro es el de la garra`, () => {
      const s = spec();
      const g = new GameSession({ player: 0, preload: true, specs: [s] });
      const m = g.player.mech;
      const ph = g.player.phys;
      for (let i = 0; i < 3 * 120; i++) {
        g.setInput({ ...emptyInput(), elevator: e });
        g.step();
      }
      if (e > 0) expect(m.atTarget).toBe(true);
      expect(m.inClaw).toBe(true);
      const a = m.angle;
      const d = a - ph.rigidFloorAngle!;
      const size = F.SAMPLE_SIZE;
      const dir0 = -1; // la boca da hacia −x en la pose de piso
      // Centro de la Muestra (sistema del robot) → sistema de la caja (origen en la punta, girado d)
      const loc = ph.boxToLocal(a, seatX(s, 0, dir0, 0), size / 2);
      const tip = armTip(s.arm, a);
      const bx = (loc.x - tip.x) * Math.cos(d) + (loc.y - tip.y) * Math.sin(d);
      const by = -(loc.x - tip.x) * Math.sin(d) + (loc.y - tip.y) * Math.cos(d);
      const rods = s.model!.rollerRods!;
      const fl = clawOf(s).fingerLength;
      expect(bx).toBeCloseTo((rods.x[0] + rods.x[1]) / 2, 4); // centrada entre los dos pares de rodillos
      expect(bx - size / 2).toBeGreaterThan(-fl / 2); // sin salirse por la boca
      expect(bx + size / 2).toBeLessThan(fl / 2 + 1e-6); // sin pasar la placa del fondo
      expect(by).toBeCloseTo(size / 2, 4); // apoyada en la placa de abajo de la caja
      expect(by).toBeGreaterThan(rods.y[0]);
      expect(by).toBeLessThan(rods.y[1]);
      // Su giro: el dibujo la gira (a − stowAngle) con el brazo más rollerFrameTilt; la física, a − pose de piso: son lo mismo
      const dibujo = a - s.model!.stowAngle! + rollerFrameTilt(s);
      expect(Math.abs(Math.sin(dibujo - d))).toBeLessThan(1e-6);
    });
  }
});
