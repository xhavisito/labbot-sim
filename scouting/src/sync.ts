import type { Rec } from './scoring';
// Cliente de Google Apps Script (docs/scouting-sheets.gs). Sin llaves: la URL lee, el PIN escribe.
export interface Cfg { url: string; pin: string }
const env = (import.meta as any).env ?? {};
export const recId = (r: Pick<Rec, 'match' | 'team'>) => `${r.match}-${r.team}`;
// El PIN solo vive en sessionStorage (se pierde al cerrar la pestaña); nunca en localStorage ni en el repo.
export function loadCfg(): Cfg {
  const o = JSON.parse(localStorage.getItem('labbot-scouting-cfg') ?? '{}');
  return { url: o.url ?? env.VITE_SHEETS_URL ?? '', pin: sessionStorage.getItem('labbot-scouting-pin') ?? '' };
}
export function saveCfg(c: Cfg) { localStorage.setItem('labbot-scouting-cfg', JSON.stringify({ url: c.url })); sessionStorage.setItem('labbot-scouting-pin', c.pin); }
export const getQueue = (): string[] => JSON.parse(localStorage.getItem('labbot-scouting-queue') ?? '[]');
export const setQueue = (q: string[]) => localStorage.setItem('labbot-scouting-queue', JSON.stringify(q));

export async function pull(c: Cfg): Promise<Rec[]> {
  const r = await fetch(c.url);
  if (!r.ok) throw new Error(`leer ${r.status}`);
  const j = await r.json();
  if (!j.ok) throw new Error(j.error ?? 'error');
  return j.recs;
}
export async function push(c: Cfg, recs: Rec[]): Promise<void> {
  // text/plain evita el preflight CORS que Apps Script no contesta.
  const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ pin: c.pin, recs }) });
  const j = await r.json().catch(() => ({ ok: false, error: `subir ${r.status}` }));
  if (!j.ok) throw new Error(j.error ?? 'error');
}
