// The kiln tool's arguments (src/mcp.ts), as the engine's commands take them (src/commands.ts).
// A property of the tool that is missing here is taken from the agent and dropped without a word,
// as from= was until 2026-12-22: tests/mcpargs.test.ts asks it of every property. What an agent gives
// that no command knows, or that this one does not read, is said (argsSaid), not dropped.
// What it can only have meant is taken as that (understood): the names an agent guesses for an argument, a number given as
// text, a game in ./game when no file is given. What cannot be told is refused with the call put right, to be sent as it is.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { CmdArgs } from './commands.ts';
import { gameHere } from './gamemap.ts';
import { suggest } from './scene.ts';

const PLAY = 'file scene input input_file ticks';
const RUN = `${PLAY} before watch at set save follow events observe view top out`;
/** The arguments each cmd reads, by the tool's names; the last few of some are not in the tool's description. */
export const READS: Record<string, string> = {
  new: 'file from', check: 'file scene edition', run: RUN, test: RUN,
  solve: 'file scene input input_file step budget out max_states',
  tune: `${PLAY} what min max step save solve cuts write max_states`,
  vary: `${PLAY} set watch budget step solve max_states json`,
  schema: 'file scene focus', guide: 'topic',
  apply: 'file files edits mode test solve budget step edition input_file ticks follow watch at events',
  diff: `${PLAY} against`, done: 'file edition', map: 'file focus',
  fuzz: 'file scene ticks runs seed case budget',
  profile: `${PLAY} out`, synctest: `${PLAY} rewind`, try: `${PLAY} code at`,
  look: `${PLAY} detail size`, more: 'id',
};
const KNOWN = [...new Set(Object.values(READS).join(' ').split(' '))];

type Args = Record<string, unknown>;
/**
 * Other names an agent has for the arguments. `tick`, `files` with old and new, runs="20", a file left out and scene=PATH are
 * from recorded runs (docs/EXP-ENGINEWASTE-2026-12-23.ko.md); the rest are what other tools call the same thing.
 * Case, `-` for `_`, camelCase and a last s are read as nothing (`same`), so they are not listed.
 */
const ALSO: Record<string, string> = {
  tick: 'ticks', frame: 'ticks', until: 'ticks', max_tick: 'ticks', path: 'file', file_path: 'file', filename: 'file', dir: 'file', folder: 'file', game: 'file', scene_file: 'file',
  key: 'input', input_text: 'input', input_path: 'input_file', output: 'out', out_file: 'out', second: 'budget', field: 'watch', value: 'watch', js: 'code', template: 'from', starter: 'from', change: 'edits', replacement: 'edits',
};
/** Of one cmd, and first: also names that are arguments of another cmd, which this one does not read. */
const HERE: Record<string, Record<string, string>> = {
  look: { at: 'ticks', region: 'detail', crop: 'detail', window: 'size', viewport: 'size' }, try: { tick: 'at', script: 'code' }, diff: { before: 'against', other: 'against', with: 'against' }, run: { against: 'before' }, test: { against: 'before' },
  guide: { file: 'topic', focus: 'topic', what: 'topic', section: 'topic', name: 'topic' }, schema: { topic: 'focus', what: 'focus', component: 'focus', comp: 'focus', name: 'focus' }, map: { what: 'focus', name: 'focus' }, tune: { field: 'what', value: 'what' },
};
const same = (k: string): string => k.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase().replace(/s$/, '');
const table = (t: Record<string, string>, k: string): string | undefined => Object.entries(t).find(([from]) => same(from) === same(k))?.[1];

/** The numbers the tool's description leaves out. */
const NUMBERS = /^(runs|seed|case|rewind|cuts|max_states)$/;
/** The option of the command line a word was meant as: `--tick` is `--ticks`, `--input-file` is `--input`; undefined when that cannot be told. */
export function optionMeant(word: string, options: string[]): string | undefined {
  const k = word.replace(/^--/, ''), to = { input_file: 'input', input_path: 'input' }[same(k)] ?? table(ALSO, k);
  return options.find((o) => same(o.slice(2)) === same(k)) ?? options.find((o) => o === `--${to}`);
}

/** A value as the tool's own type of it: "20" is 20, "true" is true, a list of names or lines is one text. */
function typed(v: unknown, name: string, type: string | undefined): unknown {
  if ((type === 'integer' || type === 'number') && typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return +v;
  if (type === 'boolean' && (v === 'true' || v === 'false')) return v === 'true';
  if (type === 'array' && typeof v === 'string') { try { return JSON.parse(v); } catch { return v; } }
  if (type === 'string' && typeof v === 'number') return String(v);
  if (type === 'string' && Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return v.join(/^(input|set|scene|code)$/.test(name) ? '\n' : ',');
  return v;
}

/** apply: an entry of files with old and new is an edit, one of edits with content a file; the words of other edit tools are read too. */
function changes(a: Args): void {
  const files: Args[] = [], edits: Args[] = [];
  const first = (x: Args, ks: string[]): unknown => ks.map((k) => x[k]).find((v) => v !== undefined);
  for (const [list, own] of [[a.files, files], [a.edits, edits]] as const) for (const x of Array.isArray(list) ? list as Args[] : []) {
    if (typeof x !== 'object' || x === null) { own.push(x); continue; }
    const path = first(x, ['path', 'file', 'file_path']), old = first(x, ['old', 'old_string', 'old_str']), now = first(x, ['new', 'new_string', 'new_str']), content = first(x, ['content', 'text']);
    if (old !== undefined && now !== undefined) edits.push({ path, old, new: now });
    else if (content !== undefined) files.push({ path, content });
    else own.push(x);
  }
  if (files.length || a.files !== undefined) a.files = files;
  if (edits.length || a.edits !== undefined) a.edits = edits;
}

/** A call as it was meant, and what to say of how it was read. `types`: the tool's own properties. */
export function understood(call: Args, types: Record<string, { type?: string }> = {}): { a: Args; note?: string } {
  const cmd = String(call.cmd), notes: string[] = [], a: Args = {};
  if (!Object.hasOwn(READS, cmd)) return { a: call };
  const reads = [...READS[cmd].split(' '), ...(cmd === 'look' && call.detail === 'text' ? RUN.split(' ') : [])];
  for (const [k, v] of Object.entries(call)) {
    // (Left out, by some clients, as null.)
    const free = (to: string | undefined): string | undefined => (to !== undefined && reads.includes(to) && (call[to] ?? undefined) === undefined && a[to] === undefined ? to : undefined);
    const to = k === 'cmd' || reads.includes(k) || v === null || v === undefined ? undefined
      : free(table(HERE[cmd] ?? {}, k)) ?? (KNOWN.includes(k) ? undefined : free(KNOWN.find((x) => same(x) === same(k))) ?? free(table(ALSO, k)));
    if (to) notes.push(`${k}= read as ${to}=`);
    a[to ?? k] = typed(v, to ?? k, types[to ?? k]?.type ?? (NUMBERS.test(to ?? k) ? 'integer' : undefined));
  }
  if (cmd === 'apply') changes(a);
  if (!reads.includes('file') || cmd === 'new') return { a, note: notes.join(', ') || undefined };
  // scene=game/main.kiln is a file, by its name or in the folder file= gives.
  if (typeof a.scene === 'string' && /^\S+\.kiln$/.test(a.scene)) {
    const at = [typeof a.file === 'string' ? join(a.file, a.scene) : a.scene, a.scene].find((f) => existsSync(f));
    if (at) { a.file = at.replace(/\\/g, '/'); delete a.scene; notes.push(`scene= is the file ${a.file}`); }
  }
  // The game is the one folder here with scenes, when no file is given or it is not here but there.
  if (a.scene === undefined && cmd !== 'schema') {
    const at = gameHere(a.file as string | undefined, cmd === 'apply' ? [...(a.files as Args[] ?? []), ...(a.edits as Args[] ?? [])].map((x) => String(x?.path)) : undefined);
    if (at !== undefined) { if (at !== '.') notes.push(`file${a.file === undefined ? ' left out' : `=${a.file}`}: read as file=${at}`); a.file = at; }
  }
  return { a, note: notes.join(', ') || undefined };
}

/** What to say of a call's arguments before it is answered: `error` for a name no cmd has (nothing is
 * run), `note` for names this cmd does not read (it runs without them). An unknown cmd says so itself. */
export function argsSaid(a: Record<string, unknown>): { error?: string; note?: string } {
  const cmd = String(a.cmd);
  if (!Object.hasOwn(READS, cmd)) return {};
  // A picture in characters is a run.
  let reads = (cmd === 'look' && a.detail === 'text' ? `${RUN} detail` : READS[cmd]).split(' '), what = cmd;
  // A folder's scenes are each tested with an input of their own.
  if (cmd === 'test' && typeof a.file === 'string' && a.scene === undefined && existsSync(a.file) && statSync(a.file).isDirectory()) {
    reads = 'file set save ticks watch at events follow'.split(' '); what = 'test of a folder';
  }
  // Left out, by some clients, as null or false.
  const given = Object.keys(a).filter((k) => k !== 'cmd' && a[k] !== undefined && a[k] !== null && a[k] !== false);
  const takes = `${what} takes ${reads.join(' ')}`;
  const unknown = given.filter((k) => !KNOWN.includes(k));
  if (unknown.length) {
    const near = (k: string): string | undefined => { const n = /'(\w+)'/.exec(suggest(k, reads) ?? '')?.[1]; return n && a[n] === undefined ? n : undefined; };
    // The call as it can be sent, when each name it got wrong is near one that is free.
    const again = unknown.every(near) ? JSON.stringify(Object.fromEntries(Object.entries(a).map(([k, v]) => [unknown.includes(k) ? near(k) : k, v]))) : '';
    return { error: unknown.map((k) => `E K002 there is no argument '${k}' (hint: ${[suggest(k, reads) ?? suggest(k, KNOWN), takes].filter(Boolean).join(' ')})`).join('\n') + `\n${again && again.length <= 300 ? `call again: ${again}\n` : ''}fail nothing was run\n` };
  }
  const idle = given.filter((k) => !reads.includes(k));
  return idle.length ? { note: `note: ${what} does not read ${idle.join(', ')}: left out (${takes})` } : {};
}

/** An answer with a note in it: before its last line, the verdict; before the first of a text to read. */
export function noted(cmd: string, text: string, note: string): string {
  if (cmd === 'guide' || cmd === 'schema') return `${note}\n${text}`;
  const lines = text.trimEnd().split('\n');
  return [...lines.slice(0, -1), note, lines.at(-1)].join('\n') + '\n';
}

/** What the engine is given for one call; `limitMs` is when the server stops waiting for an answer. What the cmd does not
 * read is left out, as the note says: apply with set= was refused whole, its edits with it. */
export function engineArgs(call: Record<string, unknown>, limitMs: number): CmdArgs {
  const reads = Object.hasOwn(READS, String(call.cmd)) ? READS[String(call.cmd)].split(' ') : undefined;
  const a = !reads ? call : Object.fromEntries(Object.entries(call).filter(([k]) => k === 'cmd' || reads.includes(k)));
  return {
    file: a.file as string | undefined,
    from: a.from as string | undefined,
    scene: a.scene as string | undefined,
    input: a.input as string | undefined,
    inputFile: a.input_file as string | undefined,
    ticks: a.ticks as number | undefined,
    before: a.before as string | undefined,
    topic: a.topic as string | undefined,
    edition: a.edition as string | undefined,
    // tune: step is the grain of the value, a number as a scene writes it; save=true writes it.
    stepTicks: a.cmd === 'tune' ? undefined : a.step as number | undefined,
    grain: a.cmd === 'tune' && a.step !== undefined ? String(a.step) : undefined,
    what: a.what as string | undefined, min: a.min as number | undefined, max: a.max as number | undefined, cuts: a.cuts as number | undefined,
    write: a.cmd === 'tune' ? !!(a.write ?? a.save) : undefined,
    files: a.files as CmdArgs['files'], edits: a.edits as CmdArgs['edits'], test: a.test as boolean | undefined,
    // apply mode: one property, not three, for the bytes of the tool definition sent every turn.
    preview: a.mode === 'preview' || undefined, keep: a.mode === 'keep' ? 'pass' : undefined, undo: a.mode === 'undo' || undefined,
    watch: a.watch as string | undefined, at: a.at as string | undefined, against: a.against as string | undefined,
    // A search must end, with its furthest attempt, before the server stops waiting for it: 20 s are
    // for the rest of its call (starting, playing the answer again, near misses).
    budget: typeof a.budget === 'number' ? Math.min(a.budget, Math.max(1, Math.floor(limitMs / 1000) - 20)) : undefined,
    maxStates: a.max_states as number | undefined, out: a.out as string | undefined,
    solve: a.solve as boolean | undefined, focus: a.focus as string | undefined,
    code: a.code as string | undefined, set: a.set as string | undefined, save: a.cmd === 'tune' ? undefined : a.save as boolean | undefined,
    runs: a.runs as number | undefined, seed: a.seed as number | undefined, case: a.case as number | undefined, rewind: a.rewind as number | undefined, json: a.json as boolean | undefined,
    view: !!a.view, top: !!a.top, observe: !!a.observe, events: !!a.events, follow: !!a.follow,
    // An agent is told where a failed expect is decided.
    why: a.cmd === 'test' || a.cmd === 'done' || a.cmd === 'apply' || undefined,
  };
}
