// Captura de cuadros del <video> y análisis cuadro por cuadro con el seguidor.
import { trackerInit, trackerStep, DEFAULT_TRACK, type Frame, type TrackerState, type TrackOptions } from './tracker';
import { applyH, pixelsPerMeter, type Calibration } from './geometry';
import type { Sample } from './analysis';

/** Ancho al que se reduce cada cuadro para seguir (más ancho = más preciso y más lento). */
export const ANALYSIS_WIDTH = 480;

export interface Slot {
  id: string;
  label: string;
  alliance: 'red' | 'blue';
  team: number;
  /** Segundo del video en que se marcó el robot. */
  pickT: number | null;
  tracker: TrackerState | null;
  opts: TrackOptions;
  track: Sample[];
}

export class FrameGrabber {
  private cv = document.createElement('canvas');
  private ctx = this.cv.getContext('2d', { willReadFrequently: true })!;
  constructor(private video: HTMLVideoElement) {}
  get scale(): number { return ANALYSIS_WIDTH / this.video.videoWidth; }
  grab(): Frame {
    const w = ANALYSIS_WIDTH, h = Math.round((ANALYSIS_WIDTH * this.video.videoHeight) / this.video.videoWidth);
    this.cv.width = w; this.cv.height = h;
    this.ctx.drawImage(this.video, 0, 0, w, h);
    return this.ctx.getImageData(0, 0, w, h);
  }
}

/** Marca un robot en (vx, vy) píxeles del video: tamaño de plantilla y radio de búsqueda salen de la calibración. */
export function pickRobot(slot: Slot, frame: Frame, scale: number, vx: number, vy: number, cal: Calibration, t: number): boolean {
  const f = applyH(cal.imageToField, [vx, vy]);
  const ppm = pixelsPerMeter(cal, f[0], f[1]) * scale; // px de análisis por metro
  const size = Math.max(10, Math.min(48, Math.round(0.45 * ppm)));
  const tr = trackerInit(frame, vx * scale, vy * scale, size);
  if (!tr) return false;
  slot.tracker = tr;
  slot.pickT = t;
  slot.opts = { ...DEFAULT_TRACK, radius: Math.max(8, Math.round(0.45 * ppm)) };
  slot.track = [];
  return true;
}

/** Un paso: sigue cada robot activo en `frame` y agrega su muestra (t = segundos de match). */
export function stepSlots(slots: Slot[], frame: Frame, scale: number, cal: Calibration, matchT: number, videoT: number): void {
  for (const s of slots) {
    if (!s.tracker || s.pickT === null || videoT < s.pickT - 1e-6) continue;
    const r = s.pickT !== null && s.track.length === 0 ? { x: s.tracker.x, y: s.tracker.y, ok: true } : trackerStep(s.tracker, frame, s.opts);
    const f = applyH(cal.imageToField, [r.x / scale, r.y / scale]);
    s.track.push({ t: +matchT.toFixed(3), x: +f[0].toFixed(3), z: +f[1].toFixed(3), ok: r.ok });
  }
}
