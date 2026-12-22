// kiln try: put a piece of code into a running game and see what it says and what it changes.
//   kiln try level.kiln --at 60 --code "w.get(w.ids.get('ball'), 'vel').y = k.fx(-9)"
// The scene is played twice with the same input: once as it is, and once with the code run inside
// tick `at`, where a script's own system runs (after the game's scripts, before movement), with the
// same `w` and `k`. So code that works here works in a script as
//   k.system((w) => { if (w.tick === 60) { ... } })
// and gives the same run, to the hash (tests/try.test.ts). A `k.system(...)` in the code is a rule
// that runs from that tick on. No file is written. What the reply holds: the value returned, the
// fields the code changed, and how the rest of the run (to the last expect, or `ticks` more) and its
// expects came out against the run without it.
import * as nodeModule from 'node:module';
import { basename, dirname } from 'node:path';
import { Script } from 'node:vm';
import { makeApi } from './api.ts';
import type { Kiln } from './api.ts';
import { runtimeError } from './commands.ts';
import { lastTick } from './expect.ts';
import type { Expect } from './expect.ts';
import { fmtFx } from './fx.ts';
import { NONDET } from './load.ts';
import { freeLink } from './physics.ts';
import { fmtFinding, preflight } from './preflight.ts';
import { read, run, splitInput } from './run.ts';
import type { Mods, RunResult } from './run.ts';
import { KilnFail, compLine, suggest } from './scene.ts';
import { hash } from './sim.ts';
import { cloneWorld } from './solve.ts';
import { tableOf } from './store.ts';
import { registry } from './world.ts';
import type { Comp, System, World } from './world.ts';

/** The code, or a rule it adds, is stopped when one call of it takes this long. */
const LIMIT_MS = 1000;
/** Lines of changes, and fields that differ at the end, shown; the rest are counted. */
const SHOWN = 20, SHOWN_END = 6;
/** Characters of the returned value shown. */
const VALUE = 1500;
/** The code's name in a stack trace, and in the reply. */
const NAME = 'kiln:code', SAID = 'code';
/** The code runs at one tick, there and then: nothing it starts may finish later or come from outside. */
const LATER = /\bimport\b|\brequire\b|\basync\b|\bawait\b|\bPromise\b|\bqueueMicrotask\b|\bsetImmediate\b/;

export interface TryOptions { text: string; file: string; mods: Mods; code: string; at?: number; ticks?: number; input?: string; inputFile?: string }

/** A fault in the code itself, as its reply line. */
class CodeFault extends Error {}
const fault = (code: string, line: number, msg: string, hint?: string): CodeFault => new CodeFault(`E ${code} ${SAID}:${line} ${msg}${hint ? ` (hint: ${hint})` : ''}`);

type Snippet = (w: World, k: Kiln) => unknown;

/** The code as a function: an expression gives its value, statements give what they `return`. Types are allowed, as in a .ts script. */
function compile(code: string): Snippet {
  const wraps = [`((w, k) => { 'use strict'; return (\n${code.replace(/[;\s]+$/, '')}\n); })`, `((w, k) => { 'use strict';\n${code}\n})`];
  const strip = (nodeModule as { stripTypeScriptTypes?: (s: string) => string }).stripTypeScriptTypes;
  let last: Error | undefined;
  for (const typed of strip ? [false, true] : [false]) for (const wrap of wraps) {
    let js = wrap;
    // Not TypeScript either: what the plain reading said stands.
    if (typed) try { js = quiet(() => strip!(wrap)); } catch { continue; }
    try { return new Script(js, { filename: NAME, lineOffset: -1 }).runInThisContext() as Snippet; } catch (e) { last = e as Error; }
  }
  const lines = code.split('\n').length, at = Number(new RegExp(`${NAME}:(\\d+)`).exec(last!.stack ?? '')?.[1] ?? 1);
  throw fault('K122', Math.max(1, Math.min(lines, at)), `the code does not parse: ${last!.message.split('\n')[0]}`);
}

/** Without the warnings Node prints about a feature of its own (stripping types is one, on some versions). */
function quiet<T>(go: () => T): T {
  const was = process.emitWarning;
  process.emitWarning = () => {};
  try { return go(); } finally { process.emitWarning = was; }
}

/** What is wrong with the code before it runs: the checks a script gets (src/load.ts, src/preflight.ts). */
function faults(code: string): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  code.split('\n').forEach((l, i) => {
    const bare = l.replace(/\/\/.*$/, ''), hit = NONDET.exec(bare), later = LATER.exec(bare.replace(/(['"`])(?:(?!\1)[^\\]|\\.)*\1/g, ''));
    if (hit) errors.push(fault('K121', i + 1, `nondeterministic API '${hit[0]}'`, 'use w.rand() for randomness and w.tick for time').message);
    else if (later) errors.push(fault('K121', i + 1, `'${later[0]}' in code that runs inside one tick`, 'w and k are all it has; it ends before the tick goes on').message);
  });
  // On one line with the code's first, so that its lines keep their numbers.
  for (const f of preflight([{ file: SAID, text: `export default (k) => { k.system((w) => { ${code}\n}) }` }])) (f.error ? errors : warnings).push(fmtFinding(f));
  return { errors, warnings };
}

/** Calls into the code, each stopped after LIMIT_MS. */
class Guard {
  /** a call did not end */
  hung = false;

  call<T>(fn: () => T): T {
    const g = globalThis as unknown as Record<string, unknown>, depth = Error.stackTraceLimit;
    g.__kilnTry = fn;
    // Deep enough to reach the code's own line from inside the engine.
    Error.stackTraceLimit = 50;
    try { return GO.runInThisContext({ timeout: LIMIT_MS, displayErrors: false }) as T; }
    catch (e) {
      if ((e as { code?: string })?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') { this.hung = true; throw new CodeFault('hung'); }
      const err = e as Error, line = Number(new RegExp(`${NAME}:(\\d+)`).exec(String(err?.stack ?? ''))?.[1] ?? 1);
      throw fault('K124', line, `the code failed while running: ${String(err?.message ?? e).split('\n')[0]}`);
    } finally { Error.stackTraceLimit = depth; delete g.__kilnTry; }
  }
}
const GO = new Script('__kilnTry()');

/** Times a loop goes round, in the run played again to find it, before it is taken for the one that does not end. */
const ROUNDS = 1_000_000;

/** The code with every `while` and `for (;;)` calling __kilnHit(its place, its line) each time round. Read as text: only used to find a line. */
function marked(code: string): string {
  let out = code;
  for (const m of [...code.matchAll(/\b(while|for)\s*\(/g)].reverse()) {
    const hit = `__kilnHit(${m.index}, ${code.slice(0, m.index).split('\n').length})`;
    let i = m.index + m[0].length;
    if (m[1] === 'for') {
      let depth = 0, quote = '';
      for (; i < code.length && (depth || quote || code[i] !== ';'); i++) {
        const c = code[i];
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; } else if (/['"`]/.test(c)) quote = c;
        else if (/[([{]/.test(c)) depth++;
        else if (/[)\]}]/.test(c) && --depth < 0) break;
      }
      // for...of and for...in: no part that is asked each time round.
      if (code[i] !== ';') continue;
      i++;
    }
    out = `${out.slice(0, i)}${m[1] === 'for' && /^\s*;/.test(code.slice(i)) ? hit : `${hit}, `}${out.slice(i)}`;
  }
  return out;
}

/**
 * The line of the loop that does not end. With one loop in the code it is that one. Else `again`
 * plays the run with the marked code, and it is the first loop to go round ROUNDS times (or the one
 * that went round most when the time is up): a count, so the same line on every machine.
 */
function loopLine(code: string, again: (f: Snippet) => void): number {
  const loops = code.split('\n').flatMap((l, i) => (/\b(?:for|while|do)\b/.test(l.replace(/\/\/.*$/, '')) ? [i + 1] : []));
  if (loops.length < 2) return loops[0] ?? 1;
  const g = globalThis as unknown as Record<string, unknown>, seen = new Map<number, { n: number; line: number }>();
  g.__kilnHit = (at: number, line: number): boolean => {
    const n = (seen.get(at)?.n ?? 0) + 1;
    seen.set(at, { n, line });
    // A loop going round starts the ones after it (inside it) afresh: one inside that ends each time is not the one.
    for (const [x, c] of seen) if (x > at) c.n = 0;
    if (n > ROUNDS) throw new Error('found');
    return true;
  };
  try { again(compile(marked(code))); } catch { /* it stops again, as it did */ } finally { delete g.__kilnHit; }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.line - b.line)[0]?.line ?? loops[0];
}

/** Names the code looks up that nothing has at this tick (and that it does not itself spawn): most often a typo, and then `undefined`. */
function strangers(code: string, w: World): string[] {
  const names = [...code.matchAll(/(?:\bids\.get|\.match)\(\s*(['"`])([#\w-]+)\1\s*\)/g)].map((m) => m[2]);
  return [...new Set(names)].filter((n) => !w.match(n).length && !new RegExp(`spawn\\([^)]*${n}`).test(code)).map((n) => {
    const all = n[0] === '#' ? [...new Set(w.query('tag').map((id) => `#${w.get(id, 'tag')!.name}`))] : [...w.ids.keys()];
    return `W K008 ${SAID}: nothing is called '${n}' at tick ${w.tick} (hint: ${suggest(n, all) ?? `there is ${all.slice(0, 12).join(' ') || 'none'}${all.length > 12 ? ' ...' : ''}`})`;
  });
}

/** A value as the reply shows it: a component as its scene line, so its numbers are in units. */
function show(v: unknown, depth = 0): string {
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'function') return 'function';
  if (typeof v !== 'object' || v === null) return String(v);
  const def = registry.get(tableOf(v)?.schema.name ?? '');
  if (def) return `(${compLine(def, v as Comp).trim()})`;
  if (v instanceof Error) return String(v);
  if ('comps' in v && 'ids' in v) return '(the world: return a part of it)';
  if (depth > 3) return '...';
  const many = (xs: string[]): string => (xs.length > 60 ? [...xs.slice(0, 60), `(${xs.length - 60} more)`] : xs).join(', ');
  if (Array.isArray(v)) return `[${many(v.map((x) => show(x, depth + 1)))}]`;
  if (v instanceof Set) return `[${many([...v].map((x) => show(x, depth + 1)))}]`;
  const pairs = v instanceof Map ? [...v].map(([a, b]) => [String(a), b] as const) : Object.entries(v);
  return `{${many(pairs.map(([a, b]) => `${a}: ${show(b, depth + 1)}`))}}`;
}

function value(v: unknown): string {
  if (v === undefined) return 'value none (an expression, or return X, gives one)';
  const s = show(v), fx = Number.isInteger(v) && Math.abs(v as number) >= 1000 ? ` (as fx: ${fmtFx(v as number)})` : '';
  return `value ${s.length > VALUE ? `${s.slice(0, VALUE)}... (${s.length} characters: return less)` : s}${fx}`;
}

/** Fields of the world that belong to no entity, as text. */
const OWN = ['tick', 'hz', 'players', 'gx', 'gy', 'gz', 'seed', 'paused'] as const;
const own = (w: World): Map<string, string> => new Map<string, string>([
  ...OWN.map((n) => [n, n[0] === 'g' ? fmtFx(w[n] as number) : String(w[n])] as const),
  ['pressed', [...w.pressed].sort().join(',') || 'none'], ['overlaps', [...w.overlaps].sort().join(',') || 'none'],
  ['pointer', w.pointer ? `${fmtFx(w.pointer.x)},${fmtFx(w.pointer.y)}` : 'none'], ['origin', String(w.origin?.length ?? 0)]]);

/** From one state of a game to another, a line per component: `ball.vel x 0 -> 5, y 3 -> -5`. `fields` counts what is in them. */
function changes(a: World, b: World, was = own(a)): { lines: string[]; fields: number } {
  const lines: string[] = [];
  let fields = 0;
  const say = (l: string, n = 1): void => { lines.push(l); fields += n; };
  for (const [n, v] of own(b)) if (was.get(n) !== v) say(`w.${n} ${was.get(n)} -> ${v}${n === 'seed' ? ' (w.rand() was called)' : ''}`);
  for (const name of new Set([...a.ids.keys(), ...b.ids.keys()])) {
    const ia = a.ids.get(name), ib = b.ids.get(name);
    if (ib === undefined) { say(`${name} gone`); continue; }
    if (ia === undefined) { say(`${name} new: ${[...registry.values()].filter((d) => b.has(ib, d.name)).map((d) => compLine(d, b.get(ib, d.name)!).trim()).join('; ') || 'with nothing'}`); continue; }
    if (ia !== ib) say(`${name} made anew (id ${ia} -> ${ib})`);
    for (const def of registry.values()) {
      const ca = a.read(ia, def.name), cb = b.read(ib, def.name);
      if (!ca && !cb) continue;
      if (!cb) { say(`${name}.${def.name} off`); continue; }
      if (!ca) { say(`${name}.${def.name} on: ${compLine(def, cb).trim()}`); continue; }
      const said: string[] = [];
      for (const f of Object.keys({ ...ca, ...cb })) {
        if (ca[f] === cb[f]) continue;
        if (def.name === 'tiles' && f === 'rows') { said.push(...cells(String(ca[f]), String(cb[f]))); continue; }
        const fx = def.fields.find((x) => x.name === f)?.type === 'fx';
        const text = (v: number | string): string => { const s = fx ? fmtFx(v as number) : String(v); return s === '' ? '(empty)' : s.length > 80 ? `${s.slice(0, 80)}...` : s; };
        const x = text(ca[f]), y = text(cb[f]);
        said.push(x === y ? `${f} ${x} (${ca[f]} -> ${cb[f]}${fx ? ' raw' : ''})` : `${f} ${x} -> ${y}`);
      }
      if (said.length) say(`${name}.${def.name} ${said.join(', ')}`, said.length);
    }
  }
  return { lines, fields };
}

/** The cells of a map that differ: `3,1 . -> #` (column, row, from 0). */
function cells(a: string, b: string): string[] {
  const out: string[] = [], ra = a.split('\n'), rb = b.split('\n');
  for (let y = 0; y < Math.max(ra.length, rb.length); y++) for (let x = 0; x < Math.max(ra[y]?.length ?? 0, rb[y]?.length ?? 0); x++) {
    if (ra[y]?.[x] !== rb[y]?.[x]) out.push(`cell ${x},${y} ${ra[y]?.[x] ?? 'none'} -> ${rb[y]?.[x] ?? 'none'}`);
  }
  return out.length > 12 ? [...out.slice(0, 12), `${out.length - 12} more cells`] : out;
}

const capped = (xs: string[], most: number): string[] => (xs.length > most ? [...xs.slice(0, most), `(${xs.length - most} more)`] : xs);

/** One expect's outcome in a run that ended at `r`: one whose tick the run did not come to is open. */
const verdict = (e: Expect, r: RunResult): string => (e.ok ? 'pass' : e.by > r.world.tick && r.load === undefined && e.kind !== 'never' ? 'open' : 'FAIL');

/** Run the code at its tick and say what came of it. Exit code 0, or 2 when the code or the call is at fault. */
export function tryCode(o: TryOptions): { lines: string[]; code: number } {
  const bad = (...lines: string[]): { lines: string[]; code: number } => ({ lines: [...lines, `fail errors=${lines.filter((l) => l.startsWith('E ')).length}`], code: 2 });
  const from = o.input === undefined ? undefined : splitInput(o.input).expects;
  const s = read(o.text, o.file, from, from?.length ? o.inputFile ?? 'input' : o.file), start = s.world.tick, at = o.at ?? start;
  if (at < start) return bad(`E K153 try: tick ${at} is before the scene's first tick ${start}`);
  // CRLF or not, a line is a line; and what the shell added round the code is not part of it.
  const code = o.code.replace(/\r\n?/g, '\n');
  if (!code.trim()) return bad('E K002 try needs code (hint: e.g. w.get(w.ids.get(\'ball\'), \'pos\'))');
  let snippet: Snippet;
  try { snippet = compile(code); } catch (e) { if (e instanceof CodeFault) return bad(e.message); throw e; }
  const checked = faults(code);
  if (checked.errors.length) return bad(...checked.errors);

  // The tick the code runs in is played out, whatever `ticks` says: a system is part of a tick.
  const end = o.ticks === undefined ? Math.max(lastTick(s.checks), at + 1) : at + Math.max(1, o.ticks);
  const name = basename(o.file), head = `try ${name} at tick ${at}, ${o.input === undefined ? 'no input' : `input ${o.inputFile ? basename(o.inputFile) : 'given'}`}`;
  const worlds: World[] = [];
  /** The run, with `each` at the end of every tick; systems the code adds go into lists of this run's own. */
  const go = (each: (w: World) => void): RunResult => {
    const r = run(o.text, { input: o.input, inputFile: o.inputFile, file: o.file, ticks: end - start, mods: { pre: [...o.mods.pre], post: [...o.mods.post] }, each });
    worlds.push(r.world);
    return r;
  };
  const got = { ran: false, value: '', rules: 0, defined: [] as string[], lines: [] as string[], fields: 0, at: '', notes: [] as string[] };
  const played = (guard: Guard, code: Snippet): RunResult => {
    const inside: System = (w) => {
      const before = cloneWorld(w), was = own(w), heard = w.events.length, known = new Set(registry.keys()), n = w.pre.length + w.post.length;
      const api = makeApi({ pre: w.pre, post: w.post });
      const k: Kiln = { ...api, system: (fn, stage) => api.system((x) => guard.call(() => fn(x)), stage) };
      got.notes = strangers(o.code, w);
      // The value is read before the tick goes on: a component returned is a live one.
      got.value = guard.call(() => value(code(w, k)));
      const c = changes(before, w, was);
      got.rules = w.pre.length + w.post.length - n;
      got.defined = [...registry.keys()].filter((x) => !known.has(x));
      got.lines = [...c.lines, ...w.events.slice(heard).map((e) => `event ${e.name} ${e.a} ${e.b}`.trimEnd())];
      got.fields = c.fields + w.events.length - heard;
      got.ran = true;
    };
    return go((w) => {
      if (w.tick === at) { got.at = hash(w); w.pre = [...w.pre, inside]; }
      else if (w.tick === at + 1) w.pre = w.pre.filter((x) => x !== inside);
    });
  };

  try {
    // As it is, first: nothing the code does can reach this run. What the scripts print is printed once, by the other.
    let baseAt = '';
    const base = muted(() => go((w) => { if (w.tick === at) baseAt = hash(w); }));
    if (base.world.tick <= at) return bad(`E K153 try: the run ends at tick ${base.world.tick}${base.load !== undefined ? ` (load ${base.load})` : ''}, before the code runs in tick ${at}${base.load !== undefined ? ` (hint: try it in ${base.load})` : ''}`);
    const guard = new Guard(), out = [head, ...checked.warnings];
    let r: RunResult | undefined, after = '';
    try { r = played(guard, snippet); } catch (e) {
      if (guard.hung) {
        const line = loopLine(code, (f) => void muted(() => played(new Guard(), f)));
        return bad(`E K138 ${SAID}:${line} the code did not end: stopped after ${LIMIT_MS / 1000} s (hint: a loop whose end never comes; k.system(fn) runs fn once a tick)`);
      }
      // A rule of the code's own that throws later is a fault in the code, as the code itself is.
      after = e instanceof CodeFault || e instanceof KilnFail ? e.message : runtimeError(e as Error, dirname(o.file));
      if (!got.ran) return bad(...got.notes, after);
    }
    out.push(...got.notes, got.value, ...got.defined.map((x) => `component ${x} defined`));
    if (got.rules) out.push(`rules ${got.rules}: run every tick from ${at} on`);
    if (got.lines.length) out.push(`changed ${got.fields}:`, ...capped(got.lines, SHOWN).map((l) => `  ${l}`));
    else out.push(got.rules ? 'changed nothing itself' : 'changed nothing');
    // The game threw after the code had run: what the code did is still worth reading.
    if (!r) return bad(...out, ...after.split('\n'), `(in the ticks after the code ran; without it the run goes to tick ${base.world.tick})`);
    const still = !got.lines.length && !got.rules, same = r.hash === base.hash && r.world.tick === base.world.tick;
    if (got.at !== baseAt || (still && !same)) out.push(`W K139 two runs of this game are not alike by themselves: a script keeps state outside the world, so what differs below may not be the code's (hint: keep state in components)`);
    if (same) out.push(`on to tick ${r.world.tick}: hash ${r.hash}, the same as without the code`);
    else {
      const d = changes(base.world, r.world), ended = (x: RunResult): string => `${x.world.tick}${x.load !== undefined ? ` (load ${x.load})` : ''}`;
      out.push(`on to tick ${ended(r)}: hash ${r.hash}, without the code ${base.hash}${ended(r) === ended(base) ? '' : ` at tick ${ended(base)}`}`);
      if (d.lines.length) out.push(`differ at the end, without -> with ${d.fields}:`, ...capped(d.lines, SHOWN_END).map((l) => `  ${l}`));
    }
    let moved = 0;
    const count = { pass: 0, FAIL: 0, open: 0 } as Record<string, number>;
    r.expects.forEach((e, i) => {
      const b = base.expects[i], x = verdict(b, base), y = verdict(e, r!);
      count[y]++;
      if (x === y && (b.note === e.note || y === 'open')) return;
      if (x !== y) moved++;
      const said = (v: string, n: string): string => `${v}${n && v !== 'open' ? ` (${n})` : ''}`;
      out.push(`expect ${r!.from}:${e.line} ${e.text}: ${said(x, b.note)} -> ${said(y, e.note)}`);
    });
    if (r.expects.length) out.push(`expects ${Object.entries(count).filter(([, n]) => n).map(([v, n]) => `${n} ${v}`).join(', ')}${moved ? '' : ', as without the code'}`);
    out.push(`ok try at=${at} tick=${r.world.tick} hash=${r.hash} changed=${got.fields}${got.rules ? ` rules=${got.rules}` : ''}${r.expects.length ? ` verdicts=${moved}` : ''}`);
    return { lines: out, code: 0 };
  } finally { for (const w of worlds) if (w.physics) freeLink(w); }
}

/** Run something without what it prints. */
function muted<T>(go: () => T): T {
  const was = { log: console.log, info: console.info, debug: console.debug, warn: console.warn, error: console.error };
  console.log = console.info = console.debug = console.warn = console.error = () => {};
  try { return go(); } finally { Object.assign(console, was); }
}
