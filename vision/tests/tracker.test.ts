import { describe, it, expect } from 'vitest';
import { trackerInit, trackerStep, type Frame } from '../src/tracker';

// Fondo de ruido determinista + "robot" cuadrado de 20 px con un patrón propio que se mueve.
function frame(w: number, h: number, rx: number, ry: number, size = 20, bright = 0): Frame {
  const data = new Uint8ClampedArray(w * h * 4);
  let s = 12345;
  for (let i = 0; i < w * h; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const v = 90 + (s % 40);
    data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const k = ((Math.round(ry) + j) * w + Math.round(rx) + i) * 4;
      data[k] = Math.min(255, 200 + i * 2 + bright); data[k + 1] = 30 + j * 6; data[k + 2] = (i * 13 + j * 7) % 255;
    }
  return { data, width: w, height: h };
}

describe('tracker', () => {
  it('sigue un robot que se mueve 3 px por cuadro', () => {
    const f0 = frame(160, 120, 20, 40);
    const st = trackerInit(f0, 30, 50, 20)!;
    expect(st).not.toBeNull();
    for (let n = 1; n <= 30; n++) {
      const r = trackerStep(st, frame(160, 120, 20 + 3 * n, 40 + n));
      expect(r.ok).toBe(true);
      expect(Math.abs(r.x - (30 + 3 * n))).toBeLessThanOrEqual(1);
      expect(Math.abs(r.y - (50 + n))).toBeLessThanOrEqual(1);
    }
  });
  it('tolera un cambio de brillo moderado', () => {
    const st = trackerInit(frame(160, 120, 40, 40), 50, 50, 20)!;
    const r = trackerStep(st, frame(160, 120, 44, 42, 20, -25));
    expect(r.ok).toBe(true);
    expect(Math.abs(r.x - 54)).toBeLessThanOrEqual(1);
  });
  it('marca perdido cuando el robot desaparece y lo recupera al volver', () => {
    const st = trackerInit(frame(160, 120, 40, 40), 50, 50, 20)!;
    const empty = frame(160, 120, 0, 0, 0);
    expect(trackerStep(st, empty).ok).toBe(false);
    expect(st.lost).toBe(1);
    const back = trackerStep(st, frame(160, 120, 44, 44));
    expect(back.ok).toBe(true);
    expect(st.lost).toBe(0);
  });
  it('init fuera del cuadro devuelve null', () => {
    expect(trackerInit(frame(160, 120, 0, 0), 3, 3, 20)).toBeNull();
  });
});
