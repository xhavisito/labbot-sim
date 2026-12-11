import { CAMARA_RED, CORNERS, FIELD_LENGTH, FIELD_WIDTH, HALF_L, HALF_W, PLATFORM, START_ZONES_RED, rotate, type Rect } from './field';
import { applyH, calibrate, type Calibration, type Vec } from './geometry';
import { detectAutoLine, detectPlatformAtEnd, detectWarnings, heatmap, metrics, type Warning } from './analysis';
import { FrameGrabber, pickRobot, stepSlots, type Slot } from './pipeline';
import { MATCH_LENGTH, TIMES, periodAt, scoreMatch, scoreRobot, type EventKind, type Level, type MatchEvent } from './scoring';
import { eventsCSV, parseRecordsJSON, recordsJSON, scoutingCSV, teamSummary, teamsCSV, tracksCSV, type MatchRecord } from './summary';

// ------------------------------------------------------------------ estado
const STORE = 'labbot-vision-matches';
const mk = (id: string, label: string, alliance: 'red' | 'blue'): Slot => ({ id, label, alliance, team: 0, pickT: null, tracker: null, opts: { radius: 14, maxScore: 0.2, blend: 0.06 }, track: [] });
const slots: Slot[] = [mk('r1', 'Rojo 1', 'red'), mk('r2', 'Rojo 2', 'red'), mk('b1', 'Azul 1', 'blue'), mk('b2', 'Azul 2', 'blue')];
let events: MatchEvent[] = [];
let warnings: (Warning & { robot: string })[] = [];
let calPts: Vec[] = [];
let cal: Calibration | null = null;
let matchStart: number | null = null;
let matchNo = 1;
let mode: 'none' | 'calib' | 'pick' = 'none';
let pickSlot: Slot | null = null;
let active = slots[0].id;
let view: 'analizar' | 'equipos' = 'analizar';
let rate = 5;
let busy = false;
let cancel = false;
let live = false;
let showHeat = false;
let msg = '';
let records: MatchRecord[] = [];
try { records = JSON.parse(localStorage.getItem(STORE) ?? '[]'); } catch { records = []; }

const $ = <T extends HTMLElement>(s: string): T => document.querySelector(s) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clock = (t: number) => `${t < 0 ? '−' : ''}${Math.floor(Math.abs(t) / 60)}:${(Math.abs(t) % 60).toFixed(1).padStart(4, '0')}`;
const say = (m: string) => { msg = m; const e = document.getElementById('msg'); if (e) e.textContent = m; };
const slotById = (id: string) => slots.find((s) => s.id === id)!;
const slotName = (s: Slot) => `${s.label}${s.team ? ' · ' + s.team : ''}`;

// ------------------------------------------------------------------ estructura
const nav = $('#nav'), app = $('#app');
nav.innerHTML = `<h1>LabBot Vision</h1><button data-v="analizar">Analizar match</button><button data-v="equipos">Equipos y datos</button>`;
nav.onclick = (e) => { const v = (e.target as HTMLElement).dataset.v as typeof view | undefined; if (v) { view = v; draw(); } };

app.innerHTML = `
<section id="v-analizar" class="grid">
  <div>
    <div class="card">
      <div class="wrap" id="wrap"><video id="vid" playsinline muted controls></video><canvas id="ov"></canvas></div>
      <div class="bar">
        <button class="alt" data-a="back5">−5 s</button><button class="alt" data-a="back">−0.5 s</button>
        <button class="alt" data-a="play">▶ / ❚❚</button>
        <button class="alt" data-a="fwd">+0.5 s</button><button class="alt" data-a="fwd5">+5 s</button>
        <span id="clk" class="muted"></span>
      </div>
      <div id="msg"></div>
    </div>
    <div class="card"><h2>Vista superior de la cancha</h2><canvas id="mini"></canvas>
      <div class="bar"><label><input type="checkbox" id="heat"> Mapa de calor</label><small>Líneas = trayectorias, puntos = posición al tiempo actual. Verifica que las Zonas de Inicio y la Plataforma caigan donde deben.</small></div>
    </div>
  </div>
  <div id="side"></div>
</section>
<section id="v-equipos" hidden></section>`;
const vid = $<HTMLVideoElement>('#vid'), ov = $<HTMLCanvasElement>('#ov'), mini = $<HTMLCanvasElement>('#mini'), wrap = $('#wrap');
const grabber = new FrameGrabber(vid);
$<HTMLInputElement>('#heat').onchange = (e) => { showHeat = (e.target as HTMLInputElement).checked; drawMini(); };

// ------------------------------------------------------------------ panel lateral (pasos)
function sidePanel(): string {
  const picked = slots.filter((s) => s.tracker).length;
  const canRun = !!cal && picked > 0 && !busy;
  const m = scoreMatch(events, slots.map((s) => ({ id: s.id, team: s.team, alliance: s.alliance })));
  const evRows = [...events].sort((a, b) => a.t - b.t).map((e) => {
    const s = slotById(e.robot);
    return `<div><span class="muted">${clock(e.t)}</span><span class="${s.alliance === 'red' ? 'rojo' : 'azul'}">${esc(slotName(s))}</span><span>${kindName(e)}${e.source === 'auto' ? ' <small>(auto)</small>' : ''}</span><button class="alt" data-del="${e.id}">✕</button></div>`;
  }).join('');
  const rows = slots.map((s) => {
    const r = scoreRobot(events, s.id);
    const mt = metrics(s.track, s.alliance, CAMARA_RED);
    return `<tr><td class="${s.alliance === 'red' ? 'rojo' : 'azul'}">${esc(slotName(s))}</td><td>${r.auto}</td><td>${r.teleop}</td><td>${r.endgame}</td><td><b>${r.total}</b></td><td>${mt.distance.toFixed(1)} m</td><td>${s.track.length ? Math.round(mt.tracked * 100) + '%' : '–'}</td></tr>`;
  }).join('');
  return `
  <div class="card"><h2>1 · Video</h2>
    <div class="bar"><input type="file" id="file" accept="video/*"><button class="alt" data-a="cam">${live ? 'Cámara activa' : 'Usar cámara'}</button></div>
    <small>Mejor con cámara fija y vista alta de toda la cancha. Los robots se siguen por su apariencia; el centro marcado se toma como punto en el piso (SUPUESTO: más preciso entre más cenital la vista).</small>
  </div>
  <div class="card"><h2>2 · Calibrar la cancha</h2>
    <div class="bar"><button data-a="calib" class="${mode === 'calib' ? 'on' : ''}">${cal ? 'Recalibrar' : 'Marcar 4 esquinas'}</button><span class="${cal ? 'ok' : 'muted'}">${cal ? '✓ calibrada' : `${calPts.length}/4`}</span></div>
    <small>${mode === 'calib' && calPts.length < 4 ? `Haz clic en: <b>${CORNERS[calPts.length].label}</b>` : 'Esquinas, en orden: ' + CORNERS.map((c, i) => `${i + 1}) ${c.label}`).join(' · ')}.<br>La calibración dibuja las Zonas de Inicio (rojo/azul), la Plataforma y las Cámaras sobre el video: compruébalas.</small>
  </div>
  <div class="card"><h2>3 · Robots</h2>
    <div class="row"><b>Match #</b><input type="number" id="matchNo" min="1" value="${matchNo}"></div>
    <div class="row"><b>Inicio de AUTO</b><span>${matchStart === null ? '<small>sin marcar</small>' : clock(matchStart)}</span><button class="alt" data-a="start">Aquí</button></div>
    ${slots.map((s) => `<div class="row"><b class="${s.alliance === 'red' ? 'rojo' : 'azul'}">${s.label}</b><input type="number" placeholder="equipo" data-team="${s.id}" value="${s.team || ''}"><button data-pick="${s.id}" class="${pickSlot === s ? 'on' : ''}">${s.tracker ? '✓ re-marcar' : 'Marcar'}</button></div>`).join('')}
    <small>Pon el video en el cuadro de inicio (robots en sus zonas), pulsa Marcar y haz clic en el centro de cada robot.</small>
  </div>
  <div class="card"><h2>4 · Seguimiento</h2>
    <div class="bar"><select id="rate">${[2, 5, 10].map((r) => `<option value="${r}" ${r === rate ? 'selected' : ''}>${r} cuadros/s</option>`).join('')}</select>
      <button data-a="run" ${canRun ? '' : 'disabled'}>${busy ? 'Analizando…' : live ? 'Iniciar en vivo' : 'Analizar desde aquí'}</button>
      <button class="red" data-a="stop" ${busy ? '' : 'disabled'}>Detener</button></div>
    <small>Sigue a los robots hasta el final del video (o hasta ${MATCH_LENGTH} s de match). Al terminar sugiere Línea de Autónomo y Plataforma desde la trayectoria; el resto lo marcas tú.</small>
    ${warnings.length ? `<h3>Revisar en el video</h3>${warnings.map((w) => `<div class="warn">${esc(slotName(slotById(w.robot)))} · ${clock(w.t)} · ${esc(w.text)}</div>`).join('')}` : ''}
  </div>
  <div class="card"><h2>5 · Eventos</h2>
    <div class="chips">${slots.map((s, i) => `<button class="alt ${active === s.id ? 'on' : ''} ${s.alliance === 'red' ? 'rojo' : 'azul'}" data-act="${s.id}">${i + 1} ${esc(slotName(s))}</button>`).join('')}</div>
    <div class="bar"><button data-ev="sample:1">N1 (Q)</button><button data-ev="sample:2">N2 (W)</button><button data-ev="sample:3">N3 (E)</button><button data-ev="critical">Crítica (R)</button>
      <button class="alt" data-ev="line">Línea</button><button class="alt" data-ev="platform">Plataforma</button>
      <button class="alt" data-ev="foul">Foul (F)</button><button class="alt" data-ev="tech">Tech (T)</button><button class="alt" data-ev="yellow">Yellow</button><button class="alt" data-ev="red">Red</button></div>
    <small>Marca cada evento al instante en que ocurre en el video (el periodo AUTO/TELEOP sale del reloj: AUTO ${TIMES.auto} s, TELEOP ${TIMES.teleop} s, §2). Espacio = play/pausa, ←/→ = ±0.5 s, Z = deshacer.</small>
    <div class="ev">${evRows || '<small>Sin eventos.</small>'}</div>
  </div>
  <div class="card"><h2>6 · Resumen</h2>
    <table><tr><th>Robot</th><th>AUTO</th><th>TELEOP</th><th>ENDGAME</th><th>Total</th><th>Recorrido</th><th>Seguim.</th></tr>${rows}</table>
    <h3>Alianzas</h3>
    <table><tr><th></th><th>Puntos</th><th>Faltas a favor</th><th>RP</th></tr>
      <tr><td class="rojo">Rojo</td><td><b>${m.red.total}</b></td><td>${m.red.foulPoints}</td><td>${m.rp.red}</td></tr>
      <tr><td class="azul">Azul</td><td><b>${m.blue.total}</b></td><td>${m.blue.foulPoints}</td><td>${m.rp.blue}</td></tr></table>
    <small>Plataforma 10 (1 robot) o 20 (2 robots), no acumulable (§4.4). RP: victoria 2, empate 1, línea de ambos 1, Crítica 1, Dominio ≥ ${10} muestras 1 (solo cuentan las detectadas/marcadas).</small>
    <div class="bar"><button data-a="save">Guardar match</button><button class="alt" data-a="export-json">JSON</button><button class="alt" data-a="export-csv">CSV (scouting)</button><button class="alt" data-a="export-ev">CSV eventos</button><button class="alt" data-a="export-tr">CSV trayectorias</button></div>
  </div>`;
}

function kindName(e: MatchEvent): string {
  const p = periodAt(e.t);
  const per = p === 'auto' ? 'AUTO' : p === 'out' ? 'fuera de tiempo' : p === 'endgame' ? 'ENDGAME' : 'TELEOP';
  return ({ sample: `Muestra N${e.level} · ${per}`, critical: 'Muestra Crítica', line: 'Línea de Autónomo', platform: 'Plataforma', foul: 'Foul', tech: 'Tech Foul', yellow: 'Yellow Card', red: 'Red Card' } as Record<EventKind, string>)[e.kind];
}

// ------------------------------------------------------------------ vistas
function draw(): void {
  nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.v === view));
  $('#v-analizar').hidden = view !== 'analizar';
  $('#v-equipos').hidden = view !== 'equipos';
  if (view === 'analizar') { $('#side').innerHTML = sidePanel(); const f = document.getElementById('file'); if (f) f.onchange = onFile; const r = document.getElementById('rate'); if (r) r.onchange = () => (rate = +(r as HTMLSelectElement).value); const mn = document.getElementById('matchNo'); if (mn) mn.onchange = () => (matchNo = Math.max(1, +(mn as HTMLInputElement).value || 1)); say(msg); drawMini(); }
  else equiposView();
  wrap.classList.toggle('pick', mode !== 'none');
}

function equiposView(): void {
  const ts = teamSummary(records);
  const pct = (v: number) => Math.round(v * 100) + '%';
  $('#v-equipos').innerHTML = `
  <div class="card"><h2>Equipos (${records.length} matches guardados)</h2>
    ${ts.length ? `<table><tr><th>Equipo</th><th>Matches</th><th>Prom.</th><th>AUTO</th><th>TELEOP</th><th>END</th><th>Muestras</th><th>Línea</th><th>Plataf.</th><th>Crítica</th><th>Faltas</th><th>Recorr.</th><th>Mejor</th></tr>
    ${ts.map((t) => `<tr><td>${t.team}</td><td>${t.matches}</td><td><b>${t.avgTotal.toFixed(1)}</b></td><td>${t.avgAuto.toFixed(1)}</td><td>${t.avgTele.toFixed(1)}</td><td>${t.avgEnd.toFixed(1)}</td><td>${t.avgSamples.toFixed(1)}</td><td>${pct(t.lineRate)}</td><td>${pct(t.platformRate)}</td><td>${pct(t.criticalRate)}</td><td>${t.foulsAvg.toFixed(1)}</td><td>${t.avgDistance.toFixed(0)} m</td><td>${t.best}</td></tr>`).join('')}</table>` : '<p class="muted">Aún no hay matches guardados. Analiza uno y pulsa «Guardar match».</p>'}
  </div>
  <div class="card"><h2>Matches guardados</h2>
    ${records.map((m) => `<div class="row"><b>Match ${m.match}</b><span class="muted">${m.robots.map((r) => r.team || '?').join(' · ')} · ${m.events.length} eventos</span><button class="alt" data-load="${m.id}">Abrir</button><button class="alt" data-rm="${m.id}">Borrar</button></div>`).join('') || '<small>Nada guardado.</small>'}
    <div class="bar"><button data-a="x-json" ${records.length ? '' : 'disabled'}>JSON (todo)</button><button class="alt" data-a="x-csv" ${records.length ? '' : 'disabled'}>CSV scouting</button><button class="alt" data-a="x-teams" ${records.length ? '' : 'disabled'}>CSV equipos</button><button class="alt" data-a="x-ev" ${records.length ? '' : 'disabled'}>CSV eventos</button><button class="alt" data-a="x-tr" ${records.length ? '' : 'disabled'}>CSV trayectorias</button>
      <label class="btn alt">Importar JSON<input type="file" id="imp" accept=".json" hidden></label></div>
    <small>El «CSV scouting» usa las columnas de la app de scouting manual (<code>/scouting/</code>): se puede importar ahí para comparar lo visto por video contra lo capturado a mano.</small>
  </div>`;
  const imp = document.getElementById('imp') as HTMLInputElement | null;
  if (imp) imp.onchange = async () => {
    try { for (const r of parseRecordsJSON(await imp.files![0].text())) upsert(r); say(''); equiposView(); } catch { alert('Archivo no válido'); }
  };
}

// ------------------------------------------------------------------ dibujo: video y minimapa
const COL = { red: '#ff6b6b', blue: '#6ba6ff' } as const;
const SLOT_COL: Record<string, string> = { r1: '#ff6b6b', r2: '#ffb0a0', b1: '#6ba6ff', b2: '#9fe0ff' };

function projRect(r: Rect, c: CanvasRenderingContext2D, sc: number, col: string): void {
  if (!cal) return;
  const pts: Vec[] = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
  c.beginPath();
  pts.forEach((p, i) => { const q = applyH(cal!.fieldToImage, p); i ? c.lineTo(q[0] * sc, q[1] * sc) : c.moveTo(q[0] * sc, q[1] * sc); });
  c.closePath(); c.strokeStyle = col; c.stroke();
}

function sampleAt(s: Slot, t: number) {
  let best = null as null | (typeof s.track)[number];
  for (const p of s.track) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
  return best && Math.abs(best.t - t) < 1 ? best : null;
}

function drawOverlay(): void {
  const w = vid.clientWidth, h = vid.clientHeight;
  if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; }
  const c = ov.getContext('2d')!;
  c.clearRect(0, 0, w, h);
  const sc = vid.videoWidth ? vid.clientWidth / vid.videoWidth : 1;
  c.lineWidth = 2; c.font = '13px system-ui';
  calPts.forEach((p, i) => { c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(p[0] * sc, p[1] * sc, 5, 0, 7); c.fill(); c.fillText(String(i + 1), p[0] * sc + 8, p[1] * sc - 6); });
  if (cal) {
    START_ZONES_RED.forEach((z) => { projRect(z, c, sc, COL.red); projRect(rotate(z), c, sc, COL.blue); });
    projRect(PLATFORM, c, sc, '#ffffff'); projRect(CAMARA_RED, c, sc, COL.red); projRect(rotate(CAMARA_RED), c, sc, COL.blue);
    const t = vid.currentTime - (matchStart ?? 0);
    for (const s of slots) {
      const p = sampleAt(s, t);
      if (p) { const q = applyH(cal.fieldToImage, [p.x, p.z]); c.strokeStyle = SLOT_COL[s.id]; c.setLineDash(p.ok ? [] : [4, 4]); c.strokeRect(q[0] * sc - 14, q[1] * sc - 14, 28, 28); c.setLineDash([]); c.fillStyle = SLOT_COL[s.id]; c.fillText(String(s.team || s.label), q[0] * sc - 14, q[1] * sc - 18); }
      else if (s.tracker && s.track.length === 0) { const k = vid.videoWidth / 480; c.strokeStyle = SLOT_COL[s.id]; c.strokeRect((s.tracker.x * k - s.tracker.size * k / 2) * sc, (s.tracker.y * k - s.tracker.size * k / 2) * sc, s.tracker.size * k * sc, s.tracker.size * k * sc); }
    }
  }
  $('#clk').textContent = `video ${clock(vid.currentTime)}${matchStart !== null ? ` · match ${clock(vid.currentTime - matchStart)} (${periodAt(vid.currentTime - matchStart)})` : ''}`;
}

function drawMini(): void {
  const S = 60;
  mini.width = FIELD_LENGTH * S; mini.height = FIELD_WIDTH * S;
  const c = mini.getContext('2d')!;
  const X = (x: number) => (x + HALF_L) * S, Z = (z: number) => (z + HALF_W) * S;
  c.fillStyle = '#16223a'; c.fillRect(0, 0, mini.width, mini.height);
  const box = (r: Rect, col: string, fill = false) => { c.strokeStyle = col; c.fillStyle = col + '33'; c.strokeRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * S, (r.z1 - r.z0) * S); if (fill) c.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * S, (r.z1 - r.z0) * S); };
  if (showHeat) {
    const hm = heatmap(slots.map((s) => s.track), 0.5);
    for (let r = 0; r < hm.rows; r++) for (let q = 0; q < hm.cols; q++) { const v = hm.data[r * hm.cols + q]; if (v > 0) { c.fillStyle = `rgba(255,170,0,${0.15 + 0.7 * v / hm.max})`; c.fillRect(q * hm.cell * S, r * hm.cell * S, hm.cell * S, hm.cell * S); } }
  }
  START_ZONES_RED.forEach((z) => { box(z, COL.red, true); box(rotate(z), COL.blue, true); });
  box(PLATFORM, '#ffffff', true); box(CAMARA_RED, COL.red, true); box(rotate(CAMARA_RED), COL.blue, true);
  c.strokeStyle = '#ffffff55'; c.beginPath(); c.moveTo(X(0), 0); c.lineTo(X(0), mini.height); c.stroke();
  c.fillStyle = '#fff8'; c.font = '12px system-ui'; c.fillText('Driver Station AZUL', 6, 14); c.fillText('Driver Station ROJA', mini.width - 130, 14);
  const t = vid.currentTime - (matchStart ?? 0);
  for (const s of slots) {
    if (s.track.length > 1) { c.strokeStyle = SLOT_COL[s.id]; c.lineWidth = 2; c.beginPath(); s.track.filter((p) => p.ok).forEach((p, i) => (i ? c.lineTo(X(p.x), Z(p.z)) : c.moveTo(X(p.x), Z(p.z)))); c.stroke(); }
    const p = sampleAt(s, t);
    if (p) { c.fillStyle = SLOT_COL[s.id]; c.beginPath(); c.arc(X(p.x), Z(p.z), 7, 0, 7); c.fill(); c.fillStyle = '#000'; c.fillText(String(s.team || s.label.slice(-1)), X(p.x) - 8, Z(p.z) + 4); }
  }
}

let raf = 0;
const loop = () => { if (view === 'analizar') { drawOverlay(); if (!vid.paused || busy) drawMini(); } raf = requestAnimationFrame(loop); };
raf = requestAnimationFrame(loop);
vid.addEventListener('seeked', () => { drawMini(); });
vid.addEventListener('loadedmetadata', () => { say(`Video cargado (${vid.videoWidth}×${vid.videoHeight}, ${clock(vid.duration)}).`); draw(); });

// ------------------------------------------------------------------ interacciones
async function onFile(e: Event): Promise<void> {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  stopLive();
  vid.src = URL.createObjectURL(f);
  say(`Cargando ${f.name}…`);
}

function stopLive(): void {
  if (vid.srcObject) { (vid.srcObject as MediaStream).getTracks().forEach((t) => t.stop()); vid.srcObject = null; }
  live = false;
}

ov.addEventListener('click', (e) => {
  if (!vid.videoWidth) return;
  const r = ov.getBoundingClientRect();
  const vx = ((e.clientX - r.left) / r.width) * vid.videoWidth, vy = ((e.clientY - r.top) / r.height) * vid.videoHeight;
  if (mode === 'calib') {
    calPts.push([vx, vy]);
    if (calPts.length === 4) {
      cal = calibrate(calPts);
      if (!cal) { say('Esas esquinas no forman un cuadrilátero válido: revisa el orden e inténtalo otra vez.'); calPts = []; }
      else say('Calibración lista. Comprueba que los rectángulos coincidan con las zonas del video.');
      mode = 'none';
    }
    draw();
  } else if (mode === 'pick' && pickSlot) {
    if (!cal) { say('Primero calibra la cancha.'); return; }
    const ok = pickRobot(pickSlot, grabber.grab(), grabber.scale, vx, vy, cal, vid.currentTime);
    say(ok ? `${pickSlot.label} marcado.` : 'Marca más hacia dentro de la imagen.');
    if (matchStart === null) matchStart = vid.currentTime;
    if (ok) { mode = 'none'; pickSlot = null; }
    draw();
  }
});

async function seek(t: number): Promise<void> {
  if (Math.abs(vid.currentTime - t) < 1e-3) return;
  await new Promise<void>((res) => { const h = () => { vid.removeEventListener('seeked', h); res(); }; vid.addEventListener('seeked', h); vid.currentTime = t; });
}

async function run(): Promise<void> {
  if (!cal) return;
  busy = true; cancel = false; vid.pause(); draw();
  const starts = slots.filter((s) => s.pickT !== null).map((s) => s.pickT!);
  const t0 = Math.min(...starts);
  if (matchStart === null) matchStart = t0;
  for (const s of slots) if (s.tracker) s.track = [];
  // Reinicia las plantillas: cada análisis parte de la apariencia marcada.
  const dt = 1 / rate;
  try {
    if (live) {
      const t00 = performance.now();
      while (!cancel) {
        const mt = (performance.now() - t00) / 1000;
        stepSlots(slots, grabber.grab(), grabber.scale, cal, mt, vid.currentTime || 1e9);
        if (mt > MATCH_LENGTH) break;
        say(`En vivo · match ${clock(mt)}`);
        await new Promise((r) => setTimeout(r, dt * 1000));
      }
    } else {
      const end = Math.min(vid.duration, (matchStart ?? t0) + MATCH_LENGTH);
      for (let t = t0; t <= end && !cancel; t += dt) {
        await seek(t);
        stepSlots(slots, grabber.grab(), grabber.scale, cal, t - (matchStart ?? t0), t);
        if (Math.round((t - t0) * rate) % 10 === 0) { say(`Analizando… ${clock(t - (matchStart ?? t0))} / ${clock(end - (matchStart ?? t0))}`); drawMini(); await new Promise((r) => setTimeout(r)); }
      }
    }
  } finally { busy = false; }
  detect();
  say(cancel ? 'Análisis detenido.' : 'Análisis terminado. Revisa las sugerencias y marca las muestras.');
  draw();
}

/** Línea de Autónomo y Plataforma salen de la trayectoria; se reemplazan solo las sugerencias automáticas. */
function detect(): void {
  events = events.filter((e) => e.source !== 'auto');
  warnings = [];
  for (const s of slots) {
    if (!s.track.length) continue;
    const line = detectAutoLine(s.track, s.alliance);
    if (line.crossed) events.push(ev(s.id, 'line', line.t ?? 0, undefined, 'auto'));
    if (detectPlatformAtEnd(s.track)) events.push(ev(s.id, 'platform', MATCH_LENGTH, undefined, 'auto'));
    for (const w of detectWarnings(s.track, s.alliance)) warnings.push({ ...w, robot: s.id });
  }
}

let evN = 0;
const ev = (robot: string, kind: EventKind, t: number, level?: Level, source: 'auto' | 'manual' = 'manual'): MatchEvent => ({ id: `${Date.now().toString(36)}${evN++}`, t, robot, kind, level, source });

function addEvent(kind: EventKind, level?: Level): void {
  if (matchStart === null) { say('Marca primero el inicio de AUTO («Aquí» en el paso 3).'); return; }
  let t = +(vid.currentTime - matchStart).toFixed(2);
  if ((kind === 'platform') && periodAt(t) !== 'endgame') t = MATCH_LENGTH; // se evalúa al sonar la bocina (§4.3.1)
  if (kind === 'line' && (t < 0 || t > TIMES.auto)) { say('La Línea de Autónomo solo cuenta durante AUTO (§4.4).'); return; }
  if (kind === 'critical' && t < MATCH_LENGTH - 30) say('Ojo: tomar la Muestra Crítica antes del endgame es Tech Foul (§4.6).');
  // línea, plataforma y crítica: una vez por robot
  if (['line', 'platform', 'critical'].includes(kind)) events = events.filter((e) => !(e.robot === active && e.kind === kind));
  events.push(ev(active, kind, t, level));
  draw();
}

function record(): MatchRecord {
  const tracks: MatchRecord['tracks'] = {};
  for (const s of slots) if (s.track.length) tracks[s.id] = s.track;
  return { id: `m${matchNo}-${slots.map((s) => s.team).join('-')}`, match: matchNo, ts: Date.now(), robots: slots.map((s) => ({ id: s.id, team: s.team, alliance: s.alliance })), events, tracks };
}
function upsert(r: MatchRecord): void {
  records = [...records.filter((x) => x.id !== r.id), r].sort((a, b) => a.match - b.match);
  try { localStorage.setItem(STORE, JSON.stringify(records)); } catch { say('No cupo en el almacenamiento del navegador: exporta y borra matches viejos.'); }
}
function download(name: string, text: string, type: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.addEventListener('click', async (e) => {
  const el = (e.target as HTMLElement).closest('[data-a],[data-ev],[data-act],[data-pick],[data-del],[data-load],[data-rm]') as HTMLElement | null;
  if (!el) return;
  const d = el.dataset;
  if (d.a) {
    const a = d.a;
    if (a === 'play') vid.paused ? void vid.play() : vid.pause();
    else if (a === 'back' || a === 'fwd' || a === 'back5' || a === 'fwd5') vid.currentTime = Math.max(0, vid.currentTime + (a.startsWith('back') ? -1 : 1) * (a.endsWith('5') ? 5 : 0.5));
    else if (a === 'calib') { mode = 'calib'; calPts = []; cal = null; vid.pause(); draw(); }
    else if (a === 'start') { matchStart = vid.currentTime; draw(); }
    else if (a === 'run') void run();
    else if (a === 'stop') cancel = true;
    else if (a === 'cam') {
      try { vid.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280 } }); await vid.play(); live = true; vid.controls = false; say('Cámara lista: calibra, marca los robots y pulsa «Iniciar en vivo» al empezar AUTO.'); } catch { say('No se pudo abrir la cámara.'); }
      draw();
    }
    else if (a === 'save') { upsert(record()); say(`Match ${matchNo} guardado.`); }
    else if (a === 'export-json') download(`labbot-vision-m${matchNo}.json`, recordsJSON([record()]), 'application/json');
    else if (a === 'export-csv') download(`labbot-vision-m${matchNo}-scouting.csv`, scoutingCSV([record()]), 'text/csv');
    else if (a === 'export-ev') download(`labbot-vision-m${matchNo}-eventos.csv`, eventsCSV([record()]), 'text/csv');
    else if (a === 'export-tr') download(`labbot-vision-m${matchNo}-trayectorias.csv`, tracksCSV([record()]), 'text/csv');
    else if (a === 'x-json') download('labbot-vision.json', recordsJSON(records), 'application/json');
    else if (a === 'x-csv') download('labbot-vision-scouting.csv', scoutingCSV(records), 'text/csv');
    else if (a === 'x-teams') download('labbot-vision-equipos.csv', teamsCSV(records), 'text/csv');
    else if (a === 'x-ev') download('labbot-vision-eventos.csv', eventsCSV(records), 'text/csv');
    else if (a === 'x-tr') download('labbot-vision-trayectorias.csv', tracksCSV(records), 'text/csv');
  } else if (d.ev) {
    const [k, l] = d.ev.split(':');
    addEvent(k as EventKind, l ? (+l as Level) : undefined);
  } else if (d.act) { active = d.act; draw(); }
  else if (d.pick) { pickSlot = slotById(d.pick); mode = 'pick'; vid.pause(); say(`Haz clic en el centro de ${pickSlot.label} en el video.`); draw(); }
  else if (d.del) { events = events.filter((x) => x.id !== d.del); draw(); }
  else if (d.rm) { records = records.filter((x) => x.id !== d.rm); localStorage.setItem(STORE, JSON.stringify(records)); draw(); }
  else if (d.load) {
    const r = records.find((x) => x.id === d.load)!;
    matchNo = r.match; events = r.events.map((x) => ({ ...x }));
    for (const s of slots) { s.team = r.robots.find((x) => x.id === s.id)?.team ?? 0; s.track = r.tracks[s.id] ?? []; s.tracker = null; s.pickT = null; }
    matchStart = 0; warnings = [];
    for (const s of slots) for (const w of detectWarnings(s.track, s.alliance)) warnings.push({ ...w, robot: s.id });
    view = 'analizar'; say(`Match ${r.match} abierto (sin video: carga el mismo archivo para ver los robots sobre la imagen).`); draw();
  }
});
document.addEventListener('change', (e) => {
  const t = (e.target as HTMLInputElement).dataset?.team;
  if (t) { slotById(t).team = Math.max(0, Math.floor(+(e.target as HTMLInputElement).value || 0)); }
});
document.addEventListener('keydown', (e) => {
  const tg = e.target as HTMLElement;
  if (view !== 'analizar' || ['INPUT', 'SELECT', 'TEXTAREA'].includes(tg.tagName) || e.ctrlKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); vid.paused ? void vid.play() : vid.pause(); }
  else if (k === 'arrowleft') vid.currentTime = Math.max(0, vid.currentTime - (e.shiftKey ? 5 : 0.5));
  else if (k === 'arrowright') vid.currentTime += e.shiftKey ? 5 : 0.5;
  else if (['1', '2', '3', '4'].includes(k)) { active = slots[+k - 1].id; draw(); }
  else if (k === 'q') addEvent('sample', 1);
  else if (k === 'w') addEvent('sample', 2);
  else if (k === 'e') addEvent('sample', 3);
  else if (k === 'r') addEvent('critical');
  else if (k === 'f') addEvent('foul');
  else if (k === 't') addEvent('tech');
  else if (k === 'z') { events.pop(); draw(); }
});

draw();
(window as unknown as { visionApp: unknown }).visionApp = { slots, get events() { return events; }, get cal() { return cal; }, calibrate: (pts: Vec[]) => { calPts = pts; cal = calibrate(pts); draw(); return !!cal; }, pick: (id: string, vx: number, vy: number) => { const s = slotById(id); return pickRobot(s, grabber.grab(), grabber.scale, vx, vy, cal!, vid.currentTime); }, run, setMatchStart: (t: number) => (matchStart = t), setTeam: (id: string, n: number) => (slotById(id).team = n), draw };
void raf;
