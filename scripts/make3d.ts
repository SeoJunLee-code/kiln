// One spec (bench/compare3d/CONTRACT.ko.md) -> OUT/object.glb, checked by measuring the file that was made.
//
//   node scripts/make3d.ts SPEC.json --out DIR
//
// Prints `ok|fail WHAT WANTED got MEASURED` for each thing the spec asks and `E FIELD WHY` for a wrong spec.
// Exit code: 0 made and everything measured right, 1 a wrong spec (nothing is written), 2 made but something
// measures wrong (the lines say what; the file is kept), 3 a spec this cannot make yet (a thing that moves).
// Nothing but Node and files in this repository: no network, no node_modules, no other program.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shape } from '../src/meshcheck.ts';
import { writeGlb, type Solid } from './make3d/glb.ts';
import { layout } from './make3d/layout.ts';
import { gaps, judge, measure, wantOf, type Want } from './make3d/measure.ts';
import { parseSpec, type Spec } from './make3d/spec.ts';

/** Layouts to try before keeping the one with the fewest faults, and the time after which no new one is begun. */
const ATTEMPTS = 24, SECONDS = 40;
/** The widest gap between pieces, of the longest side: the contract allows 0.02. */
const GAP = 0.005;

const wanted = (w: Want): string => {
  switch (w.k) {
    case 'size': return `size.${{ x: 'width', y: 'height', z: 'depth' }[w.axis]} ${w.m}`;
    case 'part': return `${w.color}.${{ x: 'width', y: 'height', z: 'depth', min: 'thick', max: 'long' }[w.axis]} ${w.m}`;
    case 'count': return `${w.color}.count ${w.n}`;
    case 'place': return `${w.color}.place ${w.word} ${w.of ?? w.axis}`;
    case 'has': return `${w.color}.has 1`;
    default: return `${w.k}`;
  }
};

export interface Checked { ok: boolean; line: string }
/** What a finished GLB measures, thing by thing. */
export function check(spec: Spec, solids: Solid[], glb: Uint8Array): Checked[] {
  const m = measure(glb), out = judge(m, wantOf(spec)).map((v) => ({ ok: v.ok, line: `${wanted(v.want)} got ${v.got}` })), gap = gaps(m);
  out.push({ ok: gap <= GAP, line: `gap ${GAP} got ${Number(gap.toPrecision(3))}` });
  const at = Float64Array.from(solids.flatMap((s) => { const p = Float32Array.from(s.positions); return s.triangles.flatMap((i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]); }));
  const bad = shape(at, 'object.glb').warnings.filter((w) => w.code !== 'K375');
  out.push({ ok: !bad.length, line: `shape closed got ${bad.length ? bad.map((w) => `${w.code} ${w.msg}`).join('; ') : 'closed'}` });
  return out;
}

/** The first layout that measures right, else the one with the fewest faults; nothing when none could be laid out. */
export function make(spec: Spec, attempts = ATTEMPTS): { glb: Uint8Array; checks: Checked[]; attempt: number } | undefined {
  const start = performance.now();
  let best: { glb: Uint8Array; checks: Checked[]; attempt: number; bad: number } | undefined;
  for (let attempt = 0; attempt < attempts && (attempt === 0 || performance.now() - start < SECONDS * 1000); attempt++) {
    let solids: Solid[];
    try { solids = layout(spec, attempt); } catch { continue; }
    const glb = writeGlb(solids), checks = check(spec, solids, glb), bad = checks.filter((c) => !c.ok).length;
    if (!best || bad < best.bad) best = { glb, checks, attempt, bad };
    if (!bad) break;
  }
  return best;
}

function main(args: string[]): number {
  const at = args.indexOf('--out'), out = at < 0 ? undefined : args[at + 1], files = args.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
  if (files.length !== 1 || files[0].startsWith('--') || !out) { console.error('usage: node scripts/make3d.ts SPEC.json --out DIR'); return 1; }
  let json: unknown;
  try { json = JSON.parse(readFileSync(files[0], 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
    console.log(`E spec 읽을 수 없다(JSON 파일이어야 한다): ${(e as Error).message.split('\n')[0]}`);
    return 1;
  }
  const { spec, errors } = parseSpec(json);
  if (!spec) { for (const e of errors) console.log(`E ${e.field} ${e.why}`); return 1; }
  const moving = spec.parts.findIndex((p) => p.move);
  if (moving >= 0) { console.log(`fail parts[${moving}].move 움직이는 물건은 아직 만들지 못한다`); return 3; }
  const made = make(spec);
  if (!made) { console.log('fail layout 모든 조건을 함께 맞추는 자리를 찾지 못했다'); return 2; }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'object.glb'), made.glb);
  // scene.kiln goes here: sceneOf(size, spec) from ./make3d/scene.ts.
  for (const c of made.checks) console.log(`${c.ok ? 'ok' : 'fail'} ${c.line}`);
  return made.checks.every((c) => c.ok) ? 0 : 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
