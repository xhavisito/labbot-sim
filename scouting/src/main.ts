import qrcode from 'qrcode-generator';
import { Rec, blank, score, teamStats, toCSV, parseCSV, merge, toChunks, fromChunks } from './scoring';
import { recId, loadCfg, saveCfg, pull, push, getQueue, setQueue } from './sync';

const KEY = 'labbot-scouting-v1';
let recs: Rec[] = JSON.parse(localStorage.getItem(KEY) ?? '[]');
let draft: Rec = blank();
let tab: 'scout' | 'log' | 'teams' | 'share' = 'scout';
let sortKey = 'avgTotal';
const queue = (id: string) => setQueue([...new Set([...getQueue(), id])]);
let syncMsg = '';
async function syncNow() {
  const cfg = loadCfg(); if (!cfg.url) { syncMsg = ''; return; }
  try {
    const pending = recs.filter(r => getQueue().includes(r.id));
    if (pending.length && cfg.pin) { await push(cfg, pending); setQueue([]); }
    const remote = await pull(cfg); recs = merge(recs, remote).recs; save();
    syncMsg = `Sincronizado ${new Date().toLocaleTimeString()}`;
  } catch (e) { syncMsg = `Sin conexión o error (${getQueue().length} pendientes): ${(e as Error).message}`; }
  if (tab === 'teams' || tab === 'log') render(); else { const el = document.querySelector('#sync'); if (el) el.textContent = syncMsg; }
}
const save = () => localStorage.setItem(KEY, JSON.stringify(recs));
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const TABS = [['scout', 'Scout'], ['log', 'Registros'], ['teams', 'Equipos'], ['share', 'Compartir']] as const;
function nav() {
  $('#nav').innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('');
  $('#nav').onclick = e => { const t = (e.target as HTMLElement).dataset.t as typeof tab; if (t) { tab = t; render(); } };
}

function ctr(k: keyof Rec, label: string) {
  return `<div class="ctr"><b>${label}</b><button data-d="${k}:-1">−</button><span>${draft[k]}</span><button data-d="${k}:1">+</button></div>`;
}
const tog = (k: keyof Rec, label: string) => `<div class="ctr"><b>${label}</b><div class="tog" style="flex:1"><button data-b="${k}:0" class="${!draft[k] ? 'on' : ''}">No</button><button data-b="${k}:1" class="${draft[k] ? 'on' : ''}">Sí</button></div></div>`;

function scoutView() {
  const s = score(draft);
  $('#app').innerHTML = `
  <div class="row"><div><label>Match #</label><input id="f-match" type="number" inputmode="numeric" value="${draft.match}"></div>
  <div><label>Equipo #</label><input id="f-team" type="number" inputmode="numeric" value="${draft.team || ''}"></div></div>
  <div class="row"><div><label>Alianza</label><div class="tog"><button data-al="red" class="${draft.alliance === 'red' ? 'on' : ''}">Roja</button><button data-al="blue" class="${draft.alliance === 'blue' ? 'on' : ''}">Azul</button></div></div>
  <div><label>Scout</label><input id="f-scout" value="${esc(draft.scout)}"></div></div>
  <h2>AUTO <small>(15 s)</small></h2>${tog('autoLine', 'Cruzó línea (+5)')}${ctr('a1', 'Muestra N1 (+5)')}${ctr('a2', 'Muestra N2 (+10)')}${ctr('a3', 'Muestra N3 (+18)')}
  <h2>TELEOP</h2>${ctr('t1', 'Muestra N1 (+2)')}${ctr('t2', 'Muestra N2 (+6)')}${ctr('t3', 'Muestra N3 (+15)')}
  <h2>ENDGAME</h2>${tog('platform', 'En Plataforma (+10)')}${tog('critical', 'Depositó Crítica (+15)')}
  <h2>Faltas <small>(foul 4 / tech 8 al contrario)</small></h2>${ctr('fouls', 'Fouls')}${ctr('techs', 'Tech fouls')}${ctr('yellow', 'Yellow cards')}${tog('red', 'Red card')}
  <label>Notas</label><textarea id="f-notes" rows="3">${esc(draft.notes)}</textarea>
  <h2>Total: ${s.total} pts <small>AUTO ${s.auto} · TELEOP ${s.teleop} · END ${s.endgame}</small></h2>
  <button class="btn" id="save" style="width:100%">Guardar</button>`;
  const root = $('#app');
  root.oninput = e => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'f-match') draft.match = +t.value || 0;
    if (t.id === 'f-team') draft.team = +t.value || 0;
    if (t.id === 'f-scout') draft.scout = t.value;
    if (t.id === 'f-notes') draft.notes = t.value;
  };
  root.onclick = e => {
    const el = e.target as HTMLElement; let ch = false;
    if (el.dataset.d) { const [k, d] = el.dataset.d.split(':'); (draft as any)[k] = Math.max(0, (draft as any)[k] + +d); ch = true; }
    if (el.dataset.b) { const [k, v] = el.dataset.b.split(':'); (draft as any)[k] = v === '1'; ch = true; }
    if (el.dataset.al) { draft.alliance = el.dataset.al as 'red' | 'blue'; ch = true; }
    if (el.id === 'save') {
      if (!draft.team) return alert('Falta el número de equipo');
      draft.id = recId(draft); draft.ts = Date.now();
      recs = merge(recs.filter(r => r.id !== draft.id), [draft]).recs; save(); queue(draft.id); syncNow();
      draft = { ...blank(), match: draft.match + 1, scout: draft.scout, alliance: draft.alliance };
      ch = true;
    }
    if (ch) scoutView();
  };
}

function logView() {
  const rows = [...recs].sort((a, b) => b.match - a.match);
  $('#app').innerHTML = `<small>${esc(syncMsg)}</small><h2>${recs.length} registros</h2><table><tr><th>M</th><th>Equipo</th><th>Pts</th><th></th></tr>${rows.map(r => `<tr><td>${r.match}</td><td class="${r.alliance}">${r.team}</td><td>${score(r).total}</td><td><button data-x="${esc(r.id)}">✕</button></td></tr>`).join('')}</table>`;
  $('#app').onclick = e => { const id = (e.target as HTMLElement).dataset.x; if (id && confirm('¿Borrar registro?')) { recs = recs.filter(r => r.id !== id); save(); logView(); } };
}

function teamsView() {
  const st = teamStats(recs).sort((a, b) => (b as any)[sortKey] - (a as any)[sortKey]);
  const p = (x: number) => Math.round(x * 100) + '%';
  const cols: [string, string][] = [['avgTotal', 'Prom'], ['avgAuto', 'Auto'], ['avgTele', 'Tele'], ['avgEnd', 'End'], ['platformRate', 'Plat'], ['criticalRate', 'Crít'], ['foulsAvg', 'Faltas']];
  const fmt = (k: string, v: number) => k.endsWith('Rate') ? p(v) : v.toFixed(1);
  $('#app').innerHTML = `<small>${esc(syncMsg)}</small><h2>Pick list <small>(toca la columna para ordenar)</small></h2><table><tr><th>Equipo</th><th>#M</th>${cols.map(([k, l]) => `<th data-s="${k}">${l}${k === sortKey ? '▼' : ''}</th>`).join('')}</tr>${st.map(t => `<tr><td>${t.team}</td><td>${t.matches}</td>${cols.map(([k]) => `<td>${fmt(k, (t as any)[k])}</td>`).join('')}</tr>`).join('')}</table>`;
  $('#app').onclick = e => { const s = (e.target as HTMLElement).dataset.s; if (s) { sortKey = s; teamsView(); } };
}

let qrTimer = 0;
function shareView() {
  const cfg = loadCfg();
  $('#app').innerHTML = `<h2>Base compartida</h2><small id="sync">${esc(syncMsg)}</small>
  <label>URL de Supabase</label><input id="c-url" value="${esc(cfg.url)}" placeholder="https://xxxx.supabase.co">
  <label>Llave pública (anon)</label><input id="c-key" value="${esc(cfg.key)}">
  <label>PIN de recolector (vacío = solo lectura)</label><input id="c-pin" type="password" value="${esc(cfg.pin)}">
  <button class="btn" id="c-save" style="margin-top:8px;width:100%">Guardar y sincronizar</button>
  `+`<h2>Exportar</h2><div class="row"><button class="btn" id="csv">Descargar CSV</button><button class="btn alt" id="qr">Mostrar QR</button></div><div id="qrbox"></div>
  <h2>Importar</h2><div class="row"><button class="btn alt" id="scan">Escanear QR</button><button class="btn alt" id="file">Abrir CSV</button></div>
  <video id="vid" style="width:100%;display:none" playsinline></video><small id="st"></small>
  <label>…o pega CSV aquí</label><textarea id="paste" rows="4"></textarea><button class="btn alt" id="imp" style="margin-top:8px">Importar texto</button>
  <input type="file" id="fi" accept=".csv,text/csv" style="display:none">`;
  $('#c-save').onclick = () => { saveCfg({ url: $<HTMLInputElement>('#c-url').value.trim().replace(/\/$/, ''), key: $<HTMLInputElement>('#c-key').value.trim(), pin: $<HTMLInputElement>('#c-pin').value }); if (loadCfg().pin) setQueue(recs.map(r => r.id)); syncNow(); };
  const st = (m: string) => ($('#st').textContent = m);
  const importRecs = (r: Rec[]) => { const m = merge(recs, r); recs = m.recs; save(); st(`Importados ${m.added} nuevos de ${r.length}.`); };
  $('#csv').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCSV(recs)], { type: 'text/csv' })); a.download = 'scouting.csv'; a.click(); };
  $('#qr').onclick = () => {
    clearInterval(qrTimer); const ch = toChunks(recs); let i = 0;
    const draw = () => { const q = qrcode(0, 'L'); q.addData(ch[i % ch.length]); q.make(); $('#qrbox').innerHTML = `<img class="qr" src="${q.createDataURL(6)}"><br><small>Trozo ${i % ch.length + 1} de ${ch.length} (cambia solo; deja que el otro celular los lea todos)</small>`; i++; };
    draw(); if (ch.length > 1) qrTimer = window.setInterval(draw, 1200);
  };
  $('#imp').onclick = () => importRecs(parseCSV(($('#paste') as HTMLTextAreaElement).value));
  $('#file').onclick = () => $('#fi').click();
  $<HTMLInputElement>('#fi').onchange = async e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) importRecs(parseCSV(await f.text())); };
  $('#scan').onclick = async () => {
    const BD = (window as any).BarcodeDetector;
    if (!BD) return st('Este navegador no escanea QR; usa CSV o Chrome en Android.');
    const vid = $<HTMLVideoElement>('#vid'); vid.style.display = 'block';
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); vid.srcObject = stream; await vid.play();
    const det = new BD({ formats: ['qr_code'] }); const got = new Map<number, string>(); let total = 0;
    const tick = async () => {
      if (!vid.srcObject) return;
      try { for (const c of await det.detect(vid)) { const p = c.rawValue.split('|'); if (p[0] === 'LBS') { total = +p[2]; got.set(+p[1], c.rawValue); } } } catch { /* sigue */ }
      st(`Leídos ${got.size} de ${total || '?'}`);
      if (total && got.size === total) { stream.getTracks().forEach(t => t.stop()); vid.srcObject = null; vid.style.display = 'none'; try { importRecs(fromChunks([...got.values()])); } catch (e) { st(String(e)); } return; }
      setTimeout(tick, 250);
    };
    tick();
  };
}

function render() { clearInterval(qrTimer); nav(); ({ scout: scoutView, log: logView, teams: teamsView, share: shareView })[tab](); }
render(); syncNow();
addEventListener('online', syncNow); setInterval(syncNow, 60000);
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !location.hostname.match(/^localhost$/)) navigator.serviceWorker.register('sw.js');
