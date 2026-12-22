// Measures what `node scripts/make3d.ts` makes against bench/compare3d/CONTRACT.ko.md, items 1 to 5
// (6 is the scene's hash on three systems, which CI runs).
//   node scripts/check3d.ts SPEC.json DIR [--json]        a folder already made
//   node scripts/check3d.ts --suite FILE.json [--only ID,ID] [--jobs N] [--keep DIR] [--no-other]
// A suite makes each spec of `words` and its `alt` in new empty folders (PATH and HOME only, 120 s),
// moves them elsewhere and measures them there; an item passes when it does for both (-spec, -alt: that
// one does not). The spec under
// its `other` name is told apart, and so are the wrong specs of `bad`. Item 2 needs
// `npm ci --prefix tools/gltf-validator`. The ruler itself is scripts/make3d/measure.ts.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { measureObject, measureScene } from './make3d/measure.ts';
import type { Check, Spec } from './make3d/measure.ts';

export interface Verdict { items: Record<number, boolean>; fails: string[]; notes: string[] }
interface Word { id: string; spec: Spec; alt: Spec; other: string }
interface Bad { id: string; spec: unknown; fields: string[] }

/** Items 1 to 5 of one folder. */
export async function checkFolder(spec: Spec, dir: string): Promise<Verdict> {
  const items: Record<number, boolean> = { 1: true, 2: true, 3: true, 4: true, 5: true }, fails: string[] = [], notes: string[] = [];
  const fail = (item: number, why: string): void => { items[item] = false; fails.push(`${item} ${why}`); };
  const take = (checks: Check[]): void => { for (const c of checks) if (!c.ok) fail(c.item, `${c.name}: ${c.why.join('; ')}`); };
  const object = join(dir, 'object.glb');
  if (!existsSync(object)) {
    for (const i of [1, 2, 3, 4, 5]) items[i] = false;
    return { items, fails: ['1 there is no object.glb'], notes };
  }
  const o = measureObject(readFileSync(object), spec);
  take(o.checks);
  if (!items[1]) items[3] = items[4] = false;
  // 2 and 3: the engine's own check of every GLB (K377 and K378 are the glTF validator's) and of the scene.
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.glb$/i.test(f)).sort();
  for (const f of [...files, 'scene.kiln']) {
    if (!existsSync(join(dir, f))) { fail(3, `there is no ${f}`); continue; }
    const r = await command('check', { file: join(dir, f) }), glb = f !== 'scene.kiln';
    const lines = r.text.split('\n').filter((l) => /^[EW] K\d+/.test(l));
    for (const l of lines) {
      const code = l.slice(2, 6), said = l.split(dir).join('.');
      if (code === 'K375') continue;
      if (code === 'K377' || code === 'K378' || code === 'K379') { if (glb) fail(2, `${f}: ${said}`); } else fail(3, `${f}: ${said}`);
    }
    if (r.code !== 0 && !lines.length) fail(glb ? 2 : 3, `${f}: ${r.text.trim().split('\n').at(-1)}`);
  }
  const s = await measureScene(dir, spec);
  take(s.checks);
  return { items, fails, notes: [...o.notes, ...s.notes] };
}

interface Ran { code: number | null; text: string; ms: number; late: boolean }
const HERE = fileURLToPath(new URL('.', import.meta.url)), ROOT = resolve(HERE, '..');
/** Runs a script of this folder; `bare`: with PATH and HOME alone. Stopped after `ms`. */
function script(name: string, args: string[], ms: number, bare = false): Promise<Ran> {
  return new Promise((done) => {
    const began = performance.now(), env = bare ? { PATH: process.env.PATH, HOME: process.env.HOME } as NodeJS.ProcessEnv : process.env;
    const p = spawn(process.execPath, [join('scripts', name), ...args], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '', late = false;
    const stop = setTimeout(() => { late = true; p.kill('SIGKILL'); }, ms);
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    p.on('close', (code) => { clearTimeout(stop); done({ code, text, ms: performance.now() - began, late }); });
  });
}

/** Makes one spec in a new empty folder and moves the folder to `to`. */
async function make(spec: unknown, to: string): Promise<Ran> {
  const from = mkdtempSync(join(tmpdir(), 'make3d-')), file = join(from, 'spec.json'), dir = join(from, 'out');
  mkdirSync(dir);
  writeFileSync(file, JSON.stringify(spec));
  const r = await script('make3d.ts', [file, '--out', dir], 120_000, true);
  cpSync(dir, to, { recursive: true });
  writeFileSync(`${to}.json`, JSON.stringify(spec));
  rmSync(from, { recursive: true, force: true });
  return r;
}

async function makeAndCheck(spec: Spec, to: string): Promise<Verdict & { ms: number }> {
  const m = await make(spec, to), none = { 1: false, 2: false, 3: false, 4: false, 5: false };
  if (m.code !== 0) return { items: none, fails: [`1 make3d ${m.late ? 'took over 120 s' : `ended with ${m.code}`}: ${m.text.trim().split('\n').slice(0, 3).join(' | ')}`], notes: [], ms: m.ms };
  // Each folder in a process of its own, so that searches run beside each other and scripts do not meet.
  const r = await script('check3d.ts', [`${to}.json`, to, '--json'], 300_000), line = r.text.split('\n').find((l) => l.startsWith('{"items"'));
  return line ? { ...JSON.parse(line) as Verdict, ms: m.ms } : { items: none, fails: [`the check did not end: ${r.text.trim().slice(-300)}`], notes: [], ms: m.ms };
}

async function suite(file: string, only: string[], jobs: number, keep: string | undefined, others: boolean): Promise<number> {
  const set = JSON.parse(readFileSync(file, 'utf8')) as { set: string; words: Word[]; bad?: Bad[] };
  const mine = (id: string): boolean => !only.length || only.some((o) => id === o || id.startsWith(o));
  const words = set.words.filter((w) => mine(w.id)), bads = (set.bad ?? []).filter((b) => mine(b.id));
  const root = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'check3d-')), got = new Map<string, Verdict & { ms: number }>(), wrong = new Map<string, string>();
  mkdirSync(root, { recursive: true });
  const tasks: (() => Promise<void>)[] = [];
  for (const w of words) for (const [as, spec] of [['spec', w.spec], ['alt', w.alt], ...(others ? [['other', { ...w.spec, name: w.other }]] : [])] as [string, Spec][]) {
    tasks.push(async () => void got.set(`${w.id}.${as}`, await makeAndCheck(spec, join(root, `${w.id}.${as}`))));
  }
  for (const b of bads) tasks.push(async () => {
    const to = join(root, b.id), m = await make(b.spec, to), said = m.text.split('\n').flatMap((l) => /^E (\S+) \S/.exec(l)?.[1] ?? []), why: string[] = [];
    if (m.code === 0) why.push('it ended with 0');
    if (m.late) why.push('it took over 120 s');
    if (existsSync(join(to, 'object.glb'))) why.push('it made object.glb');
    if (!said.length) why.push('no line E FIELD REASON');
    for (const s of said) if (!b.fields.includes(s)) why.push(`it names ${s}, not ${b.fields.join(' or ')}`);
    wrong.set(b.id, why.join('; '));
  });
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, tasks.length) }, async () => { while (next < tasks.length) await tasks[next++](); }));

  const NUMS = [1, 2, 3, 4, 5], cell = (a: boolean, b: boolean): string => (a && b ? 'ok' : a ? '-alt' : b ? '-spec' : 'FAIL');
  console.log(`${'id'.padEnd(8)}${NUMS.map((i) => String(i).padEnd(6)).join('')}${others ? 'other ' : ''}s     name`);
  const sum = NUMS.map(() => 0);
  let full = 0;
  for (const w of words) {
    const a = got.get(`${w.id}.spec`)!, b = got.get(`${w.id}.alt`)!, o = got.get(`${w.id}.other`), cells = NUMS.map((i) => cell(a.items[i], b.items[i]));
    cells.forEach((c, i) => { if (c === 'ok') sum[i]++; });
    if (cells.every((c) => c === 'ok')) full++;
    const oth = o ? NUMS.filter((i) => !o.items[i]).join('') : '';
    console.log(`${w.id.padEnd(8)}${cells.map((c) => c.padEnd(6)).join('')}${others ? (oth ? `-${oth}` : 'ok').padEnd(6) : ''}${(Math.max(a.ms, b.ms) / 1000).toFixed(1).padEnd(6)}${w.spec.name}`);
  }
  for (const w of words) for (const as of ['spec', 'alt', 'other']) {
    const v = got.get(`${w.id}.${as}`);
    for (const f of v?.fails ?? []) console.log(`  ${w.id}.${as} ${f}`);
    for (const n of as === 'spec' ? v!.notes : []) console.log(`  ${w.id}.${as} note: ${n}`);
  }
  for (const b of bads) console.log(`${b.id.padEnd(8)}${wrong.get(b.id) ? `FAIL ${wrong.get(b.id)}` : 'ok refused'}`);
  if (keep) console.log(`folders in ${root}`); else rmSync(root, { recursive: true, force: true });
  const refused = bads.filter((b) => !wrong.get(b.id)).length, ok = full === words.length && refused === bads.length;
  const other = others ? ` other=${words.filter((w) => NUMS.every((i) => got.get(`${w.id}.other`)!.items[i])).length}/${words.length}` : '';
  console.log(`${ok ? 'ok' : 'fail'} ${set.set} all=${full}/${words.length} ${NUMS.map((i) => `item${i}=${sum[i - 1]}`).join(' ')}${other} bad=${refused}/${bads.length}`);
  return ok ? 0 : 1;
}

async function main(argv: string[]): Promise<number> {
  const at = (f: string): string | undefined => { const i = argv.indexOf(f); return i < 0 ? undefined : argv[i + 1]; };
  const file = at('--suite');
  if (file) return suite(file, at('--only')?.split(',') ?? [], Number(at('--jobs')) || availableParallelism(), at('--keep'), !argv.includes('--no-other'));
  const [spec, dir] = argv.filter((a) => !a.startsWith('--'));
  if (!spec || !dir) { console.error('usage: node scripts/check3d.ts SPEC.json DIR | --suite FILE.json [--only ID,ID] [--jobs N] [--keep DIR] [--no-other]'); return 2; }
  const v = await checkFolder(JSON.parse(readFileSync(spec, 'utf8')) as Spec, resolve(dir)), ok = Object.values(v.items).every(Boolean);
  if (argv.includes('--json')) console.log(JSON.stringify(v));
  else {
    for (const f of v.fails) console.log(`FAIL ${f}`);
    for (const n of v.notes) console.log(`note ${n}`);
    console.log(`${ok ? 'ok' : 'fail'} ${relative(process.cwd(), dir) || basename(dir)} ${Object.entries(v.items).map(([i, p]) => `${i}=${p ? 'ok' : 'FAIL'}`).join(' ')}`);
  }
  return ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
