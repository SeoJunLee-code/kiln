// One spec file in, a 3D object and a scene that uses it out, checked before it says ok:
//
//   node scripts/make3d.ts SPEC.json --out FOLDER
//
// FOLDER gets object.glb (the whole object), scene.kiln (the scene) and the GLBs the scene draws.
// What a spec may say, and what the files must be, is bench/compare3d/CONTRACT.ko.md. A spec that is
// wrong makes nothing: each field to mend is a line `E field why`, and the exit code is 1.
// scripts/make3d/: spec.ts reads, layout.ts (with lp.ts) places, mesh.ts and build.ts write, verify.ts measures.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './make3d/build.ts';
import { Planner } from './make3d/layout.ts';
import { faults } from './make3d/spec.ts';
import type { Spec } from './make3d/spec.ts';
import { verify } from './make3d/verify.ts';

export async function make3d(text: string, out: string): Promise<{ code: number; lines: string[] }> {
  let spec: Spec;
  try { spec = JSON.parse(text) as Spec; } catch (e) { return { code: 1, lines: [`E (명세) JSON으로 읽을 수 없다: ${(e as Error).message}`, 'fail make3d'] }; }
  const bad = faults(spec);
  if (bad.length) return { code: 1, lines: [...bad, `fail make3d errors=${bad.length}`] };
  const plan = new Planner(spec), l = plan.best();
  // Rules that cannot all hold: the numbers of the spec do not fit each other.
  const broken = l.broken.filter((b) => b.by > 0.03);
  if (broken.length) return { code: 1, lines: [`E ${broken[0].field} 다른 칸과 함께는 맞출 수 없다 (약 ${+(broken[0].by * l.unit).toFixed(3)} m 모자라거나 넘는다)`, 'fail make3d errors=1'] };
  const made = build(spec, plan, l);
  if (!existsSync(out)) mkdirSync(out, { recursive: true });
  for (const [name, data] of made.files) writeFileSync(join(out, name), data);
  const lines: string[] = made.notes.map((n) => `W ${n}`), v = await verify(spec, out);
  lines.push(...v.lines);
  lines.push(v.wrong ? `fail make3d wrong=${v.wrong}` : `ok make3d files=${made.files.size} pieces=${l.pieces.length}`);
  return { code: v.wrong ? 1 : 0, lines };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2), at = args.indexOf('--out'), out = at >= 0 ? args[at + 1] : undefined, file = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  if (!file || !out) { process.stdout.write('usage: node scripts/make3d.ts SPEC.json --out FOLDER\n'); process.exitCode = 2; } else {
    let text: string | undefined;
    try { text = readFileSync(file, 'utf8'); } catch (e) { process.stdout.write(`E ${file} 읽을 수 없다: ${(e as Error).message}\n`); process.exitCode = 1; }
    if (text !== undefined) { const r = await make3d(text, out); process.stdout.write(r.lines.join('\n') + '\n'); process.exitCode = r.code; }
  }
}
