// The kiln tool's arguments (src/mcp.ts), as the engine's commands take them (src/commands.ts).
// A property of the tool that is missing here is taken from the agent and dropped without a word,
// as from= was until 2026-12-22: tests/mcpargs.test.ts asks it of every property.
import type { CmdArgs } from './commands.ts';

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
    // A search must end, with its furthest attempt, before the server stops waiting for it.
    budget: typeof a.budget === 'number' ? Math.min(a.budget, Math.max(1, Math.floor(limitMs / 1000) - 20)) : undefined,
    maxStates: a.max_states as number | undefined, out: a.out as string | undefined,
    solve: a.solve as boolean | undefined, focus: a.focus as string | undefined,
    code: a.code as string | undefined, set: a.set as string | undefined, save: a.cmd === 'tune' ? undefined : a.save as boolean | undefined,
    runs: a.runs as number | undefined, seed: a.seed as number | undefined, case: a.case as number | undefined, rewind: a.rewind as number | undefined, json: a.json as boolean | undefined,
    view: !!a.view, top: !!a.top, observe: !!a.observe, events: !!a.events, follow: !!a.follow,
  };
}
