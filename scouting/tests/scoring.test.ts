import { describe, it, expect } from 'vitest';
import { blank, score, teamStats, toCSV, parseCSV, merge, toChunks, fromChunks, Rec } from '../src/scoring';

const mk = (o: Partial<Rec>): Rec => ({ ...blank(), id: 'x', team: 3478, ...o });

describe('score', () => {
  it('AUTO: línea 5 + N1/N2/N3 = 5/10/18', () => {
    expect(score(mk({ autoLine: true, a1: 1, a2: 1, a3: 1 })).auto).toBe(5 + 5 + 10 + 18);
  });
  it('TELEOP: N1/N2/N3 = 2/6/15', () => {
    expect(score(mk({ t1: 2, t2: 1, t3: 1 })).teleop).toBe(4 + 6 + 15);
  });
  it('Plataforma 10 y Crítica 15', () => {
    expect(score(mk({ platform: true, critical: true })).endgame).toBe(25);
  });
  it('tarjeta roja o 2 yellow => 0 puntos', () => {
    expect(score(mk({ autoLine: true, red: true })).total).toBe(0);
    expect(score(mk({ autoLine: true, yellow: 2 })).total).toBe(0);
    expect(score(mk({ autoLine: true, yellow: 1 })).total).toBe(5);
  });
  it('faltas dan 4 / 8 al contrario', () => {
    expect(score(mk({ fouls: 2, techs: 1 })).givenToOpponent).toBe(16);
  });
});

describe('teamStats', () => {
  it('promedia por equipo y ordena', () => {
    const s = teamStats([mk({ team: 1, autoLine: true }), mk({ team: 1 }), mk({ team: 2, platform: true })]);
    expect(s[0].team).toBe(2);
    const t1 = s.find(x => x.team === 1)!;
    expect(t1.avgTotal).toBe(2.5);
    expect(t1.lineRate).toBe(0.5);
  });
});

describe('export/import', () => {
  const recs = [mk({ id: 'a', match: 3, autoLine: true, a2: 2, notes: 'dice "hola", ok\nlinea2', critical: true }), mk({ id: 'b', team: 9, alliance: 'blue', t3: 4 })];
  it('CSV ida y vuelta', () => { expect(parseCSV(toCSV(recs))).toEqual(recs); });
  it('QR en trozos ida y vuelta (desordenado)', () => {
    const big = Array.from({ length: 30 }, (_, i) => mk({ id: 'r' + i, match: i + 1, notes: 'nota larga '.repeat(5) }));
    const ch = toChunks(big, 300); expect(ch.length).toBeGreaterThan(1);
    expect(fromChunks([...ch].reverse())).toEqual(big);
    expect(() => fromChunks(ch.slice(1))).toThrow();
  });
  it('merge no duplica', () => {
    const m = merge(recs, [recs[0], mk({ id: 'c' })]);
    expect(m.added).toBe(1); expect(m.recs).toHaveLength(3);
  });
  it('merge: gana el ts más reciente', () => {
    const m = merge([mk({ id: 'a', ts: 1, t1: 1 })], [mk({ id: 'a', ts: 2, t1: 5 })]);
    expect(m.recs[0].t1).toBe(5); expect(m.added).toBe(0);
    expect(merge(m.recs, [mk({ id: 'a', ts: 1, t1: 9 })]).recs[0].t1).toBe(5);
  });
});
