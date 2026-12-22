// The six questions of CONTRACT.ko.md put to scripts/make3d.ts from the outside: the command is run
// as a judge would run it (only PATH and a home, no network where the system can cut it), its folder is
// moved away, and what is in it is measured. Our own check, not the judge's.
//
//   node bench/compare3d/check.ts practice          the still specs of practice.json, and its wrong ones
//   node bench/compare3d/check.ts own               the specs and the wrong ones of own.ts
//   node bench/compare3d/check.ts random FROM MANY  random specs of these seeds (random.ts)
//     --only ID,ID   --keep FOLDER   --jobs N (default 4)
//
// Question 2 needs the validator: npm ci --prefix tools/gltf-validator. Question 6 is only half
// asked here: the hash is the same twice on this machine; three systems are the judge's to compare.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkMesh, validatorInstalled } from '../../src/meshcheck.ts';
import { read, run } from '../../src/run.ts';
import { AXES, checkSpec, COLORS, type Spec } from '../../scripts/make3d/spec.ts';
import { CONTRACT, measure, piecesOf } from '../../scripts/make3d/measure.ts';
import { BAD, GOOD } from './own.ts';
import { randomSpec } from './random.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)), ONE = 65536;
const args = process.argv.slice(2), flag = (n: string): string | undefined => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; };
const offline = spawnSync('unshare', ['-rn', 'true']).status === 0 ? ['unshare', '-rn'] : [];

interface Ran { code: number | null; text: string; ms: number }
const node = (argv: string[], bare = false): Promise<Ran> => new Promise((done) => {
  const t0 = performance.now(), cmd = [...(bare ? offline : []), process.execPath, ...argv];
  const child = spawn(cmd[0], cmd.slice(1), { cwd: ROOT, env: { PATH: process.env.PATH, HOME: tmpdir() } }), out: Buffer[] = [], kill = setTimeout(() => child.kill('SIGKILL'), 120000);
  child.stdout.on('data', (d) => out.push(d)); child.stderr.on('data', (d) => out.push(d));
  child.on('close', (code) => { clearTimeout(kill); done({ code, text: Buffer.concat(out).toString().trim(), ms: performance.now() - t0 }); });
});

/** The same spec with other numbers and other colors. */
function other(spec: Spec): Spec {
  const by = 1.37, size = (s: object | undefined): object | undefined => s && Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Number(((v as number) * by).toPrecision(4))]));
  return { ...spec, size: size(spec.size), parts: spec.parts.map((p) => ({ ...p, color: COLORS[(COLORS.indexOf(p.color) + 4) % COLORS.length], ...(p.size ? { size: size(p.size) } : {}) })) } as Spec;
}

/** One spec through the command: what is wrong, by question. */
async function ask(raw: Spec, keep?: string): Promise<{ wrong: string[]; ms: number }> {
  const home = mkdtempSync(join(tmpdir(), 'make3d-')), at = join(home, 'out'), moved = join(home, 'moved'), wrong: string[] = [];
  try {
    mkdirSync(at); writeFileSync(join(home, 'spec.json'), JSON.stringify(raw));
    const made = await node(['scripts/make3d.ts', join(home, 'spec.json'), '--out', at], true);
    if (made.code !== 0) return { wrong: [`1 exit ${made.code}: ${made.text.slice(0, 300)}`], ms: made.ms };
    renameSync(at, moved);
    const file = join(moved, 'scene.kiln'), text = readFileSync(file, 'utf8'), glbs = readdirSync(moved).filter((f) => f.endsWith('.glb'));
    for (const g of glbs) {
      const m = await checkMesh(new Uint8Array(readFileSync(join(moved, g))), g, async () => { throw new Error('a file of its own'); });
      for (const d of [...m.errors, ...m.warnings]) if (d.code !== 'K375') wrong.push(`${/K37[78]/.test(d.code) ? 2 : 3} ${g} ${d.code} ${d.msg}`);
    }
    const check = await node(['src/cli.ts', 'check', file]);
    if (check.code !== 0 || !/warnings=0\b/.test(check.text)) wrong.push(`3 ${check.text.slice(0, 300)}`);
    const spec = checkSpec(JSON.parse(JSON.stringify(raw))).spec!, pieces = piecesOf(new Uint8Array(readFileSync(join(moved, 'object.glb'))));
    for (const w of measure(spec, pieces, CONTRACT)) wrong.push(`${/do not touch/.test(w) ? 3 : 4} ${w}`);
    wrong.push(...(await scene(text, file, pieces)).map((w) => `5 ${w}`));
    if (keep) { rmSync(keep, { recursive: true, force: true }); cpSync(moved, keep, { recursive: true }); writeFileSync(join(keep, 'spec.json'), JSON.stringify(raw)); }
    return { wrong, ms: made.ms };
  } finally { rmSync(home, { recursive: true, force: true }); }
}

async function scene(text: string, file: string, pieces: ReturnType<typeof piecesOf>): Promise<string[]> {
  const out: string[] = [], w = read(text, file).world, id = (n: string): number | undefined => w.ids.get(n);
  const box = (n: string): { lo: number[]; size: number[] } => { const p = w.get(id(n)!, 'pos')!, b = w.get(id(n)!, 'box')!; return { lo: [p.x, p.y, p.z].map((v) => (v as number) / ONE), size: [b.w, b.h, b.d].map((v) => (v as number) / ONE) }; };
  for (const n of ['player', 'object', 'goal']) if (id(n) === undefined) return [`no ${n}`];
  if (!w.has(id('player')!, 'ctrl')) out.push('player has no ctrl');
  const player = box('player'), object = box('object'), goal = box('goal');
  const size = [0, 1, 2].map((a) => Math.max(...pieces.map((p) => p.hi[a])) - Math.min(...pieces.map((p) => p.lo[a])));
  size.forEach((s, a) => { if (Math.abs(object.size[a] - s) > 0.05 * s) out.push(`object's box is ${object.size[a]} along ${AXES[a]}, its GLB ${s}`); });
  if (player.lo[0] + player.size[0] > object.lo[0]) out.push('player does not start on the left');
  if (goal.lo[0] + goal.size[0] / 2 <= object.lo[0] + object.size[0] / 2) out.push('goal is not on the right');
  const n = Number(/^expect reach player goal by (\d+)$/m.exec(text)?.[1]);
  if (!(n <= 1800)) out.push('no expect reach by 1800 or less');
  // The way walked: with the keys given, and with the object there or only drawn.
  const walk = (scene: string, input: string): { x: number; ok: boolean; hash: string } => {
    const r = run(scene, { input, file, ticks: n }), p = r.world.get(r.world.ids.get('player')!, 'pos')!;
    return { x: (p.x as number) / ONE, ok: r.ok, hash: r.hash };
  };
  const ghost = text.replace(/(\nentity object\n(?: .*\n)*?)  solid\n/, '$1');
  if (ghost === text) out.push('object is not solid');
  if (walk(text, '').ok) out.push('the goal is reached with no key');
  const right = walk(text, '0 right down\n'), free = walk(ghost, '0 right down\n');
  if (right.ok || !(right.x + player.size[0] <= object.lo[0] + 0.02) || free.x <= right.x + 0.1) out.push(`right alone is not stopped: x=${right.x}, without the object ${free.x}`);
  const answer = join(file, '..', 'answer.input'), solve = await node(['src/cli.ts', 'solve', file, '--out', answer, '--budget', '60']);
  if (solve.code !== 0) return [...out, `solve: ${solve.text.slice(0, 200)}`];
  const input = readFileSync(answer, 'utf8'), a = walk(text, input), b = walk(text, input);
  if (!a.ok) out.push('the answer of solve does not pass');
  if (a.hash !== b.hash) out.push('the same input gives two hashes');
  return out;
}

interface Case { id: string; spec: Spec; alt: Spec; name: string }
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
let cases: Case[] = [], bad: { id: string; spec: unknown; fields: string[] }[] = [];
if (args[0] === 'practice') {
  const p = JSON.parse(readFileSync(join(ROOT, 'bench/compare3d/practice.json'), 'utf8'));
  cases = p.words.filter((c: any) => c.id.startsWith('p1')).map((c: any) => ({ id: c.id, spec: c.spec, alt: c.alt, name: c.other }));
  bad = p.bad;
} else if (args[0] === 'own') {
  cases = GOOD.map((s, i) => ({ id: `own-${i + 1}`, spec: plain(s), alt: other(plain(s)), name: 'thing' }));
  bad = BAD.map((b, i) => ({ id: `own-x${i + 1}`, ...b }));
} else if (args[0] === 'random') {
  const from = Number(args[1]), many = Number(args[2]);
  cases = Array.from({ length: many }, (_, i) => { const s = plain(randomSpec(from + i)); return { id: `random-${from + i}`, spec: s, alt: other(s), name: 'thing' }; });
} else { console.error('usage: node bench/compare3d/check.ts practice|own|random FROM MANY [--only ID,ID] [--keep FOLDER] [--jobs N]'); process.exit(2); }
const only = flag('--only')?.split(','), keep = flag('--keep');
if (only) { cases = cases.filter((c) => only.includes(c.id)); bad = bad.filter((c) => only.includes(c.id)); }
if (!validatorInstalled()) console.log('the glTF-Validator is not installed: question 2 is not asked, and every GLB is warned of (npm ci --prefix tools/gltf-validator)');

let passed = 0, slowest = 0, sorted = 0, renamed = 0;
const jobs: (() => Promise<void>)[] = [
  ...cases.map((c) => async (): Promise<void> => {
    const got = [];
    for (const [k, s] of [['spec', c.spec], ['alt', c.alt], ['name', { ...c.spec, name: c.name }]] as const) got.push({ k, ...(await ask(s, keep && k !== 'name' ? join(keep, `${c.id}-${k}`) : undefined)) });
    const ms = Math.max(...got.map((g) => g.ms)), ok = !got[0].wrong.length && !got[1].wrong.length;
    slowest = Math.max(slowest, ms); if (ok) passed++; if (!got[2].wrong.length) renamed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.id} ${c.spec.name} ${(ms / 1000).toFixed(1)}s${got.flatMap((g) => g.wrong.slice(0, 4).map((w) => `\n       ${g.k}: ${w}`)).join('')}`);
  }),
  ...bad.map((b) => async (): Promise<void> => {
    const home = mkdtempSync(join(tmpdir(), 'make3d-')); mkdirSync(join(home, 'out')); writeFileSync(join(home, 'spec.json'), JSON.stringify(b.spec));
    const r = await node(['scripts/make3d.ts', join(home, 'spec.json'), '--out', join(home, 'out')], true), said = [...r.text.matchAll(/^E (\S+) \S/gm)].map((m) => m[1]);
    const ok = r.code !== 0 && !readdirSync(join(home, 'out')).length && said.length > 0 && said.every((f) => b.fields.includes(f));
    rmSync(home, { recursive: true, force: true });
    if (ok) sorted++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${b.id} wrong spec, exit ${r.code}: ${r.text.split('\n')[0]}`);
  }),
];
await Promise.all(Array.from({ length: Number(flag('--jobs') ?? 4) }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j(); }));
console.log(`${passed}/${cases.length} specs pass with both sets of numbers, ${renamed}/${cases.length} under another name, ${sorted}/${bad.length} wrong specs said, slowest ${(slowest / 1000).toFixed(1)} s${offline.length ? ', network cut' : ''}`);
process.exitCode = passed === cases.length && sorted === bad.length ? 0 : 1;
