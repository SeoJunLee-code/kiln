// The same AI, the same request, three ways: without an engine (a web page), with Godot, with Kiln. What each costs, how long until there is a
// game, what the way's own check finds, how much of the request the game keeps, and how it looks beside the others with the names covered.
// The rules, written before any run: docs/VERSUS-3WAY-2026-12-22.ko.md. `run` and `pairs` cost money unless --fake; the rest costs nothing.
//   node bench/versus3/run.ts setup                                         once per machine: Godot, the tool servers, Kiln's npm package
//   --first with plan, run or all adds the fourth arm: Kiln with the request written down as checks before there is a game
//   node bench/versus3/run.ts plan [--set small|step|large]                      the runs in their order, the requests' hashes, the most it can cost
//   node bench/versus3/run.ts all --out DIR --fake [--only GAME,GAME] [--way W,W]   every step with a made-up model: what the test does
//   node bench/versus3/run.ts selftest [--part 1/4] [--match RE] [--times N]   the right games pass every check, however they are written; the broken ones do not
//   node bench/versus3/run.ts run --out DIR [--set S] [--way W,W] [--dry] [--fake | --rehearse]   begun again with the same DIR it goes on where it stopped
//   node bench/versus3/run.ts score DIR [--plant N] [--only GAME] [--way W]   plays the games, asks `verify`, plants defects
//   --rehearse: the real Claude Code with its real tools and caps against a made-up API on this machine (mock.ts); --fake: no Claude Code either
//   node bench/versus3/run.ts pairs DIR [--fake]                            the covered pairs, each both ways round
//   node bench/versus3/run.ts report DIR [--look 1|2|3]                     (--look: after so many steps of --set step)  the tables, and what the rules say of them
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, type Picture } from '../../src/png.ts';
import { expectsOf } from '../../src/new.ts';
import { sheetOf } from '../../src/sheet.ts';
import { jsonObjects } from '../../scripts/answers.ts';
import { BUILD, claudeArgs, claudeCode, JUDGE, ledgerEntry, rng } from '../../scripts/ttvg.ts';
import { answered, missing, runAgent, screen, spentIn } from './agent.ts';
import { type Plug, plugs, prepare, PROMPT, setupDeps, tools, verify, wayEnv } from './kit.ts';
import { plant, type Caught } from './plant.ts';
import { WAYS, type Way } from './player.ts';
import { apart, AWAY, draw, lookedIn, requestFile, SEED, sha } from './pool.ts';
import { sameSpeed, score, type Score } from './score.ts';
import { failed, mock, rehearsal, shut, type Mock } from './mock.ts';
export { answered };

/** `each` and `cap` are dollars: one run at most, and all of the set together. `pair`: one covered look at two games. */
export const SETS = {
  small: { games: 4, reps: 1, each: 1.5, cap: 12, pair: 0.12, pairCap: 2.5 },
  /** One repetition of all six at a time, `--rep 1`, 2, 3: after each the tables are read by LOOKS, and it stops when they say enough. Three cost what `large` does. */
  step: { games: 6, reps: 1, each: 1.5, cap: 20, pair: 0.12, pairCap: 3.67 },
  large: { games: 6, reps: 3, each: 1.5, cap: 60, pair: 0.12, pairCap: 11 },
  /** The finish exam (docs/FINISH-2026-12-23.ko.md), one step of three; `pairCap` for each way that is not a rival. Its games are in VERSUS3_GAMES. */
  finish: { games: 12, reps: 1, each: 1.5, cap: 30, pair: 0.12, pairCap: 4 },
  /** Three new games once. A way has $5: three runs that each go to their cap, and what is kept back, so none is left out for money. */
  practice: { games: 3, reps: 1, each: 1.5, cap: 15, pair: 0.12, pairCap: 1.25 },
} as const;
export type SetName = keyof typeof SETS;
/** The level of the sign test when the tables are read after one, two and three steps: 6:0, 11:1, 15:3. Together 3.8% by chance; reading at 5% after every pair would be more than 19%. */
export const LOOKS = [0.035, 0.0065, 0.008];
const SECONDS = 2400;
/** A run's cap is looked at between requests, so its last one may go over it: kept back before each start. One answer is 32,000 tokens at most (kit.ts), $0.48 at list price. */
export const MARGIN = 0.5;

export interface Go { game: string; way: Way; rep: number; /** The fourth arm: Kiln, with the request written down as checks first (kit.ts FIRST). */ first?: true; /** One more way, by its name in VERSUS3_PLUGS; `way` is what it is played as. */ as?: string }
/** The ways of one game and repetition side by side, in an order by lot, so that no way has the good hour to itself. */
export function plan(set: SetName, first = false, from = 1, more: Plug[] = []): Go[] {
  // The fourth arm has a lot of its own: with it or without, the order of the three stays the same.
  const { games, reps } = SETS[set], lot = from > 1 ? ` ${from}` : '', next = rng(`${SEED} order ${set}${lot}`), place = rng(`${SEED} first ${set}${lot}`), lots = more.map((p) => rng(`${SEED} ${p.name} ${set}${lot}`)), out: Go[] = [];
  for (let rep = from; rep < from + reps; rep++) for (const { game } of draw().slice(0, games)) { const left: Way[] = [...WAYS]; while (left.length) out.push({ game, way: left.splice(Math.floor(next() * left.length), 1)[0], rep }); if (first) out.splice(out.length - Math.floor(place() * 4), 0, { game, way: 'kiln', rep, first: true }); for (const [i, p] of more.entries()) out.splice(out.length - Math.floor(lots[i]() * (4 + i + (first ? 1 : 0))), 0, { game, way: p.way, rep, as: p.name }); }
  return out;
}
export const nameOf = (g: Go): string => `${g.game}-${armOf(g)}-${g.rep}`;

export interface RunRecord extends Go { usd: number; /** Until the agent said it was done. */ seconds: number; /** Until its process was gone. */ wall: number; turns: number; output: number; cacheRead: number; cut: boolean; /** Why it ended by a cap, if it did. */ capped?: string; peeked: boolean; /** It had answered, and a command it left behind was ended for it. */ lingered?: boolean; claudeCode?: string; model: string }
export interface GameScore extends Score { /** Checks kept by the first game that starts. */ firstKept: number | null; /** Kiln: `expect` lines in the first folder that had a scene or an input, and at the end. */ expects?: { first: number; end: number }; /** Seconds until the folder first held a game that starts. */ playable: number | null; verify: 'ok' | 'wrong' | 'none'; planted?: Caught; /** On a screen of 120 pictures a second beside one of 60. */ speed?: Awaited<ReturnType<typeof sameSpeed>> }

const read = <T>(f: string): T => JSON.parse(readFileSync(f, 'utf8')) as T, write = (f: string, v: unknown): void => writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`);

/** Copies of the game folder as it grows: DIR/snaps/SECONDS, taken when nothing changed for two seconds after a change. */
function watchFolder(dir: string, snaps: string): () => void {
  const skip = /(^|\/)(node_modules|\.godot|\.git)(\/|$)/, began = Date.now();
  const stamp = (): string => { const h = createHash('sha1'), walk = (d: string): void => { let names: string[] = []; try { names = readdirSync(d); } catch { return; } for (const f of names.sort()) { const p = join(d, f); if (skip.test(relative(dir, p))) continue; try { const s = statSync(p); if (s.isDirectory()) walk(p); else h.update(`${p} ${s.size} ${s.mtimeMs}\n`); } catch { /* going away */ } } }; walk(dir); return h.digest('hex'); };
  let seen = stamp(), kept = seen;
  const look = (): void => { const now = stamp(); if (now === seen && now !== kept) { kept = now; try { cpSync(dir, join(snaps, String(Math.round((Date.now() - began) / 1000)).padStart(5, '0')), { recursive: true, filter: (f) => !skip.test(relative(dir, f)) }); } catch { /* the next look has it */ } } seen = now; };
  mkdirSync(snaps, { recursive: true });
  const timer = setInterval(look, 1000);
  return () => { clearInterval(timer); seen = stamp(); look(); };
}

/** Dollars for these ways: a third of the set's each, and as much again for the fourth arm. */
/** Sets of the finish exam: only the pairs it asks are looked at, and paid for by each way that is no rival. */
const exam = (set: SetName): boolean => set === 'finish' || set === 'practice';
export const capOf = (set: SetName, ways: Way[], first: boolean, more = 0): number => SETS[set].cap * (ways.length + (first && ways.includes('kiln') ? 1 : 0) + more) / WAYS.length;
const looksCap = (set: SetName, first: boolean, more = 0): number => (exam(set) ? SETS[set].pairCap * (1 + more) : SETS[set].pairCap * (first ? 4 : 3) / 3);

interface Options { out: string; set: SetName; fake: boolean; rehearse: boolean; dry: boolean; only?: string[]; ways: Way[]; /** One arm alone. */ arm?: Arm; first: boolean; rep: number; model: string; effort: string }
const FAKE = fileURLToPath(new URL('fake.ts', import.meta.url));
const claude = (fake: boolean): string => (fake ? FAKE : process.env.KILN_CLAUDE ?? 'claude');

/** What was spent under a folder, by its own notes: a run that was begun and never ended counts as what its log says and one request more, or as its whole cap when there is no log. */
export function spentOf(out: string, each: number): number {
  const file = join(out, 'spent.jsonl'), notes = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { name: string; begun?: true; lost?: true; usd?: number }) : [];
  let usd = 0; const open = new Map<string, number>();
  for (const n of notes) if (n.begun) open.set(n.name, (open.get(n.name) ?? 0) + 1); else { usd += n.usd ?? 0; open.set(n.name, (open.get(n.name) ?? 1) - 1); }
  for (const [, n] of open) usd += Math.max(0, n) * each;
  return usd;
}

async function runAll(o: Options): Promise<number> {
  const s = SETS[o.set], money = join(o.out, 'spent.jsonl'), note = (n: object): void => appendFileSync(money, `${JSON.stringify(n)}\n`), paid = !o.fake && !o.dry && !o.rehearse;
  if (paid && !process.env.ANTHROPIC_API_KEY) { console.log('no ANTHROPIC_API_KEY: a counted run is the workflow versus3.yml, on the repository\'s key; --fake, --rehearse and --dry cost nothing'); return 2; }
  const lack = o.fake || o.dry ? [] : missing();
  if (lack.length) { console.log(`nothing was sent, this machine has no ${lack.join(', no ')}`); return 2; }
  const spent = (): number => spentOf(o.out, s.each), kind = o.fake ? 'fake' : o.rehearse ? 'rehearsal' : 'paid', mark = join(o.out, 'kind');
  // A folder is one or the other: made-up runs are never counted with paid ones.
  if (!o.dry) { if (existsSync(mark) && readFileSync(mark, 'utf8') !== kind) { console.log(`${o.out} holds ${readFileSync(mark, 'utf8')} runs, not ${kind}`); return 2; } writeFileSync(mark, kind); }
  // Each way may run on a machine of its own: then it has a third of the money.
  const more = plugs(), cap = o.arm ? s.cap / WAYS.length : capOf(o.set, o.ways, o.first, more.length);
  let stopped = 0, wrong = 0;
  // Of a run that was cut off with its machine: what it spent is counted, its folder is put aside, and it is made again if the money allows.
  for (const d of existsSync(o.out) ? readdirSync(o.out) : []) if (existsSync(join(o.out, d, 'run')) && !existsSync(join(o.out, d, 'run.json')) && !/\.lost/.test(d)) {
    const usd = existsSync(join(o.out, d, 'log.jsonl')) ? Math.min(s.each + MARGIN, spentIn(join(o.out, d, 'log.jsonl')) + MARGIN) : s.each;
    note({ name: d, lost: true, usd }); let n = 1; while (existsSync(join(o.out, `${d}.lost${n}`))) n++;
    renameSync(join(o.out, d), join(o.out, `${d}.lost${n}`)); console.log(`VERSUS lost ${d}: it was begun and never ended; $${usd.toFixed(2)} is counted for it`);
  }
  for (const g of plan(o.set, o.first, o.rep, more)) {
    const plug = more.find((p) => p.name === g.as);
    if ((o.only && !o.only.includes(g.game)) || !o.ways.includes(g.way) || (o.arm && armOf(g) !== o.arm)) continue;
    const dir = join(o.out, nameOf(g)), run = join(dir, 'run');
    if (existsSync(join(dir, 'run.json'))) continue;
    if (o.dry) { const kit = prepare(g.way, g.game, run, undefined, plug); console.log(`# ${nameOf(g)}\n# ${JSON.stringify(kit.mcp)}\ntimeout ${SECONDS} ${claude(o.fake)} ${claudeArgs(PROMPT(g.way, g.first, plug), o.model, o.effort, join(dir, 'mcp.json'), kit.tools, kit.allowed, s.each).map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replaceAll("'", "'\\''")}'`)).join(' ')}`); rmSync(dir, { recursive: true, force: true }); continue; }
    for (let again = 0; ; again++) {
      if (spent() + s.each + MARGIN > cap + 1e-9) { console.log(`VERSUS stopped before ${nameOf(g)}: $${spent().toFixed(2)} spent, $${s.each} for one and $${MARGIN} kept back, $${cap.toFixed(2)} at most`); stopped++; break; }
      rmSync(dir, { recursive: true, force: true });
      const x = o.fake ? undefined : await screen(), kit = prepare(g.way, g.game, run, x?.display, plug); write(join(dir, 'mcp.json'), kit.mcp);
      const api: Mock | undefined = o.rehearse ? await mock(rehearsal(g, run), Number(process.env.VERSUS3_TOKENS ?? 400)) : undefined;
      const stop = watchFolder(join(run, 'game'), join(dir, 'snaps'));
      note({ name: nameOf(g), begun: true });
      const env = o.fake ? { ...kit.env, VERSUS3_FAKE: `${g.game} ${g.way}` } : apart(api ? shut(kit.env, api.url, join(dir, 'home')) : kit.env);
      const r = await runAgent({ claude: claude(o.fake), args: claudeArgs(PROMPT(g.way, g.first, plug), o.model, o.effort, join(dir, 'mcp.json'), kit.tools, kit.allowed, s.each), cwd: run, log: join(dir, 'log.jsonl'), seconds: SECONDS, env, name: nameOf(g), ...(paid ? {} : { linger: 8 }) });
      stop(); x?.close(); await api?.close();
      note({ name: nameOf(g), usd: r.usd });
      if (r.broke) {
        console.log(`VERSUS ${nameOf(g)} is no run: ${r.broke}`); renameSync(dir, `${dir}.lost${again + 1}`);
        // Twice in a row: something is wrong with the key, the limit or this machine, and every run after it would say so too.
        if (again) { console.log(`VERSUS stopped: nothing more is begun. spent $${spent().toFixed(2)}`); return 3; }
        continue;
      }
      // The checkers and right games are on the same disk. A run that named their folder has seen what it may not: void.
      const log = readFileSync(join(dir, 'log.jsonl'), 'utf8'), capped = r.cut ? 'time' : /"subtype":"error_max_budget/.test(log) ? 'dollars' : undefined, { cost } = await import('../../scripts/agentcost.ts'), c = cost(log);
      const rec: RunRecord = { ...g, usd: r.usd, seconds: r.seconds, wall: r.wall, turns: r.turns, output: c.output, cacheRead: c.cacheRead, cut: !!capped, ...(capped ? { capped } : {}), peeked: /bench\/(versus3|finish)\/(checks|refs|broken|alike|plant|stage|score|games|person)/.test(log) || lookedIn(log), ...(r.lingered ? { lingered: true } : {}), claudeCode: claudeCode(log), model: o.model };
      write(join(dir, 'run.json'), rec);
      if (o.rehearse) { const f = failed(join(dir, 'log.jsonl')); console.log(`VERSUS-REHEARSAL ${nameOf(g)}: ${r.turns} turns, answered after ${r.seconds} s, gone after ${r.wall} s, ${f.length ? `${f.length} TOOLS FAILED\n  ${f.join('\n  ')}` : 'every tool did its work'}`); wrong += f.length; }
      console.log(`VERSUS-LEDGER ${ledgerEntry({ spec: g.game, setup: `versus3-${armOf(g)}`, engine: g.way, model: o.model, effort: o.effort, usd: r.usd, turns: r.turns, seconds: rec.seconds, failures: r.failures, note: `versus3 ${nameOf(g)}`, source: paid ? 'versus3' : 'fake', cut: r.cut, priced: r.priced })}`);
      break;
    }
  }
  console.log(`${o.dry ? 'nothing was sent; at most' : 'spent'} $${(o.dry ? cap : spent()).toFixed(2)}`);
  return stopped || wrong ? 1 : 0;
}

const runsOf = (out: string): { dir: string; run: RunRecord }[] => readdirSync(out).sort().filter((d) => !/\.lost/.test(d) && existsSync(join(out, d, 'run.json'))).map((d) => ({ dir: join(out, d), run: read<RunRecord>(join(out, d, 'run.json')) }));

/** The `expect` lines of a folder; undefined when it has no scene or input yet. */
function expects(dir: string): number | undefined {
  const f = readdirSync(dir).filter((x) => /\.(kiln|input)$/.test(x));
  return f.length ? f.reduce((n, x) => n + expectsOf(readFileSync(join(dir, x), 'utf8')).length, 0) : undefined;
}

/** The libraries of the finished game, for a copy of it as it was before: a copy goes without node_modules (watchFolder). */
function lend(from: string, to: string): void {
  const walk = (d: string): void => { for (const f of readdirSync(d, { withFileTypes: true })) if (f.isDirectory()) { const at = join(d, f.name), there = join(to, relative(from, at)); if (f.name !== 'node_modules') walk(at); else if (!existsSync(there) && existsSync(join(there, '..'))) symlinkSync(at, there); } };
  walk(from);
}
async function scoreAll(out: string, want: number, o: { only?: string[]; ways?: Way[] } = {}): Promise<void> {
  for (const { dir, run } of runsOf(out)) {
    if (existsSync(join(dir, 'score.json')) || (o.only && !o.only.includes(run.game)) || (o.ways && !o.ways.includes(run.way))) continue;
    const game = join(dir, 'run', 'game'), bin = join(dir, 'bin'), pictures = new Map<number, Picture[]>();
    const s = await score(run.game, run.way, game, { tools, shot: (c, p) => { const l = pictures.get(c) ?? pictures.set(c, []).get(c)!; l.push(p); } });
    // The sheet for the covered look: the middle picture of each check, the same checks for all three ways.
    const sheet = [...pictures.keys()].sort((a, b) => a - b).slice(0, 9).map((c) => { const l = pictures.get(c)!; return l[l.length >> 1]; });
    if (sheet.length) writeFileSync(join(dir, 'sheet.png'), encodePng(sheetOf(sheet)));
    const snaps = existsSync(join(dir, 'snaps')) ? readdirSync(join(dir, 'snaps')).sort() : [];
    let playable: number | null = null, firstKept: number | null = null;
    for (const t of snaps) { lend(game, join(dir, 'snaps', t)); const r = await score(run.game, run.way, join(dir, 'snaps', t), { tools, only: [1] }); if (r.kept) { /* A copy is taken when nothing changed for two seconds, which may be after the last answer. */ playable = Math.min(Number(t), run.seconds); firstKept = (await score(run.game, run.way, join(dir, 'snaps', t), { tools })).kept; break; } }
    const said = verify(game, bin), rec: GameScore = { ...s, playable, firstKept, ...(run.way === 'kiln' ? { expects: { first: snaps.map((t) => expects(join(dir, 'snaps', t))).find((n) => n !== undefined) ?? 0, end: expects(game) ?? 0 } } : {}), verify: said ? (said.code === 0 ? 'ok' : 'wrong') : 'none' };
    if (s.kept) rec.speed = await sameSpeed(run.game, run.way, game, tools);
    // Kept before the planting, which takes the longest: a machine whose time is up has the score all the same.
    write(join(dir, 'score.json'), rec);
    if (want) {
      const kept = s.checks.filter((c) => c.v === 'pass').map((c) => c.n);
      // A check that says "wrong" of the game as it is, or is not there, finds nothing: every planted defect passes it by.
      rec.planted = await plant(run.game, run.way, game, kept, (d) => rec.verify === 'ok' && verify(d, bin)?.code !== 0, { seed: `${SEED} ${nameOf(run)}`, want, tools, minutes: 100 });
    }
    write(join(dir, 'score.json'), rec);
    console.log(`VERSUS-SCORE ${JSON.stringify({ name: nameOf(run), kept: s.kept, of: s.of, playable, verify: rec.verify, ...(rec.planted ? { planted: rec.planted.planted, caught: rec.planted.caught } : {}), fails: s.checks.filter((c) => c.v !== 'pass').map((c) => (AWAY ? c.n : `${c.n} ${c.v}: ${c.why}`)) })}`);
  }
}

// ---------- the covered pairs ----------

export const QUESTIONS = { looks: 'which one looks better made', clear: 'in which one a new player sees sooner what is what and what to do', stuck: 'which one shows fewer things that would stop or puzzle a player (empty screens, things on top of each other, text cut off)', better: 'which one you would rather give to a player' } as const;
type Answer = 'A' | 'B' | 'same';
/** `kiln-first` is the fourth arm: it is looked at beside Kiln alone. */
export type Arm = Way | 'kiln-first' | (string & {});
export const armOf = (g: Go): Arm => g.as ?? (g.first ? 'kiln-first' : g.way);
export interface Look { game: string; rep: number; a: Arm; b: Arm; usd: number; answer?: Record<keyof typeof QUESTIONS, Answer>; guess?: { A?: string; B?: string }; why?: string; /** The call failed: no look. */ broke?: string }
export const pairPrompt = (request: string): string => `Two games were made from the same request by two makers. A.png and B.png show them: up to nine moments of each, played by the same script. You are not told who made which, and it does not matter. Look at both pictures, then compare. What the request fixes (colours, sizes, places) is the same in both and earns nothing. Whether the rules are kept is measured elsewhere.\n\nThe request:\n\n${request.split('## What done means')[0].trim()}\n\nAnswer with one JSON object and nothing else: {${Object.entries(QUESTIONS).map(([k, q]) => `"${k}": "A", "B" or "same" (${q})`).join(', ')}, "why": one sentence, "guess": {"A": "web", "godot" or "kiln", "B": the same (which of a plain web page, Godot or Kiln you think it was made with)}}`;
export function parseLook(reply: string): Pick<Look, 'answer' | 'guess' | 'why'> {
  for (const o of [...jsonObjects(reply)].reverse()) if (Object.keys(QUESTIONS).every((k) => ['A', 'B', 'same'].includes(String(o[k])))) return { answer: Object.fromEntries(Object.keys(QUESTIONS).map((k) => [k, o[k]])) as Look['answer'], guess: o.guess as Look['guess'], why: String(o.why ?? '') };
  return {};
}
/** Every two ways of the same game and repetition, each both ways round, in an order by lot. */
/** `rivals`: only what the exam asks, each way that is tried beside the two it must beat. */
export function pairsOf(runs: RunRecord[], rivals = false): Omit<Look, 'usd'>[] {
  const rival = (r: RunRecord): boolean => ['web', 'godot'].includes(armOf(r));
  const out: Omit<Look, 'usd'>[] = [], next = rng(`${SEED} pairs`);
  for (const r of runs) for (const q of runs) if (r.game === q.game && r.rep === q.rep && armOf(r) !== armOf(q) && (rivals ? rival(r) !== rival(q) : !(r.first || q.first) || r.way === q.way)) out.push({ game: r.game, rep: r.rep, a: armOf(r), b: armOf(q) });
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
async function pairs(out: string, o: Options): Promise<number> {
  let broke = 0;
  const s = SETS[o.set], file = join(out, 'pairs.jsonl'), had = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Look) : [];
  let spent = had.reduce((n, l) => n + l.usd, 0);
  if (!o.fake && !o.rehearse && !process.env.ANTHROPIC_API_KEY) { console.log('no ANTHROPIC_API_KEY'); return 2; }
  // Only games that start have something to show; the others have lost already, by the checks.
  const runs = runsOf(out).filter(({ dir }) => existsSync(join(dir, 'sheet.png')) && read<GameScore>(join(dir, 'score.json')).starts);
  const more = new Set(runs.map((r) => r.run.as).filter(Boolean)).size;
  for (const [i, p] of pairsOf(runs.map((r) => r.run), exam(o.set)).entries()) {
    if (had.some((h) => !h.broke && h.game === p.game && h.rep === p.rep && h.a === p.a && h.b === p.b)) continue;
    if (spent + s.pair > looksCap(o.set, runs.some((r) => r.run.first), more) + 1e-9) { console.log(`VERSUS stopped before pair ${i + 1}: $${spent.toFixed(2)} spent`); return 1; }
    const dir = join(out, 'looks', String(i + 1)), sheet = (w: Arm): string => join(out, `${p.game}-${w}-${p.rep}`, 'sheet.png');
    rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, 'see'), { recursive: true });
    cpSync(sheet(p.a), join(dir, 'see', 'A.png')); cpSync(sheet(p.b), join(dir, 'see', 'B.png')); write(join(dir, 'mcp.json'), { mcpServers: {} });
    const api = o.rehearse ? await mock((n) => (n ? { text: JSON.stringify({ looks: 'A', clear: 'same', stuck: 'same', better: 'A', why: 'made up', guess: { A: 'web', B: 'web' } }) } : { tool: 'Read', input: { file_path: join(dir, 'see', 'A.png') } })) : undefined;
    const env = { ...wayEnv(dir), ...(o.fake ? { VERSUS3_FAKE: `pair ${p.a} ${p.b}` } : {}) };
    const r = await runAgent({ claude: claude(o.fake), args: claudeArgs(pairPrompt(readFileSync(requestFile(p.game), 'utf8')), JUDGE.model, JUDGE.effort, join(dir, 'mcp.json'), 'Read', 'Read', s.pair), cwd: join(dir, 'see'), log: join(dir, 'log.jsonl'), seconds: 300, env: api ? shut(env, api.url, join(dir, 'home')) : env, name: `pair-${i}` });
    await api?.close();
    spent += r.usd; const look: Look = { ...p, usd: r.usd, ...parseLook(r.reply) };
    // A call that failed is not an answer "same": it is asked again when this is begun again, and three stop it.
    if (r.broke) { appendFileSync(file, `${JSON.stringify({ ...p, usd: r.usd, broke: r.broke })}\n`); console.log(`VERSUS pair ${i + 1} is no look: ${r.broke}`); if (++broke > 2) return 3; continue; }
    appendFileSync(file, `${JSON.stringify(look)}\n`);
    console.log(`VERSUS-PAIR ${JSON.stringify(AWAY ? { ...look, why: undefined } : look)}`);
  }
  return 0;
}

// ---------- the tables ----------

const median = (a: number[]): number | undefined => { const s = [...a].sort((x, y) => x - y); return s.length ? s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2 : undefined; };
export interface Row { run: RunRecord; score: GameScore }
/** The four values, each as numbers of which more or less is better, and what the rules of the document say of Kiln against each other way. */
export function verdict(rows: Row[], looks: Look[], level = 0.05): { value: string; against: Arm; kiln: string; other: string; says: 'wins' | 'loses' | 'cannot tell' }[] {
  // A run that looked at the checkers is no run: its pairs are left out (the report says which).
  rows = rows.filter((r) => !r.run.peeked);
  const out: ReturnType<typeof verdict> = [], of = (w: Arm, g: string, rep: number): Row | undefined => rows.find((r) => armOf(r.run) === w && r.run.game === g && r.run.rep === rep), kiln = rows.filter((r) => armOf(r.run) === 'kiln');
  for (const w of ['web', 'godot', ...(rows.some((r) => r.run.first) ? ['kiln-first'] : [])] as Arm[]) {
    const both = kiln.map((k) => [k, of(w, k.run.game, k.run.rep)] as const).filter((p): p is [Row, Row] => !!p[1]);
    // Pair by pair, the better one: at least 10% apart for money and time, any difference for counts. Then a sign test, both sides, 5%.
    const tally = (value: string, one: (r: Row) => number | null | undefined, less: boolean, apart: number): void => {
      let k = 0, o = 0;
      for (const [a, b] of both) { const x = one(a) ?? (less ? Infinity : -Infinity), y = one(b) ?? (less ? Infinity : -Infinity); if (x === y || Math.abs(x - y) <= apart * Math.max(Math.abs(x), Math.abs(y))) continue; if (x < y === less) k++; else o++; }
      const show = (n: number | undefined): string => (n === undefined || !Number.isFinite(n) ? 'none' : String(Math.round(n * 100) / 100));
      out.push({ value, against: w, kiln: `${show(median(both.map(([a]) => one(a) ?? Infinity)))}, better in ${k}`, other: `${show(median(both.map(([, b]) => one(b) ?? Infinity)))}, better in ${o}`, says: sign(k, o, level) });
    };
    tally('dollars', (r) => r.run.usd, true, 0.1);
    tally('seconds until a game starts', (r) => r.score.playable, true, 0.1);
    tally('seconds until it was done', (r) => r.run.seconds, true, 0.1);
    tally('share of the request kept', (r) => r.score.kept / r.score.of, false, 0);
    tally('share kept by the first game that starts', (r) => (r.score.firstKept ?? 0) / r.score.of, false, 0);
    tally('planted defects found, of 1', (r) => (r.score.planted?.planted ? r.score.planted.caught / r.score.planted.planted : 0), false, 0);
    let k = 0, o = 0;
    for (const [a] of both) { const l = looks.filter((x) => x.game === a.run.game && x.rep === a.run.rep && [x.a, x.b].includes('kiln') && [x.a, x.b].includes(w) && x.answer), won = l.map((x) => (x.answer!.better === 'same' ? '' : x.answer!.better === 'A' ? x.a : x.b)); if (won.length === 2 && won[0] === won[1] && won[0]) { if (won[0] === 'kiln') k++; else o++; } }
    out.push({ value: 'chosen by a covered look, both ways round', against: w, kiln: String(k), other: String(o), says: sign(k, o, level) });
  }
  return out;
}
/** A sign test, both sides, at 5% or `level`: with fewer than six pairs apart it can never tell. */
export function sign(k: number, o: number, level = 0.05): 'wins' | 'loses' | 'cannot tell' {
  const n = k + o; let p = 0, c = 1;
  for (let i = 0; i <= Math.min(k, o); i++) { p += c; c = c * (n - i) / (i + 1); }
  return n && 2 * p / 2 ** n <= level && k !== o ? (k > o ? 'wins' : 'loses') : 'cannot tell';
}
export function report(rows: Row[], looks: Look[], level = 0.05, planned: Go[] = []): string {
  const l: string[] = ['| game | way | $ | s to a game | s to done | kept | verify | planted found | at 120 pictures a second | why not kept |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const { run: r, score: s } of rows) l.push(`| ${r.game} ${r.rep} | ${armOf(r)}${s.expects ? ` (expects ${s.expects.first} at first, ${s.expects.end})` : ''} | ${r.usd.toFixed(3)} | ${s.playable ?? 'never'} | ${r.seconds}${r.capped ? ` (cut: ${r.capped})` : ''}${r.peeked ? ' (VOID: it looked at the checkers)' : ''} | ${s.kept}/${s.of} | ${s.verify} | ${s.planted ? `${s.planted.caught}/${s.planted.planted}` : '-'} | ${!s.speed ? '-' : 'why' in s.speed ? s.speed.why.replaceAll('|', '/') : s.speed.same ? 'the same' : `${(s.speed.at60 / s.speed.at120).toFixed(1)} times as fast`} | ${s.checks.filter((c) => c.v !== 'pass').map((c) => `${c.n} ${c.why}`).join('; ').replaceAll('|', '/')} |`);
  const none = planned.filter((g) => !rows.some((r) => nameOf(r.run) === nameOf(g)));
  if (none.length) l.push('', `Not run, or not scored: ${none.map(nameOf).join(', ')}. Their pairs are missing below; when a way ran out of money, that is said here and nowhere counted for it.`);
  l.push('', '| way | $ in all | requests kept whole | said to be done and is not | own faults its verify saw | planted found |', '|---|---|---|---|---|---|');
  for (const w of [...WAYS, 'kiln-first', ...new Set(rows.map((r) => r.run.as).filter((x) => x !== undefined))] as Arm[]) {
    const m = rows.filter((r) => armOf(r.run) === w), done = m.filter((r) => !r.run.capped), bad = m.filter((r) => r.score.kept < r.score.of), p = m.map((r) => r.score.planted).filter((x) => !!x);
    if (!m.length) continue;
    l.push(`| ${w} | ${m.reduce((n, r) => n + r.run.usd, 0).toFixed(2)} | ${m.filter((r) => r.score.kept === r.score.of).length}/${m.length} | ${done.filter((r) => r.score.kept < r.score.of).length}/${done.length} | ${bad.filter((r) => r.score.verify === 'wrong').length}/${bad.length} | ${p.reduce((n, x) => n + x!.caught, 0)}/${p.reduce((n, x) => n + x!.planted, 0)} |`);
  }
  l.push('', '| value | against | Kiln | the other | Kiln |', '|---|---|---|---|---|', ...verdict(rows, looks, level).map((v) => `| ${v.value} | ${v.against} | ${v.kiln} | ${v.other} | ${v.says} |`));
  const twice = looks.filter((x) => x.answer && x.a < x.b).map((x) => [x, looks.find((y) => y.game === x.game && y.rep === x.rep && y.a === x.b && y.b === x.a && y.answer)] as const).filter((p) => p[1]);
  const way = (x: Look, k: keyof typeof QUESTIONS): string => (x.answer![k] === 'same' ? 'same' : x.answer![k] === 'A' ? x.a : x.b);
  if (twice.length) l.push('', `The judge against itself, the same two games the other way round: ${Object.keys(QUESTIONS).map((k) => `${k} ${twice.filter(([x, y]) => way(x, k as 'better') === way(y!, k as 'better')).length}/${twice.length}`).join(', ')}. Ways it guessed right: ${looks.reduce((n, x) => n + (x.guess?.A === x.a ? 1 : 0) + (x.guess?.B === x.b ? 1 : 0), 0)}/${2 * looks.filter((x) => x.guess).length} (a third by chance).`);
  return l.join('\n');
}
export function collect(out: string): { rows: Row[]; looks: Look[] } {
  const rows = runsOf(out).filter((r) => existsSync(join(r.dir, 'score.json'))).map((r) => ({ run: r.run, score: read<GameScore>(join(r.dir, 'score.json')) })), file = join(out, 'pairs.jsonl');
  return { rows, looks: existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Look).filter((l) => !l.broke) : [] };
}

/** The checkers held against games whose answer is known: every right game of refs/ keeps everything, every one of broken.ts fails at its place. */
async function selftest(part: number, parts: number, match?: RegExp, times = 1): Promise<number> {
  const { BROKEN, breakIt, refDir } = await import('./broken.ts'), { ALIKE, writeIt } = await import('./alike.ts');
  const names = [...draw().flatMap(({ game }) => WAYS.filter((w) => existsSync(refDir(game, w))).map((w) => `right ${game} ${w}`)), ...BROKEN.map((b) => `broken ${b.game} ${b.way} ${b.breaks}`), ...ALIKE.map((a) => `alike ${a.game} ${a.way} ${a.says}`)];
  const jobs: (() => Promise<string | undefined>)[] = [
    ...draw().flatMap(({ game }) => WAYS.filter((w) => existsSync(refDir(game, w))).map((w) => async () => { const r = await score(game, w, refDir(game, w), { tools }), bad = r.checks.filter((c) => c.v !== 'pass'); console.log(`${bad.length ? 'WRONG' : 'ok   '} right ${game} ${w}: ${r.kept} of ${r.of}${bad.map((c) => `; ${c.n} ${c.v} ${c.why}`).join('')}`); return bad.length ? game : undefined; })),
    ...BROKEN.map((b) => async () => { const c = breakIt(b); try { const k = (await score(b.game, b.way, c.dir, { only: [b.breaks], tools })).checks[0]; console.log(`${k.v === 'pass' ? 'WRONG' : 'ok   '} broken ${b.game} ${b.way}, ${b.says}: ${k.n} ${k.v}${k.why ? ` ${k.why}` : ''}`); return k.v === 'pass' ? b.says : undefined; } finally { c.drop(); } }),
    ...ALIKE.map((a) => async () => { const c = writeIt(a); try { const r = await score(a.game, a.way, c.dir, { tools }), bad = r.checks.filter((k) => k.v !== 'pass'); console.log(`${bad.length ? 'WRONG' : 'ok   '} right ${a.game} ${a.way}, ${a.says}: ${r.kept} of ${r.of}${bad.map((k) => `; ${k.n} ${k.v} ${k.why}`).join('')}${bad.length ? r.errors.map((e) => `\n      ${e}`).join('') : ''}`); return bad.length ? a.says : undefined; } finally { c.drop(); } }),
  ];
  let wrong = 0, n = 0;
  for (const [i, job] of jobs.entries()) if (i % parts === part - 1 && (!match || match.test(names[i]))) for (let k = 0; k < times; k++) { n++; if (await job()) wrong++; }
  console.log(`${n - wrong} of ${n} as they should be`);
  return wrong ? 1 : 0;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...a] = argv, flag = (k: string): boolean => { const i = a.indexOf(k); if (i >= 0) a.splice(i, 1); return i >= 0; }, of = (k: string): string | undefined => { const i = a.indexOf(k); return i < 0 ? undefined : a.splice(i, 2)[1]; };
  const o: Options = { fake: flag('--fake'), rehearse: flag('--rehearse'), arm: of('--arm') as Arm | undefined, dry: flag('--dry'), first: flag('--first'), rep: Number(of('--rep') ?? 1), set: (of('--set') ?? 'small') as SetName, only: of('--only')?.split(','), ways: (of('--way')?.split(',') ?? [...WAYS]) as Way[], model: of('--model') ?? BUILD.model, effort: of('--effort') ?? BUILD.effort, out: '' }, want = Number(of('--plant') ?? 5), look = Number(of('--look') ?? 0);
  o.out = resolve(of('--out') ?? a[0] ?? '');
  if (!SETS[o.set] || o.ways.some((w) => !WAYS.includes(w))) { console.log(`--set ${Object.keys(SETS).join('|')}, --way ${WAYS.join(',')}`); return 2; }
  const part = of('--part')?.split('/').map(Number);
  if (cmd === 'setup') { await setupDeps(); return 0; }
  if (cmd === 'selftest') { const m = of('--match'); return selftest(part?.[0] ?? 1, part?.[1] ?? 1, m ? new RegExp(m) : undefined, Number(of('--times') ?? 1)); }
  if (cmd === 'plan') {
    const s = SETS[o.set], more = plugs(), runs = plan(o.set, o.first, o.rep, more), looks = exam(o.set) ? s.games * s.reps * 4 * (1 + more.length) : runs.length * 2, cap = capOf(o.set, [...WAYS], o.first, more.length), pair = looksCap(o.set, o.first, more.length), games = [...new Set(runs.map((r) => r.game))];
    for (const g of games) console.log(`${g.padEnd(18)} ${sha(readFileSync(requestFile(g), 'utf8'))}`);
    for (const r of runs) console.log(nameOf(r));
    console.log(`${runs.length} runs, at most $${s.each} each and $${cap.toFixed(2)} together; ${looks} covered looks, at most $${pair.toFixed(2)} together: $${(cap + pair).toFixed(2)} at most`);
    return 0;
  }
  const at = !!o.out && o.out !== resolve('');
  if (cmd === 'run' && at) { mkdirSync(o.out, { recursive: true }); return runAll(o); }
  if (cmd === 'score' && at) { await scoreAll(o.out, want, { only: o.only, ways: o.ways }); return 0; }
  if (cmd === 'pairs' && at) return pairs(o.out, o);
  if (cmd === 'report' && at) { const c = collect(o.out); console.log(report(c.rows, c.looks, look ? LOOKS[look - 1] : undefined, plan(o.set, o.first, o.rep, plugs()))); return 0; }
  if (cmd === 'all' && at && (o.fake || o.rehearse)) { mkdirSync(o.out, { recursive: true }); const r = await runAll(o); if (r) return r; await scoreAll(o.out, want); const p = await pairs(o.out, o); const c = collect(o.out); console.log(report(c.rows, c.looks)); return p; }
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//   node')).map((l) => l.slice(5)).join('\n'));
  return 2;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
