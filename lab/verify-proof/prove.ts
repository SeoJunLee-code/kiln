// The prover of result.ts: is the game what its promise says, and does the promise say anything. No
// model and no judge; the work is in engine/ (verify.ts says how). Here only the shape is made.
//
// What result.ts has no place for yet is given beside it (`More`), and is also put where the outcome
// cannot miss it: an error of the engine's own is a failure of the first check, and a rule that no
// play comes to, or a thing the player never sees, stands among the unwatched with its own `why`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Copy } from './engine/copies.ts';
import { before, verify } from './engine/verify.ts';
import type { Place } from './engine/verify.ts';
import type { Fail, Line, Loose, Proof, Prover, Spot } from './result.ts';

export interface More extends Proof {
  /** Of the rest of the scripts (what they add, by how much): tried as time allows, no part of the verdict. */
  rest: { played: number; of: number };
  /** Said of the game whatever it promises. */
  errors: string[]; unseen: string[]; notes: string[];
}

export const prove: Prover = async ({ dir, files, checks, still, before: was }, ms): Promise<More> => {
  const t0 = performance.now(), line = (file: string, n: number): Spot => ({ file, line: n, text: (files[file] ?? (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : '')).split(/\r?\n/)[n - 1] ?? '' });
  const v = await verify(dir, { budget: ms / 1000, began: performance.timeOrigin + t0, still }), spot = (k: Copy | Place): Spot => line(k.file, k.line);
  const best = v.mend?.fix[0], fix = best && { at: spot(best), to: best.now ?? '' };
  const lines: Line[] = checks.map((n) => {
    const r = v.rows.find((x) => x.n === n), fails: Fail[] = v.failed.filter((f) => f.check.includes(n)).map((f) => ({ at: line(f.from, f.line), actual: f.note, where: (v.mend?.of1[`${f.case} ${f.line}`] ?? []).slice(0, 5).map(spot), saw: before(f), ...(fix ? { fix } : {}) }));
    const loose: Loose[] = (r?.loose ?? []).map((l) => ({ why: l.why, at: line(l.from, l.line), ...(l.to ? { to: l.to } : {}) }));
    return { n, fails, loose, broke: r?.broke ?? 0, changed: r?.changed ?? 0 };
  });
  // An expect under no check, and what is wrong whatever is promised, fail the first check: the game is to be changed.
  const first = lines[0], error = (e: string): Fail => { const m = /([\w.-]+\.\w+)(?::(\d+))?/.exec(e); return { at: m ? line(m[1], +(m[2] ?? 1)) : { file: '', line: 0, text: '' }, actual: e, where: m?.[2] ? [line(m[1], +m[2])] : [], saw: [] }; };
  if (first) {
    first.fails.push(...v.failed.filter((f) => !f.check.length).map((f) => ({ at: line(f.from, f.line), actual: f.note, where: (v.mend?.of1[`${f.case} ${f.line}`] ?? []).slice(0, 5).map(spot), saw: before(f), ...(fix ? { fix } : {}) })));
    first.fails.push(...[...(v.look?.errors ?? []), ...v.twice].map(error));
  }
  // Loosened since it was first told: fewer of the same broken copies break it now. (What it caught then is played in what time is left.)
  void was;
  const seen = new Set<string>(), once = <T extends Spot>(xs: T[]): T[] => xs.filter((x) => { const k = `${x.file}:${x.line} ${x.text}`; return !seen.has(k) && seen.add(k); });
  return {
    lines,
    unwatched: once([
      ...v.unpromised.map((k) => ({ ...spot(k), looks: false })),
      ...v.untouched.map((k) => ({ ...spot(k), looks: false, why: 'no play of the promise comes to it' })),
      ...(v.look?.unseen ?? []).map((x) => ({ file: '', line: 0, text: x, looks: false, why: 'a person cannot see it' })),
      ...(v.hidden ?? []).map((h) => ({ ...line(h.from, h.line), looks: false, why: `check ${h.n} names '${h.name}', and on the screen it is ${h.how === 'covered' ? 'behind something' : 'outside of what is shown'} then` })),
      ...(v.self ?? []).map((f) => ({ ...line(f.from, f.line), looks: false, why: `it does not hold (${f.note}), but the player draws an edge on a control under the pointer by itself, so the state does not say what a person sees` })),
      ...(v.looks ?? []).map((k) => ({ ...spot(k), looks: true })),
    ]),
    copies: { played: v.copies.must - v.copies.late, of: v.copies.must },
    rest: { played: v.copies.played - v.copies.must + v.copies.late, of: v.copies.all - v.copies.must },
    errors: [...(v.look?.errors ?? []), ...v.twice], unseen: v.look?.unseen ?? [], notes: v.look?.notes ?? [],
    ms: Math.round(performance.now() - t0),
  };
};
