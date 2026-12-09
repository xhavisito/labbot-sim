// Puntuación de scouting. Valores de docs/reglas-reto.md y src/config/game.ts del simulador (§4.4).
export const PTS = {
  autoLine: 5, // §4.4 línea de autónomo, por robot
  auto: { n1: 5, n2: 10, n3: 18 }, // §4.4 muestras en AUTO
  tele: { n1: 2, n2: 6, n3: 15 }, // §4.4 muestras en TELEOP
  platform: 10, // §4.4: 10 (1 robot) o 20 (2 robots) => 10 por robot en Plataforma (SUPUESTO de reparto por robot)
  critical: 35, // Muestra Crítica: 35 (confirmado por Xhavi; igual que src/config/game.ts)
  foul: 4, // faltas dan puntos al contrario
  tech: 8,
  dominanceSamples: 10, // RP Dominio: ≥10 muestras (alianza)
};

export interface Rec {
  id: string;
  match: number;
  team: number;
  alliance: 'red' | 'blue';
  scout: string;
  autoLine: boolean;
  a1: number; a2: number; a3: number;
  t1: number; t2: number; t3: number;
  critical: boolean;
  platform: boolean;
  fouls: number; techs: number; yellow: number; red: boolean;
  notes: string;
  /** ms de la última edición; en conflicto gana el más reciente */
  ts: number;
}

export interface Breakdown { auto: number; teleop: number; endgame: number; total: number; samples: number; givenToOpponent: number }

export function score(r: Rec): Breakdown {
  const auto = (r.autoLine ? PTS.autoLine : 0) + r.a1 * PTS.auto.n1 + r.a2 * PTS.auto.n2 + r.a3 * PTS.auto.n3;
  const teleop = r.t1 * PTS.tele.n1 + r.t2 * PTS.tele.n2 + r.t3 * PTS.tele.n3;
  const endgame = (r.platform ? PTS.platform : 0) + (r.critical ? PTS.critical : 0);
  // §: 2 yellow = red => pierde todos sus puntos (el robot expulsado no suma)
  const redCard = r.red || r.yellow >= 2;
  const total = redCard ? 0 : auto + teleop + endgame;
  return { auto, teleop, endgame, total, samples: r.a1 + r.a2 + r.a3 + r.t1 + r.t2 + r.t3, givenToOpponent: r.fouls * PTS.foul + r.techs * PTS.tech };
}

export interface TeamStat { team: number; matches: number; avgTotal: number; avgAuto: number; avgTele: number; avgEnd: number; avgSamples: number; lineRate: number; platformRate: number; criticalRate: number; foulsAvg: number; cards: number; best: number }

export function teamStats(recs: Rec[]): TeamStat[] {
  const by = new Map<number, Rec[]>();
  for (const r of recs) (by.get(r.team) ?? by.set(r.team, []).get(r.team)!).push(r);
  const out: TeamStat[] = [];
  for (const [team, rs] of by) {
    const b = rs.map(score), n = rs.length;
    const avg = (f: (i: number) => number) => b.reduce((s, _, i) => s + f(i), 0) / n;
    const rate = (f: (r: Rec) => boolean) => rs.filter(f).length / n;
    out.push({
      team, matches: n,
      avgTotal: avg(i => b[i].total), avgAuto: avg(i => b[i].auto), avgTele: avg(i => b[i].teleop), avgEnd: avg(i => b[i].endgame),
      avgSamples: avg(i => b[i].samples), lineRate: rate(r => r.autoLine), platformRate: rate(r => r.platform), criticalRate: rate(r => r.critical),
      foulsAvg: avg(i => rs[i].fouls + rs[i].techs), cards: rs.filter(r => r.red || r.yellow > 0).length, best: Math.max(...b.map(x => x.total)),
    });
  }
  return out.sort((a, b) => b.avgTotal - a.avgTotal);
}

export function blank(): Rec {
  return { id: '', match: 1, team: 0, alliance: 'red', scout: '', autoLine: false, a1: 0, a2: 0, a3: 0, t1: 0, t2: 0, t3: 0, critical: false, platform: false, fouls: 0, techs: 0, yellow: 0, red: false, notes: '', ts: 0 };
}

// ---- Exportar / importar ----
const COLS: (keyof Rec)[] = ['id', 'match', 'team', 'alliance', 'scout', 'autoLine', 'a1', 'a2', 'a3', 't1', 't2', 't3', 'critical', 'platform', 'fouls', 'techs', 'yellow', 'red', 'notes', 'ts'];
const q = (v: unknown) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

export function toCSV(recs: Rec[]): string {
  const head = [...COLS, 'total'].join(',');
  return [head, ...recs.map(r => [...COLS.map(c => typeof r[c] === 'boolean' ? (r[c] ? 1 : 0) : r[c]), score(r).total].map(q).join(','))].join('\n');
}

export function parseCSV(text: string): Rec[] {
  const rows: string[][] = []; let row: string[] = [], cur = '', inq = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inq) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inq = false; } else cur += c; }
    else if (c === '"') inq = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift() ?? [];
  const out: Rec[] = [];
  for (const r of rows) {
    if (r.length < 3) continue;
    const g = (k: string) => r[head.indexOf(k)] ?? '';
    const n = (k: string) => Math.max(0, Math.floor(Number(g(k)) || 0));
    const b = (k: string) => g(k) === '1' || g(k) === 'true';
    const team = n('team'); if (!team) continue;
    out.push({ id: g('id') || `${n('match')}-${team}`, match: n('match'), team, alliance: g('alliance') === 'blue' ? 'blue' : 'red', scout: g('scout'), autoLine: b('autoLine'), a1: n('a1'), a2: n('a2'), a3: n('a3'), t1: n('t1'), t2: n('t2'), t3: n('t3'), critical: b('critical'), platform: b('platform'), fouls: n('fouls'), techs: n('techs'), yellow: n('yellow'), red: b('red'), notes: g('notes'), ts: n('ts') });
  }
  return out;
}

/** Une por id (match-equipo). Ante duplicado gana el de `ts` más reciente (empate: el existente). */
export function merge(base: Rec[], incoming: Rec[]): { recs: Rec[]; added: number } {
  const idx = new Map(base.map((r, i) => [r.id, i])); let added = 0; const recs = [...base];
  for (const r of incoming) {
    const i = idx.get(r.id);
    if (i === undefined) { idx.set(r.id, recs.length); recs.push(r); added++; }
    else if (r.ts > recs[i].ts) recs[i] = r;
  }
  return { recs, added };
}

/** Compacto para QR: JSON de arreglos, sin notas largas. Se parte en trozos de ~600 caracteres. */
export function toChunks(recs: Rec[], size = 600): string[] {
  const body = JSON.stringify(recs.map(r => [r.id, r.match, r.team, r.alliance === 'blue' ? 1 : 0, r.scout, +r.autoLine, r.a1, r.a2, r.a3, r.t1, r.t2, r.t3, +r.critical, +r.platform, r.fouls, r.techs, r.yellow, +r.red, r.notes, r.ts]));
  const n = Math.max(1, Math.ceil(body.length / size)), out: string[] = [];
  for (let i = 0; i < n; i++) out.push(`LBS|${i + 1}|${n}|${body.slice(i * size, (i + 1) * size)}`);
  return out;
}

export function fromChunks(chunks: string[]): Rec[] {
  const parts = chunks.map(c => c.split('|')).filter(p => p[0] === 'LBS').sort((a, b) => +a[1] - +b[1]);
  if (!parts.length || parts.length !== +parts[0][2]) throw new Error('faltan trozos');
  const body = parts.map(p => p.slice(3).join('|')).join('');
  return (JSON.parse(body) as any[]).map(a => ({ id: a[0], match: a[1], team: a[2], alliance: a[3] ? 'blue' : 'red', scout: a[4], autoLine: !!a[5], a1: a[6], a2: a[7], a3: a[8], t1: a[9], t2: a[10], t3: a[11], critical: !!a[12], platform: !!a[13], fouls: a[14], techs: a[15], yellow: a[16], red: !!a[17], notes: a[18], ts: a[19] ?? 0 }) as Rec);
}
