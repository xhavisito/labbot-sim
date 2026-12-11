// Análisis de trayectorias en coordenadas de la cancha: eventos que se infieren de la posición,
// métricas por robot y mapa de calor. Todo puro y probado en tests/analysis.test.ts.
import { CENTER_LINE_X, FIELD_LENGTH, FIELD_WIDTH, HALF_L, HALF_W, PLATFORM, ROBOT_HALF, forAlliance, inRect, startZones, type Alliance, type Rect } from './field';
import { MATCH_LENGTH, TIMES } from './scoring';

export interface Sample {
  /** Segundos de match (0 = inicio de AUTO). */
  t: number;
  x: number; z: number;
  /** false = el seguidor perdió al robot y la posición es estimada. */
  ok: boolean;
}

const good = (tr: Sample[]) => tr.filter((s) => s.ok);

/**
 * Línea de autónomo (§4.4; D1 resuelto: es la cinta de la Zona de Inicio): el robot empieza dentro de su
 * Zona de Inicio y, durante AUTO, sale POR COMPLETO de ella (su chasis de 65 cm queda fuera: el centro a más
 * de 0.325 m del borde). SUPUESTO: 3 muestras seguidas fuera para descartar ruido del seguimiento, y 0.5 m
 * de tolerancia al ubicar la salida (error de calibración).
 */
export function detectAutoLine(track: Sample[], alliance: Alliance, minRun = 3): { crossed: boolean; t: number | null } {
  const auto = good(track).filter((s) => s.t >= 0 && s.t <= TIMES.auto);
  if (!auto.length) return { crossed: false, t: null };
  const zones = startZones(alliance);
  const start = auto[0];
  const zone = zones.find((z) => inRect(start.x, start.z, z)) ?? zones.find((z) => inRect(start.x, start.z, z, 0.5));
  if (!zone) return { crossed: false, t: null };
  let run = 0;
  for (const s of auto) {
    const outside = !inRect(s.x, s.z, zone, ROBOT_HALF);
    run = outside ? run + 1 : 0;
    if (run >= minRun) return { crossed: true, t: s.t };
  }
  return { crossed: false, t: null };
}

/**
 * ¿Está sobre la Plataforma al sonar la bocina? (§4.3.1, §4.4; D5 resuelto: basta con estar apoyado en la
 * estructura, rampa incluida.) SUPUESTO: el centro dentro de la huella de la Plataforma en la mayoría de las
 * muestras de los últimos `window` s del match.
 */
export function detectPlatformAtEnd(track: Sample[], window = 2): boolean {
  const end = good(track).filter((s) => s.t >= MATCH_LENGTH - window && s.t <= MATCH_LENGTH + 1);
  if (!end.length) return false;
  return end.filter((s) => inRect(s.x, s.z, PLATFORM)).length / end.length > 0.5;
}

/** Posibles faltas que conviene revisar en el video; no se agregan solas al puntaje. */
export interface Warning { t: number; kind: 'early-platform' | 'center-line-auto' | 'out-of-bounds'; text: string }

export function detectWarnings(track: Sample[], alliance: Alliance): Warning[] {
  const out: Warning[] = [];
  const g = good(track).filter((s) => s.t >= 0);
  // Tech Foul: subir a la Plataforma antes del endgame (§4.6, punto 9): ≥1 s dentro antes de los últimos 30 s.
  let since: number | null = null;
  for (const s of g) {
    const on = inRect(s.x, s.z, PLATFORM) && s.t < MATCH_LENGTH - 30;
    if (on && since === null) since = s.t;
    if (!on) since = null;
    if (on && since !== null && s.t - since >= 1) {
      out.push({ t: since, kind: 'early-platform', text: 'En la Plataforma antes del endgame (Tech Foul, §4.6)' });
      break;
    }
  }
  // AUTO: no cruzar la línea central (§4.2). El manual no asigna falta (D7 del sim: Foul).
  const sign = alliance === 'red' ? 1 : -1;
  const c = g.find((s) => s.t <= TIMES.auto && (s.x - CENTER_LINE_X) * sign < -ROBOT_HALF);
  if (c) out.push({ t: c.t, kind: 'center-line-auto', text: 'Cruzó la línea central en AUTO (§4.2; falta no especificada)' });
  // Salir de los límites de la cancha (§4.6, punto 7), con 0.5 m de tolerancia por calibración.
  const o = g.find((s) => Math.abs(s.x) > HALF_L + 0.5 || Math.abs(s.z) > HALF_W + 0.5);
  if (o) out.push({ t: o.t, kind: 'out-of-bounds', text: 'Salió de los límites de la cancha (Tech Foul, §4.6)' });
  return out;
}

export interface Metrics {
  distance: number; // m recorridos
  avgSpeed: number; // m/s (solo tramos válidos)
  maxSpeed: number; // m/s
  tracked: number; // fracción de muestras con seguimiento bueno (0–1)
  ownHalf: number; // fracción del tiempo en su mitad de cancha
  inPlatform: number; // s dentro de la huella de la Plataforma
  inOwnCamara: number; // s en la franja de su Cámara
}
/** Saltos de más de este valor entre muestras se toman como error de seguimiento (SUPUESTO: robots < 4 m/s). */
export const MAX_PLAUSIBLE_SPEED = 4;

export function metrics(track: Sample[], alliance: Alliance, camara: Rect): Metrics {
  const g = good(track);
  let distance = 0, moving = 0, maxSpeed = 0, ownHalf = 0, plat = 0, cam = 0;
  const cam_ = forAlliance(camara, alliance);
  for (let i = 1; i < g.length; i++) {
    const dt = g[i].t - g[i - 1].t;
    if (dt <= 0) continue;
    const d = Math.hypot(g[i].x - g[i - 1].x, g[i].z - g[i - 1].z);
    const v = d / dt;
    if (v <= MAX_PLAUSIBLE_SPEED) { distance += d; moving += dt; if (v > maxSpeed) maxSpeed = v; }
    if ((g[i].x - CENTER_LINE_X) * (alliance === 'red' ? 1 : -1) >= 0) ownHalf += dt;
    if (inRect(g[i].x, g[i].z, PLATFORM)) plat += dt;
    if (inRect(g[i].x, g[i].z, cam_, ROBOT_HALF)) cam += dt;
  }
  const total = g.length > 1 ? g[g.length - 1].t - g[0].t : 0;
  return {
    distance, avgSpeed: moving > 0 ? distance / moving : 0, maxSpeed,
    tracked: track.length ? g.length / track.length : 0,
    ownHalf: total > 0 ? ownHalf / total : 0, inPlatform: plat, inOwnCamara: cam,
  };
}

/** Mapa de calor: segundos por celda de `cell` m (columnas = X, filas = Z). */
export interface Heat { cols: number; rows: number; cell: number; data: Float32Array; max: number }
export function heatmap(tracks: Sample[][], cell = 0.5): Heat {
  const cols = Math.ceil(FIELD_LENGTH / cell), rows = Math.ceil(FIELD_WIDTH / cell);
  const data = new Float32Array(cols * rows);
  for (const tr of tracks) {
    const g = good(tr);
    for (let i = 1; i < g.length; i++) {
      const dt = g[i].t - g[i - 1].t;
      if (dt <= 0 || dt > 1) continue;
      const c = Math.floor((g[i].x + HALF_L) / cell), r = Math.floor((g[i].z + HALF_W) / cell);
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      data[r * cols + c] += dt;
    }
  }
  let max = 0;
  for (const v of data) if (v > max) max = v;
  return { cols, rows, cell, data, max };
}
