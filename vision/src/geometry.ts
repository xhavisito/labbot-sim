// Homografía imagen → cancha (DLT con 4 puntos) y utilidades de matrices 3×3.
import { CORNERS } from './field';
export type Vec = [number, number];
/** Matriz 3×3 en orden de filas. */
export type Mat3 = number[];

/** Resuelve A·x = b (n×n) por eliminación gaussiana con pivoteo parcial; null si es singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Homografía H (h8 = 1) tal que dst ≈ H·src, con 4 pares de puntos. null si es degenerada (colineales). */
export function solveHomography(src: Vec[], dst: Vec[]): Mat3 | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

export function applyH(H: Mat3, [x, y]: Vec): Vec {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export function invertH(H: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-14) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
}

export interface Calibration { imageToField: Mat3; fieldToImage: Mat3 }

/** Calibra con las 4 esquinas marcadas en la imagen (en el orden de `CORNERS`). null si no sirve. */
export function calibrate(imagePts: Vec[]): Calibration | null {
  const field: Vec[] = CORNERS.map((c) => [c.x, c.z]);
  const imageToField = solveHomography(imagePts, field);
  if (!imageToField) return null;
  const fieldToImage = invertH(imageToField);
  if (!fieldToImage) return null;
  // El cuadrilátero debe ser convexo (si no, las esquinas se marcaron en otro orden).
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const p = imagePts[i], q = imagePts[(i + 1) % 4], r = imagePts[(i + 2) % 4];
    const cr = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    if (cr === 0) return null;
    if (sign === 0) sign = Math.sign(cr);
    else if (Math.sign(cr) !== sign) return null;
  }
  return { imageToField, fieldToImage };
}

/** Pixeles por metro cerca de un punto de la cancha (para dimensionar la plantilla del robot). */
export function pixelsPerMeter(cal: Calibration, x: number, z: number): number {
  const a = applyH(cal.fieldToImage, [x, z]);
  const b = applyH(cal.fieldToImage, [x + 0.5, z]);
  const c = applyH(cal.fieldToImage, [x, z + 0.5]);
  return (Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.hypot(a[0] - c[0], a[1] - c[1])) / 1.0;
}
