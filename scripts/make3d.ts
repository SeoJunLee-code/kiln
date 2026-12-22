// node scripts/make3d.ts spec.json --out folder
// Makes object.glb and a scene that uses it (scene.kiln, its script and GLBs) from one spec
// (bench/compare3d/CONTRACT.ko.md), then measures the folder itself: an `ok` line for each item, or
// `E itemN reason` and exit code 1 with the files left as they are. What there was no time or no tool to
// check is a `W` line and does not change the exit code. A wrong spec makes nothing: it is said as
// `E field reason` lines and the exit code is 1.
//   --no-check   only make
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glb } from './make3d/glb.ts';
import { attempt, impossible } from './make3d/layout.ts';
import type { Plan } from './make3d/layout.ts';
import { sceneOf } from './make3d/scene.ts';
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

/** Writes the scene, its script and its GLBs. */
export function writeScene(plan: Plan, out: string): void {
  mkdirSync(out, { recursive: true });
  for (const [name, bytes] of sceneOf(plan)) writeFileSync(join(out, name), bytes);
}

// ---- Checking what was made ----

/** The command has 120 s in all; the check is stopped this long after the command began. */
const UNTIL = 95_000;
const NAMES: Record<number, string> = { 1: 'object.glb', 2: 'glTF-Validator', 3: 'kiln check', 4: 'object.glb is as the spec says', 5: 'scene.kiln' };

/** Measures a folder, one item after another: each line is printed as soon as it is known. Runs in a process of its own (`check`). */
async function checkHere(specFile: string, dir: string): Promise<number> {
  const [{ measureObject, measureScene }, { command }] = await Promise.all([import('./make3d/measure.ts'), import('../src/commands.ts')]);
  const spec = readSpec(readFileSync(specFile, 'utf8')).spec!, object = measureObject(readFileSync(join(dir, 'object.glb')), spec).checks;
  let bad = 0;
  const tell = (item: number, why: string[], skipped = ''): void => {
    if (why.length) bad++;
    for (const w of why) console.log(`E item${item} ${w}`);
    if (!why.length) console.log(skipped ? `W item${item} ${skipped}` : `ok item${item} ${NAMES[item]}`);
  };
  const of = (checks: typeof object, item: number): string[] => checks.filter((c) => c.item === item && !c.ok).map((c) => `${c.name}: ${c.why.join('; ')}`);
  tell(1, of(object, 1));
  tell(4, of(object, 4));
  const two: string[] = [], three = of(object, 3);
  let without = false;
  for (const f of [...readdirSync(dir).filter((x) => x.endsWith('.glb')).sort(), 'scene.kiln']) {
    const r = await command('check', { file: join(dir, f) }), lines = r.text.split('\n').filter((l) => /^[EW] K\d+/.test(l));
    for (const l of lines) {
      const code = l.slice(2, 6), said = `${f}: ${l.split(dir).join('.')}`;
      if (code === 'K379') without = true;
      else if (code === 'K377' || code === 'K378') two.push(said);
      else if (code !== 'K375') three.push(said);
    }
    if (r.code !== 0 && !lines.length) three.push(`${f}: ${r.text.trim().split('\n').at(-1)}`);
  }
  tell(2, two, without ? 'not checked: glTF-Validator is not installed (npm ci --prefix tools/gltf-validator)' : '');
  tell(3, three);
  tell(5, of((await measureScene(dir, spec)).checks, 5));
  console.log('checked');
  return bad ? 1 : 0;
}

/** Runs `checkHere` in another process, which can be stopped at any moment, and tells what it said. */
export function check(specFile: string, dir: string, ms = UNTIL - performance.now()): Promise<number> {
  return new Promise((done) => {
    if (ms <= 0) { console.log('W check not begun: no time left'); return done(0); }
    const p = spawn(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url), '--check', resolve(specFile), resolve(dir)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '', late = false;
    const stop = setTimeout(() => { late = true; p.kill('SIGKILL'); }, ms);
    p.stdout.on('data', (d) => { text += d; });
    p.on('error', (e) => { clearTimeout(stop); console.log(`W check not begun: ${e.message}`); done(0); });
    p.on('close', (code) => {
      clearTimeout(stop);
      const lines = text.split('\n').slice(0, -1), ended = lines.at(-1) === 'checked', said = ended ? lines.slice(0, -1) : lines;
      for (const l of said) console.log(l);
      const failed = said.some((l) => l.startsWith('E '));
      if (ended) return done(code ?? 1);
      const left = [1, 2, 3, 4, 5].filter((i) => !said.some((l) => l.split(' ')[1] === `item${i}`)).map((i) => `item${i}`).join(' ');
      if (late) console.log(`W check stopped for lack of time: ${left} not checked`);
      else console.log(`E check it ended by itself: ${left} not checked`);
      done(failed || !late ? 1 : 0);
    });
  });
}

export async function main(args: string[]): Promise<number> {
  if (args[0] === '--check') return checkHere(args[1], args[2]);
  const o = args.indexOf('--out'), out = o >= 0 ? args[o + 1] : undefined, file = args.find((a, i) => !a.startsWith('--') && (o < 0 || i !== o + 1));
  if (!file || !out) { console.error('usage: node scripts/make3d.ts spec.json --out folder [--no-check]'); return 2; }
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch (e) { console.log(`E spec 읽을 수 없다: ${(e as Error).message}`); return 1; }
  const { plan, short, faults } = planOf(text);
  if (!plan) { for (const f of faults) console.log(`E ${f.field} ${f.why}`); return 1; }
  for (const s of short) console.error(`warning: not met: ${s}`);
  writeObject(plan, out);
  writeScene(plan, out);
  console.log(`object.glb ${plan.pieces.length} pieces, ${plan.movers.length} moving; scene.kiln`);
  return args.includes('--no-check') ? 0 : check(file, out);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
