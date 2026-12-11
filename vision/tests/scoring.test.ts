import { describe, it, expect } from 'vitest';
import { MATCH_LENGTH, periodAt, scoreMatch, scoreRobot, type MatchEvent, type RobotInfo } from '../src/scoring';
import { eventsCSV, parseRecordsJSON, recordsJSON, scoutingCSV, teamSummary, tracksCSV, type MatchRecord } from '../src/summary';

let n = 0;
const ev = (robot: string, kind: MatchEvent['kind'], t = 60, level?: 1 | 2 | 3): MatchEvent => ({ id: 'e' + n++, t, robot, kind, level, source: 'manual' });
const robots: RobotInfo[] = [
  { id: 'r1', team: 3478, alliance: 'red' }, { id: 'r2', team: 100, alliance: 'red' },
  { id: 'b1', team: 200, alliance: 'blue' }, { id: 'b2', team: 300, alliance: 'blue' },
];

describe('periodos (§2, §4.2, §4.3)', () => {
  it('AUTO 15 s, TELEOP hasta 150 s, ENDGAME = últimos 30 s', () => {
    expect(periodAt(0)).toBe('auto');
    expect(periodAt(14.99)).toBe('auto');
    expect(periodAt(15)).toBe('teleop');
    expect(periodAt(119.9)).toBe('teleop');
    expect(periodAt(120)).toBe('endgame');
    expect(periodAt(MATCH_LENGTH)).toBe('endgame');
    expect(periodAt(-1)).toBe('out');
    expect(periodAt(151)).toBe('out');
  });
});

describe('puntos por robot (§4.4)', () => {
  it('AUTO: línea 5 + N1/N2/N3 = 5/10/18', () => {
    const s = scoreRobot([ev('r1', 'line', 8), ev('r1', 'sample', 3, 1), ev('r1', 'sample', 5, 2), ev('r1', 'sample', 14.9, 3)], 'r1');
    expect(s.auto).toBe(5 + 5 + 10 + 18);
  });
  it('TELEOP y ENDGAME: 2/6/15; el segundo 15.0 ya es TELEOP', () => {
    const s = scoreRobot([ev('r1', 'sample', 15, 3), ev('r1', 'sample', 100, 1), ev('r1', 'sample', 140, 2)], 'r1');
    expect(s.teleop).toBe(15 + 2 + 6);
    expect(s.auto).toBe(0);
  });
  it('Plataforma 10 y Crítica 35 al endgame', () => {
    expect(scoreRobot([ev('r1', 'platform', 150), ev('r1', 'critical', 140)], 'r1').endgame).toBe(45);
  });
  it('2 Yellow = Red = 0 puntos (§4.3.3)', () => {
    const s = scoreRobot([ev('r1', 'sample', 30, 3), ev('r1', 'yellow'), ev('r1', 'yellow')], 'r1');
    expect(s.red).toBe(true);
    expect(s.total).toBe(0);
  });
  it('faltas 4 y Tech 8 al contrario (§4.5, §4.6)', () => {
    expect(scoreRobot([ev('r1', 'foul'), ev('r1', 'foul'), ev('r1', 'tech')], 'r1').givenToOpponent).toBe(16);
  });
  it('eventos fuera del match no suman', () => {
    expect(scoreRobot([ev('r1', 'sample', 200, 3), ev('r1', 'sample', -5, 3)], 'r1').samples).toBe(0);
  });
});

describe('match completo', () => {
  it('Plataforma: 1 robot 10, 2 robots 20 y no se acumula (§4.4)', () => {
    expect(scoreMatch([ev('r1', 'platform', 150)], robots).red.endgame).toBe(10);
    expect(scoreMatch([ev('r1', 'platform', 150), ev('r2', 'platform', 150)], robots).red.endgame).toBe(20);
  });
  it('las faltas suman al contrario', () => {
    const m = scoreMatch([ev('r1', 'foul'), ev('b1', 'tech')], robots);
    expect(m.blue.total).toBe(4);
    expect(m.red.total).toBe(8);
    expect(m.winner).toBe('red');
  });
  it('RP: victoria 2 + línea (ambos) 1 + Crítica 1 + Dominio (≥10 muestras) 1 = 5', () => {
    const events: MatchEvent[] = [ev('r1', 'line', 5), ev('r2', 'line', 5), ev('r1', 'critical', 145)];
    for (let i = 0; i < 10; i++) events.push(ev('r2', 'sample', 40 + i, 1));
    const m = scoreMatch(events, robots);
    expect(m.rp.red).toBe(5);
    expect(m.rp.blue).toBe(0);
  });
  it('línea con un solo robot: puntos pero no RP', () => {
    const m = scoreMatch([ev('r1', 'line', 5)], robots);
    expect(m.red.auto).toBe(5);
    expect(m.red.bothCrossed).toBe(false);
    expect(m.rp.red).toBe(2);
  });
  it('empate: 1 RP cada uno', () => {
    const m = scoreMatch([], robots);
    expect(m.winner).toBe('tie');
    expect(m.rp).toEqual({ red: 1, blue: 1 });
  });
  it('un robot con Red Card no aporta puntos a su alianza', () => {
    const m = scoreMatch([ev('r1', 'sample', 30, 3), ev('r1', 'red')], robots);
    expect(m.red.total).toBe(0);
  });
});

describe('resumen y exportación', () => {
  const rec = (id: string, matchNo: number, events: MatchEvent[]): MatchRecord => ({
    id, match: matchNo, ts: 1, robots, events,
    tracks: { r1: [{ t: 0, x: 0, z: 0, ok: true }, { t: 1, x: 1, z: 0, ok: true }] },
  });
  const records = [rec('m1', 1, [ev('r1', 'line', 5), ev('r1', 'sample', 30, 3)]), rec('m2', 2, [ev('r1', 'platform', 150)])];
  it('promedios por equipo', () => {
    const t = teamSummary(records).find((x) => x.team === 3478)!;
    expect(t.matches).toBe(2);
    expect(t.avgTotal).toBeCloseTo((20 + 10) / 2);
    expect(t.lineRate).toBe(0.5);
    expect(t.platformRate).toBe(0.5);
    expect(t.avgDistance).toBeCloseTo(1);
  });
  it('CSV de scouting trae las mismas columnas que la app manual', () => {
    const lines = scoutingCSV(records).trim().split('\n');
    expect(lines[0]).toBe('id,match,team,alliance,scout,autoLine,a1,a2,a3,t1,t2,t3,critical,platform,fouls,techs,yellow,red,notes,ts,total');
    expect(lines).toHaveLength(1 + 8);
    expect(lines[1].split(',')[0]).toBe('vision-m1-3478');
  });
  it('CSV de eventos y trayectorias', () => {
    expect(eventsCSV(records).split('\n')[0]).toBe('match,robot,team,alliance,t,kind,level,source');
    expect(tracksCSV(records).split('\n')).toContain('1,r1,3478,red,1.00,1.000,0.000,1');
  });
  it('JSON ida y vuelta', () => {
    const back = parseRecordsJSON(recordsJSON(records));
    expect(back).toHaveLength(2);
    expect(back[0].events[0].kind).toBe('line');
    expect(() => parseRecordsJSON('{"a":1}')).toThrow();
  });
});
