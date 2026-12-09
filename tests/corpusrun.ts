// What each corpus case did (tests/corpusgen.ts), as one line of tests/corpus.record:
//   NAME check=ok edition=lite warnings=0 tick=600 hash=1a2b3c4d expects=2/3 solve=won:250:1200:9f8e7d6c
// check: ok, or the code of its first error; expects: how many of the scene's passed with the
// case's input (random keys from a seed, as fuzz presses them: see `inputOf`); solve, for the
// cases that are solved: won:TICK:STATES:INPUT-SHA8 or lost:WHY. The same on every machine.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { inputFor, keysOf } from '../src/fuzz.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { loadMods } from '../src/load.ts';
import { run } from '../src/run.ts';
import { KilnFail } from '../src/scene.ts';
import type { Case } from './corpusgen.ts';

export const RAPIER = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url)));
/** States a solve may visit: small, so the search ends by states (the same everywhere) and not by the clock. */
export const SOLVE_STATES = 2000;

export const fileOf = (c: Case): string => c.file ?? `corpus/${c.name}.kiln`;
const sha8 = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 8);
/** FNV-1a of a name: the seed of its input, so adding cases does not change the others' inputs. */
const seedOf = (name: string): number => { let h = 0x811c9dc5; for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193); return h >>> 0; };

/** Random keys for a scene the corpus made, from its name. */
export function inputOf(c: Case): string {
  return inputFor(seedOf(c.name), 0, keysOf(c.scene, fileOf(c)), 0, c.ticks);
}
/** Each case's input: a change is played with the input of the scene it changed, so the two can be compared. */
export function inputsOf(cases: Case[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of cases) {
    const own = c.base ? out.get(c.base)! : c.input ?? inputOf(c);
    // A renamed button is tapped by its new name.
    out.set(c.name, c.keep === 'renamed' ? own.replace(new RegExp(`(?<=^\\d+ )${c.from}(?= tap$)`, 'gm'), c.to!) : own);
  }
  return out;
}

export interface Done {
  line: string; check: string; edition?: string; input: string; hash?: string; solved?: string;
  /** the run: its world at the end, the state hash at every tick (with `trace`), and its expects */
  run?: ReturnType<typeof run>; hashes?: string[];
}

export async function evaluate(c: Case, given?: string, trace = false): Promise<Done> {
  const file = fileOf(c);
  const checked = await command('check', { scene: c.scene, file });
  const lines = checked.text.trimEnd().split('\n'), last = lines.at(-1) ?? '';
  const err = lines.find((l) => /^E K\d+/.test(l));
  if (checked.code !== 0 || err) {
    const code = err ? err.split(' ')[1] : `exit${checked.code}`;
    return { line: `${c.name} check=${code}`, check: code, input: given ?? '' };
  }
  const input = given ?? inputOf(c);
  const edition = /edition=(\w+)/.exec(last)?.[1] ?? '?', warnings = /warnings=(\d+)/.exec(last)?.[1] ?? '?';
  await loadBackend(physicsOf(c.scene), file);
  let r: ReturnType<typeof run>;
  const hashes: string[] = [];
  const mods = /^use /m.test(c.scene) ? await loadMods(c.scene, file) : undefined;
  try { r = run(c.scene, { input, file, ticks: c.ticks, mods, ...(trace ? { onTick: (h: string) => void hashes.push(h) } : {}) }); } catch (e) {
    if (!(e instanceof KilnFail)) throw e;
    return { line: `${c.name} check=ok edition=${edition} warnings=${warnings} run=${e.diags[0]?.code}`, check: 'ok', edition, input };
  }
  const passed = r.expects.filter((e) => e.ok).length;
  let line = `${c.name} check=ok edition=${edition} warnings=${warnings} tick=${r.world.tick} hash=${r.hash} expects=${passed}/${r.expects.length}`;
  let solved: string | undefined;
  if (c.solve) {
    const s = await command('solve', { scene: c.scene, file, threads: 1, maxStates: SOLVE_STATES, budget: 600 });
    const out = s.text.trimEnd().split('\n'), end = out.at(-1) ?? '';
    const won = /^ok solved tick=(\d+) states=(\d+)/.exec(end);
    if (won) { solved = out.slice(0, -1).join('\n') + '\n'; line += ` solve=won:${won[1]}:${won[2]}:${sha8(solved)}`; }
    else {
      const first = out.find((l) => l.startsWith('fail ')) ?? end;
      // A search cut by the clock would end elsewhere on another machine.
      if (/gave up after \d+ s\b/.test(first)) throw new Error(`${c.name}: solve ran out of time, not states: ${first}`);
      line += ` solve=lost:${first.replace(/^fail /, '').split(';')[0].replace(/\s+/g, '_')}`;
    }
  }
  return { line, check: 'ok', edition, input, hash: r.hash, solved, run: r, ...(trace ? { hashes } : {}) };
}
