import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GCProfiler } from 'node:v8';
import { EDITIONS, isEdition, lowest, needs, over, why } from './edition.ts';
import { assetFaults } from './assetcheck.ts';
import type { Fault } from './assetcheck.ts';
import { fmtWarn, lint } from './lint.ts';
import { sidecars } from './build.ts';
import { loadGltf } from '../web/gltf.ts';
import { lastTick } from './expect.ts';
import { TOPICS, guideText, meantTopic, partsText, recipeText, recipesText, section, topicText } from './guide.ts';
import { specMisses } from './spec.ts';
import { checkLines, checksFile, checksIn, ofList, shortNote, specOf, tagsOf } from './speccheck.ts';
import type { Ran } from './speccheck.ts';
import { gameMap, gamesBelow, sceneInfo, sceneOf, startScene } from './gamemap.ts';
import { fmtFinding, preflight } from './preflight.ts';
import { loadMods } from './load.ts';
import type { Edition } from './world.ts';
import { owning } from './owned.ts';
import { freeLink, loadBackend, physicsOf } from './physics.ts';
import { Strain, strained, withSubsteps } from './strain.ts';
import { observe, read, run, splitInput, view } from './run.ts';
import { longest, PATIENCE, segments, unasked } from './segments.ts';
import type { RunResult } from './run.ts';
import { KilnFail, compLine, fixes, fmtDiag, parseScene, schemaText, serialize, suggest } from './scene.ts';
import { shaderFaults } from './shadercheck.ts';
import { applySets, fmt, parseSets, unreached, writeSets } from './set.ts';
import type { SetLine } from './set.ts';
import { solvePlan, tune } from './solve.ts';
import type { SolveOptions, SolveResult } from './solve.ts';
import { raceInThreads, shareOut, solveInThreads, threadsFor } from './worker.ts';
import { raceNext, raced } from './racer.ts';
import { SHARE_AFTER_MS, solveThreads, solveThreadsFor } from './solvethreads.ts';
import { STAGES, hash, parseInput, probe, step } from './sim.ts';
import { sampled } from './sample.ts';
import type { InputScript } from './sim.ts';
import type { Scene } from './scene.ts';
import type { FuzzRuns } from './fuzz.ts';
import type { Mods } from './run.ts';
import { fmtFx } from './fx.ts';
import { registry } from './world.ts';
import { failNext, nextLines } from './failnext.ts';
import { nearMisses, nearNote, smallTicks } from './nearmiss.ts';
import type { Near, NearOptions } from './nearmiss.ts';
import type { World } from './world.ts';

/** What is wrong with a file the scene names, which is there. */
function faultsOf(path: string): Fault[] {
  try { return assetFaults(path, new Uint8Array(readFileSync(path))); } catch (e) { return [{ code: 'K382', msg: `which cannot be read: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`, hint: 'name a file, not a folder' }]; }
}

/** --follow gives up after this many scenes: a scene that loads itself would go on for ever. */
const FOLLOW_MAX = 64;

/** "a.kiln x3, b.kiln x2": how often each scene ran. */
function tally(path: string[]): string {
  const n = new Map<string, number>();
  for (const p of path) n.set(p, (n.get(p) ?? 0) + 1);
  return [...n].map(([name, times]) => `${name} x${times}`).join(', ');
}

/**
 * Where an `apply` path lands. Paths are inside the game folder, but a path that starts with that
 * folder as it is named from where the command runs (`game/a.kiln` with file `game/a.kiln`) means
 * the same file, not `game/game/a.kiln`: an agent names files the way it named `file`, and with
 * `file` left out the same words already meant that (H1 2026-12-02: eight rewrites went to
 * game/game/ while check kept reading the old game/main.kiln).
 */
export function gamePath(base: string, p: string): string {
  const rel = relative(process.cwd(), base).split(sep).join('/');
  const named = p.replace(/\\/g, '/').replace(/^\.\//, '');
  if (rel && rel !== '.' && !rel.startsWith('..') && !isAbsolute(rel) && named.startsWith(rel + '/')) return resolve(named);
  return resolve(base, p);
}

/** For a folder with no scenes: the folders right inside it that have some, as a hint (an agent that left out file= means ./game). */
function scenesBelow(dir: string): string {
  const below = gamesBelow(dir);
  return below.length ? ` (hint: the scenes are in ${below.join(', ')}: give file=${below[0]})` : '';
}

export const COMMANDS = ['new', 'check', 'run', 'test', 'solve', 'tune', 'vary', 'schema', 'guide', 'apply', 'diff', 'done', 'map', 'fuzz', 'profile', 'synctest', 'try'];

/** Seconds solve and fuzz give themselves when not told: under the minute an agent's tool call may
 * last (H1 and H3, 2026-12-02: clients that stop a call at 60 s cut off solve's 60), with room for
 * the replay that checks an answer and for starting the threads. */
export const BUDGET_S = 45;
/** States per way in solve's first round (solvePlan `rounds`): a count, not seconds, so the
 * answer is the same with any number of threads on any machine. 2026-12-03, one after another:
 * proof level 3 15.5 s -> 1.7 s (3,642 states, the same input); every other 3D example the same
 * input in about the same time, mill3d 2.0 -> 3.4 s (9,717 states, the same input). */
const SOLVE_ROUNDS = 2000;
/** fuzz takes one more thread for every so many runs it is asked for. 2026-12-03, 4 cores at a load
 * of about 2: 100 runs gain nothing from 4 threads (roll3d 2.2 s and 2.1 s; mill3d 0.36 s and 0.72 s:
 * a thread takes about 0.1 to 0.3 s to start, and its first runs compile again), 600 runs do
 * (roll3d 10.1 s -> 4.2 s, proof level 3 4.9 s -> 2.5 s). */
const FUZZ_RUNS_PER_THREAD = 100;

export interface CmdArgs {
  /** scene path; `use` paths resolve relative to it */
  file?: string;
  /** new: the starter template (platformer, runner, race, editor) */
  from?: string;
  /** scene text, instead of reading `file` */
  scene?: string;
  input?: string;
  inputFile?: string;
  ticks?: number;
  view?: boolean;
  /** like view, but looking down on the x/z plane (3D floor plan) */
  top?: boolean;
  observe?: boolean;
  events?: boolean;
  out?: string;
  /** test, run: a scene file or git revision to run beside this one, to say where they first differ */
  before?: string;
  /** test, run: when the scene loads another, go on in that one with its NAME.input */
  follow?: boolean;
  /** solve: ticks each key choice is held (default 5) */
  stepTicks?: number;
  /** solve, done: the reply as it is, without the why= and next: lines a failure gets (src/failnext.ts) */
  bare?: boolean;
  /** test, done, apply: when an expect does not hold, find by playing which line decides it and what would mend it (src/proof/wrong.ts): up to 3 s more. What a person or an agent calls asks for it; a program that calls many does not */
  why?: boolean;
  /** done: what can be counted on its screens as well (src/looks.ts) */
  seen?: boolean;
  /** test, solve, done, apply: filled with what the near: notes say, as numbers (kiln test --json) */
  nears?: (Near & { file: string })[];
  /** solve: give up after this many distinct states (default 200000) */
  maxStates?: number;
  /** guide: print this part of the manual instead of the core */
  topic?: string;
  /** check: the largest edition the game may need (lite, standard); more is an error */
  edition?: string;
  /** solve: seconds before it gives up and reports the furthest attempt (default 45). done, test: seconds for what is looked for by playing on, instead of what is left of five */
  budget?: number;
  /** run, test, apply: values to print as the run goes: "ball.pos,lives.tally.n" */
  watch?: string;
  /** try: the tick the code runs in (default: the scene's first). with watch: the ticks to print them at, "0,60,120" (default: every second, ten at most, and the end) */
  at?: string;
  /** diff: the other run: an input file (same scene) or a scene file (same input) */
  against?: string;
  /** apply: files to write whole, and exact replacements in files that exist; paths inside the game folder */
  files?: { path: string; content: string }[];
  edits?: { path: string; old: string; new: string }[];
  /** apply: false writes and checks without running the tests */
  test?: boolean;
  /** apply: solve each scene that has goals and no NAME.input, and write that file */
  solve?: boolean;
  /** apply: work it out on a copy of the folder and say the diff and the verdict; write nothing */
  preview?: boolean;
  /** apply: 'pass' = when check or test fails, put every file back as it was */
  keep?: string;
  /** apply: put back what the last apply in this folder replaced */
  undo?: boolean;
  /** apply (inside preview): the folder that stands for the working directory */
  root?: string;
  /** map: only the lines that define or use this name. schema: COMP, COMP,COMP or COMP.FIELD,FIELD */
  focus?: string;
  /** run, test: changes made as the run goes, "TICK ENTITY COMPONENT values" lines (src/set.ts). vary: "NAME.COMP.FIELD=V1,V2" (src/vary.ts) */
  set?: string;
  /** with set: when the run passes, write those values into the scene file */
  save?: boolean;
  /** test DIR: the file that lists the spec's pass checks, instead of CHECKS.md or SPEC.md (src/speccheck.ts) */
  spec?: string;
  /** fuzz: how many runs (default 100), the seed of their keys (default 1), and one run to play again */
  runs?: number;
  seed?: number;
  case?: number;
  /** synctest: ticks it goes back after each tick (default 4, at most 30) */
  rewind?: number;
  /** profile: write a Chrome Trace Event file here (also taken from out) */
  trace?: string;
  /** run, test: threads that move many entities in a tick (src/lanes.ts; 1 to 256; 1 or none: one thread). solve, fuzz: threads to use (default: solve one per way, or a search of one way shared out once it has run a while (src/solvethreads.ts), fuzz one per 100 runs, up to the cores free); 1 = one after another in this thread */
  threads?: number;
  /** solve: states each way of a scene tried several ways gets in its first round, doubled each round (default 2000); 0 = shares of the clock instead */
  rounds?: number;
  /** tune: the number to find, ENTITY.COMP.FIELD; the range; its grain (default 0.01, 1 for a whole number); how many cuts it is first tried at (16) */
  what?: string;
  min?: string | number;
  max?: string | number;
  grain?: string | number;
  cuts?: number;
  /** tune: write the value found into the scene file */
  write?: boolean;
  /** try: the code to run inside tick `at` (src/try.ts) */
  code?: string;
  /** vary: the answer as one JSON object instead of a table */
  json?: boolean;
}

/** `PATH=value` of one watched path now. An entity that is not there reads `gone`. */
export function watchValue(w: World, path: string): string {
  const [name, comp, field] = path.split('.');
  const id = w.ids.get(name);
  if (id === undefined) return `${path}=gone`;
  // A name alone: all of it, as the scene lines it would have now (what a set line can change).
  if (comp === undefined) return `${path}{${[...registry.values()].filter((d) => d.name !== 'tiles' && w.has(id, d.name)).map((d) => compLine(d, w.get(id, d.name)!).trim()).join('; ')}}`;
  const c = w.get(id, comp), def = registry.get(comp);
  if (!c || !def) return `${path}=none`;
  const show = (f: { name: string; type: string }): string => (f.type === 'fx' ? fmtFx(c[f.name] as number) : String(c[f.name]));
  if (field === undefined) return `${path}=${def.fields.map(show).join(',')}`;
  const fd = def.fields.find((f) => f.name === field);
  return `${path}=${fd ? show(fd) : 'none'}`;
}

/** One line of watched values: `watch TICK a.pos=1,2,0 lives.tally.n=3`. */
const watched = (w: World, paths: string[]): string => `watch ${w.tick} ${paths.map((p) => watchValue(w, p)).join(' ')}`;

/** Why a watched path names nothing in the world a scene starts with ('' when it does). */
export function watchFault(w0: World, path: string): string {
  const [name, comp, field] = path.split('.'), def = registry.get(comp ?? '');
  return !w0.ids.has(name) ? `no entity '${name}' at the start (hint: ${suggest(name, w0.ids.keys()) ?? 'one a script spawns later reads gone until then'})`
    : comp === undefined ? `give a component: ${name}.pos or ${name}.tally.n`
    : !def ? `no component '${comp}'${suggest(comp, registry.keys()) ? ` (hint: ${suggest(comp, registry.keys())})` : ''}`
    : field !== undefined && !def.fields.some((f) => f.name === field) ? `'${comp}' has no field '${field}' (hint: ${def.fields.map((f) => f.name).join(' ') || 'it has none'})` : '';
}

/**
 * schema with focus: only the components named (`vel,box`), or one component's fields
 * (`sky.bloom,fog`: each field's type and default, without the component's description). An
 * agent that needs one line does not pay for the whole reference.
 */
function pickSchema(all: string, focus: string): { text: string; code: number } {
  const [names, fields] = focus.split('.', 2), out: string[] = [];
  const bad = (code: string, msg: string, hint?: string): { text: string; code: number } => ({ text: `E ${code} schema: ${msg}${hint ? ` (hint: ${hint})` : ''}\nfail errors=1\n`, code: 2 });
  for (const name of names.split(',')) {
    // The world line is no component, and is asked for with them (twice in recorded runs, the other three names with it refused).
    if (name === 'world' && fields === undefined) { out.push(section('SCENE').split('\n')[1]); continue; }
    const def = registry.get(name);
    if (!def) return bad('K102', `unknown component '${name}'`, suggest(name, registry.keys()) ?? 'schema with no name lists them all');
    if (fields === undefined) { out.push(all.split('\n').find((l) => l === name || l.startsWith(`${name} `))!); continue; }
    for (const f of fields.split(',')) {
      const fd = def.fields.find((x) => x.name === f);
      if (!fd) return bad('K103', `unknown field '${f}' on '${name}'`, suggest(f, def.fields.map((x) => x.name)) ?? `its fields: ${def.fields.map((x) => x.name).join(' ') || 'none'}`);
      out.push(`${name}.${f} ${fd.type}${fd.def === undefined ? ' (required)' : ` =${fd.type === 'fx' ? fmtFx(fd.def as number) : fd.def === '' ? '(empty)' : fd.def}`}`);
    }
  }
  return { text: out.join('\n') + '\n', code: 0 };
}

/** The words of a failure, where a line of the input that presses a button (`5 random down`) is told the tap it was meant as. */
function tapped(e: KilnFail, text: string, file: string): string {
  const pressed = (d: KilnFail['diags'][number]): string => /^unknown action '(\w\w+)'/.exec(d.msg)?.[1] ?? '';
  if (!e.diags.some(pressed)) return e.message;
  let buttons: string[] = [];
  try { const w = parseScene(text, file).world; buttons = w.query('button').map((id) => w.names[id]!); } catch { /* the scene's own errors are said when it is checked */ }
  return e.diags.map((d) => {
    const word = pressed(d), its = !word ? [] : buttons.includes(word) ? [word] : buttons.filter((b) => b.includes(word));
    return fmtDiag(its.length === 1 ? { ...d, hint: `a button takes one line: TICK ${its[0]} tap` } : d);
  }).join('\n');
}

/** Where two worlds differ, as `name.comp.field a -> b` lines. */
export function differences(a: World, b: World, most = 12): string[] {
  const out: string[] = [];
  for (const name of new Set([...a.ids.keys(), ...b.ids.keys()])) {
    const ia = a.ids.get(name), ib = b.ids.get(name);
    if (ia === undefined || ib === undefined) { out.push(`${name}: only in the ${ia === undefined ? 'second' : 'first'}`); continue; }
    for (const def of registry.values()) {
      const ca = a.get(ia, def.name), cb = b.get(ib, def.name);
      if (!ca && !cb) continue;
      if (!ca || !cb) { out.push(`${name}.${def.name}: only in the ${ca ? 'first' : 'second'}`); continue; }
      for (const f of def.fields) if (ca[f.name] !== cb[f.name]) {
        const show = (v: number | string): string => (f.type === 'fx' ? fmtFx(v as number) : String(v));
        out.push(`${name}.${def.name}.${f.name} ${show(ca[f.name])} -> ${show(cb[f.name])}`);
      }
    }
  }
  return out.length > most ? [...out.slice(0, most), `(${out.length - most} more)`] : out;
}

/** What a scene run threw, as an error line that says where: in the game's script when the
 * stack passes through a file of the game's folder, in the engine when it does not. */
export function runtimeError(e: Error, folder: string): string {
  // Node names a module by its real path, so a linked folder (macOS /var) is followed first.
  const game = `${pathToFileURL(existsSync(folder) ? realpathSync(folder) : resolve(folder)).href}/`, engine = new URL('.', import.meta.url).href;
  const at = (e.stack ?? '').split('\n').map((l) => /(file:\/\/\/[^\s)]+):(\d+):\d+/.exec(l))
    .find((m) => m && m[1].startsWith(game) && !m[1].startsWith(engine));
  const msg = String(e.message ?? e).split('\n')[0];
  return at ? `E K124 ${at[1].slice(game.length)}:${at[2]} script failed while running: ${msg}` : `E K125 the engine failed: ${msg}`;
}

/** What `probe.n` counts, in the order `profile` prints them. */
const COUNTS = ['solids', 'moved', 'queries', 'triggers', 'pairs', 'rebuilt'] as const;

/** A count in a few characters: 1234, 12.3, 1.23, 0.004. */
const short = (x: number): string => (x >= 100 ? String(Math.round(x)) : x >= 10 ? x.toFixed(1) : x >= 0.01 || x === 0 ? x.toFixed(2) : x.toPrecision(1));

/**
 * `profile`: the scene played for `ticks` ticks (default: as long as `test` plays it, to the
 * last tick an expect needs, or to the last tick of its input if that is later; else 600)
 * with the ends of step()'s stages timed (sim.ts `probe`) and what each tick did counted. A few
 * lines for an agent; `trace` also writes every tick and stage as Chrome Trace Event JSON, which
 * ui.perfetto.dev and chrome://tracing open. The run is then played again with no one timing it,
 * and the two must end alike: measuring may not change a game. The bytes that second run allocates
 * are the growth of the heap plus what the collector freed meanwhile (v8.GCProfiler): what
 * bench/alloc.ts measures, without the flags it needs to keep the collector out of the way.
 */
async function profiled(text: string, file: string, script: InputScript, ticks: number | undefined, mods: Mods, inputName?: string, trace?: string, expected = 0): Promise<{ lines: string[]; code: number }> {
  const open = (): World => {
    const w = parseScene(text, file).world;
    w.pre = mods.pre;
    w.post = mods.post;
    return w;
  };
  const w = open(), start = w.tick;
  let lastKey = -1;
  for (const t of script.keys()) if (t > lastKey) lastKey = t;
  const until = Math.max(lastKey + 1, expected);
  const n = ticks ?? (until > start ? until - start : 600);
  // Every mark of every tick is written into arrays made beforehand: timing must not allocate.
  const CAP = STAGES.length + 4, NC = COUNTS.length + 1, stageOf = new Map(STAGES.map((s, i) => [s, i]));
  const markAt = new Float64Array(n * CAP), markOf = new Uint8Array(n * CAP), marks = new Uint8Array(n);
  const began = new Float64Array(n), ended = new Float64Array(n), counted = new Float64Array(n * NC);
  let t = 0, stranger = '', ran = 0, load: string | undefined;
  for (const k of COUNTS) probe.n[k] = 0;
  probe.at = (stage: string): void => {
    const m = marks[t];
    if (m === CAP) return;
    const s = stageOf.get(stage);
    if (s === undefined) { stranger ||= stage; return; }
    markAt[t * CAP + m] = performance.now();
    markOf[t * CAP + m] = s;
    marks[t] = m + 1;
  };
  try {
    for (t = 0; t < n && load === undefined; t++) {
      const heard = w.events.length;
      began[t] = performance.now();
      step(w, script);
      ended[t] = performance.now();
      for (let k = 0; k < COUNTS.length; k++) counted[t * NC + k] = probe.n[COUNTS[k]];
      counted[t * NC + COUNTS.length] = w.ids.size;
      // A scene is over at the tick a trigger loads another, as run has it.
      for (let i = heard; i < w.events.length && load === undefined; i++) if (w.events[i].name === 'load' && w.events[i].a) load = w.events[i].a;
    }
    ran = t;
  } finally {
    probe.at = undefined;
  }
  // The same run again with nothing timing it: it must end alike, and what it allocates is the
  // game's alone (reading the clock allocates). The engine is warm by now, as in bench/alloc.ts.
  const ref = open(), gc = new GCProfiler();
  let freed = 0, heap1 = 0;
  gc.start();
  const heap0 = process.memoryUsage().heapUsed;
  try {
    for (let i = 0; i < ran; i++) step(ref, script);
    heap1 = process.memoryUsage().heapUsed;
  } finally { for (const s of gc.stop().statistics) freed += s.beforeGC.heapStatistics.usedHeapSize - s.afterGC.heapStatistics.usedHeapSize; }
  // A third run under the sampling profilers: the game's functions by time, everything by bytes made.
  const third = open(), folder = dirname(resolve(file));
  const game = `${pathToFileURL(existsSync(folder) ? realpathSync(folder) : folder).href}/`, engine = new URL('..', import.meta.url).href;
  const where = (url: string, line: number): string => `${url.startsWith(game) ? url.slice(game.length) : url.startsWith(engine) ? url.slice(engine.length) : url.replace(/^node:/, '')}`.replace(/\?.*$/, '') + `:${line}`;
  const sample = await sampled(() => { for (let i = 0; i < ran; i++) step(third, script); }, (url) => url.startsWith(game) && !url.startsWith(engine), (url) => url.startsWith(game) || (url.startsWith(engine) && !/\/src\/(commands|sample)\.ts$/.test(url)), where);
  const h = hash(w), unmeasured = hash(ref), sampledHash = hash(third);

  const lines = [`profile ${basename(file)}: ${ran} ticks from tick ${start}, ${inputName ? `input ${basename(inputName)}` : 'no input'}${load !== undefined ? `, ended by load ${load}` : ''} (times: this machine, this one run)`];
  let total = 0, slow = 0;
  const stageMs = new Float64Array(STAGES.length);
  for (let i = 0; i < ran; i++) {
    const d = ended[i] - began[i];
    total += d;
    if (d > ended[slow] - began[slow]) slow = i;
    let prev = began[i];
    for (let j = 0; j < marks[i]; j++) { stageMs[markOf[i * CAP + j]] += markAt[i * CAP + j] - prev; prev = markAt[i * CAP + j]; }
  }
  const ms = (x: number): string => (x >= 0.001 || x === 0 ? x.toFixed(3) : x.toPrecision(1));
  lines.push(`time ${ms(total / ran)} ms/tick, slowest ${ms(ended[slow] - began[slow])} ms (tick ${start + slow}; the first ticks include compiling)`);
  const shown = STAGES.map((s, i) => ({ s, ms: stageMs[i] })).filter((x) => x.ms >= total * 0.005).sort((a, b) => b.ms - a.ms);
  lines.push(`stages ms/tick: ${shown.map((x) => `${x.s} ${ms(x.ms / ran)} (${Math.round((100 * x.ms) / total)}%)`).join(', ') || 'none above 0.5%'}`);
  const sum = (k: number): number => counted[(ran - 1) * NC + k];
  let entities = 0;
  for (let i = 0; i < ran; i++) entities += counted[i * NC + COUNTS.length];
  const rebuilt = sum(COUNTS.indexOf('rebuilt'));
  lines.push(`per tick: entities ${short(entities / ran)}, ${COUNTS.filter((k) => k !== 'rebuilt').map((k) => `${k} ${short(sum(COUNTS.indexOf(k)) / ran)}`).join(', ')}; index made anew ${rebuilt} time${rebuilt === 1 ? '' : 's'}`);
  lines.push(`alloc ${Math.round((heap1 - heap0 + freed) / ran)} bytes/tick (the same run again, untimed: heap growth plus what the collector freed)`);
  const fns = (xs: string[]): string => xs.join(', ') || 'none';
  lines.push(`scripts ms/tick (the game's functions, with what they call; own lines in brackets): ${sample.cpu.length ? `${fns(sample.cpu.slice(0, 6).map((f) => `${f.name} ${f.at} ${ms(f.total / ran)} (${ms(f.self / ran)})`))}; ${Math.round(100 * sample.share)}% of the run` : `none sampled${mods.pre.length + mods.post.length ? '' : ' (the game has no systems)'}`}`);
  lines.push(`memory: heap ${(heap1 / 1048576).toFixed(1)} MB in use after the run; bytes/tick made by: ${fns(sample.heap.filter((f) => f.self / ran >= 1).slice(0, 6).map((f) => `${f.name} ${f.at} ${Math.round(f.self / ran)}`))} (sampled)`);
  if (stranger) lines.push(`W K008 profile: step marked a stage '${stranger}' that STAGES does not name; its time is in the next stage's`);
  if (trace) {
    const t0 = began[0], us = (ms: number): number => Math.round((ms - t0) * 1000 * 1000) / 1000, ev: string[] = [];
    const at = { pid: 1, tid: 1 };
    ev.push(JSON.stringify({ name: 'process_name', ph: 'M', ...at, args: { name: `kiln profile ${basename(file)}` } }), JSON.stringify({ name: 'thread_name', ph: 'M', ...at, args: { name: 'step' } }));
    for (let i = 0; i < ran; i++) {
      ev.push(JSON.stringify({ name: 'tick', cat: 'tick', ph: 'X', ts: us(began[i]), dur: us(ended[i]) - us(began[i]), ...at, args: { tick: start + i } }));
      let prev = began[i];
      for (let j = 0; j < marks[i]; j++) {
        const end = markAt[i * CAP + j];
        ev.push(JSON.stringify({ name: STAGES[markOf[i * CAP + j]], cat: 'stage', ph: 'X', ts: us(prev), dur: us(end) - us(prev), ...at }));
        prev = end;
      }
      const args: Record<string, number> = { entities: counted[i * NC + COUNTS.length] };
      COUNTS.forEach((k, c) => { args[k] = counted[i * NC + c] - (i ? counted[(i - 1) * NC + c] : 0); });
      ev.push(JSON.stringify({ name: 'counts', ph: 'C', ts: us(began[i]), ...at, args }));
    }
    writeFileSync(trace, `{"displayTimeUnit":"ms","traceEvents":[\n${ev.join(',\n')}\n]}\n`);
    lines.push(`trace ${trace}: ${ev.length} events (open it in ui.perfetto.dev or chrome://tracing)`);
  }
  if (h !== sampledHash) return { lines: [...lines, `E K125 the engine failed: the measured run ends with hash ${h}, the same run under the sampling profilers with ${sampledHash}`, 'fail errors=1'], code: 2 };
  if (h !== unmeasured) return { lines: [...lines, `E K125 the engine failed: the measured run ends with hash ${h}, the same run unmeasured with ${unmeasured}`, 'fail errors=1'], code: 2 };
  lines.push(`ok profile ticks=${ran} tick=${w.tick} hash=${h}`);
  return { lines, code: 0 };
}

/**
 * `done`: is the game finished, as far as the engine can tell? One call for what an agent would
 * otherwise ask in several, with the same rule every time (it is also what scripts/agentrun.ts
 * holds a run to). Items: the folder checks; every scene says what working means (expect lines,
 * its own or in a case input); every scene and case passes with its input; every load: names a
 * scene that is there; the game plays through from its first scene (test --follow).
 * A person still has to look at it: none of this sees the screen.
 */
async function finished(target: string, edition?: string, nears?: CmdArgs['nears'], why?: boolean, budget?: number, seen?: boolean): Promise<{ text: string; code: number }> {
  const began = performance.now();
  if (!existsSync(target)) return { text: `E K001 done: nothing at '${target}' (hint: give the game folder)\nfail done\n`, code: 2 };
  const dir = statSync(target).isDirectory() ? target : dirname(target);
  const files = readdirSync(dir).sort(), names = files.filter((f) => f.endsWith('.kiln'));
  if (!names.length) return { text: `E K001 no .kiln files in ${dir}${scenesBelow(dir)}\nfail done\n`, code: 2 };
  const items: { name: string; ok: boolean; say: string; detail: string[] }[] = [];
  const item = (name: string, ok: boolean, say: string, detail: string[] = []): void => void items.push({ name, ok, say, detail: ok ? [] : detail.slice(0, 12) });
  const reasons = (t: string): string[] => t.split('\n').filter((l) => /^why |^  (?:missing|try) /.test(l));
  const body = (t: string): string[] => t.trimEnd().split('\n').slice(0, -1).filter((l) => /(^| )(E K|FAIL |W K)/.test(l));

  const checked = await command('check', { file: dir, edition });
  const verdict = checked.text.trimEnd().split('\n').at(-1) ?? '';
  const warnings = checked.text.split('\n').filter((l) => / W K\d/.test(` ${l}`)).length;
  item('check', checked.code !== 2, checked.code !== 2 ? `${/edition=\w+/.exec(verdict)?.[0] ?? ''} warnings=${warnings}` : verdict, body(checked.text));

  const scenes = names.map((f) => sceneInfo(f, readFileSync(join(dir, f), 'utf8'), files));
  const caseExpects = (s: { file: string; cases: string[] }): boolean => s.cases.some((c) => /^expect /m.test(readFileSync(join(dir, `${s.file.replace(/\.kiln$/, '')}.${c}.input`), 'utf8')));
  const silent = scenes.filter((s) => !s.expects && !caseExpects(s)).map((s) => s.file);
  item('expects', !silent.length, silent.length ? `no expect lines in ${silent.join(', ')}` : `every scene (${scenes.length}) has some`, silent.map((f) => `${f}: say what working means with expect lines`));

  if (checked.code !== 2) {
    const tested = await command('test', { file: dir, nears, why });
    const last = tested.text.trimEnd().split('\n').at(-1) ?? '';
    const lacking = scenes.filter((s) => !s.input && /^expect (reach|gone|event) /m.test(readFileSync(join(dir, s.file), 'utf8'))).map((s) => s.file);
    item('test', tested.code === 0, last.replace(/^(ok|fail) /, ''), [...body(tested.text), ...reasons(tested.text), ...(lacking.length ? [`no input for ${lacking.join(', ')}: apply solve=true writes one`] : [])]);
  } else item('test', false, 'not run: check failed');

  const lost = scenes.flatMap((s) => s.loads.filter((l) => !existsSync(join(dir, l))).map((l) => `${s.file} loads ${l}, which is not there`));
  item('loads', !lost.length, lost.length ? `${lost.length} load: names no scene` : `${scenes.reduce((n, s) => n + s.loads.length, 0)} load: lines, all there`, lost);

  const start = startScene(dir), first = start.scene ?? names[0];
  if (start.error) item('start', false, start.error);
  if (checked.code !== 2 && scenes.length > 1) {
    const input = join(dir, first.replace(/\.kiln$/, '.input'));
    const played = await command('test', { file: join(dir, first), inputFile: existsSync(input) ? input : undefined, follow: true, nears });
    const last = played.text.trimEnd().split('\n').at(-1) ?? '';
    const path = / path=(\S+)/.exec(last)?.[1] ?? first;
    item('play-through', played.code === 0, played.code === 0 ? `${path}${/^round /m.test(played.text) ? ' (and round again)' : ''}` : `from ${first}: ${last}`, body(played.text));
  } else item('play-through', checked.code !== 2, scenes.length > 1 ? 'not run: check failed' : `one scene, ${first}`);

  // The game's own checks of its screen (guide prove), played as a person would.
  const own = join(dir, 'checks.ts');
  if (checked.code !== 2 && existsSync(own)) {
    const { prove, rowLines } = await import('./prove.ts'), r = await prove(dir, own), bad = r.rows.filter((x) => x.v === 'fail' || x.v === 'unknown');
    item('checks.ts', !r.error && !bad.length && r.rows.length > 0, r.error ? 'not run' : `${r.rows.length - bad.length} of ${r.rows.length} rows hold on the screen`, rowLines({ ...r, rows: r.error ? [] : bad }));
  }

  // A written spec beside the game (SPEC.md here, one folder up, or where the command runs): what it names that no file mentions.
  const specFile = specOf(dir);
  if (specFile) {
    const text = (d: string): string => readdirSync(d, { withFileTypes: true }).map((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' ? text(join(d, e.name))
      : /\.(kiln|ts|js|mjs|input)$/.test(e.name) ? readFileSync(join(d, e.name), 'utf8') : '').join('\n');
    const misses = specMisses(readFileSync(specFile, 'utf8'), text(dir));
    item('spec', !misses.length, misses.length ? `${misses.length} thing(s) ${specFile} names that no scene or script mentions` : `every key, shown text and mouse use ${specFile} names is in the game`,
      [...misses, 'one done may still miss what the spec means: try each such line (a NAME.CASE.input with expects, or look); a comment counts for what the game does another way'].slice(0, 12));
  }

  const open = items.filter((i) => !i.ok);
  const lines = items.flatMap((i) => [`${i.ok ? 'ok  ' : 'FAIL'} ${i.name}: ${i.say}`, ...i.detail.map((d) => `  ${d}`)]);
  // What the game's own `# judge` notes leave to a person: no line above looked at it (this stops nothing).
  const unseen = tagsOf(dir, files).filter((t) => t.kind === 'judge');
  if (unseen.length) lines.push(`not seen by any test, ${unseen.length}: ${[...unseen.slice(0, 6).map((t) => `check ${t.n} (${t.file}:${t.line}) ${shortNote(t.why)}`.trimEnd()), ...(unseen.length > 6 ? [`and ${unseen.length - 6} more # judge notes`] : [])].join('; ')}`);
  // What a player may see and the picture here does not (src/look.ts).
  const { lampLit } = await import('./look.ts');
  for (const f of names) { const dark = lampLit(readFileSync(join(dir, f), 'utf8')); if (dark) lines.push(`dark for some: ${f}: ${dark}`); }
  // Before the rest is told, which takes the time that is left.
  // The variable is for the trial that asks whether this line is of any use (docs/EXP-ASKED-2026-12-22.ko.md).
  const ask = why && checked.code !== 2 && !process.env.KILN_TRIAL_UNASKED ? await (await import('./proof/asked.ts')).asked(dir) : undefined;
  // Every expect holds, and that is all it says. What was found by playing on is told, and stops nothing (src/proof/told.ts).
  // A scene that has no expect is no reason to stop: what is there is played all the same.
  if (why && open.every((i) => i.name === 'expects')) {
    const more = await (await import('./proof/told.ts')).told(dir, budget ? budget * 1000 : Math.max(500, 4200 - (performance.now() - began)));
    if (more.length) lines.push(`${open.length ? 'the expects there are hold' : 'every expect holds'}, which does not make the game right. Found by playing it, and stops nothing:`, ...more.map((l) => `  ${l}`));
  }
  // What can be counted on its screens (src/looks.ts), for who asks: it stops nothing.
  if (seen && checked.code !== 2) {
    const { firstScreen, looksOf, quiet, tellLooks } = await import('./looks.ts'), notes: import('./looks.ts').LookNote[] = [], read = (f: string): [string, string] => [join(dir, f), readFileSync(join(dir, f), 'utf8')];
    try { if (existsSync(join(dir, first))) notes.push(...await firstScreen(...read(first))); } catch { /* what does not run is said above */ }
    notes.push(...quiet(names.map((f) => [f, read(f)[1]])));
    for (const f of names) try { notes.push(...await looksOf(...read(f))); } catch { /* as above */ }
    lines.push(...tellLooks(notes));
  }
  // Said first, for an `ok` is where an agent stops reading (src/proof/asked.ts). It stops nothing.
  if (ask && !(ask.none && items.some((i) => i.name === 'checks.ts'))) lines.unshift(`${open.length ? 'not done, and' : 'ok done, but'} ${ask.first}`, ...(open.length ? [] : ask.more.map((l) => `  ${l}`)));
  lines.push(open.length ? `fail done open=${open.map((i) => i.name).join(',')}` : `ok done scenes=${scenes.length} first=${first} (${ask && !ask.none ? 'the first line says what of the request is not tested; ' : ''}no one has looked at the screen yet: look, or a person)`);
  return { text: lines.join('\n') + '\n', code: open.length ? 1 : 0 };
}

/** The file a run's expects come from: its input file when that has some of its own, else the scene. */
const judged = (input: string, scene: string): string => (existsSync(input) && /^\s*expect\s/m.test(readFileSync(input, 'utf8')) ? basename(input) : scene);

/**
 * How little a failed solve missed by. Where every input was tried, the search is run once more with the
 * open goal's deadline a few ticks later: an answer then says how late it is. Else, or when there is
 * none, how near the furthest attempt came to that goal. `threads`: as the call gave it.
 */
async function solveNear(from: string, s: SolveResult, so: SolveOptions & { file: string }, leftMs: number, scene: Scene, threads?: number): Promise<Near[]> {
  const { file, mods } = so, start = parseScene(from, file).world.tick;
  // The goals were met, and then a line that reads a later tick was false: the run goes on to it.
  const then = / and then fails: (.+?)(?: \(|;|$)/.exec(s.note)?.[1], open = / still open: (.+?)(?: \(|;|$)/.exec(s.note)?.[1];
  if (!then && !open) return [];
  const lineOf = (text: string): number => scene.expects.find((e) => e.text === text)?.line ?? 0;
  const by = Number(/ by (\d+)$/.exec(open ?? '')?.[1] ?? NaN), few = smallTicks(by, scene.world.hz), out: Near[] = [];
  if (open && s.end === 'none' && by + few > start && leftMs > 1000) {
    const later = open.replace(/\d+$/, `${by + few}`);
    const text = from.split(/\r?\n/).map((l) => l.trim().split(/\s+/).join(' ') === `expect ${open}` ? `expect ${later}` : l).join('\n');
    const o = { ...so, budgetMs: leftMs, maxStates: Math.min(so.maxStates ?? Infinity, 2 * s.states + 1000) }, ways = solvePlan(text, o).tries.length;
    const more = ways > 1 ? await solveInThreads(text, o, threadsFor(ways, threads), text) : await solveThreads(text, o, threads ?? solveThreadsFor(), text, SHARE_AFTER_MS);
    if (more.ok) {
      const r = run(text, { input: more.input, file, mods, ticks: more.tick - start }), met = Number(/^tick (\d+)$/.exec(r.expects.find((e) => e.text === later)?.note ?? '')?.[1] ?? NaN);
      if (r.world.physics) freeLink(r.world);
      if (met > by) out.push({ line: lineOf(open), expect: open, kind: 'late', miss: met - by, tick: met, text: `an input meets it at tick ${met}, ${met - by} tick${met - by === 1 ? '' : 's'} late` });
    }
  }
  if (out.length || s.tick <= start) return out;
  const far = run(from, { input: s.input, file, mods, ticks: then ? undefined : s.tick - start });
  if (far.world.physics) freeLink(far.world);
  const failed = far.expects.filter((e) => !e.ok && (then ? e.text === then : e.text === open));
  const found = nearMisses(from, { input: s.input, file, mods, until: then ? undefined : s.tick }, failed);
  return found.map((n) => ({ ...n, line: lineOf(n.expect) }));
}

/** Run one engine command. Shared by the CLI and the MCP server. Exit code: 0 ok, 1 expectation failed, 2 error. */
export const command = (cmd: string, a: CmdArgs): Promise<{ text: string; code: number }> => owning(() => answer(cmd, a));

async function answer(cmd: string, a: CmdArgs): Promise<{ text: string; code: number }> {
  const out: string[] = [], began = performance.now();
  /** Of the expects of a game that did not hold: the line that decides it. The whole answer is due in 5 s. */
  const wrong = async (dir: string, failed: { from: string; lines: number[] }[]): Promise<string[]> => {
    const notes = new Map(out.flatMap((l) => { const m = /\bFAIL (.*?):(\d+) .*? -- (.*)$/.exec(l); return m ? [[`${basename(m[1])}:${m[2]}`, m[3]] as const] : []; }));
    (await import('./proof/memory.ts')).failed(resolve(dir), failed.flatMap((f) => f.lines.map((line) => ({ from: f.from, line, note: notes.get(`${f.from}:${line}`) ?? '' }))));
    return (await import('./proof/wrong.ts')).whyWrong(dir, failed, a.budget ? a.budget * 1000 : Math.min(3000, Math.max(500, 4300 - (performance.now() - began))));
  };
  const done = (code: number) => ({ text: out.join('\n') + '\n', code });
  if (!COMMANDS.includes(cmd)) return out.push(`E K003 unknown command '${cmd}' (hint: valid: ${COMMANDS.join(' ')})`), done(2);
  // A failed solve or done says why, from a fixed list, and what to try next, before its last line
  // (src/failnext.ts). Its first and last lines are as they were: callers read them.
  if ((cmd === 'solve' || cmd === 'done') && !a.bare) {
    const r = await command(cmd, { ...a, bare: true });
    const lines = r.text.trimEnd().split('\n');
    // A call its arguments refuse (K001-K009, one line with its own hint) is left as it is.
    if (r.code === 0 || (lines.length < 2 && /^E K00\d/.test(lines[0]))) return r;
    let scene = a.scene;
    try { if (scene === undefined && cmd === 'solve' && a.file) scene = readFileSync(a.file, 'utf8'); } catch { /* the reply already says the file is not there */ }
    const more = nextLines(failNext(cmd, r.text, { file: a.file, scene, step: a.stepTicks, input: a.input !== undefined || a.inputFile !== undefined }));
    // A one-line reply (E K131, E K133) is its first line and its last: the lines go after it.
    const keep = lines.length < 2 ? 1 : lines.length - 1;
    return { text: [...lines.slice(0, keep), ...more, ...lines.slice(keep)].join('\n') + '\n', code: r.code };
  }
  // run, test --threads K: the kernel's plain runs over K threads (src/lanes.ts), the same hash; then one thread again.
  // A thread that fails ends the run with E K004 (it does not hang, and does not print a hash).
  if ((cmd === 'run' || cmd === 'test') && a.threads !== undefined && a.threads !== 1) {
    const { badThreads, stopThreads, useThreads } = await import('./lanes.ts');
    const bad = badThreads(a.threads);
    if (bad) return out.push(`E K002 ${bad}`), done(2);
    try {
      await useThreads(a.threads);
      return await command(cmd, { ...a, threads: undefined });
    } catch (e) {
      return out.push(`E K004 ${(e as Error).message}`), done(2);
    } finally { await stopThreads(); }
  }
  if (cmd === 'guide') {
    if (a.topic === undefined) return { text: guideText(), code: 0 };
    // Several topics in one call (script,ui,recipes/pong): one answer, not a call each.
    const many = a.topic.split(/[\s,]+/).filter(Boolean);
    if (many.length > 1) {
      const parts = await Promise.all(many.map((t) => command('guide', { ...a, topic: t })));
      return { text: parts.map((p) => p.text.trimEnd()).join('\n\n') + '\n', code: Math.max(...parts.map((p) => p.code)) };
    }
    if (many.length === 1) a = { ...a, topic: many[0] };
    if (a.topic === 'recipes') return { text: recipesText(), code: /^E /.test(recipesText()) ? 2 : 0 };
    if (a.topic.startsWith('recipes/')) {
      const r = recipeText(a.topic.slice(8));
      return r === null ? (out.push(`E K003 no recipe '${a.topic.slice(8)}' (hint: guide recipes lists them)`), done(2)) : { text: r, code: 0 };
    }
    const parts = Object.hasOwn(TOPICS, a.topic) ? undefined : meantTopic(a.topic);
    if (parts) return { text: partsText(a.topic, parts), code: 0 };
    if (!Object.hasOwn(TOPICS, a.topic)) return out.push(`E K003 unknown guide topic '${a.topic}' (hint: valid: ${Object.keys(TOPICS).join(' ')} recipes)`), done(2);
    return { text: topicText(a.topic), code: 0 };
  }
  // schema NAME: a component, not a scene, when no file has that name.
  if (cmd === 'schema' && a.file && !/\.kiln$/.test(a.file) && !existsSync(a.file)) a = { ...a, focus: a.focus === undefined ? a.file : `${a.file}${a.focus}`, file: undefined };
  if (cmd === 'schema' && !a.file && a.scene === undefined) return a.focus ? pickSchema(schemaText(), a.focus) : { text: schemaText(), code: 0 };
  if (a.edition !== undefined && !isEdition(a.edition)) return out.push(`E K002 edition must be one of: ${EDITIONS.join(' ')}`), done(2);
  if ((a.set !== undefined || a.save) && cmd !== 'run' && cmd !== 'test' && cmd !== 'vary') return out.push(`E K002 set and save work with run and test (set also with vary)`), done(2);
  if (a.save && (a.set === undefined || a.scene !== undefined)) return out.push(`E K002 save needs set and a scene file`), done(2);

  // `test DIR`, `check DIR`: every scene in the folder; `test` gives each the input file of the same name if there is one.
  if ((cmd === 'test' || cmd === 'check') && a.file && a.scene === undefined && existsSync(a.file) && statSync(a.file).isDirectory()) {
    const all = readdirSync(a.file).sort();
    const scenes = all.filter((f) => f.endsWith('.kiln'));
    if (!scenes.length) return out.push(`E K001 no .kiln files in ${a.file}${scenesBelow(a.file!)}`), done(2);
    if (a.set !== undefined) return out.push(`E K002 set needs one scene file, not a folder (hint: its lines name the entities of one scene)`), done(2);
    // The scene the folder starts in: a kiln.json that names none of them is an error where the game is started.
    const start = startScene(a.file);
    if (start.error) return out.push(`E K001 ${start.error}`, `fail scenes=${scenes.length}`), done(2);
    if (a.spec !== undefined && !existsSync(a.spec)) return out.push(`E K001 spec: ${a.spec} does not exist`), done(2);
    let worst = 0, passed = 0, edition = 0, runs = 0, cases = 0;
    const ran: Ran[] = [];
    // Following a game, a run starts best where the game starts: scenes that no other scene
    // loads go first. A scene an earlier run already played with its own input, and passed, is
    // not run again by itself: alone it would start without the values the game carries to it.
    const follow = cmd === 'test' && !!a.follow, played = new Map<string, string>();
    let order = scenes;
    if (follow) {
      const loaded = new Set<string>();
      for (const f of scenes) for (const m of readFileSync(join(a.file, f), 'utf8').matchAll(/load:([\w.\-]+\.kiln)/g)) if (m[1] !== f) loaded.add(m[1]);
      order = [...scenes.filter((f) => !loaded.has(f)), ...scenes.filter((f) => loaded.has(f))];
    }
    for (const f of order) {
      const stem = f.replace(/\.kiln$/, '');
      // NAME.input is the scene's own input. NAME.CASE.input is one more run of the same scene,
      // with the expect lines written in that file (unless a scene NAME.CASE.kiln owns it).
      const extra = cmd === 'test' ? all.filter((x) => x.startsWith(`${stem}.`) && x.endsWith('.input') && x !== `${stem}.input` && !scenes.includes(x.replace(/\.input$/, '.kiln'))) : [];
      for (const inp of [`${stem}.input`, ...extra]) {
        const input = join(a.file, inp), label = inp === `${stem}.input` ? f : inp;
        if (label === f && played.has(f)) {
          runs++; passed++;
          out.push(`${label} ok played in the run from ${played.get(f)}`);
          ran.push({ from: judged(input, f), failed: new Set() });
          continue;
        }
        // An input that goes on in the next scenes is played through them: alone, its first part would pass for the whole.
        const goesOn = cmd === 'test' && existsSync(input) && segments(readFileSync(input, 'utf8')) !== undefined;
        const r = await command(cmd, cmd === 'test' ? { file: join(a.file, f), inputFile: existsSync(input) ? input : undefined, watch: a.watch, at: a.at, events: a.events, follow: a.follow || goesOn, ticks: a.ticks, nears: a.nears } : { file: join(a.file, f), edition: a.edition });
        const lines = r.text.trimEnd().split('\n');
        runs++;
        if (label !== f) cases++;
        if (r.code === 0) passed++;
        ran.push({ from: judged(input, f), failed: r.code === 2 ? null : new Set(lines.flatMap((l) => { const m = /^FAIL (.*?):(\d+) /.exec(l); return m && basename(m[1]) === judged(input, f) ? [+m[2]] : []; })) });
        // A passing followed run played each scene on its path with that scene's own input.
        if (follow && label === f && r.code === 0) for (const s of /path=(\S+)/.exec(lines.at(-1)!)?.[1].split('>') ?? []) if (!played.has(s)) played.set(s, f);
        // `test`: one line per run when it passes; everything it said when it does not. `check` is short already.
        if (r.code === 0 && cmd === 'test') out.push(...lines.slice(0, -1).filter((l) => /^(watch|event) /.test(l)).map((l) => `${label} ${l}`), `${label} ${lines.at(-1)}`);
        else out.push(...lines.map((l) => `${label} ${l}`));
        edition = Math.max(edition, EDITIONS.indexOf((/ edition=(\w+)/.exec(lines.at(-1)!)?.[1] ?? 'lite') as never));
        worst = Math.max(worst, r.code);
      }
    }
    // The spec's pass checks, when the game says which of its expects show them (# check N): what is left to a person.
    const spec = cmd === 'test' ? a.spec ?? checksFile(a.file) : undefined, tags = spec === undefined ? [] : tagsOf(a.file, all);
    if (spec !== undefined && (tags.length || a.spec !== undefined)) {
      const checks = checksIn(readFileSync(spec, 'utf8'));
      // Another list than the game's own CHECKS.md: a comment that numbers a row there says nothing of this list's row of that number.
      const own = join(a.file, 'CHECKS.md'), other = a.spec !== undefined && existsSync(own) && resolve(own) !== resolve(spec);
      const [here, there] = other ? ofList(tags, checks, checksIn(readFileSync(own, 'utf8'))) : [tags, []];
      if (there.length && checks.length) out.push(`W ${there.length} '# check N' and '# judge N' comments number rows of CHECKS.md that ${basename(spec)} does not have; they are not counted (write the rows of ${basename(spec)} into CHECKS.md, then number the comments by it)`);
      if (checks.length) out.push(...checkLines(basename(spec), checks, here, ran));
      else if (a.spec !== undefined) out.push(`W ${spec} has no numbered checks (a table headed | # | Do | See |, or a numbered list)`);
    }
    // Only of plain plays: one of --ticks, --at or into the next scene is not the play an expect is written for.
    if (cmd === 'test' && a.why && worst === 1 && !a.follow && a.ticks === undefined) out.push(...await wrong(a.file, ran.flatMap((r) => (r.failed?.size ? [{ from: r.from, lines: [...r.failed] }] : []))));
    // A game is its folder, so its edition is the largest any of its scenes needs.
    out.push(`${worst ? 'fail' : 'ok'} scenes=${scenes.length}${cases ? ` cases=${cases}` : ''} passed=${passed} failed=${runs - passed}${cmd === 'check' && !worst ? ` edition=${EDITIONS[edition]}` : ''}`);
    return done(worst);
  }

  // new: a game folder from a starter template (or the bare starter scene), for an agent that has only this tool.
  if (cmd === 'new') {
    const { newGame } = await import('./new.ts');
    try { return out.push(`ok created ${a.file ?? '.'}${a.from ? ` from ${a.from}` : ''}: ${newGame(a.file ?? '.', a.from).join(' ')}`), done(0); } catch (e) { return out.push(`E K004 ${(e as Error).message}`), done(2); }
  }
  if (cmd === 'map') return gameMap(a.file ?? '.', a.focus);
  if (cmd === 'vary') return (await import('./vary.ts')).vary(a);
  // A command that takes one scene, given the game folder: the scene the game starts in (kiln.json, else the folder's first).
  if (a.file && a.scene === undefined && cmd !== 'done' && cmd !== 'apply' && existsSync(a.file) && statSync(a.file).isDirectory()) {
    try { a = { ...a, file: sceneOf(a.file) }; } catch (e) { return out.push(`E K001 ${(e as Error).message}${scenesBelow(a.file)}`), done(2); }
  }
  if (cmd === 'done') return finished(a.file ?? '.', a.edition, a.nears, a.why, a.budget, a.seen);
  // `check part.glb` (.gltf, .obj): a 3D part, by itself: the glTF spec (the validator) and its shape.
  if (cmd === 'check' && a.file && a.scene === undefined && /\.(glb|gltf|obj)$/i.test(a.file)) {
    if (!existsSync(a.file)) return out.push(`E K001 ${a.file} does not exist`), done(2);
    const { checkMesh, statsLine, budgetLine, colliderLine } = await import('./meshcheck.ts');
    const file = a.file, name = basename(file);
    const m = await checkMesh(new Uint8Array(readFileSync(file)), name, async (uri) => new Uint8Array(readFileSync(join(dirname(file), uri))));
    out.push(...m.errors.map((d) => `E ${d.code} ${d.file} ${d.msg}${d.hint ? ` (hint: ${d.hint})` : ''}`), ...m.warnings.map(fmtWarn), statsLine(m.stats), budgetLine(m.stats, m.memory), colliderLine(m.collider));
    const tail = `validator=${m.validator ?? 'none'} warnings=${m.warnings.length}`;
    return out.push(m.errors.length ? `fail errors=${m.errors.length} ${tail}` : `ok ${tail}`), done(m.errors.length ? 2 : 0);
  }

  // `apply`: write, check and test in one call, so that a change and its verdict are one turn.
  if (cmd === 'apply') {
    let target = a.file ?? a.root ?? '.';
    const base = resolve(existsSync(target) && statSync(target).isDirectory() ? target : dirname(target));
    const inside = (p: string): string | null => {
      const full = gamePath(base, p);
      return full === base || !full.startsWith(base + sep) ? null : full;
    };
    if (a.keep !== undefined && a.keep !== 'pass') return out.push(`E K002 apply: keep is 'pass' (put the files back when check or test fails), not '${a.keep}'`, 'fail errors=1'), done(2);
    // What the last apply replaced, so undo can put it back: one record per folder, the newest apply's.
    const undoFile = join(base, '.kiln-undo.json');
    if (a.undo) {
      if (a.files?.length || a.edits?.length || a.preview) return out.push('E K002 apply: undo takes no files, edits or preview', 'fail errors=1'), done(2);
      if (!existsSync(undoFile)) return out.push(`E K009 apply undo: nothing to undo in ${relative(process.cwd(), base) || '.'} (no apply has written here since the last undo)`, 'fail errors=1'), done(2);
      const rec = JSON.parse(readFileSync(undoFile, 'utf8')) as { files: { path: string; content: string | null }[] };
      for (const f of rec.files) {
        const full = inside(f.path);
        if (!full) continue;
        if (f.content === null) rmSync(full, { force: true });
        else { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, f.content); }
      }
      rmSync(undoFile);
      return out.push(`ok undone: ${rec.files.map((f) => `${f.path} ${f.content === null ? 'removed' : 'restored'}`).join(', ')}`), done(0);
    }
    // preview: the same apply on a copy of the folder; the answer is the diff and the verdict, and nothing here changes.
    if (a.preview) {
      const tmp = mkdtempSync(join(tmpdir(), 'kiln-preview-'));
      try {
        cpSync(base, tmp, { recursive: true, filter: (f) => !/[\\/](node_modules|\.git)$/.test(f) });
        const r = await command('apply', { ...a, preview: false, keep: undefined, file: a.file === undefined ? undefined : join(tmp, relative(base, resolve(a.file))), root: tmp });
        const shown = relative(process.cwd(), base) || '.';
        const lines = previewDiff(base, tmp);
        out.push(...(lines.length ? lines : ['diff: no file would change']));
        out.push(...r.text.trimEnd().split('\n').map((l) => l.split(tmp).join(shown)));
        out.push(`preview: nothing written (${r.code === 0 ? 'the apply would pass' : 'the apply would fail'})`);
        return done(r.code);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    let wrote = 0, edited = 0, bad = 0;
    // All or nothing: every file and edit is worked out first, and written only when none
    // failed, so the same call sent again after a fix meets the files as they were.
    const next = new Map<string, string>();
    for (const f of a.files ?? []) {
      const full = typeof f?.path === 'string' && typeof f.content === 'string' ? inside(f.path) : null;
      if (!full) { out.push(`E K006 apply: '${f?.path}' is not a path inside the game folder with content`); bad++; continue; }
      next.set(full, f.content);
      wrote++;
    }
    for (const e of a.edits ?? []) {
      const full = typeof e?.path === 'string' && typeof e.old === 'string' && typeof e.new === 'string' ? inside(e.path) : null;
      if (!full || (!next.has(full) && !existsSync(full))) { out.push(`E K006 apply: cannot edit '${e?.path}': ${full ? 'no such file' : 'not a path inside the game folder with old and new'}`); bad++; continue; }
      const now = next.get(full) ?? readFileSync(full, 'utf8'), n = e.old ? now.split(e.old).length - 1 : 0;
      if (n !== 1) {
        const done = !n && e.new && now.split(e.new).length === 2;
        out.push(`E K007 apply: edit of '${e.path}' ${n ? `matches ${n} places` : 'matches nothing'} (hint: ${n ? 'give more of the surrounding text in old' : done ? 'the file already holds new: this edit looks applied' : 'old must be the exact text now in the file; write the whole file with files instead'})`);
        bad++;
        continue;
      }
      next.set(full, now.replace(e.old, () => e.new));
      edited++;
    }
    if (bad) return out.push(`nothing written: ${bad} of the ${(a.files?.length ?? 0) + (a.edits?.length ?? 0)} changes failed`, `fail apply errors=${bad}`), done(2);
    // Each file as it was (null: it did not exist), the undo record included, for undo and keep=pass.
    const before = new Map<string, string | null>();
    const was = (full: string) => { if (!before.has(full)) before.set(full, existsSync(full) ? readFileSync(full, 'utf8') : null); };
    was(undoFile);
    const record = () => writeFileSync(undoFile, JSON.stringify({ files: [...before].filter(([f]) => f !== undoFile).map(([f, content]) => ({ path: relative(base, f).split(sep).join('/'), content })).sort((x, y) => (x.path < y.path ? -1 : 1)) }) + '\n');
    for (const [full, content] of next) {
      was(full);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    record();
    const finish = (code: number) => {
      if (a.keep !== 'pass' || code === 0) return done(code);
      for (const [full, content] of before) {
        if (content === null) rmSync(full, { force: true });
        else writeFileSync(full, content);
      }
      out.push(`kept nothing: it failed, so every file is as it was before this apply (keep=pass)`);
      return done(code);
    };
    out.push(`wrote ${wrote} file${wrote === 1 ? '' : 's'}${edited ? `, edited ${edited}` : ''}`);
    // file left out, no scenes here, and everything written went into one folder that has scenes:
    // that folder is the game (H1 2026-12-02: two applies to game/ checked '.' and failed).
    const touched = [...(a.files ?? []), ...(a.edits ?? [])].map((x) => (typeof x?.path === 'string' ? inside(x.path) : null)).filter((x): x is string => !!x);
    const tops = [...new Set(touched.map((f) => relative(base, f).split(sep)[0]))];
    // Or file names a scene of that folder without the folder (race.kiln, written as game/race.kiln).
    if (a.file !== undefined && !existsSync(target) && tops.length === 1 && existsSync(join(base, tops[0], basename(a.file)))) {
      target = a.root ? join(base, tops[0], basename(a.file)) : relative(process.cwd(), join(base, tops[0], basename(a.file)));
      out.push(`apply: nothing at ${a.file}; checked ${target.split(sep).join('/')}`);
    } else if (a.file === undefined && tops.length === 1 && touched.every((f) => f !== join(base, tops[0])) && !readdirSync(base).some((f) => f.endsWith('.kiln'))
      && readdirSync(join(base, tops[0])).some((f) => f.endsWith('.kiln'))) {
      target = a.root ? join(base, tops[0]) : relative(process.cwd(), join(base, tops[0])) || tops[0];
      out.push(`apply: file left out; checked ${target}, the folder the files went to (give file=${target} next time)`);
    }
    if (!existsSync(target)) return out.push(`E K001 apply: nothing at '${target}' to check (hint: file is the game folder or one of its scenes)`, 'fail errors=1'), finish(2);
    const checked = await command('check', { file: target, edition: a.edition });
    const lines = checked.text.trimEnd().split('\n');
    // Of a check that passes, only what it warns about and its verdict are worth reading again.
    out.push(...lines.slice(0, -1).filter((l) => checked.code !== 0 || /(^| )[WE] K\d/.test(l)), `check ${lines.at(-1)}`);
    if (checked.code === 2 || bad) return out.push(`fail ${bad ? `apply errors=${bad}` : 'check'}`), finish(2);
    // solve=true: a scene with goals and no input of its own gets one from solve, written beside it.
    // The scenes share one budget (default 40 s, at most 60), so the call ends in about that time
    // however many scenes need an input: an agent's tool call has a clock too (H3 2026-12-02: a
    // client that stops tool calls at 60 s cut one off while two scenes were being solved).
    if (a.solve) {
      const dir = statSync(target).isDirectory() ? target : dirname(target);
      const scenes = statSync(target).isDirectory() ? readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort() : [basename(target)];
      const total = Math.min(a.budget ?? 40, 60), until = Date.now() + total * 1000;
      for (const f of scenes) {
        const input = join(dir, f.replace(/\.kiln$/, '.input'));
        if (existsSync(input) || !/^expect (reach|gone|event) /m.test(readFileSync(join(dir, f), 'utf8'))) continue;
        const left = Math.floor((until - Date.now()) / 1000);
        if (left < 2) { out.push(`solve ${f} skipped: the ${total} s apply gives solve are used up (solve it alone with cmd=solve)`); continue; }
        was(resolve(input));
        const r = await command('solve', { file: join(dir, f), out: input, budget: left, stepTicks: a.stepTicks });
        const last = r.text.trimEnd().split('\n').at(-1) ?? '';
        out.push(r.code === 0 ? `solve ${f} ${last.replace(/ wrote=.*$/, '')} wrote=${basename(input)}` : `solve ${f} ${r.text.split('\n')[0]}`);
        if (r.code !== 0 && existsSync(input)) rmSync(input);
      }
    }
    if (a.solve) record();
    if (a.test === false) return out.push('ok applied, not tested'), done(0);
    const tested = await command('test', { file: target, inputFile: a.inputFile, follow: a.follow, watch: a.watch, at: a.at, events: a.events, ticks: a.ticks, nears: a.nears, why: a.why });
    out.push(...tested.text.trimEnd().split('\n').map((l) => `test ${l}`));
    return finish(tested.code);
  }

  const file = a.file ?? 'scene';
  // profile, synctest and try, given no input: the scene's own NAME.input when it has one.
  if ((cmd === 'profile' || cmd === 'synctest' || cmd === 'try') && a.scene === undefined && a.input === undefined && a.inputFile === undefined && /\.kiln$/.test(file) && existsSync(file.replace(/\.kiln$/, '.input'))) a = { ...a, inputFile: file.replace(/\.kiln$/, '.input') };
  // test of one scene, given no input: its NAME.input too, as test of the folder, done and try have it, and on through the
  // scenes that input names. The verdict says so. --input none, and input="" of the tool, is a test without one. (Four
  // recorded tests failed for this alone, 3 of 24 games: docs/EXP-ENGINEWASTE-2026-12-23.ko.md.) run plays what it is given.
  let using = '';
  if (cmd === 'test' && a.scene === undefined && a.input === undefined && a.inputFile === undefined && /\.kiln$/.test(file) && existsSync(file.replace(/\.kiln$/, '.input'))) {
    const inputFile = file.replace(/\.kiln$/, '.input');
    using = ` input=${basename(inputFile)}`;
    a = { ...a, inputFile, follow: a.follow || (a.before === undefined && a.set === undefined && Array.isArray(segments(readFileSync(inputFile, 'utf8')))) };
  } else if (a.inputFile === 'none' && !existsSync('none')) a = { ...a, inputFile: undefined };
  let text = a.scene, input = a.input;
  try {
    text ??= readFileSync(file, 'utf8');
    if (input === undefined && a.inputFile) input = readFileSync(a.inputFile, 'utf8');
  } catch (e) {
    return out.push(`E K001 cannot read file: ${(e as Error).message}`), done(2);
  }
  // One input played across scenes: `scene NAME.kiln` lines split it, and each part's ticks start at
  // that scene's tick 0 (see segments). An input without them is one scene's, as it always was.
  let asks = false;
  const parts = input === undefined ? undefined : segments(input);
  if (typeof parts === 'string') return out.push(`E K137 ${a.inputFile ?? 'input'}:${parts}`), done(2);
  if (parts) {
    const head = parts.shift()!;
    if (head.scene && head.scene !== basename(file)) return out.push(`E K137 the input starts in '${head.scene}' (line ${head.line}), but the run starts in ${basename(file)} (hint: the first scene line names the scene the input starts in; input before it is that scene's)`), done(2);
    // Where the input has expects of its own, a scene's are not read: they were written for another play.
    if (parts.length && a.follow && cmd === 'test') { asks = splitInput(input!).expects.length > 0; if (asks && !splitInput(head.text).expects.length) text = unasked(text); }
    input = head.text;
  }
  if (a.ticks !== undefined && !(Number.isInteger(a.ticks) && a.ticks >= 0)) return out.push('E K002 ticks must be a non-negative integer'), done(2);

  try {
    const mods = await loadMods(text, file);
    await loadBackend(physicsOf(text), file, text);
    if (cmd === 'schema') return a.focus ? pickSchema(schemaText(), a.focus) : { text: schemaText(), code: 0 };
    if (cmd === 'profile') {
      if (a.ticks === 0) return out.push('E K002 profile needs at least one tick'), done(2);
      const own = input === undefined ? undefined : splitInput(input);
      const script = parseInput(own?.input ?? '', a.inputFile);
      // The expect lines say how long test plays the scene (the input's own, when it has them).
      const expected = lastTick(read(text, file, own?.expects, own?.expects.length ? a.inputFile ?? 'input' : file).checks);
      const p = await profiled(text, file, script, a.ticks, mods, a.inputFile ?? (input === undefined ? undefined : 'input'), a.trace ?? a.out, expected);
      return out.push(...p.lines), done(p.code);
    }
    if (cmd === 'try') {
      if (a.at !== undefined && !/^\d+$/.test(String(a.at))) return out.push(`E K002 try: at is one tick, a non-negative integer, not '${a.at}'`), done(2);
      const { tryCode } = await import('./try.ts');
      const t = tryCode({ text, file, mods, input, inputFile: a.inputFile, code: a.code ?? '', at: a.at === undefined ? undefined : +a.at, ticks: a.ticks });
      return out.push(...t.lines), done(t.code);
    }
    if (cmd === 'synctest') {
      const { REWIND, REWIND_MAX, synctest } = await import('./synctest.ts');
      if (a.ticks === 0) return out.push('E K002 synctest needs at least one tick'), done(2);
      const rewind = a.rewind ?? REWIND;
      if (!(Number.isInteger(rewind) && rewind >= 1 && rewind <= REWIND_MAX)) return out.push(`E K002 rewind must be a whole number from 1 to ${REWIND_MAX}`), done(2);
      const own = input === undefined ? undefined : splitInput(input);
      const script = parseInput(own?.input ?? '', a.inputFile);
      // As long as profile plays it: to the last tick an expect needs, or the input's last tick if later.
      const start = parseScene(text, file).world.tick, expected = lastTick(read(text, file, own?.expects, own?.expects.length ? a.inputFile ?? 'input' : file).checks);
      let lastKey = -1;
      for (const t of script.keys()) if (t > lastKey) lastKey = t;
      const until = Math.max(lastKey + 1, expected), ticks = a.ticks ?? (until > start ? until - start : 600);
      const s = await synctest({ text, file, script, ticks, rewind, input, inputFile: a.inputFile, mods: () => loadMods(text, file) });
      return out.push(...s.lines), done(s.code);
    }
    if (cmd === 'check') {
      // The scene and its expect lines are read together, so one reply names what is wrong in both.
      const s = read(text, file), said = s.uses.map((u) => { try { return readFileSync(join(dirname(file), u), 'utf8'); } catch { return ''; } }).join('\n');
      // Files can only be checked when the scene came from disk.
      const warnings = lint(s, file, a.scene === undefined ? (name) => existsSync(join(dirname(file), name)) : undefined, text, (name) => faultsOf(join(dirname(file), name)), said);
      // A model is read the way the player will read it, so what it would lose shows up here.
      const isModel = (id: number): boolean => /\.(gltf|glb)$/i.test((s.world.get(id, 'sprite')?.mesh as string) ?? '');
      for (const id of s.world.query('clip')) if (!isModel(id)) warnings.push({ code: 'K315', file, line: s.at.get(`${id} clip`) ?? 0, msg: `'clip' on '${s.world.names[id]}' needs a glTF mesh` });
      for (const id of s.world.query('ik')) {
        const k = s.world.get(id, 'ik')!, at = s.at.get(`${id} ik`) ?? 0, name = s.world.names[id];
        if (!s.world.has(id, 'clip')) warnings.push({ code: 'K315', file, line: at, msg: `'ik' on '${name}' needs a clip on a glTF mesh` });
        if (!s.world.ids.has(k.to as string)) warnings.push({ code: 'K315', file, line: at, msg: `'ik' on '${name}' reaches for '${k.to}', which is not an entity` });
      }
      if (a.scene === undefined) for (const id of s.world.query('sprite')) {
        const mesh = s.world.get(id, 'sprite')!.mesh as string, at = join(dirname(file), mesh);
        if (!isModel(id) || !existsSync(at)) continue;
        const said = (msg: string): void => {
          if (!warnings.some((w) => w.msg === msg)) warnings.push({ code: 'K315', file, line: 0, msg });
        };
        for (const uri of sidecars(new Uint8Array(readFileSync(at))).refused) said(`mesh '${mesh}': names the file '${uri}', which play and build do not serve`);
        try {
          const model = await loadGltf(new Uint8Array(readFileSync(at)), async (uri) => new Uint8Array(readFileSync(join(dirname(at), uri))));
          for (const w of model.warnings) said(`mesh '${mesh}': ${w}`);
          const clip = s.world.get(id, 'clip')?.name as string | undefined, has = model.clips.map((c) => c.name);
          const mix = s.world.get(id, 'clip')?.mix as string | undefined, bone = s.world.get(id, 'ik')?.bone as string | undefined;
          for (const c of [clip, mix]) if (c && !has.includes(c)) said(`mesh '${mesh}' has no animation '${c}' (it has: ${has.join(', ') || 'none'})`);
          if (bone !== undefined && !model.rig.nodes.some((n) => n.name === bone)) said(`mesh '${mesh}' has no node '${bone}' for ik (it has: ${model.rig.nodes.map((n) => n.name).filter(Boolean).join(', ') || 'none'})`);
        } catch (e) { said(`mesh '${mesh}' cannot be read: ${(e as Error).message}`); }
      }
      const shaders = a.scene === undefined ? shaderFaults(s, file, said, (name) => { try { return readFileSync(join(dirname(file), name), 'utf8'); } catch { return null; } }) : { errors: [], warnings: [] };
      warnings.push(...shaders.warnings);
      for (const d of warnings) out.push(fmtWarn(d));
      if (shaders.errors.length) return out.push(...shaders.errors.map(fmtDiag), `fail errors=${shaders.errors.length}`), done(2);
      // The edition is worked out from what the scene uses. Over the ceiling, each use is an error.
      // A box turned in 3D is Standard only where something meets it turned; the scripts are read for that as build reads them.
      const scripts: [string, string][] = a.scene === undefined ? s.uses.map((u) => [u, readFileSync(join(dirname(file), u), 'utf8')]) : [];
      const need = needs(s, text, scripts), above = a.edition ? over(need, a.edition as Edition, file) : [];
      if (above.length) return out.push(...above.map(fmtDiag), `fail errors=${above.length}`), done(2);
      // Scripts are read before they run: what the second below does not reach is found too.
      if (s.uses.length && a.scene === undefined) {
        const found = preflight(s.uses.map((u) => ({ file: u.replace(/^\.\//, ''), text: readFileSync(join(dirname(file), u), 'utf8') })));
        if (found.some((f) => f.error)) return out.push(...found.map(fmtFinding), `fail errors=${found.filter((f) => f.error).length}`), done(2);
        for (const f of found) { out.push(fmtFinding(f)); warnings.push({ code: f.code, file: f.file, line: f.line, msg: f.msg }); }
      }
      // A script is tried for a second of game time, so a method that does not exist or a field
      // left out is found here, with its line, and not in the middle of the first test.
      if (s.uses.length) {
        try { run(text, { file, mods, ticks: Math.min(60, s.world.hz) }); }
        catch (e) {
          if (e instanceof KilnFail) throw e;
          return out.push(runtimeError(e as Error, dirname(file)), 'fail errors=1'), done(2);
        }
      }
      out.push(...why(need));
      out.push(`ok entities=${s.world.ids.size} expects=${s.expects.length} scripts=${s.uses.length} edition=${lowest(need)} warnings=${warnings.length}`);
      return done(0);
    }
    if (cmd === 'solve') {
      // The scripts say which of the other buttons the game reads (already loaded, so they can be read).
      const scene = parseScene(text, file), scripts = scene.uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n');
      // With an input, the search goes on from where that input leaves the game, and the answer
      // is that input followed by what was found. A long level can so be solved a part at a time.
      let from = text, lead = '';
      if (input !== undefined && input.trim()) {
        const keys = [...parseInput(input, a.inputFile).keys()], end = keys.length ? Math.max(...keys) + 1 : scene.world.tick;
        const pre = run(text, { input, file, mods, ticks: Math.max(0, end - scene.world.tick) });
        const left = pre.world.events.find((e) => e.name === 'load');
        if (left) return out.push(`E K133 solve: the input leaves the scene at tick ${left.tick} (load ${left.a}) (hint: give the part of the input before that)`), done(2);
        // The search starts with every key up, so the joined input lets go of what was still held.
        const held = [...pre.world.pressed].sort();
        pre.world.pressed.clear();
        from = serialize(pre.world, scene.expects, scene.uses, true);
        lead = [...input.split(/\r?\n/).filter((l) => /^\s*\d+\s/.test(l)).map((l) => l.trim()), ...held.map((k) => `${pre.world.tick} ${k} up`)].join('\n') + '\n';
      }
      // A scene tried several ways (3D, a rolled ball) has its ways run side by side, each on a
      // thread; the answer is the first success in the order of the plan, so it is the same
      // whatever the number of threads (worker.ts).
      if (a.rounds !== undefined && !(Number.isInteger(a.rounds) && a.rounds >= 0)) return out.push('E K002 rounds must be a non-negative integer'), done(2);
      if (a.stepTicks !== undefined && !(Number.isInteger(a.stepTicks) && a.stepTicks >= 1)) return out.push('E K002 step must be a positive integer (ticks per key choice)'), done(2);
      const so = { file, mods, stepTicks: a.stepTicks, maxStates: a.maxStates, scripts, budgetMs: (a.budget ?? BUDGET_S) * 1000, rounds: (a.rounds ?? SOLVE_ROUNDS) || undefined };
      // A scene tried one way has that search shared out over threads instead, once it has gone on for a while
      // (src/solvethreads.ts); the answer and every line are the same, so nothing says how many.
      const ways = solvePlan(from, so).tries.length, threads = ways > 1 ? threadsFor(ways, a.threads) : a.threads === undefined ? solveThreadsFor() : Math.max(1, Math.min(64, Math.floor(a.threads) || 1)), said = ways > 1 ? ` threads=${threads}` : '';
      const began = performance.now();
      // A race is driven round (src/racer.ts): the search does not find its way round one, and has what time is left, if any.
      const share = raced(from, file), driven = share ? await raceInThreads(from, { ...so, budgetMs: so.budgetMs * share }, threadsFor(availableParallelism(), a.threads), text) : undefined;
      const rest = driven ? { ...so, budgetMs: Math.max(1, so.budgetMs - (performance.now() - began)) } : so;
      const sought: SolveResult = driven && (driven.ok || share === 1) ? driven : ways > 1 ? await solveInThreads(from, rest, threads, text) : await solveThreads(from, rest, threads, text, a.threads === undefined ? SHARE_AFTER_MS : 0);
      const s = driven && !sought.ok ? driven : sought;
      // near: lines go before the last one, as why= and next: do; the first and the last stay as they are.
      const near = (ns: Near[]): string[] => {
        a.nears?.push(...ns.map((n) => ({ file, ...n })));
        return [...new Set(ns.map((n) => n.expect))].map((x) => `near: ${x} -- ${ns.filter((n) => n.expect === x).map((n) => n.text).join('; or ')}`);
      };
      const joined = s.input ? lead + s.input : s.input;
      if (!s.ok) {
        // Out of states with the finest holds, the hint the time limit gives applies just as well.
        out.push(`fail ${s.note}${/gave up after \d+ states/.test(s.note) && !a.stepTicks ? ' (hint: --step 10 or --step 20 tries fewer, longer key holds; --input FILE goes on from where that input leaves the game)' : ''}`);
        // Show where the furthest attempt ended, so the level can be fixed without guessing.
        if (s.input) {
          const far = run(from, { input: s.input, file, mods, ticks: s.tick - parseScene(from, file).world.tick });
          // A 3D scene walked on x and z is shown from above: from the side it is one line.
          const above = far.world.query('ctrl').some((id) => far.world.get(id, 'ctrl')!.plane === 'xz') || far.world.query('drive').some((id) => far.world.get(id, 'drive')!.plane !== 'xy');
          out.push(`furthest attempt, tick ${s.tick}${above ? ', from above' : ''}:`, view(far.world, above ? 'xz' : 'xy').trimEnd());
          if (a.out) writeFileSync(a.out, joined);
        }
        // (A script that throws in the ticks looked at past the search's own says nothing here: the reply is the search's.)
        out.push(...near(await solveNear(from, s, so, Math.max(0, so.budgetMs - (performance.now() - began)), scene, ways > 1 ? a.threads : threads).catch(() => [])));
        out.push(`fail tick=${s.tick} states=${s.states}${said}${a.out && s.input ? ` wrote=${a.out} (furthest attempt, not a solution)` : ''}`);
        return done(1);
      }
      // Replay the answer through the normal path, from the scene's own start, so a solution is
      // never reported without being checked.
      const check = run(text, { input: joined, file, mods, ticks: s.tick - scene.world.tick });
      const broken = check.expects.filter((e) => e.kind !== 'at' && e.kind !== 'count' && e.ok === false);
      if (broken.length) return out.push(`E K131 solver answer failed replay: ${broken[0].text}${lead ? ' (hint: a physics scene does not go on exactly from a saved state; solve it without --input, or give a longer input)' : ''}`), done(2);
      // The search stops at the tick its goals are met; what test checks goes on to the last
      // expect, with every key let go. Something that breaks in that time (a guard that walks
      // into the hero standing still, a count that rises) makes the answer one test fails.
      const later = run(text, { input: joined, file, mods }).expects.filter((e) => e.kind !== 'at' && e.ok === false);
      if (later.length) {
        if (a.out) writeFileSync(a.out, joined);
        out.push(joined.trimEnd(), `FAIL ${later[0].text}${later[0].note ? ` -- ${later[0].note}` : ''}`, ...near(nearMisses(text, { input: joined, file, mods }, [later[0]])),
          `fail the goals are met at tick ${s.tick}, but after the input ends this breaks (hint: give the goal that ends the level, such as event of the exit, or make what follows the goal safe)${a.out ? ` wrote=${a.out} (not a solution)` : ''}`);
        return done(1);
      }
      if (a.out) writeFileSync(a.out, joined);
      out.push(joined.trimEnd(), `ok solved tick=${s.tick} states=${s.states}${lead ? ` from=${parseScene(from, file).world.tick}` : ''}${said}${a.out ? ` wrote=${a.out}` : ''}`);
      return done(0);
    }
    if (cmd === 'tune') {
      if (!a.what || a.min === undefined || a.max === undefined) return out.push('E K002 tune needs what (ENTITY.COMP.FIELD, e.g. ball.vel.y), min and max'), done(2);
      if (a.cuts !== undefined && !(Number.isInteger(a.cuts) && a.cuts >= 1)) return out.push('E K002 cuts must be a positive integer'), done(2);
      if (a.write && a.scene !== undefined) return out.push('E K002 write needs a scene file'), done(2);
      const scripts = a.solve ? parseScene(text, file).uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n') : undefined;
      const t = tune(text, { file, mods, input, inputFile: a.inputFile, ticks: a.ticks, what: a.what, min: a.min, max: a.max, step: a.grain, cuts: a.cuts, solve: a.solve, maxStates: a.maxStates, scripts });
      // Nothing was tried: what was asked for is not a number of this scene.
      if (!t.ok && !t.tried.length) return out.push(`E K002 tune: ${t.note}`, `fail runs=${t.runs}`), done(2);
      if (!t.ok) return out.push(`fail ${t.note} runs=${t.runs}`), done(1);
      const name = a.what.trim().split(/[.\s]+/).join('.');
      out.push(`tune ${name}=${t.value}: the middle of ${t.from} to ${t.to}, which pass${t.was ? ` (the scene has ${t.was}, which ${t.wasIn ? 'passes too' : 'does not'})` : ''}`, `set ${t.set}`);
      if (t.input) out.push(`input for ${t.value}:`, t.input.replace(/^/gm, '  ').trimEnd());
      if (a.write) writeFileSync(file, t.scene);
      out.push(`ok tune value=${t.value} from=${t.from} to=${t.to} runs=${t.runs}${a.write ? ` wrote=${basename(file)}` : ''}`);
      return done(0);
    }
    if (cmd === 'fuzz') {
      const { caseInput, fuzz, fuzzMerge, fuzzRuns, keysOf, pointed, which } = await import('./fuzz.ts');
      for (const k of ['runs', 'seed', 'case'] as const) if (a[k] !== undefined && !(Number.isInteger(a[k]) && a[k]! >= (k === 'seed' ? 0 : 1))) return out.push(`E K002 ${k} must be a ${k === 'seed' ? 'non-negative' : 'positive'} integer`), done(2);
      const scripts = parseScene(text, file).uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n');
      const o = { file, mods, scripts, runs: a.runs, seed: a.seed, ticks: a.ticks, budgetMs: (a.budget ?? BUDGET_S) * 1000, explain: (e: Error) => runtimeError(e, dirname(file)) };
      const keys = keysOf(text, file, scripts);
      if (!keys.moves.length && !keys.taps.length && !pointed(scripts)) return out.push('fail nothing to fuzz: no ctrl, drive, button or script reads a key'), done(1);
      // case=N: that run's input, played as test plays an input file.
      if (a.case !== undefined) {
        const c = caseInput(text, o, a.case);
        const t = await command('test', { file, scene: a.scene, input: c.input, ticks: c.ticks });
        return { text: `input of run ${a.case}:\n${c.input.replace(/^/gm, '  ').trimEnd()}\n${t.text}`, code: t.code };
      }
      // The runs shared out over threads, every Nth to each, and put back in their order: the
      // same text whatever N is (as long as the budget does not stop it). Run 1 is played again
      // by the thread that played it, after its other runs.
      const asked = a.runs ?? 100, threads = a.threads === undefined ? threadsFor(Math.ceil(asked / FUZZ_RUNS_PER_THREAD)) : threadsFor(asked, a.threads);
      let f: ReturnType<typeof fuzz>;
      if (threads > 1) {
        const { mods: _m, explain: _e, ...plain } = o, began = Date.now();
        const nth = (k: number): number[] => Array.from({ length: Math.ceil((asked - k) / threads) }, (_, i) => k + 1 + i * threads);
        const jobs = Array.from({ length: threads }, (_, k) => ({ kind: 'fuzz' as const, text, file, opts: plain, runs: nth(k), began, again: k === 0 }));
        const parts = await shareOut<FuzzRuns>(jobs, threads, async (j) => fuzzRuns(text, o, (j as typeof jobs[number]).runs, began, (j as typeof jobs[number]).again));
        f = fuzzMerge(text, o, parts);
      } else f = fuzz(text, o);
      const said = [...keys.moves.flat(), ...keys.taps.map((t) => `${t}(tap)`), ...(pointed(scripts) ? ['mouse'] : [])];
      out.push(`fuzz ${f.runs} run${f.runs === 1 ? '' : 's'} of ${f.ticks} ticks, seed ${a.seed ?? 1}, keys ${[...new Set(said)].join(' ')}${keys.players > 1 ? ` for ${keys.players} players` : ''}`);
      f.errors.forEach((e, i) => {
        out.push(`${e.line} -- ${which(e.runs, f.runs)}${i === 0 && e.input ? `; input of run ${e.runs[0]}:` : ''}`);
        if (i === 0 && e.input) out.push(e.input.replace(/^/gm, '  ').trimEnd());
      });
      for (const w of f.warnings) out.push(`${w.line} -- ${which(w.runs, f.runs)}, fuzz case=${w.runs[0]} replays it`);
      out.push(`${f.errors.length ? 'fail' : 'ok'} runs=${f.runs}${f.runs < f.asked ? `/${f.asked} (budget)` : ''} errors=${f.errors.length} warnings=${f.warnings.length} slowest=${f.slowestMs}ms`);
      return done(f.errors.length ? 1 : 0);
    }
    if (cmd === 'diff') {
      if (!a.against) return out.push(`E K002 diff needs against: an input file (the same scene played another way), a scene file or a git revision (another version, the same input)`), done(2);
      const { against, parting } = await import('./before.ts');
      const one = { file, text, input, inputFile: a.inputFile };
      let other: ReturnType<typeof against>;
      // A file or revision that is not there is the caller's to fix, said as such (not as the engine failing).
      try { other = against(a.against, one); } catch (e) {
        const m = (e as Error).message.split('\n')[0];
        return out.push(m.startsWith('E ') ? m.replace('--before', '--against') : `E K001 diff: ${m}`, 'fail errors=1'), done(2);
      }
      try {
        const p = await parting(one, other.side, a.ticks);
        const start = parseScene(text, file).world.tick;
        if (!p.a && !p.ends) return out.push(`ok same ticks=${p.n - 1} hash=${p.last}`), done(0);
        if (!p.a) return out.push(`differ: the same through tick ${start + p.n - 1}, then the ${p.ends === 1 ? 'first' : 'second'} run ends`, `fail differ tick=${start + p.n}`), done(1);
        const lines = differences(p.a, p.b!);
        out.push(`differ first at tick ${start + p.at}${p.at ? ` (same through tick ${start + p.at - 1})` : ' (from the start)'}`, ...(lines.length ? lines : ['(only state the scene text does not hold differs)']));
        const said = (w: World): string => w.events.filter((e) => e.tick === w.tick).map((e) => e.name).join(',') || 'none';
        out.push(`events at that tick: first ${said(p.a)}; second ${said(p.b!)}`, `fail differ tick=${start + p.at}`);
        return done(1);
      } finally { other.drop(); }
    }
    // Read as run reads it, so a broken scene names its expect errors too, before anything else is said.
    const own = input === undefined ? undefined : splitInput(input);
    const s0 = read(text, file, own?.expects, own?.expects.length ? a.inputFile ?? 'input' : file);
    const paths = a.watch ? a.watch.split(',').map((x) => x.trim()).filter(Boolean) : [];
    // A watched name the scene does not have at its start is most often a typo: say so, with
    // the nearest name, rather than print `gone` or `none` as if the game had done it.
    for (const p of paths) {
      const why = watchFault(s0.world, p);
      if (why) out.push(`W K008 watch '${p}': ${why}`);
    }
    const ats = a.at ? new Set(a.at.split(',').map((x) => +x)) : null, samples: string[] = [];
    let last = '';
    const start = s0.world.tick;
    // set: every line is read before the run; a change that cannot be made is said after it.
    let sets: SetLine[] = [], ticks = a.ticks;
    const setErrs: string[] = [];
    if (a.set !== undefined) {
      if (a.before !== undefined) return out.push('E K002 set cannot go with before'), done(2);
      const p = parseSets(a.set);
      if (p.diags.length) return out.push(...p.diags.map(fmt), `fail errors=${p.diags.length}`), done(2);
      sets = p.sets;
      // Without ticks, the run goes on to the last change as well as to the last expect.
      if (ticks === undefined && sets.length) {
        ticks = Math.max(lastTick(s0.checks), ...sets.map((x) => x.tick)) - start;
        if (ticks < 0) ticks = 0;
      }
    }
    const strain = cmd === 'test' && s0.world.physics ? new Strain() : undefined;
    // Of a run that goes on into other scenes, the set lines are the first one's.
    const watching = !paths.length ? undefined : (w: World): void => {
      last = '';
      if (ats ? ats.has(w.tick) : w.tick % w.hz === 0 && samples.length < 10) samples.push(watched(w, paths));
      else last = watched(w, paths);
    };
    const each = !sets.length && !strain ? watching : (w: World): void => { strain?.look(w); if (sets.length) setErrs.push(...applySets(w, sets)); watching?.(w); };
    // A part that another follows is played until it loads the next scene, not only to its last expect.
    const until = (scene: string, part: string | undefined): number | undefined => (a.ticks === undefined && a.follow && parts?.length && part !== undefined ? longest(part, splitInput(part).expects.length ? part : scene) : ticks);
    let r = run(text, { input, file, inputFile: a.inputFile, ticks: until(text, input), mods, each });
    const first = r;
    // A change that was asked for and not made leaves a run that is not the one asked about.
    setErrs.push(...unreached(sets, start, r.world.tick));
    if (setErrs.length) return out.push(...setErrs, `fail errors=${setErrs.length}`), done(2);
    const report = (r: RunResult, file: string, again: [text: string, opts: NearOptions]): void => {
      if (cmd !== 'test') return;
      // What failed by little is said so, with how much (src/nearmiss.ts): the run is played again for it. An
      // expect the run did not come to (--ticks) is not one of them.
      const missed = r.expects.filter((e) => !e.ok && (e.by <= r.world.tick || e.kind === 'never' || r.load !== undefined));
      const near = missed.length ? nearMisses(again[0], { ...again[1], same: { tick: r.world.tick, hash: r.hash } }, missed) : [];
      a.nears?.push(...near.map((n) => ({ file: r.from, ...n })));
      // Following a game through its scenes, only what failed is worth a line.
      for (const e of r.expects) if (!e.ok || !a.follow) {
        const note = [e.note, e.ok ? '' : nearNote(near, e)].filter(Boolean).join('; ');
        out.push(`${e.ok ? 'pass' : 'FAIL'} ${r.from}:${e.line} ${e.text}${note ? ` -- ${note}` : ''}`);
      }
      // Most often nobody pressed it: the input that does, as it is written.
      const unheard = again[1].input !== undefined ? [] : r.expects.flatMap((e) => (e.ok || e.kind !== 'event' ? [] : r.world.query('button').filter((id) => r.world.get(id, 'button')!.event === e.a).slice(0, 1)));
      if (unheard.length) {
        const id = unheard[0], key = r.world.get(id, 'button')!.key as string;
        out.push(`next: nothing was pressed: write ${r.from.replace(/\.kiln$/, '.input')} with ${key ? `the lines "10 ${key} down" and "12 ${key} up"` : `the line "10 ${r.world.names[id]} tap"`}`);
      }
      if (!r.expects.length && !asks) out.push(`W K300 ${file} has no expect lines`);
    };
    report(r, file, [text, { input, file, inputFile: a.inputFile, mods, each: sets.length ? (w) => void applySets(w, sets) : undefined }]);
    if (strain) out.push(...strained(r.world, strain, (n) => {
      const strain = new Strain(), more = run(withSubsteps(text, n), { input, file, inputFile: a.inputFile, ticks: r.world.tick - start, mods, each: (w) => { if (sets.length) applySets(w, sets); strain.look(w); } });
      return { world: more.world, strain };
    }));
    // --follow: when the scene loads another, go on in that one with its own NAME.input, as a
    // player would, until a scene ends without loading or one fails. A game played end to end.
    const path = [basename(file)];
    // A run depends only on the scene, its input and what was kept: the same load twice is a circle.
    const seen = new Map<string, number>();
    let round = '';
    while (a.follow && r.load !== undefined && r.ok) {
      if (a.scene !== undefined) return out.push('E K002 follow needs a scene file, not scene text'), done(2);
      // With one input across scenes, how much of it is left is part of the state: the same load
      // with more of the input to play is not the same run again.
      const state = JSON.stringify([r.load, r.kept, parts?.length ?? -1]), first = seen.get(state);
      // A game that starts again from its ending has been played through once it is back where it
      // was: that is its end, not a fault. One scene loading itself is an input that does not move on.
      if (first !== undefined && new Set(path.slice(first)).size > 1) { round = `round ${[...path.slice(first), r.load].join(' > ')}: back where it was, with the same input and kept state; followed once`; break; }
      if (first !== undefined) return out.push(`E K132 the game goes round for ever: ${[...path.slice(first), r.load].join(' > ')}, each time with the same input and kept state (hint: the input of one of these scenes ends in the same load again; give it an input that moves on)`), done(2);
      if (path.length >= FOLLOW_MAX) return out.push(`E K132 still loading after ${FOLLOW_MAX} scenes: ${tally(path)}; last ${path.slice(-3).join(' > ')} (hint: a scene that loads itself with a kept value that always changes never ends)`), done(2);
      seen.set(state, path.length);
      const next = `${dirname(file)}/${r.load}`, nextInput = next.replace(/\.kiln$/, '.input');
      // One input across scenes goes on in its next part, which must be for the scene loaded.
      const seg = parts?.shift();
      if (seg && seg.scene !== r.load) return out.push(`E K137 the input goes on in '${seg.scene}' (line ${seg.line}), but ${path.at(-1)} loads '${r.load}' at tick ${r.world.tick} (hint: the scene lines name, in order, each scene the game loads)`), done(2);
      if (!existsSync(next)) return out.push(`E K001 ${path.at(-1)} loads '${r.load}', which is not next to it`), done(2);
      // Watched values of each scene come before the line that closes it, and go on in the next.
      if (paths.length) { out.push(...samples, ...(last ? [last] : [])); samples.length = 0; last = ''; }
      out.push(`scene ${path.at(-1)} tick=${r.world.tick} hash=${r.hash} passed=${r.expects.length} load=${r.load}`);
      const src = readFileSync(next, 'utf8'), m = await loadMods(src, next), t = asks && !(seg && splitInput(seg.text).expects.length) ? unasked(src) : src;
      await loadBackend(physicsOf(t), next, t);
      // A scene the one input does not reach (its parts all played) is played with no input, not its own NAME.input.
      const file1 = !parts && existsSync(nextInput) ? readFileSync(nextInput, 'utf8') : undefined, cut = file1 === undefined ? undefined : segments(file1), own = parts ? seg?.text : Array.isArray(cut) ? cut[0].text : file1;
      const opts = { input: own, file: next, inputFile: parts ? a.inputFile : nextInput, mods: m, kept: r.kept };
      // One input that comes back to a scene (Enter on the end screen begins anew) mostly goes on there for a key or two: what the
      // scene asks for later is about its first visit, and was judged there.
      const back = !!parts && path.includes(basename(next)) && !(seg && splitInput(seg.text).expects.length), upTo = back ? longest(own ?? '', '') - PATIENCE : 0;
      r = run(t, { ...opts, ticks: back && !parts!.length ? a.ticks ?? upTo + 1 : until(t, own) ?? a.ticks, each: watching });
      if (back) {
        const now = r.expects.filter((e) => e.ok || e.by <= upTo), left = r.expects.length - now.length;
        if (left) out.push(`note: ${basename(next)} is played again, to tick ${r.world.tick}: ${left} of its expects ask${left === 1 ? 's' : ''} for what comes later and ${left === 1 ? 'is' : 'are'} judged on the first visit only`);
        r = { ...r, expects: now, ok: now.every((e) => e.ok) };
      }
      report(r, next, [t, opts]);
      path.push(basename(next));
    }
    if (a.follow && parts?.length && r.ok) return out.push(`E K137 the input goes on in '${parts[0].scene}' (line ${parts[0].line}), but the game ended in ${path.at(-1)}${r.load ? ` (loads ${r.load}, ${round ? 'back where it was' : 'not followed'})` : ''} (hint: the scene before it does not load '${parts[0].scene}' with this input; play it in that scene with test --follow --watch)`), done(2);
    if (round) out.push(round);
    if (paths.length) out.push(...samples, ...(last ? [last] : []));
    if (a.events) for (const ev of r.world.events) out.push(`event ${ev.tick} ${ev.name} ${ev.a} ${ev.b}`.trimEnd());
    if (a.observe) out.push(observe(r.world).trimEnd());
    if (a.view) out.push(view(r.world).trimEnd());
    if (a.top) out.push(view(r.world, 'xz').trimEnd());
    if (a.out) writeFileSync(a.out, serialize(r.world, [], r.uses, true));
    if (a.before !== undefined) {
      if (a.scene !== undefined || a.follow) return out.push('E K002 before needs a scene file and no follow'), done(2);
      const { divergence } = await import('./before.ts');
      out.push(...await divergence(file, text, a.before, first.world.tick - start, { input, inputFile: a.inputFile }));
    }
    const failed = r.expects.filter((e) => !e.ok).length;
    const bad = cmd === 'test' && failed > 0;
    if (a.save) {
      if (bad) out.push(`not saved: the test failed`);
      else {
        const w = writeSets(text, sets, file);
        if (w.diags.length) return out.push(...w.diags.map(fmt), `fail errors=${w.diags.length}`), done(2);
        if (w.lines) writeFileSync(file, w.text);
        out.push(`saved ${basename(file)} lines=${w.lines}`);
      }
    }
    // The same for one scene, when the play is one of the game's own: its NAME.input or a NAME.CASE.input beside it.
    if (bad && a.why && a.scene === undefined && a.input === undefined && !a.follow && !sets.length && a.ticks === undefined && a.before === undefined) {
      const own = file.replace(/\.kiln$/, '.input'), stem = basename(own, '.input');
      if (a.inputFile === undefined ? !existsSync(own) : resolve(dirname(a.inputFile)) === resolve(dirname(file)) && basename(a.inputFile).startsWith(`${stem}.`)) out.push(...await wrong(dirname(file), [{ from: basename(r.from), lines: r.expects.filter((e) => !e.ok).map((e) => e.line) }]));
    }
    // A race that is not won: solve drives it (src/racer.ts).
    const drive = bad && a.scene === undefined && !a.follow && !sets.length && a.before === undefined ? raceNext(text, file, r.expects.filter((e) => !e.ok)) : undefined;
    if (drive) out.push(`next: ${drive}`);
    // The hash of a run with changes is not the scene's own: the verdict says so.
    out.push(`${bad ? 'fail' : 'ok'} tick=${r.world.tick} hash=${r.hash}${cmd === 'test' ? ` passed=${r.expects.length - failed} failed=${failed}` : ''}${r.load !== undefined ? ` load=${r.load}` : ''}${path.length > 1 ? ` path=${path.join('>')}` : ''}${sets.length ? ` set=${sets.length}` : ''}${using}`);
    return done(bad ? 1 : 0);
  } catch (e) {
    if (e instanceof KilnFail) {
      e.message = tapped(e, text, file);
      // A name that could only have meant one other comes with its fix: the edits apply takes as
      // they are. It is offered, not made; the scene on disk stays as it is.
      const edits = a.scene === undefined ? fixes(e.diags, file, text) : [];
      return out.push(e.message, ...(edits.length ? [`fix ${JSON.stringify({ edits })}`] : []), `fail errors=${e.diags.length}`), done(2);
    }
    out.push(runtimeError(e as Error, dirname(file)), 'fail errors=1');
    return done(2);
  }
}

// preview: what an apply on a copy changed, file by file: the lines taken out (-) and put in (+)
// between the first and last line that differ. The undo record is the apply's own, not the game's.
function previewDiff(base: string, copy: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): string[] => readdirSync(join(copy, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(join(dir, d.name)) : d.name === '.kiln-undo.json' && !dir ? [] : [join(dir, d.name)]);
  for (const rel of walk('').sort()) {
    const now = readFileSync(join(copy, rel), 'utf8');
    const old = existsSync(join(base, rel)) ? readFileSync(join(base, rel), 'utf8') : null;
    if (old === now) continue;
    const name = rel.split(sep).join('/');
    if (old === null) { out.push(`diff ${name} (new, ${now.split('\n').length} lines)`, ...now.split('\n').slice(0, 20).map((l) => `+ ${l}`)); continue; }
    const a = old.split('\n'), b = now.split('\n');
    let i = 0, j = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    out.push(`diff ${name} line ${i + 1}`, ...a.slice(i, a.length - j).slice(0, 20).map((l) => `- ${l}`), ...b.slice(i, b.length - j).slice(0, 20).map((l) => `+ ${l}`));
  }
  return out;
}

export { segments };
