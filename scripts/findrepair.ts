// Writes bench/find/repair: games whose checks a change broke, for `find --fix` to repair
// (scripts/findbench.ts repair reads them). Same cases on every machine.
//
// Two sources, both change requests in the corpus's vocabulary (tests/corpusgen.ts):
//   corpus  the corpus's own change requests on examples/ that break a check with the recorded input
//           (a renamed button the input taps, a removed goal, a rule that cannot fire in time)
//   value   its `value` kind (one number of the game changed) made strong enough to break: on each
//           example that passes with its input, the first of ctrl speed, ctrl jump, gravity, pace
//           speed and timer seconds whose mildest change (times 1.25, 0.8, 1.5, 0.67, 2, 0.5)
//           makes `test` fail: the smallest tweak that breaks a check, as an agent's tweaks are
// Each case is NAME.kiln, NAME.input and NAME.json: what broke it and the lines the fix must keep
// (the lines the change wrote: the change that was asked for stays).
//
//   node scripts/findrepair.ts [--check]   --check: say whether the files on disk are these
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { corpus } from '../tests/corpusgen.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EX = join(ROOT, 'examples'), OUT = join(ROOT, 'bench/find/repair');

interface Made { name: string; scene: string; input: string; meta: { broke: string; keep: number[]; from: string } }

const passes = async (scene: string, input: string, dir: string): Promise<boolean> => {
  // scene text with a path beside the examples (their scripts resolve there); nothing is written
  return /^ok /m.test((await command('test', { file: join(dir, '__probe.kiln'), scene, input, inputFile: '__probe.input' })).text);
};
/** The lines of `after` (1-based) that are not lines of `before`: what the change wrote. */
const wrote = (before: string, after: string): number[] => {
  const was = new Set(before.split('\n'));
  return after.split('\n').map((l, i) => (was.has(l) ? 0 : i + 1)).filter(Boolean);
};

async function make(): Promise<Made[]> {
  const out: Made[] = [];
  // the examples run where their scripts and files are
  const all = corpus(), byName = new Map(all.map((c) => [c.name, c]));
  for (const c of all.filter((x) => x.change && x.input && x.file)) {
    const base = byName.get(c.base!)!;
    if (!(await passes(base.scene, c.input!, EX)) || (await passes(c.scene, c.input!, EX))) continue;
    out.push({ name: `corpus-${basename(c.file!, '.kiln')}-${c.change}`, scene: c.scene, input: c.input!, meta: { broke: `corpus ${c.change}`, keep: wrote(base.scene, c.scene), from: `examples/${basename(c.file!)}` } });
  }
  const knobs: [string, RegExp][] = [['ctrl speed', /^(\s+ctrl\s+)(-?\d+(?:\.\d+)?)/m], ['ctrl jump', /^(\s+ctrl\b.*\bjump=)(-?\d+(?:\.\d+)?)/m], ['gravity', /^(world\b.*\bgravity=-?\d+(?:\.\d+)?,)(-?\d+(?:\.\d+)?)/m],
    ['pace speed', /^(\s+pace\s+\S+\s+\S+\s+\S+\s+)(-?\d+(?:\.\d+)?)/m], ['timer seconds', /^(\s+timer\s+)(-?\d+(?:\.\d+)?)/m]];
  for (const f of readdirSync(EX).filter((x) => x.endsWith('.kiln')).sort()) {
    const inputFile = join(EX, f.replace(/\.kiln$/, '.input'));
    if (!existsSync(inputFile)) continue;
    const scene = readFileSync(join(EX, f), 'utf8'), input = readFileSync(inputFile, 'utf8');
    if (/physics=rapier/.test(scene) || !(await passes(scene, input, EX))) continue;
    let done = false;
    for (const [what, re] of knobs) {
      const m = re.exec(scene);
      if (!m || +m[2] === 0) continue;
      for (const k of [1.25, 0.8, 1.5, 0.67, 2, 0.5]) {
        const v = +(+m[2] * k).toFixed(3), changed = scene.replace(re, `$1${v}`);
        if (await passes(changed, input, EX)) continue;
        out.push({ name: `value-${basename(f, '.kiln')}`, scene: changed, input, meta: { broke: `value: ${what} ${m[2]} -> ${v}`, keep: wrote(scene, changed), from: `examples/${f}` } });
        done = true;
        break;
      }
      if (done) break;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const check = process.argv.includes('--check');
  const made = await make();
  const files = new Map<string, string>();
  for (const m of made) {
    files.set(`${m.name}.kiln`, m.scene);
    files.set(`${m.name}.input`, m.input);
    files.set(`${m.name}.json`, JSON.stringify(m.meta) + '\n');
  }
  if (check) {
    let bad = 0;
    for (const [p, t] of files) if (!existsSync(join(OUT, p)) || readFileSync(join(OUT, p), 'utf8') !== t) { bad++; console.error(`differs: ${p}`); }
    console.log(bad ? `fail findrepair: ${bad} files differ` : `ok findrepair cases=${made.length}`);
    process.exit(bad ? 1 : 0);
  }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  for (const [p, t] of files) writeFileSync(join(OUT, p), t);
  // what the scenes use beside them: scripts, images, models, sounds
  for (const f of readdirSync(EX).filter((x) => !/\.(kiln|input|md)$/.test(x) && x !== 'HASHES')) {
    if ([...files.values()].some((t) => t.includes(f))) copyFileSync(join(EX, f), join(OUT, f));
  }
  console.log(`ok findrepair cases=${made.length} (${made.filter((m) => m.name.startsWith('corpus')).length} corpus, ${made.filter((m) => m.name.startsWith('value')).length} value) in bench/find/repair`);
}
await main();
