// How many planted bugs each checker catches (README.ko.md). Games come from examples/ and
// templates/, one bug in each copy (mutants.ts), and every checker runs on every copy.
//   node proof/mutation/measure.ts                 the table, and the bugs nothing caught
//     --json FILE    the numbers for the evidence record (scripts/evidence.ts --mutation)
//     --seed S       which mutants (default 1); --per N of each kind (default 8)
//     --kind K       only that kind; --list also says who caught each mutant
//     --slow         the dozen that took longest, and in which checker
//     --images       draws each picture scripts/images.ts takes of an example as well (needs the browser)
// The same seed gives the same answers on every machine; only the times differ.
// exit 1 when a right game is not as the checkers want it, so there is nothing to compare with.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { CHECKERS, EFFORT, type Checker, type Job, type Said } from './checkers.ts';
import { KINDS, games, mutants, type Game, type Mutant } from './mutants.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), args = process.argv.slice(2);
const opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const seed = +(opt('--seed') ?? 1), per = +(opt('--per') ?? 8), json = opt('--json'), only = opt('--kind');
/** A checker that has not answered by then never will: a loop without end in the mutant (the slowest takes a few seconds). */
const HANG_MS = 90_000;

interface Run { game: Game; scene: string; m?: Mutant; dir: string; said: Map<string, string[] | null>; ms: number; took: Record<string, number> }
const t0 = performance.now(), tmp = mkdtempSync(join(tmpdir(), 'kiln-mutation-'));
const all = games(ROOT), list = mutants(all, seed, per).filter((m) => !only || m.kind === only);
const runs: Run[] = [];
const add = (game: Game, scene: string, m?: Mutant): void => void runs.push({ game, scene, m, dir: join(tmp, String(runs.length)), said: new Map(), ms: 0, took: {} });
for (const m of list) if (!runs.some((r) => !r.m && r.game === m.game && r.scene === m.scene)) add(m.game, m.scene);
for (const m of list) add(m.game, m.scene, m);

/** The checkers that only play the scene. Play reads no picture or sound, and a mesh only for a rigid body's
 *  shape: a mutant of such a file plays as the right game does, so its answers are the right game's. */
const PLAYERS: Checker[] = ['solve', 'fuzz', 'synctest', 'playtest'];
const same = (r: Run): boolean => !!r.m && Object.keys(r.m.put).every((f) => /\.(svg|png|wav)$/.test(f) || (/\.(glb|gltf|obj|bin)$/.test(f) && !/^ {2}rigid\b/m.test(readFileSync(join(r.game.from, r.scene), 'utf8'))));

function write(r: Run): void {
  mkdirSync(r.dir, { recursive: true });
  for (const f of r.game.files) if (r.m?.put[f] === undefined) copyFileSync(join(r.game.from, f), join(r.dir, f));
  for (const [f, text] of Object.entries({ ...r.game.add, ...r.m?.put })) if (text !== null) writeFileSync(join(r.dir, f), text);
}

const spent = Object.fromEntries(CHECKERS.map((c) => [c, 0])) as Record<Checker, number>;
let next = 0, hangs = 0;
/** One thread, a game at a time; a checker that hangs is ended with its thread, and a new one goes on after it. */
const lane = async (): Promise<void> => {
  const start = (): Worker => new Worker(new URL('./checkers.ts', import.meta.url), { execArgv: ['--no-warnings'] });
  let w = start();
  while (next < runs.length) {
    const n = next++, r = runs[n];
    write(r);
    const skip = same(r) ? PLAYERS : [];
    for (;;) {
      const done = await new Promise<boolean>((resolve, reject) => {
        let timer = setTimeout(() => resolve(false), HANG_MS);
        w.removeAllListeners();
        w.on('error', reject);
        w.on('message', (s: Said) => {
          clearTimeout(timer);
          if (!s.checker) return resolve(true);
          r.said.set(s.checker, s.signals); r.ms += s.ms; r.took[s.checker] = s.ms; spent[s.checker] += s.ms;
          timer = setTimeout(() => resolve(false), HANG_MS);
        });
        w.postMessage({ n, dir: r.dir, scene: r.scene, skip: [...skip, ...r.said.keys()] as Checker[] } satisfies Job);
      });
      if (done) break;
      await w.terminate();
      hangs++;
      r.said.set(CHECKERS.find((c) => !r.said.has(c) && !skip.includes(c))!, ['hangs']);
      w = start();
    }
    if (!args.includes('--images')) rmSync(r.dir, { recursive: true, force: true });
  }
  await w.terminate();
};
await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, lane));
const checked = performance.now();
if (args.includes('--images')) await (await import('./pictures.ts')).pictures(runs, ROOT);
rmSync(tmp, { recursive: true, force: true });

for (const r of runs) if (same(r)) for (const c of PLAYERS) r.said.set(c, runs.find((b) => !b.m && b.game === r.game && b.scene === r.scene)!.said.get(c)!);

// What each checker says of the right game: only what is new counts. One that fails there (a level
// too long to solve in these states) has nothing to say of its mutants.
const names: string[] = [...CHECKERS, ...(args.includes('--images') ? ['images'] : [])];
const baseOf = (r: Run): Run => runs.find((b) => !b.m && b.game === r.game && b.scene === r.scene)!;
type Verdict = 'caught' | 'missed' | 'n/a';
const verdict = (r: Run, c: string): Verdict => {
  const now = r.said.get(c), was = baseOf(r).said.get(c);
  if (now == null || was == null || was.some((s) => /^(exit|threw|hangs|nothing)/.test(s))) return 'n/a';
  return now.some((s) => !was.includes(s)) || (c === 'hashes' && now[0] !== was[0]) ? 'caught' : 'missed';
};
const bad = runs.filter((r) => !r.m).flatMap((r) => ['check', 'test', 'done', 'synctest'].filter((c) => r.said.get(c)?.some((s) => /^(exit|threw|hangs)/.test(s))).map((c) => `${r.game.name} ${r.scene}: ${c} fails on the right game (${r.said.get(c)!.join(', ')})`));

const RECORD = ['hashes', 'images'];
const rows = runs.filter((r) => r.m).map((r) => ({ m: r.m!, v: Object.fromEntries(names.map((c) => [c, verdict(r, c)])) as Record<string, Verdict> }));
const by = (r: (typeof rows)[number]): string[] => names.filter((c) => r.v[c] === 'caught');
const live = (r: (typeof rows)[number]): boolean => by(r).some((c) => !RECORD.includes(c));
const count = (rs: typeof rows, c: string): { caught: number; of: number } => ({ caught: rs.filter((r) => r.v[c] === 'caught').length, of: rs.filter((r) => r.v[c] !== 'n/a').length });
const kinds = Object.keys(KINDS).filter((k) => rows.some((r) => r.m.kind === k));
const pct = (a: number, b: number): string => (b ? `${Math.round((100 * a) / b)}%` : '-');

console.log(`${rows.length} mutants of ${kinds.length} kinds in ${new Set(rows.map((r) => r.m.game.name)).size} games, seed ${seed}\n`);
console.log('| checker | caught | of all | asked | of asked | only this one | thread s |\n|---|---|---|---|---|---|---|');
for (const c of names) {
  const n = count(rows, c), alone = rows.filter((r) => { const b = by(r).filter((x) => x !== 'done' || c === 'done'); return b.length === 1 && b[0] === c; }).length;
  console.log(`| ${c} | ${n.caught} | ${pct(n.caught, rows.length)} | ${n.of} | ${pct(n.caught, n.of)} | ${alone} | ${c in spent ? (spent[c as Checker] / 1000).toFixed(1) : '-'} |`);
}
console.log(`| any, without a record | ${rows.filter(live).length} | ${pct(rows.filter(live).length, rows.length)} | | | | |\n| any | ${rows.filter((r) => by(r).length).length} | ${pct(rows.filter((r) => by(r).length).length, rows.length)} | | | | |`);
console.log(`\n| kind | n | ${names.join(' | ')} | any, without a record | any |\n|---|---|${names.map(() => '---|').join('')}---|---|`);
for (const k of kinds) { const rs = rows.filter((r) => r.m.kind === k); console.log(`| ${k} | ${rs.length} | ${names.map((c) => { const n = count(rs, c); return n.of ? `${n.caught}${n.of < rs.length ? `/${n.of}` : ''}` : '-'; }).join(' | ')} | ${rs.filter(live).length} | ${rs.filter((r) => by(r).length).length} |`); }
const say = (r: (typeof rows)[number]): string => `${r.m.id} ${r.m.game.name}: ${r.m.what}`;
const missed = rows.filter((r) => !by(r).length), onlyRecord = rows.filter((r) => by(r).length && !live(r));
console.log(`\ncaught by nothing (${missed.length}):\n${missed.map((r) => `  ${say(r)}`).join('\n')}\n\ncaught only by a record of the right game (${onlyRecord.length}):\n${onlyRecord.map((r) => `  ${say(r)} [${by(r).join(',')}]`).join('\n')}`);
if (args.includes('--list')) console.log(`\nwho caught what:\n${rows.map((r) => `  ${say(r)} [${by(r).join(',') || 'nothing'}]`).join('\n')}`);

// The digest is of the browser-free verdicts alone, so it is the same with and without --images.
const digest = createHash('sha256').update(rows.map((r) => `${r.m.id} ${r.m.game.name} ${r.m.what} ${CHECKERS.map((c) => r.v[c]).join(' ')}`).join('\n')).digest('hex');
console.log(`\ndigest ${digest}\nseconds ${((performance.now() - t0) / 1000).toFixed(1)} (checkers ${((checked - t0) / 1000).toFixed(1)}), slowest mutant ${(Math.max(...runs.map((r) => r.ms)) / 1000).toFixed(1)} s, hangs ${hangs}`);
for (const b of bad) console.log(`E ${b}`);
if (args.includes('--slow')) console.log([...runs].sort((a, b) => b.ms - a.ms).slice(0, 12).map((r) => `slow ${(r.ms / 1000).toFixed(1)} s ${r.m?.id ?? 'right game'} ${r.game.name}: ${Object.entries(r.took).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, v]) => `${c} ${(v / 1000).toFixed(1)}`).join(', ')}`).join('\n'));
if (json) {
  const part = (rs: typeof rows): Record<string, { caught: number; of: number }> => Object.fromEntries(CHECKERS.map((c) => [c, count(rs, c)]));
  writeFileSync(json, JSON.stringify({ kilnMutation: 1, seed, per, effort: EFFORT, mutants: rows.length, caught: rows.filter((r) => CHECKERS.some((c) => r.v[c] === 'caught')).length, caughtWithoutRecord: rows.filter(live).length, checkers: part(rows), kinds: Object.fromEntries(kinds.map((k) => { const rs = rows.filter((r) => r.m.kind === k); return [k, { mutants: rs.length, caught: Object.fromEntries(CHECKERS.map((c) => [c, count(rs, c).caught])) }]; })), missed: rows.filter((r) => !CHECKERS.some((c) => r.v[c] === 'caught')).map((r) => r.m.id), digest }, null, 1) + '\n');
}
process.exitCode = bad.length ? 1 : 0;
