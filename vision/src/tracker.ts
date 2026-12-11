// Seguimiento de un robot por plantilla (SAD en RGB) con predicción de velocidad. Puro: trabaja
// sobre cuadros ya reducidos (p. ej. 320 px de ancho), sin DOM, para poder probarlo.
export interface Frame { data: Uint8ClampedArray; width: number; height: number }

export interface TrackerState {
  x: number; y: number; // centro (px del cuadro)
  vx: number; vy: number; // px por paso
  size: number; // lado de la plantilla
  tpl: Float32Array; // RGB de la plantilla
  lost: number; // pasos seguidos sin buena coincidencia
}
export interface TrackOptions {
  /** Radio de búsqueda en px alrededor de la posición predicha. */
  radius: number;
  /** Diferencia media máxima (0–1) para aceptar la coincidencia. */
  maxScore: number;
  /** Cuánto se mezcla la apariencia nueva en la plantilla (0 = fija). */
  blend: number;
}
export const DEFAULT_TRACK: TrackOptions = { radius: 14, maxScore: 0.2, blend: 0.06 };
export interface TrackResult { x: number; y: number; score: number; ok: boolean }

function grab(f: Frame, x0: number, y0: number, size: number, out: Float32Array): void {
  let k = 0;
  for (let j = 0; j < size; j++) {
    let i = ((y0 + j) * f.width + x0) * 4;
    for (let c = 0; c < size; c++, i += 4) {
      out[k++] = f.data[i]; out[k++] = f.data[i + 1]; out[k++] = f.data[i + 2];
    }
  }
}

/** Crea el seguidor con la plantilla centrada en (cx, cy). null si queda fuera del cuadro. */
export function trackerInit(f: Frame, cx: number, cy: number, size: number): TrackerState | null {
  const x0 = Math.round(cx - size / 2), y0 = Math.round(cy - size / 2);
  if (x0 < 0 || y0 < 0 || x0 + size > f.width || y0 + size > f.height) return null;
  const tpl = new Float32Array(size * size * 3);
  grab(f, x0, y0, size, tpl);
  return { x: x0 + size / 2, y: y0 + size / 2, vx: 0, vy: 0, size, tpl, lost: 0 };
}

export function trackerStep(s: TrackerState, f: Frame, o: TrackOptions = DEFAULT_TRACK): TrackResult {
  const size = s.size;
  const R = Math.round(o.radius * (1 + Math.min(s.lost, 3) * 0.5));
  const px = Math.round(s.x + s.vx), py = Math.round(s.y + s.vy);
  const stride = size > 24 ? 2 : 1;
  const half = size / 2;
  let best = Infinity, bx = px, by = py;
  for (let cy = py - R; cy <= py + R; cy++) {
    const y0 = Math.round(cy - half);
    if (y0 < 0 || y0 + size > f.height) continue;
    for (let cx = px - R; cx <= px + R; cx++) {
      const x0 = Math.round(cx - half);
      if (x0 < 0 || x0 + size > f.width) continue;
      let sad = 0;
      for (let j = 0; j < size && sad < best; j += stride) {
        let i = ((y0 + j) * f.width + x0) * 4;
        let k = j * size * 3;
        for (let c = 0; c < size; c += stride, i += 4 * stride, k += 3 * stride) {
          sad += Math.abs(f.data[i] - s.tpl[k]) + Math.abs(f.data[i + 1] - s.tpl[k + 1]) + Math.abs(f.data[i + 2] - s.tpl[k + 2]);
        }
      }
      if (sad < best) { best = sad; bx = cx; by = cy; }
    }
  }
  const n = Math.ceil(size / stride) ** 2 * 3;
  const score = best === Infinity ? 1 : best / (n * 255);
  const ok = score <= o.maxScore;
  if (ok) {
    s.vx = 0.6 * s.vx + 0.4 * (bx - s.x);
    s.vy = 0.6 * s.vy + 0.4 * (by - s.y);
    s.x = bx; s.y = by; s.lost = 0;
    if (o.blend > 0) {
      const x0 = Math.round(bx - half), y0 = Math.round(by - half);
      if (x0 >= 0 && y0 >= 0 && x0 + size <= f.width && y0 + size <= f.height) {
        const cur = new Float32Array(size * size * 3);
        grab(f, x0, y0, size, cur);
        for (let k = 0; k < cur.length; k++) s.tpl[k] += (cur[k] - s.tpl[k]) * o.blend;
      }
    }
  } else {
    s.lost++;
    s.x = Math.min(f.width - half, Math.max(half, s.x + s.vx * 0.5));
    s.y = Math.min(f.height - half, Math.max(half, s.y + s.vy * 0.5));
    s.vx *= 0.5; s.vy *= 0.5;
  }
  return { x: s.x, y: s.y, score, ok };
}
