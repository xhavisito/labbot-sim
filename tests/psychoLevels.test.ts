/**
 * Psycho (CAD del 7-dic, `EnsambleGeneral 4.STEP`): el brazo nunca pasa de 90° y sube solo lo necesario para cada nivel,
 * soltando la Muestra con los rodillos (sin tirarla desde atrás). Los ángulos de N1/N2/N3 son SUPUESTOS calculados con la
 * geometría real de la Cámara (ver `docs/cad-import.md`).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as F from '../src/config/field';
import { armTip, posAngle, posDir } from '../src/config/robot';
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

describe('Psycho anota en N1, N2 y N3 escupiendo con los rodillos', () => {
  for (const level of LEVELS) {
    for (const lat of [0, 0.08, -0.08]) {
      it(`N${level} con ${lat * 100} cm de lado`, () => {
        const s = spec();
        const w = F.camaraWells()[level];
        const g = new GameSession({ player: 0, preload: true, specs: [s] });
        const [x, z, hd] = camPose('red', (w.x0 + w.x1) / 2 + lat, F.CAMARA_Z_RED[0] - s.length / 2 - 1.0);
        g.player.phys.teleport(x, z, hd + Math.PI);
        for (let i = 0; i < 3 * 120; i++) {
          g.setInput({ ...emptyInput(), elevator: level });
          g.step();
        }
        for (let i = 0; i < 6 * 120; i++) {
          g.setInput({ ...emptyInput(), elevator: level, forward: 0.25 });
          g.step();
        }
        for (let i = 0; i < 0.4 * 120; i++) {
          g.setInput({ ...emptyInput(), elevator: level, releaseSample: true });
          g.step();
        }
        for (let i = 0; i < 1.5 * 120; i++) {
          g.setInput({ ...emptyInput(), elevator: level });
          g.step();
        }
        expect(g.practiceCount.red).toBeGreaterThanOrEqual(1);
      }, 60_000);
    }
  }
});
