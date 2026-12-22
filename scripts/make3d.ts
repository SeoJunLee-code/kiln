// One spec in words and numbers -> a 3D object (GLB) and a game scene that uses it, checked before it
// is handed over. What goes in and what must come out: bench/compare3d/CONTRACT.ko.md.
//
//   node scripts/make3d.ts SPEC.json --out FOLDER
//
//   scripts/make3d/spec.ts     reads the spec; a wrong one is said field by field (`E field why`), exit 1
//   scripts/make3d/layout.ts   places as linear rules, choices as branches: where every part goes
//   scripts/make3d/shapes.ts   the parts as closed solids, written as a GLB
//   scripts/make3d/measure.ts  measures that GLB's triangles against the spec, as a judge would
//   scripts/make3d/scene.ts    the scene; `kiln check` and `kiln solve` then run on it
//
// A layout that does not measure up is not handed over: the next one is tried. Exit 0 means every
// check here passed; 1, the spec is wrong; 2, the command line is, or no object passed the checks.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkMesh } from '../src/meshcheck.ts';
import { clash, layouts, type Extra } from './make3d/layout.ts';
import { CONTRACT, measure, piecesOf, STRICT } from './make3d/measure.ts';
import { sceneText } from './make3d/scene.ts';
import { draw, glb, plainer } from './make3d/shapes.ts';
import { fmtFault, readSpec, type Color, type Spec } from './make3d/spec.ts';

export interface Made { bytes: Uint8Array; size: number[]; pieces: number; extras: Extra[]; tried: number; strict: boolean }

/** The object for a spec, or what was wrong with the nearest try. */
export async function makeObject(spec: Spec, seconds = 50): Promise<{ made?: Made; problems: string[] }> {
  const began = performance.now(), left = (): number => seconds * 1000 - (performance.now() - began);
  const spare = (['gray', 'brown', 'black', 'white', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'red'] as Color[]).find((c) => !spec.parts.some((p) => p.color === c));
  const one: Extra[] = ['plate', 'back', 'beam', 'post'];
  // First with the spec's own parts alone; then with one more that joins them, then two.
  const stages: { extras: Extra[]; loose: number; grain?: number }[] = [{ extras: [], loose: 0 }, { extras: [], loose: 0, grain: 1.5 }, { extras: [], loose: 0.04 }, { extras: [], loose: 0, grain: 0.2 }];
  if (spare) for (const extras of [...one.map((e) => [e]), ...one.flatMap((e, i) => one.slice(i + 1).map((f) => [e, f]))]) stages.push({ extras, loose: 0 });
  if (spare) for (const e of one) stages.push({ extras: [e], loose: 0.04 });
  let tried = 0, problems = ['no layout keeps the spec'], fair: Made | undefined;
  // A short look at every stage, then a long one at each.
  for (const { extras, loose, grain, nodes, ms } of [...stages.map((s) => ({ ...s, nodes: 300, ms: 1500 })), ...stages.map((s) => ({ ...s, nodes: 6000, ms: 8000 }))]) {
    if (left() <= 0 || (fair && nodes > 300)) break;
    let seen = 0;
    for (const l of layouts(spec, { extras, loose, grain, nodes, until: performance.now() + Math.min(left(), ms) })) {
      for (const plain of plainer(l)) {
        const { bytes, size } = glb(draw(spec, l, spare ?? 'gray', plain), l.long);
        tried++;
        // The quick question first: most tries end there.
        const pieces = piecesOf(bytes), off = measure(spec, pieces), rough = off.length ? measure(spec, pieces, CONTRACT) : [];
        if (tried === 1 || (off.length && off.length < problems.length)) problems = off;
        if (rough.length || (off.length && fair)) continue;
        const mesh = await checkMesh(bytes, 'object.glb', async () => { throw new Error('a file of its own'); });
        // K375 (several pieces) is how an object of parts is; whether they touch is measured below.
        const faults = [...mesh.errors, ...mesh.warnings].filter((d) => d.code !== 'K375' && d.code !== 'K379').map((d) => `${d.code} ${d.msg}`);
        const made: Made = { bytes, size, pieces: pieces.length, extras, tried, strict: true };
        if (faults.length) { problems = faults; continue; }
        if (!off.length) return { made, problems: [] };
        fair = { ...made, strict: false };
      }
      if (++seen >= 25 || left() <= 0) break;
    }
  }
  return fair ? { made: fair, problems: [] } : { problems };
}

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const kiln = (...args: string[]): { code: number | null; text: string } => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 60000 }); return { code: r.status, text: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }; };

export async function main(argv: string[]): Promise<number> {
  const at = argv.indexOf('--out'), out = at >= 0 ? argv[at + 1] : undefined, file = argv.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  if (!file || !out) { console.error('usage: node scripts/make3d.ts SPEC.json --out FOLDER'); return 2; }
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch (e) { console.error(`E spec cannot be read: ${(e as Error).message}`); return 1; }
  const { spec, faults } = readSpec(text);
  if (!spec) { for (const f of faults) console.error(fmtFault(f)); return 1; }
  const moving = spec.parts.findIndex((p) => p.move);
  if (moving >= 0) { console.error(`make3d: parts[${moving}].move is right, but parts that move are not made yet`); return 2; }
  const no = clash(spec, performance.now() + 8000);
  if (no) { console.error(fmtFault(no)); return 1; }

  const { made, problems } = await makeObject(spec);
  if (!made) { console.error(`make3d: no object that keeps the spec was found; the nearest one:\n${problems.map((p) => `  ${p}`).join('\n')}`); return 2; }
  const scene = sceneText('object.glb', made.size), path = join(out, 'scene.kiln');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'object.glb'), made.bytes);
  writeFileSync(path, scene.text);
  console.log(`object.glb ${made.size.map((v) => Number(v.toFixed(4))).join(' x ')} m, ${made.pieces} pieces${made.extras.length ? ` (${made.extras.length} added to join them)` : ''}, measured against the spec: ok${made.strict ? '' : ' (within the contract, not within the tighter check)'}`);
  const check = kiln('check', path);
  if (check.code !== 0 || !/warnings=0\b/.test(check.text)) { console.error(`make3d: kiln check\n${check.text}`); return 2; }
  const solve = kiln('solve', path, '--budget', '30');
  if (solve.code !== 0) { console.error(`make3d: kiln solve\n${solve.text}`); return 2; }
  console.log('scene.kiln check: ok, solve: ok');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
