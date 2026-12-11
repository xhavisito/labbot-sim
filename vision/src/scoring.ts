// Puntos y Ranking Points del reto (§4.4). Mismos valores que src/config/game.ts del simulador y que
// scouting/src/scoring.ts (Muestra Crítica = 35, confirmado por Xhavi; el manual dice 15).
import type { Alliance } from './field';

export const TIMES = { auto: 15, teleop: 135 } as const; // §2, §4.2, §4.3
export const MATCH_LENGTH = TIMES.auto + TIMES.teleop;
export const PTS = {
  autoLine: 5, // §4.4 por robot
  auto: { 1: 5, 2: 10, 3: 18 }, // §4.4 muestras en AUTO
  tele: { 1: 2, 2: 6, 3: 15 }, // §4.4 muestras en TELEOP y ENDGAME
  platformOne: 10, // §4.4
  platformTwo: 20, // §4.4: no acumulable
  critical: 35,
  foul: 4, // §4.5 (puntos al contrario)
  tech: 8, // §4.6
  yellowsForRed: 2, // §4.3.3
  dominanceSamples: 10, // §4.4 Dominio de Cámara
} as const;
export const RP = { win: 2, tie: 1, line: 1, critical: 1, dominance: 1 } as const;

export type Level = 1 | 2 | 3;
export type EventKind = 'sample' | 'critical' | 'line' | 'platform' | 'foul' | 'tech' | 'yellow' | 'red';
export interface MatchEvent {
  id: string;
  /** Segundos de match (0 = inicio de AUTO). */
  t: number;
  robot: string;
  kind: EventKind;
  level?: Level;
  /** 'auto' = sugerido por el análisis de trayectoria; 'manual' = lo marcó una persona. */
  source: 'auto' | 'manual';
}
export interface RobotInfo { id: string; team: number; alliance: Alliance }

export type Period = 'auto' | 'teleop' | 'endgame' | 'out';
/** AUTO 0–15 s; TELEOP 15–150 s; ENDGAME = últimos 30 s (§4.3.1). Fuera = antes/después del match. */
export function periodAt(t: number): Period {
  if (t < 0 || t > MATCH_LENGTH) return 'out';
  if (t < TIMES.auto) return 'auto';
  return t >= MATCH_LENGTH - 30 ? 'endgame' : 'teleop';
}

export interface RobotScore {
  autoLine: boolean;
  a: Record<Level, number>; t: Record<Level, number>;
  critical: boolean; platform: boolean;
  fouls: number; techs: number; yellow: number; red: boolean;
  auto: number; teleop: number; endgame: number; total: number; samples: number;
  /** Puntos que sus faltas regalan al contrario. */
  givenToOpponent: number;
}

/** Puntos de un robot. Plataforma se cuenta 10 por robot aquí; el reparto de 20 por alianza va en `scoreAlliance`. */
export function scoreRobot(events: MatchEvent[], robot: string): RobotScore {
  const mine = events.filter((e) => e.robot === robot);
  const has = (k: EventKind) => mine.some((e) => e.kind === k);
  const count = (k: EventKind) => mine.filter((e) => e.kind === k).length;
  const a: Record<Level, number> = { 1: 0, 2: 0, 3: 0 }, t: Record<Level, number> = { 1: 0, 2: 0, 3: 0 };
  for (const e of mine) {
    if (e.kind !== 'sample' || !e.level) continue;
    const p = periodAt(e.t);
    if (p === 'auto') a[e.level]++;
    else if (p !== 'out') t[e.level]++;
  }
  const autoLine = has('line'), critical = has('critical'), platform = has('platform');
  const yellow = count('yellow'), red = has('red') || yellow >= PTS.yellowsForRed;
  const auto = (autoLine ? PTS.autoLine : 0) + a[1] * PTS.auto[1] + a[2] * PTS.auto[2] + a[3] * PTS.auto[3];
  const teleop = t[1] * PTS.tele[1] + t[2] * PTS.tele[2] + t[3] * PTS.tele[3];
  const endgame = (platform ? PTS.platformOne : 0) + (critical ? PTS.critical : 0);
  const fouls = count('foul'), techs = count('tech');
  return {
    autoLine, a, t, critical, platform, fouls, techs, yellow, red, auto, teleop, endgame,
    // §4.3.3: 2 Yellow = Red; Red Card = pierde todos los puntos del match.
    total: red ? 0 : auto + teleop + endgame,
    samples: a[1] + a[2] + a[3] + t[1] + t[2] + t[3],
    givenToOpponent: fouls * PTS.foul + techs * PTS.tech,
  };
}

export interface AllianceScore {
  alliance: Alliance; total: number; auto: number; teleop: number; endgame: number;
  foulPoints: number; samples: number; platformRobots: number;
  linePoints: number; bothCrossed: boolean; critical: boolean; dominance: boolean;
}

export interface MatchResult {
  red: AllianceScore; blue: AllianceScore;
  winner: Alliance | 'tie';
  rp: Record<Alliance, number>;
}

/**
 * Resultado del match: suma por alianza, Plataforma 10 (1 robot) o 20 (2 robots) sin acumular (§4.4),
 * faltas a favor del contrario (§4.5, §4.6) y RP: victoria 2, empate 1, línea (ambos robots), Crítica y
 * Dominio (§4.4). SUPUESTO: una alianza con un robot en Red Card pierde solo los puntos de ese robot (D10 del sim
 * es más estricto; el análisis por video solo ve lo que cada robot aportó).
 */
export function scoreMatch(events: MatchEvent[], robots: RobotInfo[]): MatchResult {
  const per = (alliance: Alliance): AllianceScore => {
    const rs = robots.filter((r) => r.alliance === alliance);
    const sc = rs.map((r) => ({ r, s: scoreRobot(events, r.id) }));
    const live = sc.filter((x) => !x.s.red);
    const platformRobots = live.filter((x) => x.s.platform).length;
    const platformPts = platformRobots >= 2 ? PTS.platformTwo : platformRobots === 1 ? PTS.platformOne : 0;
    const auto = live.reduce((s, x) => s + x.s.auto, 0);
    const teleop = live.reduce((s, x) => s + x.s.teleop, 0);
    const critical = live.reduce((s, x) => s + (x.s.critical ? PTS.critical : 0), 0);
    const linePoints = live.filter((x) => x.s.autoLine).length * PTS.autoLine;
    const samples = live.reduce((s, x) => s + x.s.samples, 0);
    return {
      alliance, auto, teleop, endgame: platformPts + critical, samples, platformRobots, linePoints,
      foulPoints: 0, total: 0,
      bothCrossed: rs.length >= 2 && sc.every((x) => x.s.autoLine && !x.s.red),
      critical: live.some((x) => x.s.critical),
      dominance: samples >= PTS.dominanceSamples,
    };
  };
  const red = per('red'), blue = per('blue');
  const given = (a: Alliance) => robots.filter((r) => r.alliance === a).reduce((s, r) => s + scoreRobot(events, r.id).givenToOpponent, 0);
  red.foulPoints = given('blue');
  blue.foulPoints = given('red');
  red.total = red.auto + red.teleop + red.endgame + red.foulPoints;
  blue.total = blue.auto + blue.teleop + blue.endgame + blue.foulPoints;
  const winner = red.total === blue.total ? 'tie' : red.total > blue.total ? 'red' : 'blue';
  const rp = (a: AllianceScore, w: boolean, tie: boolean) =>
    (w ? RP.win : tie ? RP.tie : 0) + (a.bothCrossed ? RP.line : 0) + (a.critical ? RP.critical : 0) + (a.dominance ? RP.dominance : 0);
  return { red, blue, winner, rp: { red: rp(red, winner === 'red', winner === 'tie'), blue: rp(blue, winner === 'blue', winner === 'tie') } };
}
