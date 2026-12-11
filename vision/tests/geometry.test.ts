import { describe, it, expect } from 'vitest';
import { applyH, calibrate, invertH, pixelsPerMeter, solveHomography, type Vec } from '../src/geometry';
import { CORNERS } from '../src/field';

describe('homografía', () => {
  it('identidad con 4 puntos iguales', () => {
    const p: Vec[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const H = solveHomography(p, p)!;
    expect(applyH(H, [0.3, 0.7])[0]).toBeCloseTo(0.3);
    expect(applyH(H, [0.3, 0.7])[1]).toBeCloseTo(0.7);
  });
  it('mapea las esquinas exactamente y el inverso regresa', () => {
    const src: Vec[] = [[100, 80], [540, 60], [620, 400], [40, 430]];
    const dst: Vec[] = [[-4.5, -3.5], [4.5, -3.5], [4.5, 3.5], [-4.5, 3.5]];
    const H = solveHomography(src, dst)!;
    src.forEach((s, i) => {
      const r = applyH(H, s);
      expect(r[0]).toBeCloseTo(dst[i][0], 6);
      expect(r[1]).toBeCloseTo(dst[i][1], 6);
    });
    const Hi = invertH(H)!;
    const back = applyH(Hi, applyH(H, [300, 250]));
    expect(back[0]).toBeCloseTo(300, 4);
    expect(back[1]).toBeCloseTo(250, 4);
  });
  it('el centro de la imagen en perspectiva cae en el cruce de diagonales (0, 0)', () => {
    // Trapecio (perspectiva): el cruce de las diagonales de la imagen es el centro de la cancha.
    const img: Vec[] = [[150, 100], [490, 100], [620, 400], [20, 400]];
    const cal = calibrate(img)!;
    // Cruce de diagonales 1–3 y 2–4
    const [a, b, c, d] = img;
    const t = ((a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]));
    const ix = ((a[0] * c[1] - a[1] * c[0]) * (b[0] - d[0]) - (a[0] - c[0]) * (b[0] * d[1] - b[1] * d[0])) / ((a[0] - c[0]) * (b[1] - d[1]) - (a[1] - c[1]) * (b[0] - d[0]));
    const iy = ((a[0] * c[1] - a[1] * c[0]) * (b[1] - d[1]) - (a[1] - c[1]) * (b[0] * d[1] - b[1] * d[0])) / ((a[0] - c[0]) * (b[1] - d[1]) - (a[1] - c[1]) * (b[0] - d[0]));
    expect(t).not.toBe(0);
    const f = applyH(cal.imageToField, [ix, iy]);
    expect(f[0]).toBeCloseTo(0, 6);
    expect(f[1]).toBeCloseTo(0, 6);
  });
  it('puntos colineales no calibran', () => {
    expect(calibrate([[0, 0], [10, 0], [20, 0], [30, 0]])).toBeNull();
  });
  it('esquinas marcadas en orden cruzado no calibran (cuadrilátero no convexo)', () => {
    expect(calibrate([[0, 0], [100, 100], [100, 0], [0, 100]])).toBeNull();
  });
  it('orden correcto: azul-izq. abajo → …; las 4 esquinas dan ±4.5, ±3.5', () => {
    const img: Vec[] = [[10, 10], [310, 10], [310, 220], [10, 220]];
    const cal = calibrate(img)!;
    CORNERS.forEach((c, i) => {
      const f = applyH(cal.imageToField, img[i]);
      expect(f[0]).toBeCloseTo(c.x, 6);
      expect(f[1]).toBeCloseTo(c.z, 6);
    });
  });
  it('pixeles por metro: 300 px / 9 m ≈ 33 px/m', () => {
    const cal = calibrate([[10, 10], [310, 10], [310, 220], [10, 220]])!;
    // 300/9 = 33.3 px/m en X y 210/7 = 30 px/m en Z → promedio de 0.5 m sobre 1 m: 31.7
    expect(pixelsPerMeter(cal, 0, 0)).toBeCloseTo((300 / 9 + 30) / 2 * 1, 1);
  });
});
