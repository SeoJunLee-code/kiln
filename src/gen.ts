// `kiln gen RULES.ts`: levels made from a seed and rules, kept only when `solve` wins them
// (ROADMAP N9). The rules are a module that exports `level(seed: number): string`, the text of
// one scene; it must make the same text for the same seed wherever it runs (no Math.random, no
// clock). Each seed's scene is solved as `solve` solves it, and one line says what came of it:
//   seed=3 won tick=250 states=255 input=1f2e3d4c   (the first 8 hex digits of the input's SHA-256)
//   seed=4 lost no input reaches the goals by tick 1200
// The lines and the count won are the same on every machine, because the search is: a seed
// whose search ran out of time instead of out of states or ways to go would not be, so it is
// an error (K135) rather than a loss. With `out` the won levels are written there, each with
// the input that wins it (NAME-SEED.kiln, NAME-SEED.input), ready for `test`.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { command } from './commands.ts';

export interface GenOptions { seeds?: number; from?: number; out?: string; budget?: number }
export interface GenSeed { seed: number; won: boolean; tick?: number; states?: number; input?: string; why?: string; scene: string }

/** The seeds tried when none are asked for: 1 to 12. */
export const GEN_SEEDS = 12;

export async function gen(rules: string, o: GenOptions = {}): Promise<{ text: string; code: number; seeds: GenSeed[] }> {
  const out: string[] = [], seeds: GenSeed[] = [];
  const done = (code: number) => ({ text: out.join('\n') + '\n', code, seeds });
  let level: (seed: number) => string;
  try {
    const m = await import(pathToFileURL(resolve(rules)).href);
    if (typeof m.level !== 'function') return out.push(`E K135 ${basename(rules)} does not export level(seed) (hint: export function level(seed: number): string, the text of one scene)`), done(2);
    level = m.level;
  } catch (e) {
    return out.push(`E K135 cannot load the rules ${rules}: ${(e as Error).message}`), done(2);
  }
  const stem = basename(rules).replace(/\.[cm]?[jt]s$/, ''), dir = dirname(resolve(rules));
  const from = o.from ?? 1, n = o.seeds ?? GEN_SEEDS;
  for (let seed = from; seed < from + n; seed++) {
    let scene: string;
    try {
      scene = level(seed);
      if (typeof scene !== 'string') throw new Error(`gave ${typeof scene}, not the text of a scene`);
    } catch (e) {
      return out.push(`E K135 level(${seed}): ${(e as Error).message}`), done(2);
    }
    // The scene is solved as if it were a file beside the rules, so its `use` lines find their scripts there.
    const name = `${stem}-${seed}`;
    const r = await command('solve', { file: join(dir, `${name}.kiln`), scene, threads: 1, ...(o.budget ? { budget: o.budget } : {}) });
    const lines = r.text.trimEnd().split('\n'), last = lines.at(-1) ?? '';
    const won = /^ok solved tick=(\d+) states=(\d+)/.exec(last);
    if (won) {
      const input = lines.slice(0, -1).join('\n') + '\n';
      const s: GenSeed = { seed, won: true, tick: +won[1], states: +won[2], input, scene };
      seeds.push(s);
      out.push(`seed=${seed} won tick=${s.tick} states=${s.states} input=${createHash('sha256').update(input).digest('hex').slice(0, 8)}`);
      if (o.out) {
        mkdirSync(o.out, { recursive: true });
        writeFileSync(join(o.out, `${name}.kiln`), scene);
        writeFileSync(join(o.out, `${name}.input`), input);
      }
      continue;
    }
    // A scene that does not load, or an answer that fails its replay, is the rules' fault: said as solve said it.
    const bad = lines.find((l) => /^E K\d+/.test(l));
    if (bad || r.code === 2) return out.push(`E K135 level(${seed}): ${bad ?? last}`), done(2);
    const first = lines.find((l) => l.startsWith('fail ')) ?? last;
    if (/gave up after \d+ s\b/.test(first)) return out.push(`E K135 level(${seed}): the search ran out of time, so whether it is won would depend on the machine: ${first.slice(5)} (hint: smaller levels, or --budget SECONDS)`), done(2);
    const why = first.slice(5).split(';')[0];
    seeds.push({ seed, won: false, why, scene });
    out.push(`seed=${seed} lost ${why}`);
  }
  const k = seeds.filter((s) => s.won).length;
  out.push(`ok gen won=${k} of ${n} rules=${basename(rules)}${o.out ? ` wrote=${o.out}` : ''}`);
  return done(0);
}
