// `vary`: one game played with many values of its numbers, side by side, for choosing its balance.
//   kiln vary level.kiln --set guard.pace.speed=2,3,4 --set gravity=20,30 --solve
// Each --set is one axis, and every combination of the axes is a variant (3 x 2 = 6 here).
// Parameters written in one --set move together: "hero.ctrl.speed=4,5 guard.vel.x=2,3" is two
// variants, not four, so any list of variants can be given. A parameter is
//   NAME.COMP.FIELD                 NAME an entity of the scene, or a prefab (all that it spawns)
//   gravity, world.gravity.x|y|z    gravity alone is its y
//   world.seed
// The values are written into the scene text, never into the file, and the scene is then played as
// `test DIR` plays it: with NAME.input, and once more for each NAME.CASE.input. With `solve`, the
// search says whether the variant can still be won. It ends by a count of states, not by the clock.
// So a variant's row is the same on any machine and any number of threads; the rows are in the
// order of the variants. Only the budget looks at the clock, and it only leaves out the last rows.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { runtimeError, segments, watchFault, watchValue } from './commands.ts';
import type { CmdArgs } from './commands.ts';
import { fmtFx, parseFx } from './fx.ts';
import { startScene } from './gamemap.ts';
import { loadMods } from './load.ts';
import { freeLink, loadBackend, physicsOf } from './physics.ts';
import { read, run } from './run.ts';
import type { Mods } from './run.ts';
import { KilnFail, parseScene, suggest } from './scene.ts';
import type { Diag, Scene } from './scene.ts';
import { parseSets, writeSets } from './set.ts';
import { solve } from './solve.ts';
import { shareOut, threadsFor } from './worker.ts';
import { registry } from './world.ts';

/** Variants of one scene at most: past this the table is not one that is read. */
const MOST = 1000;
/** Seconds after which no further variant is started (as fuzz's): under the minute an agent's call may last. */
const BUDGET_S = 45;
/** States solve may use for one variant (as `tune --solve`). */
const STATES = 20000;
/** States per way in solve's first round, as the `solve` command has it. */
const ROUNDS = 2000;
/** Threads are started when the variants would take this long one after another (a thread takes 0.1-0.3 s to start). */
const SHARE_MS = 500;

interface Param { name: string; values: string[]; axis: number }
/** One play of a scene: its own input, or a case's. */
interface Play { label: string; input?: string; inputFile?: string }
export interface VaryJob {
  kind: 'vary';
  /** the variant's scene, and the scene as it is (whose scripts and physics backend are loaded) */
  text: string; modsText: string; file: string;
  plays: Play[]; ticks?: number; watch: string[];
  solve?: { stepTicks?: number; maxStates: number; scripts: string };
  /** Date.now() after which it is not started */
  until: number;
}
export interface Outcome {
  /** the budget ran out before it was started */
  skipped?: true;
  /** what broke instead of a verdict: an error line */
  error?: string;
  /** every expect of every play passes; expects that pass, and that do not */
  ok: boolean; passed: number; failed: number;
  /** each expect that fails: FILE:LINE, its text and what happened */
  fails: string[];
  /** the scene's own play: the tick its last reach/gone/event expect was met (null: one was not, or it has none), its last tick and state */
  goals: number | null; tick: number; hash: string; load?: string;
  /** the watched values at the end of that play */
  watch: Record<string, string>;
  solve?: { ok: boolean; tick: number; states: number; note: string };
}

/** Read `set`: axes split by `;` or a new line, parameters of one axis by spaces. */
export function parseVary(text: string): { params: Param[]; axes: number[]; diags: Diag[] } {
  const params: Param[] = [], axes: number[] = [], diags: Diag[] = [];
  for (const part of text.split(/\r?\n|;/).map((p) => p.trim()).filter(Boolean)) {
    const line = axes.length + 1, own: Param[] = [];
    const fault = (code: string, msg: string, hint?: string): void => void diags.push({ code, file: 'set', line, msg, hint });
    for (const t of part.split(/\s+/)) {
      const eq = t.indexOf('='), values = t.slice(eq + 1).split(',');
      if (eq < 1 || values.includes('')) { fault('K150', `expected 'NAME.COMP.FIELD=V1,V2,...', got '${t}'`, 'e.g. hero.ctrl.speed=4,5,6 (or gravity=20,30)'); continue; }
      const said = t.slice(0, eq), name = said === 'gravity' || said === 'world.gravity' ? 'world.gravity.y' : said;
      if ([...params, ...own].some((p) => p.name === name)) { fault('K150', `'${name}' is given twice`, 'give all its values in one place'); continue; }
      own.push({ name, values, axis: line - 1 });
    }
    // One value goes with every variant of its axis.
    const n = Math.max(1, ...own.map((p) => p.values.length));
    for (const p of own) {
      if (p.values.length === 1) p.values = Array<string>(n).fill(p.values[0]);
      else if (p.values.length !== n) fault('K150', `parameters of one --set move together, but '${p.name}' has ${p.values.length} values and another has ${n}`, 'give each its own --set for every combination');
    }
    params.push(...own);
    axes.push(n);
  }
  return { params, axes, diags };
}

const WORLD = /^world\.(?:gravity\.([xyz])|(seed))$/;
/** The part of a line before its comment, as the scene reader takes it. */
const code = (raw: string): string => raw.replace(/(?<!=)#(?![\w-]).*$|^\s*#.*$/, '').trimEnd();

/** Where a prefab's component line is (0-based), or -1. */
function prefabLine(lines: string[], name: string, comp?: string): number {
  const head = lines.findIndex((l) => { const t = code(l).split(/\s+/); return t[0] === 'prefab' && t[1] === name; });
  if (head < 0 || comp === undefined) return head;
  for (let i = head + 1; i < lines.length && (/^\s/.test(lines[i]) || !code(lines[i]).trim()); i++) if (code(lines[i]).trim().split(/\s+/)[0] === comp) return i;
  return -1;
}

/** The value a prefab's line gives a field: where it stands in the line, or null when the default holds. */
function placed(line: string, comp: string, field: string): { at: number; end: number } | null {
  const def = registry.get(comp)!, toks = [...code(line).matchAll(/\S+/g)].slice(1);
  let n = 0;
  for (const m of toks) {
    const eq = m[0].indexOf('='), named = eq > 0 && def.fields.some((f) => f.name === m[0].slice(0, eq));
    if ((named ? m[0].slice(0, eq) : def.fields[n++]?.name) === field) return { at: m.index + (named ? eq + 1 : 0), end: m.index + m[0].length };
  }
  return null;
}

/** An entity with lines of its own in the file; one a tile map spawned has none. */
const written = (lines: string[], name: string): boolean => lines.some((l) => { const t = code(l).split(/\s+/); return t[0] === 'entity' && t[1] === name; });

/** What is wrong with the parameters in this scene, and the value each has in it now. */
function look(s: Scene, text: string, params: Param[], file: string): { diags: Diag[]; now: string[] } {
  const diags: Diag[] = [], lines = text.split(/\r?\n/), w = s.world, now: string[] = [];
  const prefabs = lines.map((l) => /^prefab\s+(\S+)/.exec(code(l))?.[1]).filter((x) => x !== undefined);
  for (const p of params) {
    const fault = (c: string, msg: string, hint?: string): void => { diags.push({ code: c, file: 'set', line: p.axis + 1, msg, hint }); now.push(''); };
    const world = WORLD.exec(p.name);
    let type: string;
    if (world) {
      type = world[2] ? 'int' : 'fx';
      now.push(world[2] ? String(w.seed) : fmtFx({ x: w.gx, y: w.gy, z: w.gz }[world[1] as 'x' | 'y' | 'z']));
    } else {
      const [name, comp, field, more] = p.name.split('.'), entity = w.ids.has(name), prefab = prefabs.includes(name);
      if (!entity && !prefab) { fault('K152', `no entity or prefab '${name}' in ${basename(file)}`, name === 'world' ? 'of the world: world.gravity.x, y or z, and world.seed' : suggest(name, [...w.ids.keys(), ...prefabs, 'gravity'])); continue; }
      if (!comp || !field || more !== undefined) { fault('K150', `'${p.name}' must be NAME.COMP.FIELD`, 'e.g. hero.ctrl.speed'); continue; }
      const def = registry.get(comp);
      if (!def) { fault('K102', `unknown component '${comp}'`, suggest(comp, registry.keys())); continue; }
      const f = def.fields.find((x) => x.name === field);
      if (!f) { fault('K103', `unknown field '${field}' on '${comp}'`, suggest(field, def.fields.map((x) => x.name)) ?? `its fields: ${def.fields.map((x) => x.name).join(' ') || 'none'}`); continue; }
      if (comp === 'tiles') { fault('K151', `'tiles' cannot be varied`); continue; }
      type = f.type;
      const show = (v: number | string): string => (type === 'fx' ? fmtFx(v as number) : String(v));
      const own = written(lines, name) || !prefab;
      if (own && !written(lines, name)) { fault('K154', `'${name}' has no entity lines in ${basename(file)} (spawned from a tile map)`, 'vary its prefab: PREFAB.COMP.FIELD'); continue; }
      const has = own ? w.get(w.ids.get(name)!, comp)?.[field] as number | string | undefined : undefined;
      const at = own ? -1 : prefabLine(lines, name, comp);
      if (own ? has === undefined : at < 0) { fault('K105', `${own ? '' : 'prefab '}'${name}' has no '${comp}' in ${basename(file)}`, 'write it in the scene first, then vary it'); continue; }
      const span = at < 0 ? null : placed(lines[at], comp, field);
      now.push(own ? show(has!) : span ? lines[at].slice(span.at, span.end) : show(f.def!));
    }
    const bad = type === 'str' ? undefined : p.values.find((v) => (type === 'fx' ? parseFx(v) === null : !/^-?\d+$/.test(v)));
    if (bad !== undefined) diags.push({ code: 'K104', file: 'set', line: p.axis + 1, msg: `'${bad}' is not a valid ${type === 'fx' ? 'number' : 'integer'} for ${p.name}` });
  }
  return { diags, now };
}

/** The scene with these values written into it. It throws a KilnFail when the scene cannot hold one. */
export function variantText(text: string, values: Record<string, string>, file: string): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(/\r?\n/), sets: string[] = [];
  for (const [path, v] of Object.entries(values)) {
    const world = WORLD.exec(path);
    if (world) {
      const key = world[2] ?? 'gravity';
      // The last world line that says it is the one that counts.
      let at = -1;
      lines.forEach((l, i) => { if (/^world\b/.test(l) && (at < 0 || new RegExp(`\\s${key}=`).test(code(l)))) at = i; });
      if (at < 0) { at = lines.findIndex((l) => code(l).trim() && !/^kiln\b/.test(l)); lines.splice(at, 0, 'world'); }
      const body = code(lines[at]), had = [...body.matchAll(new RegExp(`(\\s${key}=)(\\S*)`, 'g'))].at(-1);
      const g = (had?.[2] ?? '0,0').split(',');
      if (key === 'gravity') { const k = 'xyz'.indexOf(world[1]); while (g.length <= k) g.push('0'); g[k] = v; }
      const to = key === 'gravity' ? g.join(',') : v;
      lines[at] = (had ? body.slice(0, had.index) + had[1] + to + body.slice(had.index + had[0].length) : `${body} ${key}=${to}`) + lines[at].slice(body.length);
      continue;
    }
    const [name, comp, field] = path.split('.');
    if (written(lines, name)) { sets.push(`0 ${name} ${comp} ${field}=${v}`); continue; }
    const at = prefabLine(lines, name, comp), l = lines[at], span = placed(l, comp, field), end = code(l).length;
    lines[at] = span ? l.slice(0, span.at) + v + l.slice(span.end) : `${l.slice(0, end)} ${field}=${v}${l.slice(end)}`;
  }
  const out = lines.join(nl);
  // What the scene cannot hold (a box of no size, an unknown shape) is said here, before anything runs.
  parseScene(out, file);
  if (!sets.length) return out;
  const p = parseSets(sets.join('\n')), w = p.diags.length ? undefined : writeSets(out, p.sets, file);
  const diags = w?.diags ?? p.diags;
  if (diags.length) throw new KilnFail(diags);
  return w!.text;
}

const quiet = ['log', 'info', 'warn', 'error', 'debug'] as const;
/** One variant, played (and solved). It throws nothing: what broke is its answer. */
export function varyOne(job: VaryJob, mods: Mods): Outcome {
  const none: Outcome = { ok: false, passed: 0, failed: 0, fails: [], goals: null, tick: 0, hash: '', watch: {} };
  if (Date.now() > job.until) return { ...none, skipped: true };
  // What a script prints would come once for each variant, in the order the threads get to it.
  const kept = quiet.map((k) => console[k]);
  for (const k of quiet) console[k] = () => {};
  const { file, text, watch } = job, o = { ...none };
  try {
    o.fails = [];
    job.plays.forEach((p, i) => {
      const r = run(text, { input: p.input, inputFile: p.inputFile, file, ticks: job.ticks, mods });
      for (const e of r.expects) {
        if (e.ok) o.passed++;
        else { o.failed++; o.fails.push(`${basename(r.from)}:${e.line} ${e.text}${e.note ? ` -- ${e.note}` : ''}`); }
      }
      if (!i) {
        const goals = r.expects.filter((e) => ['reach', 'gone', 'event'].includes(e.kind));
        o.goals = goals.length && goals.every((e) => e.ok) ? Math.max(...goals.map((e) => +/^tick (\d+)/.exec(e.note)![1])) : null;
        o.tick = r.world.tick;
        o.hash = r.hash;
        if (r.load !== undefined) o.load = r.load;
        o.watch = Object.fromEntries(watch.map((x) => [x, watchValue(r.world, x).slice(x.length + 1)]));
      }
      if (r.world.physics) freeLink(r.world);
    });
    o.ok = !o.failed && o.passed > 0;
    if (job.solve) {
      const s = solve(text, { file, mods, ...job.solve, rounds: ROUNDS });
      o.solve = { ok: s.ok, tick: s.tick, states: s.states, note: s.note };
      if (s.ok) {
        // As the solve command has it: the answer must also keep what test reads after the goals are met.
        const later = run(text, { input: s.input, file, mods });
        const broke = later.expects.find((e) => e.kind !== 'at' && !e.ok);
        if (broke) o.solve = { ...o.solve, ok: false, note: `the goals are met at tick ${s.tick}, then this breaks: ${broke.text}` };
        if (later.world.physics) freeLink(later.world);
      }
    }
  } catch (e) {
    return { ...none, error: e instanceof KilnFail ? e.message.split('\n')[0] : runtimeError(e as Error, dirname(file)) };
  } finally { quiet.forEach((k, i) => { console[k] = kept[i]; }); }
  return o;
}

interface Row { n: number; values: Record<string, string>; out: Outcome }
interface Table { scene: string; plays: string[]; watch: string[]; rows: Row[] }

/** The table a person reads: one line a variant, the first (n 0) the scene as it is. */
function shown(t: Table, params: Param[], solved: boolean): string[] {
  const why = (o: Outcome): string => o.skipped ? 'not run (budget)' : o.error ?? [o.fails[0] && `${o.fails[0]}${o.failed > 1 ? ` (and ${o.failed - 1} more)` : ''}`, o.solve && !o.solve.ok && `solve: ${o.solve.note}`].filter(Boolean).join('; ');
  const cells = t.rows.map(({ n, values, out: o }) => {
    const ran = !o.skipped && !o.error, all = o.passed + o.failed;
    return [String(n), ...params.map((p) => values[p.name]),
      !ran ? (o.skipped ? '-' : 'error') : all ? `${o.ok ? 'ok' : 'FAIL'} ${o.passed}/${all}` : 'no expects', ran && o.goals !== null ? String(o.goals) : '-', ran ? String(o.tick) : '-',
      ...(solved ? [o.solve ? (o.solve.ok ? String(o.solve.tick) : 'no') : '-'] : []),
      ...t.watch.map((x) => o.watch[x] ?? '-'), o.hash || '-', why(o)];
  });
  const head = ['n', ...params.map((p) => p.name), 'test', 'goals', 'end', ...(solved ? ['solve'] : []), ...t.watch, 'hash', 'why'];
  const wide = head.map((h, i) => Math.max(h.length, ...(i < head.length - 1 ? cells.map((c) => c[i].length) : [])));
  return [head, ...cells].map((c) => c.map((x, i) => x.padEnd(wide[i])).join('  ').trimEnd());
}

/** The `vary` command. */
export async function vary(a: CmdArgs): Promise<{ text: string; code: number }> {
  const out: string[] = [], done = (c: number) => ({ text: out.join('\n') + '\n', code: c });
  const refuse = (msg: string, c = 'K002'): { text: string; code: number } => { out.push(`E ${c} ${msg}`); return done(2); };
  const faults = (diags: Diag[]): { text: string; code: number } => { out.push(new KilnFail(diags).message, `fail errors=${diags.length}`); return done(2); };
  if (a.set === undefined || !a.set.trim()) return refuse('vary needs set: NAME.COMP.FIELD=V1,V2,... (hint: e.g. --set hero.ctrl.speed=4,5,6; the numbers of a scene: kiln run SCENE --watch NAME)');
  for (const k of ['save', 'follow', 'before', 'at', 'out'] as const) if (a[k] !== undefined && a[k] !== false) return refuse(`vary does not take ${k}`);
  if (a.ticks !== undefined && !(Number.isInteger(a.ticks) && a.ticks >= 0)) return refuse('ticks must be a non-negative integer');
  const { params, axes, diags } = parseVary(a.set);
  if (diags.length) return faults(diags);
  if (!params.length) return refuse('vary: set names no parameter');
  const count = axes.reduce((n, x) => n * x, 1);
  if (count > MOST) return refuse(`${count} variants (${axes.join(' x ')}) are more than ${MOST} (hint: fewer values, or move parameters together in one --set "A=1,2 B=3,4")`);

  const folder = a.scene === undefined && existsSync(a.file ?? '.') && statSync(a.file ?? '.').isDirectory() ? a.file ?? '.' : undefined;
  if (folder !== undefined && a.inputFile !== undefined) return refuse('input needs one scene, not a folder (hint: a folder\'s scenes are played with their own NAME.input)');
  const files = folder === undefined ? [a.file ?? 'scene'] : readdirSync(folder).filter((f) => f.endsWith('.kiln')).sort().map((f) => join(folder, f));
  if (!files.length) return refuse(`no .kiln files in ${folder}`, 'K001');

  interface Ready { file: string; text: string; mods: Mods; scene: Scene; faults: Diag[]; now: string[]; plays: Play[] }
  let ready: Ready[] = [];
  let at = files[0];
  try {
    for (const file of files) {
      at = file;
      let text: string, input = a.input;
      try {
        text = a.scene ?? readFileSync(file, 'utf8');
        if (input === undefined && a.inputFile) input = readFileSync(a.inputFile, 'utf8');
      } catch (e) { return refuse(`cannot read file: ${(e as Error).message}`, 'K001'); }
      const mods = await loadMods(text, file);
      await loadBackend(physicsOf(text), file, text);
      const plays: Play[] = [];
      // As test DIR plays it: with NAME.input, then once for each NAME.CASE.input; one input given is the only one.
      if (input !== undefined || a.scene !== undefined) plays.push({ label: a.inputFile ? basename(a.inputFile) : input === undefined ? 'no input' : 'input', input, inputFile: a.inputFile });
      else {
        const all = readdirSync(dirname(file)).sort(), stem = basename(file).replace(/\.kiln$/, ''), own = `${stem}.input`;
        const cases = all.filter((x) => x.startsWith(`${stem}.`) && x.endsWith('.input') && x !== own && !all.includes(x.replace(/\.input$/, '.kiln')));
        for (const f of [own, ...cases]) {
          const path = join(dirname(file), f), there = all.includes(f);
          plays.push({ label: there ? f : 'no input', ...(there ? { input: readFileSync(path, 'utf8'), inputFile: path } : {}) });
        }
      }
      // An input that goes on in the next scene: this scene's part of it.
      for (const p of plays) {
        const parts = p.input === undefined ? undefined : segments(p.input);
        if (typeof parts === 'string') return refuse(`${p.inputFile ?? 'input'}:${parts}`, 'K137');
        if (parts) p.input = parts[0].text;
      }
      const scene = read(text, file);
      if (scene.world.physics) freeLink(scene.world);
      const l = look(scene, text, params, file);
      ready.push({ file, text, mods, scene, faults: l.diags, now: l.now, plays });
    }
    // A folder: the scenes that have every parameter. When none has, the errors of the one that comes nearest.
    if (folder !== undefined) {
      const start = startScene(folder).scene;
      const lost = (r: Ready): number => r.faults.filter((d) => d.code === 'K152').length * 100 + r.faults.length;
      const near = [...ready].sort((x, y) => lost(x) - lost(y) || +(basename(y.file) === start) - +(basename(x.file) === start));
      const fit = ready.filter((r) => !r.faults.length);
      // Gravity alone is a setting of every scene; one where nothing falls has nothing to say about it.
      const falls = params.every((p) => p.name.startsWith('world.gravity')) ? fit.filter((r) => /^\s+(body|rigid)\b/m.test(r.text)) : [];
      ready = falls.length ? falls : fit.length ? fit : near.slice(0, 1);
    }
    if (ready[0].faults.length) return faults(ready[0].faults);

    const until = Date.now() + (a.budget ?? BUDGET_S) * 1000, tables: Table[] = [];
    // Variant n's values: the first axis turns slowest.
    const valuesOf = (n: number): Record<string, string> => {
      const pick: number[] = [];
      for (let i = axes.length - 1, k = n; i >= 0; i--) { pick[i] = k % axes[i]; k = Math.floor(k / axes[i]); }
      return Object.fromEntries(params.map((p) => [p.name, p.values[pick[p.axis]]]));
    };
    for (const r of ready) {
      at = r.file;
      const w0 = r.scene.world, watch = a.watch ? a.watch.split(',').map((x) => x.trim()).filter(Boolean) : w0.query('tally').slice(0, 4).map((id) => `${w0.names[id]}.tally.n`);
      for (const x of a.watch ? watch : []) { const why = watchFault(w0, x); if (why && !a.json) out.push(`W K008 watch '${x}': ${why}`); }
      const rows: Row[] = [{ n: 0, values: Object.fromEntries(params.map((p, i) => [p.name, r.now[i]])), out: undefined! }];
      const texts = [r.text];
      const bad: Diag[] = [];
      for (let n = 0; n < count; n++) {
        const values = valuesOf(n);
        try { texts.push(variantText(r.text, values, r.file)); } catch (e) {
          if (!(e instanceof KilnFail)) throw e;
          for (const d of e.diags) { const msg = `${Object.entries(values).map(([k, v]) => `${k}=${v}`).join(' ')}: ${d.msg}`; if (!bad.some((x) => x.hint === d.hint && x.msg.endsWith(d.msg))) bad.push({ code: d.code, file: 'set', line: 1, msg, hint: d.hint }); }
        }
        rows.push({ n: n + 1, values, out: undefined! });
      }
      if (bad.length) return faults(bad);
      const scripts = r.scene.uses.map((u) => readFileSync(join(dirname(r.file), u), 'utf8')).join('\n');
      const jobs: VaryJob[] = texts.map((text) => ({
        kind: 'vary', text, modsText: r.text, file: r.file, plays: r.plays, ticks: a.ticks, watch, until,
        ...(a.solve ? { solve: { stepTicks: a.stepTicks, maxStates: a.maxStates ?? STATES, scripts } } : {}),
      }));
      // The scene as it is goes first, here, and says how long one takes. It is played twice: a script
      // that keeps state in a variable would make a row depend on which rows its thread played before.
      const began = performance.now();
      const own = varyOne({ ...jobs[0], until: Infinity }, r.mods), each = performance.now() - began;
      const again = varyOne({ ...jobs[0], until: Infinity, solve: undefined }, r.mods);
      if (own.hash !== again.hash || own.error !== again.error) return refuse(`${basename(r.file)} played again gave another game (hash ${own.hash || 'none'}, then ${again.hash || 'none'}), so its variants cannot be compared (hint: a script keeps state in a variable; keep it in components, kiln synctest finds it)`, 'K162');
      rows[0].out = own;
      const rest = jobs.slice(1), threads = a.threads !== undefined ? Math.min(a.threads, rest.length) : each * rest.length < SHARE_MS ? 1 : threadsFor(rest.length);
      const outs = threads > 1 ? await shareOut<Outcome>(rest, threads) : rest.map((j) => varyOne(j, r.mods));
      outs.forEach((o, i) => { rows[i + 1].out = o; });
      tables.push({ scene: basename(r.file), plays: r.plays.map((p) => p.label), watch, rows });
    }

    const varied = tables.flatMap((t) => t.rows.slice(1)), ran = varied.filter((x) => !x.out.skipped);
    const verdict = { variants: varied.length, ran: ran.length, pass: ran.filter((x) => x.out.ok).length, ...(a.solve ? { solved: ran.filter((x) => x.out.solve?.ok).length } : {}), errors: ran.filter((x) => x.out.error).length };
    if (a.json) {
      out.push(JSON.stringify({ params: params.map((p) => p.name), ...verdict, scenes: tables.map((t) => ({ scene: t.scene, plays: t.plays, rows: t.rows.map(({ n, values, out: o }) => ({ n, values, ...o })) })) }));
      return done(0);
    }
    for (const t of tables) out.push(`vary ${t.scene}: ${count} variant${count === 1 ? '' : 's'}${axes.length > 1 ? ` (${axes.join(' x ')})` : ''}, played with ${t.plays.join(', ')}; n 0 is the scene as it is`, ...shown(t, params, !!a.solve));
    out.push(`ok vary variants=${verdict.variants}${verdict.ran < verdict.variants ? ` ran=${verdict.ran} (budget)` : ''} pass=${verdict.pass}${a.solve ? ` solved=${verdict.solved}` : ''}${verdict.errors ? ` errors=${verdict.errors}` : ''}`);
    return done(0);
  } catch (e) {
    if (e instanceof KilnFail) return faults(e.diags);
    out.push(runtimeError(e as Error, dirname(at)), 'fail errors=1');
    return done(2);
  }
}
