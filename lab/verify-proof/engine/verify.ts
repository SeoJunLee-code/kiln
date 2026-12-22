// Is a game what its promise says, and does the promise say anything? With no judge and in five seconds:
//   1 the game itself: every promise (an expect under `# check N`) holds
//   2 the same plays with nothing pressed: a promise that holds all the same is not about what was done
//   3 broken copies (copies.ts): each promise must fail on one at least, and each rule of the game must
//     have a promise that fails when it is taken out
// Answer: wrong (a promise does not hold), not proved (a promise is loose, a rule has none, or not
// every copy was played in time), or right by its promise. Never "what was asked for".
//   node lab/verify-proof/engine/verify.ts GAMEDIR [--budget 5] [--threads 4] [--json]
import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { copiesOf } from './copies.ts';
import type { Copy } from './copies.ts';
import type { Job, Played, Reply } from './hand.ts';
import { open } from './plays.ts';
import type { Case, Promised } from './plays.ts';

export interface Row { n: number; v: 'shown' | 'FAIL' | 'loose' | 'none' | 'person'; why: string[]; broke: number }
export interface Verdict {
  answer: 'right by its promise' | 'not proved' | 'wrong';
  rows: Row[];
  /** rules whose taking out changed a play and failed no promise; rules no play comes to */
  unpromised: Copy[]; untouched: Copy[];
  copies: { all: number; played: number; seen: number; changed: number; same: number; idle: number; hung: number };
  failed: { check: number[]; from: string; line: number; text: string; note: string; tick: number; scene: string; input?: string }[];
  ms: Record<string, number>;
}
const now = (): number => performance.timeOrigin + performance.now();
/** A copy taken out of these says a rule is missing; of the rest (a speed, a wall), only that something would be different. */
const SAYS = /^ {2}(trigger|tally|when|button|race|timer|rule)\b/;

/** Threads that take one job at a time; one that hangs is ended, and its job is answered as hung. */
class Hands {
  /** What each thread's answer goes to: one listener for as long as it lives. */
  private busy = new Map<Worker, (r: Reply | 'hung') => void>();
  private free: Worker[] = []; private wait: ((w: Worker) => void)[] = []; private n = 0; private all = new Set<Worker>();
  hung = 0;
  private dir: string; private tmp: string;
  constructor(dir: string, tmp: string, threads: number) { this.dir = dir; this.tmp = tmp; for (let i = 0; i < threads; i++) this.add(); }
  private add(): void { const w = new Worker(new URL('./hand.ts', import.meta.url), { workerData: { dir: this.dir, tmp: this.tmp, n: this.n++ }, execArgv: ['--no-warnings'], stdout: true }); this.all.add(w); w.on('message', (r: Reply) => this.busy.get(w)?.(r)); w.on('error', () => this.busy.get(w)?.('hung')); this.give(w); }
  private give(w: Worker): void { const f = this.wait.shift(); if (f) f(w); else this.free.push(w); }
  async do(j: Job, limit: number): Promise<Reply | 'hung'> {
    const w = this.free.pop() ?? (await new Promise<Worker>((ok) => this.wait.push(ok)));
    return new Promise((ok) => {
      const end = (r: Reply | 'hung'): void => { clearTimeout(timer); this.busy.delete(w); if (r === 'hung') { this.hung++; this.all.delete(w); void w.terminate(); this.add(); } else this.give(w); ok(r); };
      const timer = setTimeout(() => end('hung'), limit);
      this.busy.set(w, end);
      w.postMessage(j);
    });
  }
  async close(): Promise<void> { await Promise.all([...this.all].map((w) => w.terminate())); }
}

export async function verify(where: string, o: { budget?: number; threads?: number; began?: number } = {}): Promise<Verdict> {
  const began = o.began ?? now(), until = began + (o.budget ?? 5) * 1000 - 150, dir = resolve(where), game = open(dir), copies = copiesOf(game.files), tmp = mkdtempSync(join(tmpdir(), 'kiln-proof-'));
  const threads = o.threads ?? Math.min(4, availableParallelism()), hands = new Hands(dir, tmp, threads), ms: Record<string, number> = {};
  let t = now(), id = 0;
  const lap = (k: string): void => { ms[k] = Math.round(now() - t); t = now(); };
  const tags = (c: Case, line: number): number[] => c.tags.filter((x) => x.line === line).map((x) => x.n);
  try {
    // 1: the game itself, each case on its own.
    const right = new Map<number, Played>(), ran = new Map<number, Record<string, Set<number>>>(), events = new Map<number, Set<string>>(), notes = new Map<number, Record<number, { note: string; by: number }>>();
    await Promise.all(game.cases.map(async (c) => {
      const r = await hands.do({ id: id++, what: 'right', cases: [c.id], until: Infinity }, 20_000);
      if (r === 'hung') return void right.set(c.id, { case: c.id, failed: c.tags.map((x) => ({ line: x.line, tick: 0, note: 'the play does not end' })), ticks: 0, sig: '', ms: 0 });
      right.set(c.id, r.played[0]);
      ran.set(c.id, Object.fromEntries(Object.entries(r.lines![c.id]).map(([f, l]) => [f, new Set(l)])));
      events.set(c.id, new Set(r.events![c.id]));
      notes.set(c.id, r.notes![c.id]);
    }));
    lap('right');
    const failed: Verdict['failed'] = game.cases.flatMap((c) => right.get(c.id)!.failed.map((f) => ({ check: tags(c, f.line), from: c.from, line: f.line, text: (game.files.get(c.from) ?? '').split('\n')[f.line - 1]?.trim() ?? '', note: f.note, tick: f.tick, scene: c.scene, input: c.input })));
    const checks = game.checks.length ? game.checks.map((c) => c.n) : [...new Set(game.cases.flatMap((c) => c.tags.map((x) => x.n)))].sort((a, b) => a - b);
    const none = new Set(game.checks.filter((c) => /^(?:\w+ -> )?(none|nothing|가만히|없음)\b/i.test(c.text) || c.text.split(' -> ').some((x) => x.trim() === 'none')).map((c) => c.n));

    // 2: nothing pressed.
    const keyed = game.cases.filter((c) => c.input && /^\s*\d+ /m.test(game.files.get(c.input)!) && c.tags.length), still = new Map<number, Played>();
    await Promise.all(keyed.map(async (c) => { const r = await hands.do({ id: id++, what: 'still', cases: [c.id], until }, 5000); if (r !== 'hung' && r.played[0]) still.set(c.id, r.played[0]); }));
    lap('still');
    const idleHolds = (n: number): boolean => {
      const mine = game.cases.filter((c) => c.tags.some((x) => x.n === n));
      return mine.length > 0 && mine.every((c) => { const s = still.get(c.id); return !!s && !s.failed.some((f) => tags(c, f.line).includes(n)); });
    };

    // 3: broken copies, each against the plays its line can matter in, the shortest first, to the first that fails.
    const broke = new Map<number, Set<number>>(checks.map((n) => [n, new Set()])), state = new Map<number, 'seen' | 'changed' | 'same' | 'idle' | 'hung'>();
    const uses = (k: Copy, c: Case): boolean => {
      if (right.get(c.id)!.failed.length) return false;
      if (k.file.endsWith('.ts')) return !!ran.get(c.id)?.[k.file]?.has(k.line);
      if (c.scene !== k.file) return false;
      // A rule about an event that never comes in this play cannot matter in it (unless a script reads the rules).
      const e = /^ {2}(?:trigger \S+|tally|when) ([\w-]+)/.exec(k.was)?.[1];
      return !e || events.get(c.id)!.has(e) || [...game.files].some(([f, x]) => f.endsWith('.ts') && /['"`](trigger|tally|when)['"`]/.test(x));
    };
    const credit = (k: Copy, ps: Played[]): boolean => { let any = false; for (const p of ps) for (const f of p.failed) { any = true; for (const n of tags(game.cases[p.case], f.line)) broke.get(n)?.add(k.id); } return any; };
    const byLength = [...game.cases].sort((a, b) => right.get(a.id)!.ms - right.get(b.id)!.ms);
    const cases = new Map(copies.map((k) => [k.id, byLength.filter((c) => uses(k, c))]));
    // Plays that broke copies of the same line, then of the same file, then any, go first: most copies end in their first play.
    const hits = new Map<string, number>(), cost = (c: Case): number => right.get(c.id)!.ms + 1;
    const worth = (k: Copy, c: Case): number => ((hits.get(`${k.file}:${k.line} ${c.id}`) ?? 0) * 20 + (hits.get(`${k.file} ${c.id}`) ?? 0) + 0.5) / cost(c);
    let at = 0;
    const one = async (k: Copy): Promise<void> => {
      const mine = cases.get(k.id)!;
      if (!mine.length) return void state.set(k.id, 'idle');
      const w = new Map(mine.map((c) => [c.id, worth(k, c)])), promised = mine.filter((c) => c.tags.length).sort((x, y) => w.get(y.id)! - w.get(x.id)!), whole = mine.reduce((s, c) => s + cost(c), 0);
      // Plays that promise something first; the others only say whether anything changed.
      const r = await hands.do({ id: id++, what: 'copy', copy: k.id, cases: [...promised, ...mine.filter((c) => !c.tags.length)].map((c) => c.id), until }, Math.min(1000 + 4 * whole, Math.max(50, until + 100 - now())));
      if (r === 'hung') { if (now() >= until) return; state.set(k.id, 'hung'); for (const x of promised[0]?.tags ?? []) broke.get(x.n)?.add(k.id); return; }
      const hit = credit(k, r.played), last = r.played.at(-1);
      if (hit && last) for (const key of [`${k.file}:${k.line} ${last.case}`, `${k.file} ${last.case}`]) hits.set(key, (hits.get(key) ?? 0) + 1);
      if (r.late && !hit) return;
      state.set(k.id, hit ? 'seen' : r.played.some((p) => p.sig !== right.get(p.case)!.sig) ? 'changed' : 'same');
    };
    await Promise.all(Array.from({ length: threads }, async () => { while (at < copies.length && now() < until) await one(copies[at++]); }));
    lap('copies');
    // A promise no copy failed first may only have come second: the copies again, in its own plays alone.
    const left = checks.filter((n) => !broke.get(n)!.size).flatMap((n) => byLength.filter((c) => c.tags.some((x) => x.n === n) && !right.get(c.id)!.failed.length).flatMap((c) => copies.filter((k) => ['seen', 'changed'].includes(state.get(k.id) ?? '') && cases.get(k.id)!.includes(c)).map((k) => ({ n, c, k }))));
    let next = 0;
    await Promise.all(Array.from({ length: threads }, async () => {
      while (next < left.length && now() < until) {
        const { n, c, k } = left[next++];
        if (broke.get(n)!.size) continue;
        const r = await hands.do({ id: id++, what: 'copy', copy: k.id, cases: [c.id], all: true, until }, Math.min(1000 + 4 * cost(c), Math.max(50, until + 100 - now())));
        if (r !== 'hung') credit(k, r.played);
      }
    }));
    lap('again');

    const late = copies.filter((k) => !state.has(k.id)).length, count = (s: string): number => [...state.values()].filter((x) => x === s).length;
    const rows = checks.map((n): Row => {
      const mine = game.cases.filter((c) => c.tags.some((x) => x.n === n)), bad = failed.filter((f) => f.check.includes(n)), why: string[] = [];
      if (!mine.length && [...game.files.values()].some((x) => new RegExp(`^\\s*# judge (?:\\d+\\s*,\\s*)*${n}\\b`, 'm').test(x))) return { n, v: 'person', why: ['no state shows it: a person looks'], broke: 0 };
      if (!mine.length) return { n, v: 'none', why: ['no expect says anything of it'], broke: 0 };
      if (bad.length) return { n, v: 'FAIL', why: bad.map((f) => `${f.from}:${f.line} ${f.text} -- ${f.note}`), broke: 0 };
      if (!broke.get(n)!.size) why.push(late ? 'no copy tried so far broke it' : `none of the ${copies.length} broken copies breaks it`);
      if (!none.has(n) && idleHolds(n)) why.push('it holds with nothing pressed (if there is nothing to do, say none under Do)');
      why.push(...wide(game, mine, n, notes));
      return { n, v: why.length ? 'loose' : 'shown', why, broke: broke.get(n)!.size };
    });
    const unpromised = copies.filter((k) => k.kind === 'rule' && SAYS.test(k.was) && state.get(k.id) === 'changed'), fed = (k: Copy): boolean => { const e = /^ {2}(?:tally|when) ([\w-]+)/.exec(k.was)?.[1]; return !e || [...game.files].some(([f, x]) => (f.endsWith('.kiln') ? new RegExp(`^ {2}(trigger \\S+ ${e}\\b|button ${e}\\b|.*(emit:|then=)${e}\\b)`, 'm') : new RegExp(`['"\`]${e}['"\`]`)).test(x)); }, untouched = copies.filter((k) => fed(k) && k.kind === 'rule' && SAYS.test(k.was) && state.get(k.id) === 'idle');
    lap('rows');
    ms.all = Math.round(now() - began);
    return {
      answer: failed.length ? 'wrong' : rows.some((r) => r.v !== 'shown' && r.v !== 'person') || unpromised.length || untouched.length || late || !rows.length ? 'not proved' : 'right by its promise',
      rows, unpromised, untouched, failed, ms,
      copies: { all: copies.length, played: state.size, seen: count('seen'), changed: count('changed'), same: count('same'), idle: count('idle'), hung: count('hung') },
    };
  } finally { await hands.close(); rmSync(tmp, { recursive: true, force: true }); }
}

/** A promise wider than what it is about: a count or a value said by >= or != that is not at its edge, a deadline three times as late as the thing. */
function wide(game: Promised, mine: Case[], n: number, notes: Map<number, Record<number, { note: string; by: number }>>): string[] {
  const out: string[] = [];
  for (const c of mine) for (const x of c.tags.filter((y) => y.n === n)) {
    const text = game.files.get(c.from)!.split('\n')[x.line - 1].trim(), got = notes.get(c.id)?.[x.line]?.note ?? '', real = /^actual (-?[\d.]+)/.exec(got)?.[1], at = /^tick (\d+)/.exec(got)?.[1];
    const cnt = /^expect count \S+ (>=|<=|>|<|!=) (\d+)/.exec(text), by = / by (\d+)$/.exec(text);
    if (cnt && real !== undefined && ((cnt[1] === '>=' || cnt[1] === '<=') ? +real !== +cnt[2] : true)) out.push(`${c.from}:${x.line} '${text}' and it was ${real}: say == ${real}`);
    if (by && at !== undefined && +by[1] > 3 * +at + 60) out.push(`${c.from}:${x.line} '${text}' and it came at ${at}: say by ${Math.ceil((+at + 30) / 10) * 10}`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Counted from when the process began: its start is part of the five seconds.
  const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
  const v = await verify(args[0], { budget: +(opt('--budget') ?? 5), threads: opt('--threads') ? +opt('--threads')! : undefined, began: performance.timeOrigin });
  if (args.includes('--json')) console.log(JSON.stringify(v));
  else {
    for (const r of v.rows) console.log(`check ${r.n} ${r.v}${r.v === 'shown' ? `  ${r.broke} broken copies seen` : ''}${r.why.map((w) => `\n    ${w}`).join('')}`);
    for (const k of v.unpromised) console.log(`rule nobody promises  ${k.file}:${k.line}  ${k.was.trim()}`);
    for (const k of v.untouched) console.log(`rule no play comes to  ${k.file}:${k.line}  ${k.was.trim()}`);
    const c = v.copies;
    console.log(`copies ${c.played} of ${c.all} played: ${c.seen} seen, ${c.changed} changed a play and no promise, ${c.same} changed nothing, ${c.idle} at lines no play comes to, ${c.hung} hung\nms ${Object.entries(v.ms).map(([k, x]) => `${k} ${x}`).join(', ')}\nnot claimed: that the promise is what was asked for\n${v.answer}`);
  }
}
