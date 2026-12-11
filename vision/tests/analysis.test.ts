import { describe, it, expect } from 'vitest';
import { detectAutoLine, detectPlatformAtEnd, detectWarnings, heatmap, metrics, type Sample } from '../src/analysis';
import { CAMARA_RED } from '../src/field';

const S = (t: number, x: number, z: number, ok = true): Sample => ({ t, x, z, ok });
// Robot rojo: parte en la Zona de Inicio (X 2.91–3.92, Z 0–0.99) y sale hacia el centro.
const leave = (toX: number): Sample[] => Array.from({ length: 31 }, (_, i) => S(i * 0.5, 3.4 - (3.4 - toX) * Math.min(1, i / 20), 0.5));

describe('línea de autónomo', () => {
  it('cruza cuando sale por completo de la zona durante AUTO', () => {
    const r = detectAutoLine(leave(1.5), 'red');
    expect(r.crossed).toBe(true);
    expect(r.t).toBeLessThanOrEqual(15);
  });
  it('no cruza si solo asoma (queda tocando la cinta)', () => {
    // Centro en X=2.7: borde del chasis (2.7−0.325=2.375…) sale, pero 2.91−0.325=2.585 es el límite: 2.7 aún toca
    expect(detectAutoLine(leave(2.7), 'red').crossed).toBe(false);
  });
  it('un solo punto fuera (ruido) no cuenta', () => {
    const tr = [S(0, 3.4, 0.5), S(1, 3.4, 0.5), S(2, 1.0, 0.5), S(3, 3.4, 0.5), S(4, 3.4, 0.5)];
    expect(detectAutoLine(tr, 'red').crossed).toBe(false);
  });
  it('salir después de los 15 s no cuenta', () => {
    const tr = [...Array.from({ length: 16 }, (_, i) => S(i, 3.4, 0.5)), S(16, 1, 0.5), S(17, 1, 0.5), S(18, 1, 0.5)];
    expect(detectAutoLine(tr, 'red').crossed).toBe(false);
  });
  it('azul es la rotación de 180°', () => {
    const tr = leave(1.5).map((s) => S(s.t, -s.x, -s.z));
    expect(detectAutoLine(tr, 'blue').crossed).toBe(true);
    expect(detectAutoLine(tr, 'red').crossed).toBe(false);
  });
  it('sin muestras válidas no cruza', () => {
    expect(detectAutoLine([S(1, 1, 1, false)], 'red').crossed).toBe(false);
  });
});

describe('plataforma', () => {
  it('sobre la Plataforma al final', () => {
    const tr = Array.from({ length: 10 }, (_, i) => S(145 + i * 0.5, 0.5, 0.2));
    expect(detectPlatformAtEnd(tr)).toBe(true);
  });
  it('fuera de la Plataforma al final', () => {
    const tr = Array.from({ length: 10 }, (_, i) => S(145 + i * 0.5, 3, 2));
    expect(detectPlatformAtEnd(tr)).toBe(false);
  });
  it('estar encima a mitad de match no cuenta', () => {
    const tr = [...Array.from({ length: 10 }, (_, i) => S(60 + i, 0.5, 0.2)), ...Array.from({ length: 6 }, (_, i) => S(148 + i * 0.4, 3, 2))];
    expect(detectPlatformAtEnd(tr)).toBe(false);
  });
});

describe('advertencias', () => {
  it('subir a la Plataforma antes del endgame (§4.6)', () => {
    const tr = Array.from({ length: 5 }, (_, i) => S(60 + i, 0.5, 0.2));
    expect(detectWarnings(tr, 'red').map((w) => w.kind)).toContain('early-platform');
  });
  it('en el endgame subir es legal', () => {
    const tr = Array.from({ length: 5 }, (_, i) => S(130 + i, 0.5, 0.2));
    expect(detectWarnings(tr, 'red')).toHaveLength(0);
  });
  it('cruzar la línea central en AUTO (rojo cruza hacia −X)', () => {
    const tr = [S(2, 0.2, 1), S(5, -1.5, 1)];
    expect(detectWarnings(tr, 'red').map((w) => w.kind)).toContain('center-line-auto');
    expect(detectWarnings(tr, 'blue')).toHaveLength(0);
  });
});

describe('métricas y mapa de calor', () => {
  it('distancia y velocidad de un robot a 1 m/s', () => {
    // x baja 1 m cada segundo
    const tr = Array.from({ length: 11 }, (_, i) => S(i, 3 - i, 0));
    const m = metrics(tr, 'red', CAMARA_RED);
    expect(m.distance).toBeCloseTo(10, 5);
    expect(m.avgSpeed).toBeCloseTo(1, 5);
    expect(tr.length).toBe(11);
  });
  it('un salto imposible (error de seguimiento) no suma distancia', () => {
    const m = metrics([S(0, 0, 0), S(0.1, 3, 0), S(0.2, 3.05, 0)], 'red', CAMARA_RED);
    expect(m.distance).toBeCloseTo(0.05, 5);
  });
  it('fracción con seguimiento bueno', () => {
    expect(metrics([S(0, 0, 0), S(1, 0, 0, false), S(2, 0, 0), S(3, 0, 0, false)], 'red', CAMARA_RED).tracked).toBe(0.5);
  });
  it('mapa de calor acumula segundos en la celda correcta', () => {
    const h = heatmap([[S(0, 0.1, 0.1), S(0.5, 0.1, 0.1), S(1, 0.1, 0.1)]], 0.5);
    expect(h.cols).toBe(18);
    expect(h.rows).toBe(14);
    expect(h.max).toBeCloseTo(1, 5);
    // x=0.1 → col 9 (centro), z=0.1 → fila 7
    expect(h.data[7 * 18 + 9]).toBeCloseTo(1, 5);
  });
});
