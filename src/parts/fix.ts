// `kiln find --fix SCENE`: a game whose checks broke after a change, made to pass again without
// touching a check. The checks are the scene's `expect` lines (and those of its input file); the
// fixer never edits them, nor the lines the caller says to keep (the change that was asked for).
// It tries, in order, and stops at the first that passes every check:
//
//   1. names: the input taps or presses a button that is no longer there, and one entity's name is
//      that name with a little added (start -> startx): the input is written with the new name.
//   2. input: the input is only a witness. When the checks have goals (reach, gone, event), seek
//      (src/parts/seek.ts) looks for another input that meets them in the changed game.
//   3. numbers: each number of a component line (not the kept ones) is a hole. One number at a
//      time first, over a few scales of its value, the smallest change that passes; then pairs of
//      the two that helped most.
//
// It counts evaluations, never a clock: the same scene gives the same fix on every machine. What
// it changed is listed (`changes`), and the new scene and input are given whole.
import { loadMods } from '../load.ts';
import { played as run } from '../owned.ts';
import { splitInput } from '../run.ts';
import type { Mods } from '../run.ts';
import { KilnFail } from '../scene.ts';
import { seek } from './seek.ts';

export interface FixOptions { file?: string; input?: string; keep?: number[]; evals?: number }
export interface FixResult { ok: boolean; scene: string; input: string; changes: string[]; evals: number; note: string; text: string }

interface Try { pass: number; total: number; far: number; err?: string }

/** Run the scene with the input and say how many of its checks pass and how far the others are. */
function judge(scene: string, input: string, file: string, mods: Mods): Try {
  try {
    const r = run(scene, { file, input, inputFile: 'fix.input', mods });
    let far = 0;
    for (const e of r.expects) {
      if (e.ok) continue;
      const m = /actual (-?\d+(?:\.\d+)?)/.exec(e.note ?? '');
      const want = Number(/\s(-?\d+(?:\.\d+)?)$/.exec(e.text)?.[1]);
      far += m && Number.isFinite(want) ? Math.min(1, Math.abs(+m[1] - want) / (Math.abs(want) + 1)) : 1;
    }
    return { pass: r.expects.filter((e) => e.ok).length, total: r.expects.length, far };
  } catch (e) {
    return { pass: -1, total: 0, far: Infinity, err: e instanceof KilnFail ? e.diags.map((d) => `${d.msg}${d.hint ? ` (hint: ${d.hint})` : ''}`).join('; ') : (e as Error).message.split('\n')[0] };
  }
}
const done = (t: Try): boolean => t.total > 0 && t.pass === t.total;
const better = (a: Try, b: Try): boolean => a.pass > b.pass || (a.pass === b.pass && a.far < b.far - 1e-9);

/** The numbers a fix may change: on component lines of entities and prefabs, and the world's gravity. */
interface Lit { line: number; start: number; text: string; value: number }
function literals(scene: string, keep: Set<number>): Lit[] {
  const out: Lit[] = [], lines = scene.split('\n');
  let inTiles = false;
  lines.forEach((l, i) => {
    const n = i + 1;
    if (/^\s{4}/.test(l) && inTiles) return;
    inTiles = /^\s+tiles\b/.test(l);
    if (keep.has(n) || /^\s*(#|expect\b|use\b)/.test(l)) return;
    const world = /^world\b/.test(l);
    if (!world && !/^\s+\S/.test(l)) return;
    // names, colours and file names hold digits that are not numbers of the game
    if (/^\s+(sprite|label|tag|sound|like|pin|button|trigger|when|timer)\b/.test(l) && !/^\s+timer\b/.test(l)) return;
    for (const m of l.matchAll(/(?<![\w#.@-])(-?\d+(?:\.\d+)?)(?![\w.])/g)) {
      const before = l.slice(0, m.index);
      if (world && !/gravity=[^\s]*$/.test(before)) continue;
      if (/\b(hz|seed|player|players)=$/.test(before)) continue;
      out.push({ line: n, start: m.index!, text: m[1], value: +m[1] });
    }
  });
  return out;
}
const fmt = (v: number): string => String(+v.toFixed(3));
function put(scene: string, edits: [Lit, number][]): string {
  const lines = scene.split('\n');
  // right to left on a line, so the earlier positions hold
  for (const [lit, v] of [...edits].sort((a, b) => a[0].line - b[0].line || b[0].start - a[0].start)) {
    const l = lines[lit.line - 1];
    lines[lit.line - 1] = l.slice(0, lit.start) + fmt(v) + l.slice(lit.start + lit.text.length);
  }
  return lines.join('\n');
}
/** Values tried for a number, nearest first. */
function candidates(v: number): number[] {
  const out = [0.9, 1.1, 0.75, 1.25, 0.5, 1.5, 0.33, 2, 3].map((k) => v * k);
  if (Number.isInteger(v)) out.push(v + 1, v - 1, v + 2, v - 2);
  if (v === 0) out.push(0.5, -0.5, 1, -1, 2, -2);
  return [...new Set(out.map((x) => +x.toFixed(3)))].filter((x) => x !== v);
}
const cost = (lit: Lit, v: number): number => (lit.value === 0 ? Math.abs(v) : Math.abs(Math.log(Math.abs(v / lit.value) || 1e-6)) + (Math.sign(v) !== Math.sign(lit.value) ? 5 : 0));

export async function fix(sceneText: string, o: FixOptions = {}): Promise<FixResult> {
  const file = o.file ?? 'game.kiln', maxEvals = o.evals ?? 400;
  let input = o.input ?? '';
  const keep = new Set(o.keep ?? []), changes: string[] = [];
  let evals = 0;
  const out = (ok: boolean, scene: string, note: string): FixResult => ({ ok, scene, input, changes, evals, note,
    text: [...changes.map((c) => `change ${c}`), `${ok ? 'ok' : 'fail'} fix evals=${evals}${note ? ` -- ${note}` : ''}`].join('\n') + '\n' });
  let mods: Mods;
  try { mods = await loadMods(sceneText, file); } catch (e) { return out(false, sceneText, `the scene does not load: ${(e as Error).message.split('\n')[0]}`); }
  const j = (scene: string, inp = input): Try => { evals++; return judge(scene, inp, file, mods); };
  let now = j(sceneText);
  if (done(now)) return out(true, sceneText, 'every check passes already');

  // 1. names in the input that the change renamed
  if (now.err && /not an entity|matches no entity|did you mean/.test(now.err)) {
    let inp = input;
    for (const m of now.err.matchAll(/'([\w-]+)'[^;]*?did you mean '([\w-]+)'/g)) {
      if (!new RegExp(`^${m[1]}\\w{1,3}$`).test(m[2])) continue;
      inp = inp.replace(new RegExp(`(^\\d+\\s+)${m[1]}(?=\\s)`, 'gm'), `$1${m[2]}`);
      changes.push(`input: ${m[1]} -> ${m[2]}`);
    }
    if (inp !== input) { const t = j(sceneText, inp); if (done(t)) { input = inp; return out(true, sceneText, ''); } }
    changes.length = 0;
  }
  if (now.err) return out(false, sceneText, `a check cannot be read in the changed game (${now.err}): the change and the check disagree, which a fix that keeps the checks cannot settle`);

  // 2. another input, when the checks have goals
  // the input file's own expects, when it has some, are the checks in place of the scene's (as test runs them)
  const own = splitInput(input), expects = own.expects.length ? own.expects.map((e) => e.text.replace(/^expect\s+/, '')) : sceneText.split('\n').filter((l) => /^expect\s/.test(l)).map((l) => l.replace(/^expect\s+/, ''));
  const goals = expects.some((e) => /^(reach|gone|event)\s/.test(e));
  const keys = [...new Set([...own.input.matchAll(/^\d+\s+(\S+)\s+(?:down|up)$/gm)].map((m) => m[1]).filter((k) => k !== 'mouse'))];
  const lead = own.input.split('\n').filter((l) => /^\d+\s+\S+\s+tap$/.test(l.trim()) && +l.trim().split(/\s+/)[0] < 30).join('\n');
  /** An input that passes every check of this scene, found by seek; undefined when none is found. */
  const again = (scene: string): string | undefined => {
    if (!goals || !keys.length) return undefined;
    let r;
    try { r = seek(scene, file, mods, lead, expects, { keys: keys.slice(0, 6), beam: 32 }); } catch { return undefined; }
    evals++;
    if (!r.ok) return undefined;
    const inp = r.input + own.expects.map((e) => `expect ${e.text.replace(/^expect\s+/, '')}`).join('\n') + (own.expects.length ? '\n' : '');
    return done(j(scene, inp)) ? inp : undefined;
  };
  {
    const inp = again(sceneText);
    if (inp !== undefined) { input = inp; changes.push(`input: found again by seek (${inp.split('\n').filter((l) => /^\d/.test(l)).length} lines)`); return out(true, sceneText, ''); }
  }

  // 3. numbers, one at a time, then two
  const lits = literals(sceneText, keep);
  const singles: { lit: Lit; v: number; t: Try }[] = [];
  let best: { edits: [Lit, number][]; t: Try; cost: number } | undefined;
  for (const lit of lits) {
    for (const v of candidates(lit.value)) {
      if (evals >= maxEvals) break;
      const t = j(put(sceneText, [[lit, v]]));
      singles.push({ lit, v, t });
      if (done(t) && (!best || cost(lit, v) < best.cost)) best = { edits: [[lit, v]], t, cost: cost(lit, v) };
    }
  }
  if (!best) {
    const top = singles.filter((s) => better(s.t, now)).sort((a, b) => (better(a.t, b.t) ? -1 : better(b.t, a.t) ? 1 : 0)).slice(0, 8);
    for (let a = 0; a < top.length && !best; a++) for (let b = a + 1; b < top.length && evals < maxEvals * 2; b++) {
      if (top[a].lit === top[b].lit) continue;
      const edits: [Lit, number][] = [[top[a].lit, top[a].v], [top[b].lit, top[b].v]], t = j(put(sceneText, edits));
      const c = cost(top[a].lit, top[a].v) + cost(top[b].lit, top[b].v);
      if (done(t) && (!best || c < best.cost)) best = { edits, t, cost: c };
      if (better(t, now)) now = t;
    }
  }
  // a number changed and the input found again for it: the best few single changes, each with seek
  if (!best && goals) {
    const top = singles.filter((x) => x.t.pass >= 0).sort((a, b) => (better(a.t, b.t) ? -1 : better(b.t, a.t) ? 1 : cost(a.lit, a.v) - cost(b.lit, b.v))).slice(0, 12);
    for (const x of top) {
      const scene = put(sceneText, [[x.lit, x.v]]), inp = again(scene);
      if (inp === undefined) continue;
      changes.push(`line ${x.lit.line}: ${x.lit.text} -> ${fmt(x.v)}`, `input: found again by seek (${inp.split('\n').filter((l) => /^\d/.test(l)).length} lines)`);
      input = inp;
      return out(true, scene, '');
    }
  }
  if (!best) return out(false, sceneText, `no change of one or two numbers (of ${lits.length}) makes every check pass; the best kept ${Math.max(now.pass, ...singles.map((s) => s.t.pass))} of ${now.total}`);
  for (const [lit, v] of best.edits) changes.push(`line ${lit.line}: ${lit.text} -> ${fmt(v)}`);
  return out(true, put(sceneText, best.edits), '');
}
