// The kiln tool's arguments (src/mcp.ts), as the engine's commands take them (src/commands.ts).
// A property of the tool that is missing here is taken from the agent and dropped without a word,
// as from= was until 2026-12-22: tests/mcpargs.test.ts asks it of every property. What an agent gives
// that no command knows, or that this one does not read, is said (argsSaid), not dropped.
import { existsSync, statSync } from 'node:fs';
import type { CmdArgs } from './commands.ts';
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
  look: `${PLAY} detail`, more: 'id',
};
const KNOWN = [...new Set(Object.values(READS).join(' ').split(' '))];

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
    return { error: unknown.map((k) => `E K002 there is no argument '${k}' (hint: ${[suggest(k, reads) ?? suggest(k, KNOWN), takes].filter(Boolean).join(' ')})`).join('\n') + '\nfail nothing was run\n' };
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

/** What the engine is given for one call; `limitMs` is when the server stops waiting for an answer. */
export function engineArgs(a: Record<string, unknown>, limitMs: number): CmdArgs {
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
