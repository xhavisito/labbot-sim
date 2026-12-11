// Geometría de la cancha de LabBot Rescue 2026 (metros). Mismas medidas que src/config/field.ts del
// simulador y docs/reglas-reto.md. Origen al centro, +X hacia la Driver Station ROJA (eje de 9 m),
// +Z a la derecha viendo con rojo arriba (eje de 7 m). Azul = rotación de 180°: (x, z) → (−x, −z).
export type Alliance = 'red' | 'blue';
export interface Rect { x0: number; x1: number; z0: number; z1: number }

/** Cancha 900 × 700 cm (§3.1). */
export const FIELD_LENGTH = 9;
export const FIELD_WIDTH = 7;
export const HALF_L = FIELD_LENGTH / 2;
export const HALF_W = FIELD_WIDTH / 2;
/** Línea central: en AUTO no se puede cruzar (§4.2). */
export const CENTER_LINE_X = 0;
/** Chasis máx. 65 × 65 cm (§7.2); la mitad se usa para "salir por completo" de una zona. */
export const ROBOT_HALF = 0.325;

/** Zonas de Inicio rojas (§3.2.1; medidas [fig.] del simulador, SUPUESTO ≈1.0 × 1.0 m). */
export const START_ZONES_RED: readonly Rect[] = [
  { x0: 2.91, x1: 3.92, z0: -0.99, z1: 0 },
  { x0: 2.91, x1: 3.92, z0: 0, z1: 0.99 },
];
/** Plataforma de Contención (§3.2.5): X ±2.0 m (2 × 1.8 m de rampa + Repisa 0.4 m), ancho [fig.] 1.49 m. */
export const PLATFORM: Rect = { x0: -2.0, x1: 2.0, z0: -0.745, z1: 0.745 };
/** Cámara de Seguridad roja (§3.2.3): 2150 × 600 mm pegada a +Z, extremo a 0.8 m de la Driver Station. */
export const CAMARA_RED: Rect = { x0: 3.7 - 2.15, x1: 3.7, z0: HALF_W - 0.6, z1: HALF_W };
/** Campana roja (§3.2.4): pared lateral −Z, 2000 mm desde la Driver Station. */
export const CAMPANA_RED: Rect = { x0: HALF_L - 2.0, x1: HALF_L, z0: -HALF_W, z1: -HALF_W + 0.4 };

export const rotate = (r: Rect): Rect => ({ x0: -r.x1, x1: -r.x0, z0: -r.z1, z1: -r.z0 });
export const forAlliance = (r: Rect, a: Alliance): Rect => (a === 'red' ? r : rotate(r));
export const startZones = (a: Alliance): Rect[] => START_ZONES_RED.map((r) => forAlliance(r, a));
export const inRect = (x: number, z: number, r: Rect, margin = 0): boolean =>
  x >= r.x0 - margin && x <= r.x1 + margin && z >= r.z0 - margin && z <= r.z1 + margin;

/**
 * Esquinas de la cancha en el orden en que se marcan en el video (SUPUESTO de convención).
 * Cada Driver Station tiene a un lado su Campana y al otro la Cámara de su alianza.
 */
export const CORNERS: ReadonlyArray<{ x: number; z: number; label: string }> = [
  { x: -HALF_L, z: -HALF_W, label: 'Driver Station AZUL · lado de la Cámara azul' },
  { x: HALF_L, z: -HALF_W, label: 'Driver Station ROJA · lado de la Campana roja' },
  { x: HALF_L, z: HALF_W, label: 'Driver Station ROJA · lado de la Cámara roja' },
  { x: -HALF_L, z: HALF_W, label: 'Driver Station AZUL · lado de la Campana azul' },
];
