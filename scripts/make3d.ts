// node scripts/make3d.ts spec.json --out folder
// Makes object.glb from one spec (bench/compare3d/CONTRACT.ko.md). A wrong spec makes nothing: it is
// said as `E field reason` lines and the exit code is 1.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glb } from './make3d/glb.ts';
import { attempt, impossible } from './make3d/layout.ts';
import type { Plan } from './make3d/layout.ts';
import { readSpec } from './make3d/spec.ts';
import type { Fault, Spec } from './make3d/spec.ts';

/** The spec and its plan, or what is wrong; `short` says what the plan still misses. */
export function planOf(text: string): { spec?: Spec; plan?: Plan; short: string[]; faults: Fault[] } {
  const { spec, faults } = readSpec(text);
  if (!spec) return { short: [], faults };
  const no = impossible(spec);
  if (no.length) return { short: [], faults: no };
  const { plan, wrong } = attempt(spec);
  return { spec, plan, short: wrong, faults: [] };
}

/** Writes object.glb. */
export function writeObject(plan: Plan, out: string): void {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'object.glb'), glb(plan.pieces));
}

export function main(args: string[]): number {
  const o = args.indexOf('--out'), out = o >= 0 ? args[o + 1] : undefined, file = args.find((a, i) => !a.startsWith('--') && (o < 0 || i !== o + 1));
  if (!file || !out) { console.error('usage: node scripts/make3d.ts spec.json --out folder'); return 2; }
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch (e) { console.log(`E spec 읽을 수 없다: ${(e as Error).message}`); return 1; }
  const { plan, short, faults } = planOf(text);
  if (!plan) { for (const f of faults) console.log(`E ${f.field} ${f.why}`); return 1; }
  for (const s of short) console.error(`warning: not met: ${s}`);
  writeObject(plan, out);
  console.log(`object.glb ${plan.pieces.length} pieces, ${plan.movers.length} moving`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
