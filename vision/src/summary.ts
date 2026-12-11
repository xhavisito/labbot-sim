// Resumen por equipo (varios matches) y exportación CSV / JSON.
import { CAMARA_RED } from './field';
import { metrics, type Sample } from './analysis';
import { scoreMatch, scoreRobot, type MatchEvent, type RobotInfo, type RobotScore } from './scoring';

/** Un match analizado (lo que se guarda y se exporta). */
export interface MatchRecord {
  id: string;
  /** Número de match que escribió la persona. */
  match: number;
  /** Ms de la última edición. */
  ts: number;
  robots: RobotInfo[];
  events: MatchEvent[];
  tracks: Record<string, Sample[]>;
}

export interface RobotRow extends RobotInfo { match: number; matchId: string; score: RobotScore; distance: number; avgSpeed: number; maxSpeed: number; tracked: number }

export function robotRows(m: MatchRecord): RobotRow[] {
  return m.robots.map((r) => {
    const mt = metrics(m.tracks[r.id] ?? [], r.alliance, CAMARA_RED);
    return { ...r, match: m.match, matchId: m.id, score: scoreRobot(m.events, r.id), distance: mt.distance, avgSpeed: mt.avgSpeed, maxSpeed: mt.maxSpeed, tracked: mt.tracked };
  });
}

export interface TeamSummary {
  team: number; matches: number; avgTotal: number; avgAuto: number; avgTele: number; avgEnd: number; avgSamples: number;
  lineRate: number; platformRate: number; criticalRate: number; foulsAvg: number; avgDistance: number; avgSpeed: number; best: number;
}

export function teamSummary(records: MatchRecord[]): TeamSummary[] {
  const by = new Map<number, RobotRow[]>();
  for (const m of records) for (const r of robotRows(m)) if (r.team > 0) by.set(r.team, [...(by.get(r.team) ?? []), r]);
  const out: TeamSummary[] = [];
  for (const [team, rs] of by) {
    const n = rs.length;
    const avg = (f: (r: RobotRow) => number) => rs.reduce((s, r) => s + f(r), 0) / n;
    const rate = (f: (r: RobotRow) => boolean) => rs.filter(f).length / n;
    out.push({
      team, matches: n,
      avgTotal: avg((r) => r.score.total), avgAuto: avg((r) => r.score.auto), avgTele: avg((r) => r.score.teleop), avgEnd: avg((r) => r.score.endgame),
      avgSamples: avg((r) => r.score.samples), lineRate: rate((r) => r.score.autoLine), platformRate: rate((r) => r.score.platform),
      criticalRate: rate((r) => r.score.critical), foulsAvg: avg((r) => r.score.fouls + r.score.techs),
      avgDistance: avg((r) => r.distance), avgSpeed: avg((r) => r.avgSpeed), best: Math.max(...rs.map((r) => r.score.total)),
    });
  }
  return out.sort((a, b) => b.avgTotal - a.avgTotal);
}

const q = (v: unknown): string => {
  const s = String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const csv = (rows: unknown[][]): string => rows.map((r) => r.map(q).join(',')).join('\n') + '\n';

/** Mismas columnas que scouting/src/scoring.ts (`toCSV`), para importarlo en la app de scouting manual. */
export const SCOUTING_COLS = ['id', 'match', 'team', 'alliance', 'scout', 'autoLine', 'a1', 'a2', 'a3', 't1', 't2', 't3', 'critical', 'platform', 'fouls', 'techs', 'yellow', 'red', 'notes', 'ts', 'total'] as const;

export function scoutingCSV(records: MatchRecord[]): string {
  const rows: unknown[][] = [[...SCOUTING_COLS]];
  for (const m of records) {
    for (const r of robotRows(m)) {
      const s = r.score;
      rows.push([
        `vision-${m.id}-${r.team}`, m.match, r.team, r.alliance, 'vision', +s.autoLine, s.a[1], s.a[2], s.a[3], s.t[1], s.t[2], s.t[3],
        +s.critical, +s.platform, s.fouls, s.techs, s.yellow, +s.red, 'análisis por video', m.ts, s.total,
      ]);
    }
  }
  return csv(rows);
}

export const eventsCSV = (records: MatchRecord[]): string =>
  csv([
    ['match', 'robot', 'team', 'alliance', 't', 'kind', 'level', 'source'],
    ...records.flatMap((m) =>
      m.events.map((e) => {
        const r = m.robots.find((x) => x.id === e.robot);
        return [m.match, e.robot, r?.team ?? '', r?.alliance ?? '', e.t.toFixed(2), e.kind, e.level ?? '', e.source];
      }),
    ),
  ]);

export const tracksCSV = (records: MatchRecord[]): string =>
  csv([
    ['match', 'robot', 'team', 'alliance', 't', 'x_m', 'z_m', 'ok'],
    ...records.flatMap((m) =>
      m.robots.flatMap((r) => (m.tracks[r.id] ?? []).map((s) => [m.match, r.id, r.team, r.alliance, s.t.toFixed(2), s.x.toFixed(3), s.z.toFixed(3), +s.ok])),
    ),
  ]);

export const teamsCSV = (records: MatchRecord[]): string =>
  csv([
    ['team', 'matches', 'avgTotal', 'avgAuto', 'avgTeleop', 'avgEndgame', 'avgSamples', 'lineRate', 'platformRate', 'criticalRate', 'foulsAvg', 'avgDistance_m', 'avgSpeed_mps', 'best'],
    ...teamSummary(records).map((t) => [t.team, t.matches, t.avgTotal, t.avgAuto, t.avgTele, t.avgEnd, t.avgSamples, t.lineRate, t.platformRate, t.criticalRate, t.foulsAvg, t.avgDistance, t.avgSpeed, t.best].map((v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(2) : v))),
  ]);

/** JSON completo (trayectorias incluidas) de uno o varios matches. */
export const recordsJSON = (records: MatchRecord[]): string => JSON.stringify({ app: 'labbot-vision', version: 1, matches: records.map((m) => ({ ...m, result: scoreMatch(m.events, m.robots) })) }, null, 1);

export function parseRecordsJSON(text: string): MatchRecord[] {
  const j = JSON.parse(text) as { app?: string; matches?: MatchRecord[] };
  if (j.app !== 'labbot-vision' || !Array.isArray(j.matches)) throw new Error('Archivo no válido');
  return j.matches.map((m) => ({ id: m.id, match: m.match, ts: m.ts, robots: m.robots, events: m.events, tracks: m.tracks }));
}
