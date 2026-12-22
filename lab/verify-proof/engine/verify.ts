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
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { Worker } from 'node:worker_threads';
import type { Left } from './again.ts';
import { demands, pairs, saidWords, stem, speaksOf, unlike, wordOf } from './about.ts';
import type { Demand } from './about.ts';
import type { Bases } from './ask.ts';
import { copiesOf } from './copies.ts';
import type { Copy } from './copies.ts';
import type { Job, Note, Played, Reply } from './hand.ts';
import type { Looked } from './look.ts';
import { LOOPS } from './loops.ts';
import { keptOf, notAsked } from './memory.ts';
import { tells } from './record.ts';
import type { Record_ } from './record.ts';
import { startScene } from '../../../src/gamemap.ts';
import { absent, mends } from './mends.ts';
import type { Mend } from './mends.ts';
import { open } from './plays.ts';
import type { Case, Promised } from './plays.ts';

export interface Row { n: number; v: 'shown' | 'held' | 'FAIL' | 'loose' | 'none' | 'person'; why: string[]; broke: number; /** copies known to change its plays */ changed?: number; loose?: { why: 'unbroken' | 'no-act' | 'blunt' | 'not-run' | 'blind' | 'off' | 'number' | 'seen'; text?: string; mend?: 'game' | 'promise'; do?: string; from: string; line: number; to?: string; /** a line that would show it, true of the game as it is */ add?: string; /** other lines, any of which would do as well */ or?: string[] }[] }
export interface Verdict {
  answer: 'right by its promise' | 'not proved' | 'wrong';
  rows: Row[];
  /** rules whose taking out changed a play and failed no promise; rules no play comes to */
  unpromised: Copy[]; untouched: Copy[];
  /** rules that CHECKS.md says nobody asked for */
  extra?: Extra[];
  /** played again, what is not as at the first start and CHECKS.md does not say is kept */
  left?: Left[];
  /** those whose taking out changed only how it looks: told, never held against the promise */
  looks?: Copy[];
  copies: { all: number; played: number; must: number; late: number; seen: number; changed: number; same: number; idle: number; hung: number };
  failed: { check: number[]; from: string; line: number; text: string; note: string; tick: number; scene: string; input?: string; case: number; self?: boolean; saw?: { tick: number; name: string }[] }[];
  /** what is wrong whatever is promised; `twice`: plays that end otherwise the second time */
  look?: Looked; twice: string[];
  /** things of one kind, by their names, that do not do the same */
  unlike?: string[];
  /** why nothing could be judged on this machine */
  cannot?: string[];
  /** For a wrong game: the lines whose change turns the promise that does not hold, and the changes after which every promise holds. All tried. */
  mend?: { of: { from: string; line: number }; where: Place[]; fix: Place[]; /** of each expect that failed (`CASE LINE`), the lines that turn it */ of1: Record<string, Place[]>; /** waited for and never given: a line or a thing that is not there */ absent: { name: string; text: string }[]; tried: number; all: number };
  ms: Record<string, number>;
  /** each copy and what became of it, for slow.ts */
  copyStates?: [number, string][];
  hidden?: Hidden[]; adds?: Add[];
  /** by case file, tick and field: what it is with nothing pressed */
  bases?: Record<string, Bases>;
  /** expects that let more pass than what came, of rows that say no number */
  wide?: string[];
  /** of each check, where its first expect is */
  first?: Record<number, { from: string; line: number }>;
  /** rules whose taking out a person would notice and no expect can say */
  unsaid?: Copy[];
  /** of the rest of the scripts, those that changed a play and no promise noticed: told only */
  rest?: Copy[];
  /** conditions that no play tells from their opposite: told only, for some have none that could */
  untested?: Copy[];
  /** expects that do not hold in the state, where the player draws a look of its own: neither right nor wrong */
  self?: Verdict['failed'];
}
/** A line to put under a check of its own in `to`, for the rule at `file`:`at` that nobody promises. */
/** `said`: words of the request, or of a row, that seem to speak of it */
export interface Extra { file: string; line: number; was: string; said?: string }
export interface Add { file: string; at: number; to: string; line: string; /** others, any of which would do */ or: string[]; /** the rules it would promise, as they stand in the game */ of: string[] }
/** A thing that check `n` names, and that is not to be seen on the screen whenever it does. */
export interface Hidden { n: number; from: string; line: number; name: string; how: string; hint?: string }
export interface Place { file: string; line: number; text: string; what: string; now?: string }
const now = (): number => performance.timeOrigin + performance.now();
/** A copy taken out of these says a rule is missing; of the rest (a speed, a wall), only that something would be different. */
const SAYS = /^ {2}(trigger|tally|when|button|race|timer|rule)\b/;

/** The engine lacks a part of its own here (rapier is not installed): that says nothing of the game. */
/** A label with no box and no pin does not count when the view is fitted to what is there, so it can fall outside of it. */
const HOW_SHOWN = (text: string, name: string): string | undefined => { const m = new RegExp(`^entity ${name}\\n((?: {2}.*\\n?)*)`, 'm').exec(text)?.[1] ?? ''; return / {2}label\b/.test(m) && !/^ {2}(box|pin)\b/m.test(m) ? `the view is fitted to boxes, and a label alone has none: give '${name}' a pin (pin top 0 1) or a box` : undefined; };
const CANNOT = /\bE K130\b/;
/** The same events at the same ticks: of a timer taken out, that it never ran down. */
const same = (a: Record_, b: Record_): boolean => a.events.length === b.events.length && a.events.every((e, i) => e[0] === b.events[i][0] && e[1] === b.events[i][1]);
/** Keys as a play presses them, and as a row names them. */
const KEYS_SAID: [string, RegExp][] = [['left', /\bleft\b|왼쪽/i], ['right', /\bright\b|오른쪽/i], ['up', /\bup\b(?! (?:by|to|from|the|a|on|in|and is)\b)|위를|위로/i], ['down', /\bdown\b(?! (?:by|to|from|the|a|on|in)\b)|아래/i], ['enter', /\benter\b|엔터/i], ['a', /\bspace\b|스페이스/i], ...'bcdefghijklmnopqrstuvwxyz'.split('').map((k): [string, RegExp] => [k, new RegExp(`(?<![A-Za-z'])${k.toUpperCase()}(?![A-Za-z'])`)])];
/** A `See` that says that something becomes otherwise. */
const CHANGES = /\bgo(?:es)?\b|turns?\b|opens?\b|closes?\b|lights?\b|moves?\b|walks?\b|changes?\b|becomes?\b|comes? back|returns?\b|는다|준다|바뀌|꺼|켜|열|돌아|움직|간다|온다/i;
/** Something on the screen that is not as the row says: what, which side to change, and how. */
interface Seen { text: string; mend: 'game' | 'promise'; do: string; sure?: boolean }
/** A `See` that speaks of a number to be read. */
const COUNTS = /count|score|goes? (up|down)|one (more|less)|number|\bis \d|again|는다|준다|늘|줄|점수|개수|오른다/i;
/** Words of a `See` that speak of the screen. */
const ON_SCREEN = /보이|보인|보여|화면|글자|글씨|문구|색|표시|뜬다|뜨고|나타|\b(shows?|shown|see[ns]?|screen|text|colou?rs?|appears?|displays?|label|title|reads|says|visible)\b/i;
/** Threads that take one job at a time; one that hangs is ended, and its job is answered as hung. */
class Hands {
  /** What each thread's answer goes to: one listener for as long as it lives. */
  private busy = new Map<Worker, (r: Reply | 'hung') => void>();
  private free: Worker[] = []; private wait: ((w: Worker) => void)[] = []; private n = 0; private all = new Set<Worker>(); private beats = new Map<Worker, Int32Array>(); private timers = new Set<ReturnType<typeof setInterval>>(); private closing: Promise<number>[] = []; private closed = false;
  private dir: string; private tmp: string;
  private row?: number;
  constructor(dir: string, tmp: string, threads: number, row?: number) { this.row = row; this.dir = dir; this.tmp = tmp; for (let i = 0; i < threads; i++) this.add(); }
  private add(): void {
    const beat = new Int32Array(new SharedArrayBuffer(4)), w = new Worker(new URL('./hand.ts', import.meta.url), { workerData: { dir: this.dir, tmp: this.tmp, n: this.n++, beat, row: this.row }, execArgv: ['--no-warnings'], stdout: true });
    this.all.add(w); this.beats.set(w, beat);
    w.on('message', (r: Reply) => this.busy.get(w)?.(r)); w.on('error', () => this.busy.get(w)?.('hung'));
    this.give(w);
  }
  private give(w: Worker): void { const f = this.wait.shift(); if (f) f(w); else this.free.push(w); }
  /** Hung: no tick got done for `quiet` ms (a thread that has not started yet is not one). */
  async do(j: Job, quiet = 1000): Promise<Reply | 'hung'> {
    if (this.closed) return 'hung';
    const w = this.free.pop() ?? (await new Promise<Worker>((ok) => this.wait.push(ok))), beat = this.beats.get(w)!;
    return new Promise((ok) => {
      const end = (r: Reply | 'hung'): void => { clearInterval(timer); this.timers.delete(timer); this.busy.delete(w); if (r === 'hung') { this.all.delete(w); this.closing.push(w.terminate()); if (!this.closed) this.add(); } else this.give(w); ok(r); };
      let last = Atomics.load(beat, 0), since = now();
      const timer = setInterval(() => { const n = Atomics.load(beat, 0); if (n !== last || n === 0) { last = n; since = now(); } else if (now() - since > quiet) end('hung'); }, 50);
      this.timers.add(timer);
      this.busy.set(w, end);
      w.postMessage(j);
    });
  }
  /** Whatever still waits is answered (as hung), and no thread is waited for longer than two seconds: a proof must end, and say so. */
  async close(): Promise<void> {
    this.closed = true;
    for (const t of this.timers) clearInterval(t);
    for (const f of [...this.busy.values()]) f('hung');
    for (const w of this.all) this.closing.push(w.terminate());
    let t: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([Promise.all(this.closing), new Promise((ok) => { t = setTimeout(ok, 2000); })]);
    clearTimeout(t);
  }
}

/** `row`: only this row of the promise, by its own plays (loose.ts asks so). `sieve` false: is it wrong, and where; not whether the promise says anything (planted.ts).
 * `count`: with `row`, every copy that breaks it, not only the first: a promise written anew that fewer copies break than before has been loosened. */
export async function verify(where: string, o: { budget?: number; threads?: number; began?: number; row?: number; sieve?: boolean; count?: boolean; still?: number[] } = {}): Promise<Verdict> {
  const began = o.began ?? now(), until = began + (o.budget ?? 5) * 1000 - 200, dir = resolve(where), game = open(dir, o.row), copies = copiesOf(game.files), tmp = mkdtempSync(join(tmpdir(), 'kiln-proof-'));
  // Every thread lives for some seconds and every copy of a script is new code: on four busy cores the last step of the compiler
  // (TurboFan) costs more than so short a life wins back. Tried on all seven games: none is slower without it, S4 has a third more
  // plays, and S2, which has no script, plays its 17 copies instead of 15.
  setFlagsFromString('--no-opt');
  const threads = o.threads ?? Math.min(4, availableParallelism()), hands = new Hands(dir, tmp, threads, o.row), ms: Record<string, number> = {};
  let t = now(), id = 0;
  const lap = (k: string): void => { ms[k] = Math.round(now() - t); t = now(); };
  /** How long a play may be, before one is played: the last tick its text names. */
  const lines = (c: Case): number => Math.max(0, ...[...((game.files.get(c.input ?? '') ?? '') + game.files.get(c.from)!).matchAll(/(?:^|by |at )(\d+)\b/gm)].map((m) => +m[1]));
  const tags = (c: Case, line: number): number[] => c.tags.filter((x) => x.line === line).map((x) => x.n);
  try {
    // 1: the game itself, each case on its own.
    const looking = o.row !== undefined ? Promise.resolve({ errors: [], unseen: [], notes: [] }) : hands.do({ id: id++, what: 'look', cases: [], until: Infinity }, 10_000).then((r) => (r === 'hung' ? undefined : r.look));
    const right = new Map<number, Played>(), looks = new Set<number>(), still = new Map<number, Played>(), ran = new Map<number, Record<string, Set<number>>>(), events = new Map<number, Set<string>>(), notes = new Map<number, Record<number, Note>>();
    const keyed = (c: Case): boolean => c.tags.length > 0 && !!c.input && /^\s*\d+ /m.test(game.files.get(c.input)!), long = [...game.cases].sort((a, b) => lines(b) - lines(a));
    const apart = long.filter((c) => keyed(c) && !/^use\s/m.test(game.files.get(c.scene)!)).map(async (c) => { const r = await hands.do({ id: id++, what: 'still', cases: [c.id], until: Infinity }, 5000); if (r !== 'hung') still.set(c.id, r.still![0]); });
    await Promise.all(long.map(async (c) => {
      const r = await hands.do({ id: id++, what: 'right', cases: [c.id], until: Infinity }, 5000);
      if (r === 'hung') return void right.set(c.id, { case: c.id, failed: c.tags.map((x) => ({ line: x.line, tick: 0, note: 'the play does not end' })), ticks: 0, sig: '', ms: 0 });
      right.set(c.id, r.played[0]);
      if (r.still && keyed(c)) still.set(c.id, r.still[0]);
      ran.set(c.id, Object.fromEntries(Object.entries(r.lines![c.id]).map(([f, l]) => [f, new Set(l)])));
      events.set(c.id, new Set(r.events![c.id]));
      notes.set(c.id, r.notes![c.id]);
    }));
    await Promise.all(apart);
    lap('right');
    const every: Verdict['failed'] = game.cases.flatMap((c) => right.get(c.id)!.failed.map((f) => ({ check: tags(c, f.line), from: c.from, line: f.line, text: (game.files.get(c.from) ?? '').split('\n')[f.line - 1]?.trim() ?? '', note: f.note, tick: f.tick, self: f.self, scene: c.scene, input: c.input, case: c.id, saw: right.get(c.id)!.saw }))), cannot = [...new Set(every.filter((f) => CANNOT.test(f.note)).map((f) => f.note))], failed = every.filter((f) => !f.self && !CANNOT.test(f.note)), self = every.filter((f) => f.self);
    // A promise about a thing nobody can see at any of the times it names it.
    const hidden: Hidden[] = [];
    for (const n of new Set(game.cases.flatMap((c) => c.tags.map((x) => x.n)))) {
      const by = new Map<string, { c: Case; line: number; how: string }[]>();
      for (const c of game.cases) for (const x of right.get(c.id)!.sight ?? []) if (tags(c, x.line).includes(n) && x.how !== 'nothing to see') (by.get(x.name) ?? by.set(x.name, []).get(x.name)!).push({ c, line: x.line, how: x.how });
      for (const [name, xs] of by) if (xs.every((x) => x.how !== 'seen')) hidden.push({ n, from: xs[0].c.from, line: xs[0].line, name, how: xs[0].how, hint: xs[0].how === 'outside' ? HOW_SHOWN(game.files.get(xs[0].c.scene)!, name) : undefined });
    }
    const checks = o.row !== undefined ? [o.row] : game.checks.length ? game.checks.map((c) => c.n) : [...new Set(game.cases.flatMap((c) => c.tags.map((x) => x.n)))].sort((a, b) => a - b);
    const person = (n: number): boolean => [...game.files.values()].some((x) => new RegExp(`^\\s*# judge (?:\\d+\\s*,\\s*)*${n}\\b`, 'm').test(x));
    /** The nearest cause first: of the promises that do not hold, the one that failed the earliest, in the shortest play. */
    const repair = async (): Promise<Verdict['mend']> => {
      const bad = [...failed].sort((a, b) => a.tick - b.tick || a.line - b.line)[0], c = game.cases.find((x) => x.scene === bad.scene && x.input === bad.input)!, p = right.get(c.id)!, where: Place[] = [], fix: Place[] = [], of = { from: bad.from, line: bad.line };
      const place = (k: Copy): Place => ({ file: k.file, line: k.line, text: k.was.trim(), what: k.what, now: k.now.trim() });
      // A game that cannot be read says itself where: its own words, and the name it takes the wrong one for.
      const said = (p.diags ?? []).flatMap((d) => { const t = game.files.get(basename(d.file))?.split('\n')[d.line - 1]; return t === undefined ? [] : [{ d, file: basename(d.file), t }]; });
      for (const { d, file, t } of said) where.push({ file, line: d.line, text: t.trim(), what: `${d.msg}${d.hint ? ` (${d.hint})` : ''}` });
      const names = said.flatMap(({ d, file, t }, i): Mend[] => { const from = d.fix?.from ?? /'([^']+)'/.exec(d.msg)?.[1], to = d.fix?.to ?? /did you mean '([^']+)'/.exec(d.hint ?? '')?.[1]; return from && to && t.includes(from) ? [{ id: -1 - i, kind: 'script', file, line: d.line, was: t, now: t.replace(from, to), what: `'${from}' -> '${to}'`, near: 0 }] : []; });
      const lines = said.map((x) => `${x.file}:${x.d.line}`), list = [...names, ...mends(game.files, bad.scene, [...new Set(failed.filter((f) => f.scene === bad.scene && f.input === bad.input && f.line === bad.line).map((f) => f.text))], bad.input ? game.files.get(bad.input)! : '', ran.get(c.id)).filter((k) => !lines.length || lines.includes(`${k.file}:${k.line}`))];
      const every = [...game.cases].sort((a, b) => right.get(a.id)!.ms - right.get(b.id)!.ms).map((x) => x.id), got: { k: Mend; mends: boolean; turned: string[] }[] = [], bads = failed.map((f) => ({ case: f.case, line: f.line }));
      let i = 0;
      await Promise.all(Array.from({ length: threads }, async () => {
        while (i < list.length && now() < until && new Set(got.filter((g) => g.mends).map((g) => `${g.k.file}:${g.k.line}`)).size < 3) {
          const k = list[i++], r = await hands.do({ id: id++, what: 'mend', cases: every, put: k, first: { case: c.id, line: bad.line }, bad: bads, until });
          if (r !== 'hung' && r.flips) got.push({ k, mends: !!r.mends, turned: r.turned ?? [] });
        }
      }));
      got.sort((a, b) => +b.mends - +a.mends || +(a.k.now === '') - +(b.k.now === '') || a.k.near - b.k.near || a.k.id - b.k.id);
      for (const g of got) { if (!where.some((w) => w.file === g.k.file && w.line === g.k.line)) where.push(place(g.k)); if (g.mends) fix.push(place(g.k)); }
      const of1: Record<string, Place[]> = {};
      for (const b of bads) { const key = `${b.case} ${b.line}`, mine = (of1[key] ??= []); if (said.length && b.case === c.id) mine.push(...where.slice(0, said.length)); for (const g of got) if (g.turned.includes(key) && !mine.some((w) => w.file === g.k.file && w.line === g.k.line)) mine.push(place(g.k)); }
      const lack = absent(game.files, bad.scene, [...new Set(failed.filter((f) => f.scene === bad.scene).map((f) => f.text))], bad.input ? game.files.get(bad.input)! : '');
      return { of, where, fix, of1, absent: lack, tried: i, all: list.length };
    };
    const none = new Set(o.still ?? game.checks.filter((c) => /^(?:\w+ -> )?(none|nothing|가만히|없음)\b/i.test(c.text) || c.text.split(' -> ').some((x) => x.trim() === 'none')).map((c) => c.n));

    // 2: the same with nothing pressed (played along with 1).
    const idleHolds = (n: number): boolean => {
      const mine = game.cases.filter((c) => c.tags.some((x) => x.n === n));
      return mine.length > 0 && mine.every((c) => { const s = still.get(c.id); return !!s && !s.failed.some((f) => tags(c, f.line).includes(n)); });
    };

    // A script can read a clock or a die: its plays once more, from a file of its own, must end the same.
    const twice: string[] = [], scripted = game.cases.filter((c) => /^use\s/m.test(game.files.get(c.scene)!) && !right.get(c.id)!.failed.length);
    if (scripted.length) await Promise.all(scripted.map(async (c) => {
      const r = await hands.do({ id: id++, what: 'twice', cases: [c.id], until: Infinity }, 5000);
      if (r !== 'hung' && r.played.some((p) => p.whole !== right.get(c.id)!.whole)) twice.push(`${c.scene}${c.input ? ` with ${c.input}` : ''}: two plays of it do not end the same (a script reads a clock or a die, or keeps something in a variable of its own)`);
    }));
    // Played again: every scene that a game comes back to, and every play in which a key starts it anew.
    const asks = (n: number): string[] => game.cases.flatMap((c) => c.tags.filter((x) => x.n === n).map((x) => game.files.get(c.from)!.split('\n')[x.line - 1].trim()));
    const ends = (x: string): string[] => checks.filter((n) => game.rows[n]?.is === x).flatMap((n) => asks(n).flatMap((l) => /^expect (?:event (\S+) by|count (\S+) (?:==|>=) [1-9])/.exec(l)?.slice(1).filter(Boolean) ?? [])).filter((e) => e !== 'load');
    const left: Left[] = [], ways: number[][] = [], from = startScene(dir).scene;
    // From the first scene on, by the plays that open another one, until one that carries something is there again.
    const go = (path: number[], at: string): void => {
      if (ways.length >= 8 || path.length > 6) return;
      const next = [...new Map(game.cases.filter((c) => c.scene === at && right.get(c.id)!.opened).map((c) => [right.get(c.id)!.opened, c] as const)).values()];
      if (path.some((p) => game.cases[p].scene === at)) { if (next[0] && /^ {2}keep /m.test(game.files.get(at)!)) ways.push([...path, next[0].id]); return; }
      for (const c of next) go([...path, c.id], right.get(c.id)!.opened!);
    };
    if (from && [...game.files].some(([f, t]) => f.endsWith('.kiln') && /^ {2}keep /m.test(t))) go([], from);
    if (!failed.length && !cannot.length && o.sieve !== false) await Promise.all([...ways, ...game.cases.filter((c) => c.input && !right.get(c.id)!.failed.length).map((c) => [c.id])].map(async (cases) => {
      const c = game.cases[cases[0]], is = (x: string): string[] => [...new Set(c.tags.flatMap((t) => (game.rows[t.n]?.is === x ? asks(t.n) : [])))], other = is('win').length && !is('lose').length ? 'lose' : is('lose').length && !is('win').length ? 'win' : undefined;
      const others = other && cases.length === 1 && !right.get(c.id)!.opened ? ends(other).filter((e) => !ends(other === 'win' ? 'lose' : 'win').includes(e)) : [];
      const mineEnds = other ? ends(other === 'win' ? 'lose' : 'win') : [], over = right.get(c.id)!.record?.events.find((e) => mineEnds.includes(e[1]))?.[0];
      const r = await hands.do({ id: id++, what: 'again', cases, end: right.get(cases[0])!.ticks, others: over === undefined ? [] : others, over, until: Infinity }, 5000);
      if (r !== 'hung') for (const x of r.left ?? []) if (!left.some((y) => y.key === x.key)) left.push(x);
    }));
    lap('twice');
    if (cannot.length) {
      void looking;
      ms.all = Math.round(now() - began);
      return { answer: 'not proved', cannot, twice, rows: checks.map((n) => ({ n, v: 'none', why: ['it could not be played here'], broke: 0, loose: [] })), unpromised: [], untouched: [], failed: [], ms, copies: { all: copies.length, played: 0, must: copies.filter((k) => k.kind !== 'script').length, late: 0, seen: 0, changed: 0, same: 0, idle: 0, hung: 0 } };
    }
    if (failed.length) {
      const mend = await repair();
      lap('mend');
      ms.all = Math.round(now() - began);
      const rows = checks.map((n): Row => { const bad = failed.filter((f) => f.check.includes(n)), mine = game.cases.some((c) => c.tags.some((x) => x.n === n)); if (!mine && person(n)) return { n, v: 'person', why: ['no state shows it: a person looks'], broke: 0 }; return bad.length ? { n, v: 'FAIL', why: bad.map((f) => `${f.from}:${f.line} ${f.text} -- ${f.note}`), broke: 0 } : { n, v: 'held', why: mine ? [] : ['no expect says anything of it'], broke: 0 }; });
      return { answer: 'wrong', look: await looking, twice, rows, unpromised: [], untouched: [], failed, mend, ms, copies: { all: copies.length, played: 0, must: 0, late: 0, seen: 0, changed: 0, same: 0, idle: 0, hung: 0 } };
    }

    if (o.sieve === false) { const seen = await looking; ms.all = Math.round(now() - began); return { answer: seen?.errors.length || twice.length ? 'wrong' : 'not proved', look: seen, twice, rows: [], unpromised: [], untouched: [], failed, ms, copies: { all: copies.length, played: 0, must: 0, late: 0, seen: 0, changed: 0, same: 0, idle: 0, hung: 0 } }; }
    const passed = new Set<string>(), other = new Map<number, Set<number>>();
    // 3: broken copies, each against the plays its line can matter in, the shortest first, to the first that fails.
    const broke = new Map<number, Set<number>>(checks.map((n) => [n, new Set()])), state = new Map<number, 'seen' | 'changed' | 'same' | 'idle' | 'hung'>();
    const uses = (k: Copy, c: Case): boolean => {
      if (right.get(c.id)!.failed.length) return false;
      if (k.file.endsWith('.ts')) return !!ran.get(c.id)?.[k.file]?.has(k.line);
      if (c.scene !== k.file) return false;
      // A rule about an event that never comes in this play cannot matter in it (unless a script reads the rules). A tally can: its number is shown all the same.
      const e = /^ {2}(?:trigger \S+|when) ([\w-]+)/.exec(k.was)?.[1];
      return !e || events.get(c.id)!.has(e) || [...game.files].some(([f, x]) => f.endsWith('.ts') && /['"`](trigger|tally|when)['"`]/.test(x));
    };
    // A copy that throws or cannot be read fails whatever is asked of it: it is seen, and says nothing for any promise.
    const sigs = Object.fromEntries([...right].map(([i, p]) => [i, p.sig])), others = new Map<number, Map<number, Record_>>();
    const credit = (k: Copy, ps: Played[]): boolean => { let any = false; for (const p of ps) for (const f of p.failed) { any = true; if (!p.error) for (const n of tags(game.cases[p.case], f.line)) broke.get(n)?.add(k.id); } return any; };
    const byLength = [...game.cases].sort((a, b) => right.get(a.id)!.ms - right.get(b.id)!.ms);
    const cases = new Map(copies.map((k) => [k.id, byLength.filter((c) => uses(k, c))]));
    // Plays that broke copies of the same line, then of the same file, then any, go first: most copies end in their first play.
    const hits = new Map<string, number>(), cost = (c: Case): number => right.get(c.id)!.ms + 1;
    const worth = (k: Copy, c: Case): number => ((hits.get(`${k.file}:${k.line} ${c.id}`) ?? 0) * 20 + (hits.get(`${k.file} ${c.id}`) ?? 0) + 0.5) / cost(c);
    const one = async (k: Copy, due = Infinity): Promise<void> => {
      const mine = cases.get(k.id)!;
      if (!mine.length) return void state.set(k.id, 'idle');
      const w = new Map(mine.map((c) => [c.id, worth(k, c)])), promised = mine.filter((c) => c.tags.length).sort((x, y) => w.get(y.id)! - w.get(x.id)!);
      // Plays that promise something first; the others only say whether anything changed.
      const r = await hands.do({ id: id++, what: 'copy', copy: k.id, cases: [...promised, ...mine.filter((c) => !c.tags.length)].map((c) => c.id), sigs, until: due });
      if (r === 'hung' || r.played.some((p) => p.error?.includes(LOOPS))) return void state.set(k.id, 'hung');
      const hit = credit(k, r.played), last = r.played.at(-1);
      if (hit && last) for (const key of [`${k.file}:${k.line} ${last.case}`, `${k.file} ${last.case}`]) hits.set(key, (hits.get(key) ?? 0) + 1);
      for (const p of r.played) if (!p.failed.length) { passed.add(`${k.id} ${p.case}`); if (p.record) (others.get(k.id) ?? others.set(k.id, new Map()).get(k.id)!).set(p.case, p.record); if (p.sig !== right.get(p.case)!.sig) (other.get(p.case) ?? other.set(p.case, new Set()).get(p.case)!).add(k.id); }
      if (r.late && !hit) return;
      if (!hit && r.played.every((p) => p.sig.split('/')[0] === right.get(p.case)!.sig.split('/')[0])) looks.add(k.id);
      state.set(k.id, hit ? 'seen' : r.played.some((p) => p.sig !== right.get(p.case)!.sig) ? 'changed' : 'same');
    };
    // What the verdict needs is played to the end however long it takes: the same game has the same verdict on every machine.
    // Only the rest of the scripts stops when the time is up (`due`).
    const each = async <T>(todo: T[], f: (x: T) => Promise<void>, due = Infinity): Promise<void> => { let i = 0; await Promise.all(Array.from({ length: threads }, async () => { while (i < todo.length && now() < due) await f(todo[i++]); })); };
    const must = copies.filter((k) => k.kind !== 'script' && k.kind !== 'thing'), more = copies.filter((k) => k.kind === 'script');
    // What each row must be seen to know (about.ts): a copy of what it names, and its numbers one more and one less.
    /** When the events came that the row's expects ask of, in seconds. */
    const happened = (n: number): number[] => { const names = new Set(asks(n).flatMap((a) => /^expect (?:event|count) ([\w-]+)/.exec(a)?.[1] ?? [])); return game.cases.filter((c) => c.tags.some((x) => x.n === n)).flatMap((c) => right.get(c.id)!.record!.events.filter((e) => names.has(e[1])).map((e) => e[0] / 60)); };
    const figures = new Set([...game.files].flatMap(([f, x]) => [...x.matchAll(f.endsWith('.input') ? /^\s*\d+\s+(\d)\s+(?:down|tap)\b/gm : /\bkey=(\d)\b/g)].map((m) => m[1])));
    const written = new Set([...game.files].flatMap(([f, x]) => (/\.(kiln|ts)$/.test(f) ? (x.replace(/^\s*(?:#(?![0-9a-f]{3,8}\b)|\/\/|expect ).*$/gm, '').match(/(?<![\w.#])\d+(?:\.\d+)?(?![\w.])/g) ?? []).map(Number) : [])));
    // A play that opens its own scene anew has everything back as it was at the start: that it opens is all there is to promise of the things.
    const anew = (n: number): boolean => asks(n).some((l) => /^expect (?:event load|count load (?:==|>=?) [1-9])/.test(l)) && game.cases.some((c) => c.tags.some((t) => t.n === n) && right.get(c.id)?.opened === c.scene);
    // A number that two rows say (won within 30 seconds, lost after 30) is held by the promise when either of them holds it.
    const about = new Map(checks.map((n) => [n, demands(n, game.rows[n]?.text ?? '', asks(n), copies, game.rows[n]?.is === 'thing' || none.has(n), happened(n), figures, written)])), wants = [...about].flatMap(([n, a]) => a.list.filter((d) => d.kind !== 'about' || !anew(n))), met = (d: Demand): boolean => d.copies.some((k) => broke.get(d.n)!.has(k.id) || (d.kind === 'number' && [...broke.values()].some((b) => b.has(k.id))));
    // A promise that no copy failed first may only have come second: the copies again, in its own plays, with its own expects alone.
    const alone = async (d: Demand): Promise<void> => {
      const rank = (k: Copy): number => (state.get(k.id) === 'seen' ? 0 : state.get(k.id) === 'changed' ? 1 : k.kind === 'thing' ? 2 : 3), from = [...d.copies].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
      for (const k of from) {
        if (['same', 'idle', 'hung'].includes(state.get(k.id) ?? '') || broke.get(d.n)!.has(k.id)) continue;
        for (const c of byLength.filter((x) => x.tags.some((t) => t.n === d.n) && cases.get(k.id)!.includes(x) && !passed.has(`${k.id} ${x.id}`))) {
          if (met(d) && !o.count) return;
          const r = await hands.do({ id: id++, what: 'copy', copy: k.id, cases: [c.id], only: d.n, until: Infinity });
          if (r !== 'hung') credit(k, r.played);
        }
      }
    };
    if (o.row === undefined) await each(must, (k) => one(k));
    lap('must');
    await each(wants.filter((d) => !met(d)), alone);
    lap('alone');
    if (o.row === undefined) await each(more, (k) => one(k, until), until);
    lap('more');

    /** Is this thing or event one the row speaks of, by its words or by its expects? */
    const ofRow = (n: number): ((name: string) => boolean) => {
      const own = new Set([...about.get(n)!.names, ...asks(n).flatMap((a) => /^expect (?:at \d+ ([\w-]+)\.|(?:count|event|gone|never|reach) #?([\w-]+))/.exec(a)?.slice(1).filter(Boolean) ?? []).flatMap((x) => x.split(/[-_]/).map(stem))]);
      return (name) => name.split('.')[0].split(/[-_]/).some((w) => own.has(stem(w)));
    };
    const seen = await looking;
    lap('look');
    const late = must.filter((k) => !state.has(k.id)).length, count = (s: string): number => [...state.values()].filter((x) => x === s).length;
    // What is read out of the words of a row is a guess: it is told, and holds nothing up. Only what was played does.
    const guesses: string[] = [];
    const wides: string[] = [], says = (n?: number) => (v: string): boolean => n !== undefined && /^\d+$/.test(v) && wordOf(game.rows[n]?.text ?? '', +v) !== undefined;
    const offer = (c: Case, r: Record_, n?: number, of?: (name: string) => boolean): string[] => tells(right.get(c.id)!.record!, r, still.get(c.id)?.record, false, of, says(n));
    // A line for a demand that is not met: true of the game, and false of a copy that breaks the very thing. None is offered when there is none.
    const lineFor = new Map<Demand, { from: string; line: number; add: string; or?: string[] } | undefined>();
    await each(wants.filter((d) => !met(d)), async (d) => {
      const own = ofRow(d.n);
      for (const k of d.copies.filter((x) => !['same', 'idle', 'hung'].includes(state.get(x.id) ?? '')).slice(0, d.kind === 'number' ? 4 : 12)) for (const c of byLength.filter((x) => x.tags.some((t) => t.n === d.n) && cases.get(k.id)!.includes(x))) {
        if (lineFor.has(d)) return;
        const r = await hands.do({ id: id++, what: 'copy', copy: k.id, cases: [c.id], whole: true, until: Infinity }), rec = r === 'hung' || r.played[0]?.error ? undefined : r.played[0]?.record, [add, ...or] = rec ? offer(c, rec, d.n, d.kind === 'any' ? own : undefined) : [];
        if (add) lineFor.set(d, { from: c.from, line: c.tags.find((x) => x.n === d.n)!.line, add, or });
      }
    });
    lap('lines');
    // "Press before the start: nothing moves." It holds with nothing pressed, and says something all the same when there is a
    // broken copy that fails it only because of the keys.
    const byKeys = new Set<number>();
    await each(checks.filter((n) => !none.has(n) && game.rows[n]?.is !== 'lose' && idleHolds(n)), async (n) => {
      for (const kid of [...broke.get(n)!].slice(0, 12)) for (const c of game.cases.filter((x) => x.tags.some((t) => t.n === n))) {
        if (byKeys.has(n)) return;
        const r = await hands.do({ id: id++, what: 'still', copy: kid, cases: [c.id], until: Infinity }), held = r !== 'hung' && r.still?.[0] && !r.still[0].error && !r.still[0].failed.some((f) => tags(c, f.line).includes(n));
        if (held) { const keyed = await hands.do({ id: id++, what: 'copy', copy: kid, cases: [c.id], whole: true, until: Infinity }); if (keyed !== 'hung' && !keyed.played[0]?.error && keyed.played[0]?.failed.some((f) => tags(c, f.line).includes(n))) byKeys.add(n); }
      }
    });
    const scenes = [...game.files.keys()].filter((f) => f.endsWith('.kiln'));
    /** Scenes that a play of an end row is played in: what an end screen opens is the way back, not the end. */
    const ends0 = new Set(game.cases.filter((c) => c.tags.some((x) => /^(win|lose)$/.test(game.rows[x.n]?.is ?? ''))).map((c) => c.scene));
    const first0 = startScene(dir).scene;
    const labels = (f: string): string => [...(game.files.get(f) ?? '').matchAll(/^ {2}label (\S+)/gm)].map((m) => m[1]).sort().join('|');
    const openedBy = (is: string): Set<string> => new Set(game.cases.filter((c) => c.tags.some((x) => game.rows[x.n]?.is === is)).flatMap((c) => right.get(c.id)!.opened ?? []));
    /** What a person would see of the row on the screen, held against what it says. */
    const onScreen = (n: number, mine: Case[]): Seen[] => {
      const row = game.rows[n], out: Seen[] = [], wrong = (text: string, todo: string, sure = false): void => void out.push({ text, mend: 'game', do: todo, ...(sure ? { sure } : {}) }), short = (text: string, todo: string): void => void out.push({ text, mend: 'promise', do: todo });
      if (!row) return out;
      const words = saidWords(row.text), lines = asks(n), plays = mine.map((c) => right.get(c.id)!);
      // The scene it names is the one that opens.
      const named = scenes.filter((f) => words.has(stem(f.replace(/\.kiln$/, ''))) && !mine.some((c) => c.scene === f)), opened = [...new Set(plays.flatMap((p) => p.opened ?? []))];
      const strays = opened.filter((f) => !named.includes(f) && !mine.some((c) => c.scene === f));
      if (named.length && strays.length && lines.some((l) => /expect (event|count) load\b/.test(l))) wrong(`it speaks of ${named.join(', ')}, and what opens is ${strays.join(', ')}`, `open ${named[0]} there (load:${named[0]})`);
      if (row.is === 'win' || row.is === 'lose') {
        // The end screen it reads is the one its own play opens.
        const read = mine.map((c) => c.scene).find((f) => ends0.has(f) && opened.length && !opened.includes(f) && f !== first0 && mine.filter((c) => c.scene === f).every((c) => { const to = right.get(c.id)!.opened; return !to || to === first0; }));
        if (read) wrong(`it reads the screen of ${read}, and what its play opens is ${opened.join(', ')}`, `open ${read} there (load:${read})`);
        const both = [...openedBy('win')].filter((f) => openedBy('lose').has(f) && opened.includes(f) && !mine.some((c) => c.scene === f) && !ends0.has(f));
        if (both.length) wrong(`winning and losing open the same scene, ${both.join(', ')}`, 'open a scene of its own for each');
        const alike = [...openedBy('win')].flatMap((f) => [...openedBy('lose')].filter((g) => g !== f && opened.includes(row.is === 'win' ? f : g) && !ends0.has(f) && !ends0.has(g) && labels(f) && labels(f) === labels(g)).map((g) => `${f} and ${g}`));
        if (alike.length) wrong(`winning and losing end in screens that say the same, ${alike[0]}`, 'let each say how it ended');
        // An end that nobody sees is none: nothing opens, nothing waits for its event, and no text changes after it.
        const of = (re: RegExp): string[] => lines.flatMap((l) => re.exec(l)?.[1] ?? []).filter((e) => e !== 'load'), ends = of(/^expect event ([\w-]+)/).length ? of(/^expect event ([\w-]+)/) : of(/^expect count ([\w-]+) == [1-9]/);
        const waits = (e: string): boolean => [...game.files].some(([f, x]) => f.endsWith('.kiln') && new RegExp(`^ {2}when ${e}\\b|trigger \\S+ ${e} \\S*(?:load|emit|despawn):|(?:then=|timer \\S+ )${e} (?:load|emit)`, 'm').test(x));
        if (ends.length && !opened.length && ends.every((e) => !waits(e) && !plays.some((p) => p.after?.[e]))) wrong(`'${ends.at(-1)}' comes, and nothing on the screen shows it: no scene opens, no text changes and no line waits for it`, `show that it is ${row.is === 'win' ? 'won' : 'lost'}: when ${ends.at(-1)} load: a scene that says so`, true);
      }
      // A count that goes up is one that can be read, and reads as it is.
      for (const c of mine) for (const x of c.tags.filter((y) => y.n === n)) {
        const m = /^expect at (\d+) ([\w-]+)\.([\w-]+)\.([\w-]+) == (-?\d{1,9})$/.exec(game.files.get(c.from)!.split('\n')[x.line - 1].trim()), texts = m && right.get(c.id)!.texts?.[+m[1]];
        if (!m || !texts || /^(pos|vel|box|sprite|label|timer)$/.test(m[3])) continue;
        const v = +m[5], names = m[3] === 'tally' ? [stem(m[2])] : [stem(m[4])], said = texts.flatMap(pairs).filter(([w]) => names.includes(w));
        // Where two things have such a number (two cars, each with its laps), the text may well be of the other.
        const owners = (game.files.get(c.scene)!.match(new RegExp(`^ {2}${m[3]}\\b`, 'gm')) ?? []).length;
        if (said.length && (m[3] === 'tally' || owners < 2) && said.every(([, k]) => k !== v)) wrong(`${m[2]}.${m[3]}.${m[4]} is ${v} at ${m[1]}, and the screen says '${said[0][0]} ${said[0][1]}'`, 'write the number that it is');
        else if (COUNTS.test(row.see) && (m[3] === 'tally' || words.has(stem(m[4]))) && !said.length && !texts.some((t) => new RegExp(`(?<!\\d)${v}(?!\\d)`).test(t))) wrong(`${m[2]}.${m[3]}.${m[4]} is ${v} at ${m[1]}, and no text on the screen says ${v}`, `show it: a label with % on ${m[2]}`);
      }
      // One more is one more, and what is gone is asked to be gone (or where it is then).
      if (/\bone (?:more|less|fewer)\b|\bby one\b|\bone (?:life|coin|point)\b|하나[가를]? ?(?:더 )?(?:는|늘|준|줄)|1[이가]? ?(?:는|늘|준|줄)/i.test(row.see)) {
        const steps = new Map<string, number[]>();
        for (const l of lines) { const m = /^expect at \d+ (\S+\.tally\.n|\S+) == (-?\d+)$/.exec(l); if (m && !/\.(pos|vel|box|sprite|label)\./.test(m[1])) (steps.get(m[1]) ?? steps.set(m[1], []).get(m[1])!).push(+m[2]); }
        for (const [k, xs] of steps) { const by = xs.slice(1).map((x, i) => Math.abs(x - xs[i])).filter(Boolean); if (by.length && !by.includes(1)) wrong(`it says one more or one less, and ${k} goes from ${xs[0]} to ${xs.find((x) => x !== xs[0])}`, 'change it by one'); }
      }
      if (/disappear|vanish|\b(?:is|are) gone\b|사라/i.test(row.see) && !lines.some((l) => /^expect (?:gone|count \S+ == 0|at \d+ \S+\.(?:pos|sprite)\.)/.test(l))) short('it says that something is gone, and no expect asks for that', 'expect gone NAME by N, or where it is then');
      // A rule or a key does something: what is asked before and after is not all the same.
      if (/^(rule|control)$/.test(row.is) && CHANGES.test(row.see) && !/stay|still|not?\b|stop|remain|same|그대로|않|안 |멈|막/i.test(row.see) && !lines.some((l) => /^expect (?:gone|event|reach)|^expect count \S+ (?:== [1-9]|>)/.test(l))) {
        const seen = new Map<string, Set<string>>();
        for (const l of lines) { const m = /^expect at \d+ (\S+) (?:==|!=|<|>|<=|>=) (\S+)$/.exec(l); if (m) (seen.get(m[1]) ?? seen.set(m[1], new Set()).get(m[1])!).add(/ == /.test(l) ? m[2] : l); }
        if (seen.size && [...seen.values()].every((x) => x.size === 1) && lines.length > seen.size) short('what it asks for is the same before and after: nothing is said to change', 'expect what it is after, where it is another thing than before; if the game does not change it, change the game');
      }
      // A play made for this row alone asks for something after the last thing done in it.
      const own = mine.filter((c) => c.input && c.from === c.input && c.tags.every((x) => x.n === n)).map((c) => ({ c, last: Math.max(-1, ...[...game.files.get(c.input!)!.matchAll(/^\s*(\d+)\s+\S+\s+(?:down|tap)\b/gm)].map((m) => +m[1])) }));
      if (/^(rule|win|lose)$/.test(row.is) && own.length === mine.length && own.length && own.every(({ c, last }) => last >= 0 && c.tags.every((x) => +(/(?:at|by) (\d+)/.exec(game.files.get(c.from)!.split('\n')[x.line - 1])?.[1] ?? Infinity) <= last))) short(`nothing is asked after the last key of its play (at ${own[0].last})`, 'expect what comes of that key');
      // What is to be seen of a key comes after it is pressed.
      if (/^(control|rule)$/.test(row.is)) for (const [key, name] of KEYS_SAID) if (name.test(row.text) && (!/^(left|right|up|down)$/.test(key) || /\b(?:press|hold|tap)\b|누른|누르/i.test(row.text))) {
        const at = mine.map((c) => ({ c, t: c.input === undefined ? undefined : [...game.files.get(c.input)!.matchAll(/^\s*(\d+)\s+(\S+)\s+(?:down|tap)\b/gm)].find((m) => m[2] === key)?.[1] })).filter((x) => x.t !== undefined);
        if (at.length && at.every(({ c, t }) => c.tags.filter((x) => x.n === n).every((x) => +(/(?:at|by) (\d+)/.exec(game.files.get(c.from)!.split('\n')[x.line - 1])?.[1] ?? Infinity) <= +t!))) short(`it speaks of the key '${key}', and none of its expects comes after it is pressed (at ${at[0].t})`, 'expect what comes of that key');
      }
      // A text that is asked for is one the row speaks of.
      const asked = lines.flatMap((l) => /\.label\.text == (\S+)$/.exec(l)?.[1] ?? []);
      if (row.is === 'thing' && /\bsays?\b|\breads?\b|["“`]|보인다|나온다/i.test(row.see) && asked.length && words.size && !asked.some((t) => [...saidWords(t.replace(/_/g, ' '))].some((w) => words.has(w)))) wrong(`it asks for the text '${asked[0].replace(/_/g, ' ')}', and the row does not speak of such a text`, 'write the text that the row speaks of, and expect that');
      return out.filter((x, i) => out.findIndex((y) => y.text === x.text) === i).slice(0, 3);
    };
    const rows = checks.map((n): Row => {
      const mine = game.cases.filter((c) => c.tags.some((x) => x.n === n)), bad = failed.filter((f) => f.check.includes(n)), why: string[] = [];
      if (!mine.length && person(n)) return { n, v: 'person', why: ['no state shows it: a person looks'], broke: 0 };
      if (!mine.length) return { n, v: 'none', why: ['no expect says anything of it'], broke: 0 };
      if (bad.length) return { n, v: 'FAIL', why: bad.map((f) => `${f.from}:${f.line} ${f.text} -- ${f.note}`), broke: 0 };
      const first = { from: mine[0].from, line: mine[0].tags.find((x) => x.n === n)!.line }, loose: NonNullable<Row['loose']> = [];
      for (const d of about.get(n)!.list) if (wants.includes(d) && !met(d)) {
        const by = lineFor.get(d), at = d.copies[0];
        if (d.kind === 'any') { why.push(`none of the ${must.length + more.length} broken copies breaks it`); loose.push({ why: 'unbroken', ...first, ...by }); }
        else if (!broke.get(n)!.size) continue; // said already
        else if (d.kind === 'about') { const text = `its expects fail on no copy that touches what it speaks of (${d.says})${by ? '' : `; no line that would show it was found, its play ends at ${Math.max(...mine.map((c) => right.get(c.id)!.ticks))}`}`; guesses.push(`check ${n}: ${text}`); }
        else { const text = `it says ${d.says}, and with ${at.by === 1 ? 'one more' : 'one less'} in ${at.file}:${at.line} '${at.was.trim()}' it holds as well`; why.push(text); loose.push({ why: 'number', ...first, ...by, text }); }
      }
      for (const { v, at } of about.get(n)!.lacks) { const text = at ? `it says ${v}, and ${at.file}:${at.line} '${at.was.trim()}' has another number` : `it says ${v}, and neither a rule of the game nor an expect of it has that number`; guesses.push(`check ${n}: ${text}`); }
      // A game is lost by doing nothing as well as by doing wrong.
      if (!none.has(n) && game.rows[n]?.is !== 'lose' && idleHolds(n) && !byKeys.has(n)) { why.push('it holds with nothing pressed (if there is nothing to do, say none under Do)'); const c = mine.find((x) => still.get(x.id)?.record && offer(x, still.get(x.id)!.record!, n, ofRow(n)).length), [add, ...or] = c ? offer(c, still.get(c.id)!.record!, n, ofRow(n)) : []; loose.push({ why: 'no-act', ...(c ? { from: c.from, line: c.tags.find((x) => x.n === n)!.line, add, or } : first) }); }
      // An event is asked for by its name alone, and more than one thing gives it: it comes with nothing pressed, of another one.
      if (!none.has(n) && game.rows[n]?.is !== 'lose') for (const c of mine) for (const x of c.tags.filter((y) => y.n === n)) {
        const line = game.files.get(c.from)!.split('\n')[x.line - 1].trim(), m = /^expect (?:event (\S+) by|count (\S+) (?:>=?|==) \d+ at) (\d+)$/.exec(line), e = m?.[1] ?? m?.[2], by = m?.[3], idle = still.get(c.id);
        if (!e || e === 'load' || !idle?.record || idle.failed.some((f) => f.line === x.line)) continue;
        const of = (r: Record_): Set<string> => new Set(r.events.filter((y) => y[1] === e && y[0] <= +by!).map((y) => y[2])), here = of(right.get(c.id)!.record!), there = of(idle.record), cars = e === 'lap' ? [...game.files.get(c.scene)!.matchAll(/^entity (\S+)\n(?: {2}.*\n)*? {2}car\b/gm)].map((m) => m[1]) : [];
        const own = [...new Set([...here, ...cars])].filter((o) => !there.has(o));
        if (!there.size || !own.length) continue;
        const laps = own.flatMap((o) => Object.entries(right.get(c.id)!.record!.at).flatMap(([t, f]) => { const k = `${o}.car.lap`, was = idle.record!.at[+t]?.[k]; return e === 'lap' && was !== undefined && +f[k] > +was ? [`expect at ${t} ${k} > ${was}`] : []; })), [add, ...or] = [...laps.slice(-1), ...offer(c, idle.record, n, (k) => own.includes(k.split('.')[0])).filter((l) => !/ load /.test(l))], text = `'${line}' does not say whose '${e}': with nothing pressed it holds as well, by ${[...there].join(', ')}`;
        why.push(text); loose.push({ why: 'off', from: c.from, line: x.line, text, ...(add ? { add, or } : {}) });
      }
      // What is to be seen is said of the screen: a row that speaks of it and whose expects name nothing that is on it says less than it promises.
      const see = game.rows[n]?.see ?? '';
      if (ON_SCREEN.test(see) && !mine.some((c) => (right.get(c.id)!.sight ?? []).some((x) => x.how !== 'nothing to see' && tags(c, x.line).includes(n)) || c.tags.some((x) => x.n === n && /expect (gone|event load|count load)\b/.test(game.files.get(c.from)!.split('\n')[x.line - 1])))) {
        const text = 'it speaks of what is to be seen, and its expects ask of nothing on the screen';
        guesses.push(`check ${n}: ${text}`);
      }
      for (const { text, mend, do: todo, sure } of onScreen(n, mine)) {
        if (!sure) { guesses.push(`check ${n}: ${text}`); continue; }
        why.push(text);
        // Of what is gone, the line is at hand: a thing the row names (or that its own events are of) that was there and is not.
        const by = !/^it says that something is gone/.test(text) ? undefined : mine.flatMap((c) => { const names = right.get(c.id)!.left ?? [], x = names.find((y) => ofRow(n)(y)), at = right.get(c.id)!.record!.end; return x ? [{ from: c.from, line: c.tags.find((y) => y.n === n)!.line, add: `expect gone ${x} by ${at}` }] : []; })[0];
        loose.push({ why: 'seen', ...first, ...by, text, mend, do: todo });
      }
      for (const x of wide(game, mine, n, notes)) wides.push(says(n)(x.was) ? `check ${n}: ${x.text}` : x.where);
      const changed = new Set([...broke.get(n)!, ...mine.flatMap((c) => [...(other.get(c.id) ?? [])])]).size;
      return { n, v: why.length ? 'loose' : 'shown', why, broke: broke.get(n)!.size, changed, loose };
    });
    // The same line in another scene of the game, where a promise breaks without it: a second level is made of the rules of the first.
    const twin = (k: Copy): boolean => { const by = copies.find((o) => o.kind === k.kind && o.file !== k.file && o.block === k.block && o.was.trim() === k.was.trim() && state.get(o.id) === 'seen'); if (by && state.get(k.id) === 'idle') wides.push(`no play comes to ${k.file}:${k.line} '${k.was.trim()}'; the same line is promised in ${by.file}:${by.line}`); return !!by; };
    const unpromised: Copy[] = [], missed = copies.filter((k) => (k.kind === 'cond' || (k.kind === 'rule' && SAYS.test(k.was))) && state.get(k.id) === 'changed' && !looks.has(k.id)), onlyLooks = copies.filter((k) => (k.kind === 'cond' || (k.kind === 'rule' && SAYS.test(k.was))) && state.get(k.id) === 'changed' && looks.has(k.id)), fed = (k: Copy): boolean => { const e = /^ {2}(?:tally|when) ([\w-]+)/.exec(k.was)?.[1]; return !e || [...game.files].some(([f, x]) => (f.endsWith('.kiln') ? new RegExp(`^ {2}(trigger \\S+ ${e}\\b|button ${e}\\b|.*(emit:|then=)${e}\\b)`, 'm') : new RegExp(`['"\`]${e}['"\`]`)).test(x)); }, untouched = copies.filter((k) => fed(k) && !twin(k) && k.kind === 'rule' && SAYS.test(k.was) && (state.get(k.id) === 'idle' || (/^ {2}timer\b/.test(k.was) && state.get(k.id) === 'changed' && [...(others.get(k.id) ?? [])].every(([c, r]) => same(r, right.get(c)!.record!)))));
    // For each rule nobody promises, the line that would: true of the game as it is, and not of the game without the rule.
    // Where no expect can tell the two apart (a label that the engine fills in as it draws), that is said and not held against it.
    // What CHECKS.md says nobody asked for is told and not held against it.
    const stays = keptOf(game.list), adds: Add[] = [], unsaid: Copy[] = [], free = notAsked(game.list), let_ = (k: Copy): boolean => free.has(k.was.trim().replace(/\s+/g, ' ')), request = /^>\s*request\s*:\s*(.*)$/im.exec(game.list)?.[1] ?? '', extra: Extra[] = [...new Map([...missed, ...untouched].filter(let_).map((k) => [`${k.file}:${k.line}`, k])).values()].map((k) => { const said = speaksOf(k, request, game.rows); return { file: k.file, line: k.line, was: k.was.trim(), ...(said ? { said } : {}) }; });
    for (const k of missed) if (!untouched.includes(k) && !let_(k)) {
      const by = [...(others.get(k.id) ?? [])].flatMap(([id, r]) => { const [line, ...or] = offer(game.cases[id], r); return line ? [{ c: game.cases[id], line, or }] : []; })[0];
      if (!by) unsaid.push(k); else { unpromised.push(k); const same = adds.find((a) => a.line === by.line && a.to === by.c.from); if (!same) adds.push({ file: k.file, at: k.line, to: by.c.from, line: by.line, or: by.or, of: [k.was.trim()] }); else if (!same.of.includes(k.was.trim())) same.of.push(k.was.trim()); }
    }
    // Nothing says which scene comes first, and the one that would is only an end: one that no line opens any more.
    const start = startScene(dir), firstOnly = !start.declared && scenes.length > 1 && start.scene && !scenes.some((f) => game.files.get(f)!.includes(`load:${start.scene}`)) ? [...new Set(game.cases.filter((c) => c.scene === start.scene).flatMap((c) => c.tags.map((x) => game.rows[x.n]?.is ?? '')))] : [];
    if (seen && firstOnly.length && firstOnly.every((x) => x === 'thing')) seen.unseen.push(`${start.scene} is opened by no line of the game, so the game starts in it (kiln.json {"start": ...} says which comes first)`);
    const odd = o.row !== undefined ? [] : scenes.flatMap((f) => unlike(game.files.get(f)!).map((x) => `${f}: ${x}`));
    lap('rows');
    ms.all = Math.round(now() - began);
    return {
      answer: seen?.errors.length || twice.length ? 'wrong' : !seen || seen.unseen.length || left.some((x) => !stays.has(x.key)) || hidden.length || self.length || rows.some((r) => r.v !== 'shown' && r.v !== 'person') || unpromised.length || untouched.some((k) => !let_(k)) || late || !rows.length ? 'not proved' : 'right by its promise',
      look: seen, left: left.filter((x) => !stays.has(x.key)), twice, rows, unpromised, untouched: untouched.filter((k) => !let_(k)), extra, looks: onlyLooks, failed, hidden, self, adds, unsaid, wide: [...new Set([...guesses, ...wides, ...odd])], bases: Object.fromEntries(game.cases.map((c) => { const at = right.get(c.id)?.record?.at ?? {}; return [c.from, { idle: still.get(c.id)?.record?.at, start: at[Math.min(...Object.keys(at).map(Number))] }]; })), untested: must.filter((k) => k.kind === 'cond' && ['same', 'idle'].includes(state.get(k.id) ?? '')), rest: more.filter((k) => state.get(k.id) === 'changed' && !looks.has(k.id)), first: Object.fromEntries(game.cases.flatMap((c) => c.tags.map((x) => [x.n, { from: c.from, line: x.line }] as const)).reverse()), ms, copyStates: [...state],
      copies: { all: must.length + more.length, played: state.size, must: must.length, late, seen: count('seen'), changed: count('changed'), same: count('same'), idle: count('idle'), hung: count('hung') },
    };
  } finally { await hands.close(); rmSync(tmp, { recursive: true, force: true }); }
}

interface Wide { from: string; line: number; /** the number that came */ was: string; where: string; text: string; to: string }
/**
 * A promise wider than what it is about, by what it held at in the right play: another value than one
 * (!=), more than one of a thing that is counted (>= 3 where it was 3 would let 4 pass), and a time far
 * later than the thing came. A place or a speed may be
 * said by a bound: it is a measure, not a count. But a bound at the very value it had says nothing that == does not say better.
 */
function wide(game: Promised, mine: Case[], n: number, notes: Map<number, Record<number, Note>>): Wide[] {
  const out: Wide[] = [];
  for (const c of mine) for (const x of c.tags.filter((y) => y.n === n)) {
    const text = game.files.get(c.from)!.split('\n')[x.line - 1].trim(), e = notes.get(c.id)?.[x.line];
    if (!e) continue;
    const real = /^actual (-?[\d.]+)$/.exec(e.note)?.[1], at = /^tick (\d+)/.exec(e.note)?.[1], where = `${c.from}:${x.line} '${text}'`;
    if (real !== undefined && (e.op === '!=' || ((e.op === '>=' || e.op === '<=') && (e.whole || +real === +text.split(' ').at(-1)!)) || (e.counts && e.op !== '=='))) out.push({ from: c.from, line: x.line, was: real, where: `${where} lets more than one value pass`, text: `${where} lets more than one value pass, and it was ${real}: say == ${real}`, to: `it was ${real}, so say == ${real}` });
    if (at !== undefined && Number.isFinite(e.by) && e.by > 3 * +at + 60) { const by = Math.ceil((+at + 30) / 10) * 10; out.push({ from: c.from, line: x.line, was: /\bseconds?\b|\bsec\b|초/i.test(game.rows[n]?.text ?? '') ? String(Math.round(+at / 60)) : '', where: `${where} asks for it long after it came`, text: `${where} and it came at ${at}: say by ${by}`, to: `it came at ${at}, so say by ${by}` }); }
  }
  return out;
}

/** The last things that happened before a promise failed. */
export const before = (f: Verdict['failed'][number]): { tick: number; name: string }[] => (f.saw ?? []).filter((e) => e.tick <= f.tick || !f.tick).slice(-8);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Counted from when the process began: its start is part of the five seconds.
  const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
  let told = false;
  process.on('exit', (code) => { if (!told) { console.log('not proved: the proof ended before it had an answer'); process.exitCode = code || 2; } });
  const v = await verify(args[0], { budget: +(opt('--budget') ?? 5), threads: opt('--threads') ? +opt('--threads')! : undefined, began: performance.timeOrigin });
  told = true;
  if (args.includes('--json')) console.log(JSON.stringify(v));
  else if (v.answer === 'wrong' && !v.mend) console.log([...v.look!.errors, ...v.twice].map((x) => `wrong whatever is promised  ${x}`).join('\n') + `\nms ${Object.entries(v.ms).map(([k, x]) => `${k} ${x}`).join(', ')}\nwrong`);
  else {
    for (const r of v.rows) console.log(`check ${r.n} ${r.v}${r.v === 'shown' ? `  ${r.broke} broken copies seen` : ''}${r.why.map((w) => `\n    ${w}`).join('')}`);
    for (const k of v.unpromised) console.log(`${k.kind === 'cond' ? 'condition' : 'rule'} nobody promises  ${k.file}:${k.line}  ${k.kind === 'cond' ? k.what : k.was.trim()}`);
    for (const a of v.adds ?? []) console.log(`  to promise ${a.file}:${a.at}, under a new check in ${a.to}:  ${a.line}`);
    for (const r of v.rows) for (const l of r.loose ?? []) if (l.add) console.log(`  to show check ${r.n}, under it in ${l.from}:  ${l.add}`);
    for (const x of v.left ?? []) console.log(x.text ? `played on  ${x.text}: is it to be so (> kept: "${x.key}": why)?` : `played again  ${x.key} was ${x.was} at the first start, and is another one after ${x.at}: is it to stay (> kept: "${x.key}": why) or to start anew?`);
    for (const k of v.extra ?? []) console.log(`nobody asked for it, says CHECKS.md  ${k.file}:${k.line}  ${k.was}${k.said ? `  -- but see ${k.said}` : ''}`);
    for (const w of v.wide ?? []) console.log(`note  ${w}`);
    for (const k of v.untested ?? []) console.log(`note  no play tells this condition from its opposite  ${k.file}:${k.line}  ${k.what}`);
    for (const k of v.unsaid ?? []) console.log(`note  no expect can say what this does, a person has to look  ${k.file}:${k.line}  ${k.was.trim()}`);
    for (const k of v.looks ?? []) console.log(`note  only the look changes and nobody promises it  ${k.file}:${k.line}  ${k.kind === 'cond' ? k.what : k.was.trim()}`);
    for (const k of v.untouched) console.log(`rule no play comes to  ${k.file}:${k.line}  ${k.was.trim()}`);
    for (const x of v.cannot ?? []) console.log(`cannot be judged here  ${x}`);
    for (const x of [...(v.look?.errors ?? []), ...v.twice]) console.log(`wrong whatever is promised  ${x}`);
    for (const x of v.look?.unseen ?? []) console.log(`on the screen  ${x}`);
    for (const x of v.unlike ?? []) console.log(`not alike  ${x}`);
    for (const h of v.hidden ?? []) console.log(`check ${h.n} names '${h.name}' (${h.from}:${h.line}), and on the screen it is ${h.how}${h.hint ? `: ${h.hint}` : ''}`);
    for (const f of v.self ?? []) console.log(`check ${f.check} ${f.from}:${f.line} ${f.text} -- ${f.note}; the player draws an edge of its own there, which the state does not say`);
    for (const x of v.look?.notes ?? []) console.log(`note  ${x}`);
    if (v.mend) {
      const show = (f: Place): string => `${f.file}:${f.line}  ${f.text || '(an empty line)'}`, f = v.failed.find((x) => x.from === v.mend!.of.from && x.line === v.mend!.of.line)!, d = args[0].replace(/\/$/, '');
      for (const x of v.failed.filter((x) => !x.check.length)) console.log(`expect FAIL  ${x.from}:${x.line} ${x.text} -- ${x.note}`);
      console.log(`first to fail  ${f.from}:${f.line} ${f.text}\n  saw     ${f.note}${f.saw?.length ? `; ${before(f).map((e) => `${e.name} at ${e.tick}`).join(', ')}` : ''}\n  replay  node src/cli.ts test ${d}/${f.scene}${f.input ? ` --input ${d}/${f.input}` : ''} --events`);
      for (const x of v.mend.absent) console.log(`  missing ${x.text}`);
      for (const w of v.mend.where.slice(0, 5)) console.log(`  where   ${show(w)}`);
      if (v.mend.where.length > 5) console.log(`          and ${v.mend.where.length - 5} more lines whose change turns it`);
      for (const x of v.mend.fix.slice(0, 3)) console.log(`  fix     ${show(x)}  ${x.what}: every promise holds (tried, not guessed)`);
      if (!v.mend.fix.length) console.log(`  fix     none found: no one change of ${v.mend.tried} tried${v.mend.tried < v.mend.all ? ` (of ${v.mend.all}, the time was up)` : ''} makes every promise hold`);
      console.log(`ms ${Object.entries(v.ms).map(([k, x]) => `${k} ${x}`).join(', ')}\nnot claimed: that the promise is what was asked for\nwrong`);
      process.exit(1);
    }
    const c = v.copies;
    console.log(`copies ${c.must - c.late} of ${c.must} of rules, conditions and their numbers played, ${c.played - c.must + c.late} of ${c.all - c.must} of the rest of the scripts: ${c.seen} seen, ${c.changed} changed a play and no promise, ${c.same} changed nothing, ${c.idle} at lines no play comes to, ${c.hung} hung\nms ${Object.entries(v.ms).map(([k, x]) => `${k} ${x}`).join(', ')}\nnot claimed: that the promise is what was asked for\n${v.answer}${v.extra?.length ? `, and ${v.extra.length} thing${v.extra.length > 1 ? 's' : ''} nobody asked for` : ''}`);
  }
}
