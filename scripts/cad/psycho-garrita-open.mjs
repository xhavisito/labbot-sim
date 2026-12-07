// Psycho (CAD del 7-dic, `EnsambleGeneral 4.STEP`): el STEP trae la Garrita (garra de la Crítica) con los dedos ya girados hacia el frente (~90°,
// casi cerrados); el simulador espera la pose ABIERTA del CAD en 0° (`IntakeSpec.critClaw`, `RobotView.rigCritClaw`, hitboxes). Este paso gira cada
// `Garrita-Garrita` del GLB −`--deg` grados (por defecto 90) sobre su eje vertical (`critClaw.shafts` del JSON), con el sentido de su lado.
//   node scripts/cad/psycho-garrita-open.mjs [public/robots/psycho.glb] [--deg 90]
// Correrlo justo después de `robot:import` (que reescribe el GLB) y antes de `hitboxes.mjs psycho`. Es idempotente solo si no se repite.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const degI = args.indexOf('--deg');
const deg = degI >= 0 ? Number(args[degI + 1]) : 90;
const file = resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--deg') ?? 'public/robots/psycho.glb');
const robot = JSON.parse(readFileSync(resolve('robots/psycho.robot.json'), 'utf8'));
const shafts = robot.spec.intake.critClaw.shafts;

const buf = readFileSync(file);
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8;
let n = 0;
for (const node of json.nodes) {
  if (node.mesh === undefined || !/^Garrita-Garrita/i.test(node.name ?? '')) continue;
  const prim = json.meshes[node.mesh].primitives[0];
  const view = (acc) => {
    const a = json.accessors[acc];
    const v = json.bufferViews[a.bufferView];
    return { a, off: binStart + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) };
  };
  const pos = view(prim.attributes.POSITION);
  const nor = prim.attributes.NORMAL !== undefined ? view(prim.attributes.NORMAL) : null;
  // lado del dedo: signo de z de su centro
  let zc = 0;
  for (let i = 0; i < pos.a.count; i++) zc += buf.readFloatLE(pos.off + i * 12 + 8);
  const side = Math.sign(zc) || 1;
  const sh = shafts.find((q) => Math.sign(q.z) === side);
  const phi = (-side * deg * Math.PI) / 180; // R_y(φ): el +x (dedo hacia el frente) pasa a ±z (hacia afuera)
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const rot = (off, count, about) => {
    for (let i = 0; i < count; i++) {
      const o = off + i * 12;
      const x = buf.readFloatLE(o) - (about?.x ?? 0);
      const z = buf.readFloatLE(o + 8) - (about?.z ?? 0);
      buf.writeFloatLE(x * c + z * s + (about?.x ?? 0), o);
      buf.writeFloatLE(-x * s + z * c + (about?.z ?? 0), o + 8);
    }
  };
  rot(pos.off, pos.a.count, sh);
  if (nor) rot(nor.off, nor.a.count, null);
  // min/max del accessor
  let mn = [1e9, 1e9, 1e9];
  let mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.a.count; i++) for (let k = 0; k < 3; k++) {
    const v = buf.readFloatLE(pos.off + i * 12 + k * 4);
    mn[k] = Math.min(mn[k], v);
    mx[k] = Math.max(mx[k], v);
  }
  pos.a.min = mn;
  pos.a.max = mx;
  n++;
}
// reescribe el JSON del GLB con el mismo largo (relleno con espacios)
const out = Buffer.from(JSON.stringify(json));
if (out.length > jsonLen) throw new Error('el JSON creció');
const padded = Buffer.concat([out, Buffer.alloc(jsonLen - out.length, 0x20)]);
padded.copy(buf, 20);
writeFileSync(file, buf);
console.log(`${n} dedos de la Garrita girados ${-deg}° → ${file}`);
