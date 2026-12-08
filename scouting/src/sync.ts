import type { Rec } from './scoring';
// Cliente mínimo de Supabase (REST). Solo usa la llave pública anon; la seguridad está en el SQL (docs/scouting.sql).
export interface Cfg { url: string; key: string; pin: string }
const env = (import.meta as any).env ?? {};
export const recId = (r: Pick<Rec, 'match' | 'team'>) => `${r.match}-${r.team}`;
export function loadCfg(): Cfg {
  const o = JSON.parse(localStorage.getItem('labbot-scouting-cfg') ?? '{}');
  return { url: o.url ?? env.VITE_SUPABASE_URL ?? '', key: o.key ?? env.VITE_SUPABASE_ANON_KEY ?? '', pin: o.pin ?? '' };
}
export const saveCfg = (c: Cfg) => localStorage.setItem('labbot-scouting-cfg', JSON.stringify(c));
export const getQueue = (): string[] => JSON.parse(localStorage.getItem('labbot-scouting-queue') ?? '[]');
export const setQueue = (q: string[]) => localStorage.setItem('labbot-scouting-queue', JSON.stringify(q));
const hdr = (c: Cfg) => ({ apikey: c.key, Authorization: `Bearer ${c.key}`, 'Content-Type': 'application/json' });

export async function pull(c: Cfg): Promise<Rec[]> {
  const r = await fetch(`${c.url}/rest/v1/scouting_records?select=data`, { headers: hdr(c) });
  if (!r.ok) throw new Error(`leer ${r.status}`);
  return (await r.json()).map((x: { data: Rec }) => x.data);
}
export async function push(c: Cfg, recs: Rec[]): Promise<void> {
  const r = await fetch(`${c.url}/rest/v1/rpc/submit_records`, { method: 'POST', headers: hdr(c), body: JSON.stringify({ p_pin: c.pin, p_recs: recs }) });
  if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'PIN incorrecto' : `subir ${r.status}`);
}
