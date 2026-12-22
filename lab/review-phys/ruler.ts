// The quality ruler's runs and its verdict.
//   node lab/review-phys/ruler.ts ref   [--out FILE]        eddb7ec's box2d and box3d on every scene, 11 times: as written, 3 times
//                                                           with the bodies moved by up to 0.0002, once in the opposite order,
//                                                           6 times in random orders (their own spread); 4 processes at once (~5 min)
//   node lab/review-phys/ruler.ts limits REF.jsonl          limits.json from that spread, by the rules in RULES below
//   node lab/review-phys/ruler.ts check --root DIR [--b2 box2d] [--b3 box3d] [--scenes a,b] [--seeds 4] [--first 1] [--variant shuffle+jitter] [--out FILE]
//                                                           a checkout against limits.json; exit 1 when anything is outside. --first:
//                                                           the first seed (a review takes one nobody was told); --variant: scenes.ts `vary`
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { median, option } from './engine.ts';
import { child, pool } from './pool.ts';
import { ALL } from './scenes.ts';

const HERE = fileURLToPath(new URL('../..', import.meta.url)), LIMITS = new URL('./limits.json', import.meta.url);
/**
 * How each value is held to the spread of the reference's own eleven runs (written on 2026-12-22, before any prototype):
 *  most   lower is better: the middle of the candidate's runs at most 1.10 x the reference's largest + floor, and no single run above 1.25 x + 2 floors
 *  near   neither way: the middle of the runs within the reference's range widened by 10% of its middle + floor
 *  least  higher is better: no run below 0.98 x the reference's smallest
 *  same   known beforehand: [low, high] whatever the reference does
 */
type Rule = ['most', number, string[]?] | ['near', number, string[]?] | ['least'] | ['same', number, number];
const STACKS = ['pyramid', 'many_pyramids', 'small-e100', 'large_pyramid3', 'many_pyramids3'];
const RULES: Record<string, Rule> = {
  awakeBodyTicks: ['least'], stuck: ['most', 5], sleepQuietMin: ['same', 30, 999], sleepBesideAwake: ['most', 10],
  touchingMean: ['near', 1], penMax: ['most', 0.0005], penP99: ['most', 0.0005], penP99Late: ['most', 0.0005], penMean: ['most', 0.0002], overSlopPairs: ['most', 100],
  kineticSum: ['near', 1], kineticEnd: ['near', 1], energyEnd: ['near', 1], energyGain: ['most', 1],
  shiftRms: ['near', 0.002], shiftMax: ['most', 0.002, STACKS], sinkMean: ['near', 0.002], tiltMax: ['most', 0.05, STACKS],
  lowBits: ['most', 0.05], bad: ['same', 0, 0], momentumDrift: ['most', 0.00001],
  jointMax: ['most', 0.0005], jointMean: ['most', 0.0002], twistMax: ['most', 0.02], motorErrorLate: ['most', 0.005],
  substepsFall: ['same', 3.9, 1e9], holdCreep: ['same', 0, 0.001], slideError: ['same', 0, 0.01], rebound: ['same', 0.61, 0.66], bulletPassed: ['same', 0, 0], pendulumLoss: ['most', 0.001], towerLean: ['most', 0.005],
};
interface Limit { rule: string; low: number | null; high: number | null; one: number | null; ref: [number, number, number] }

const mode = process.argv[2];
const run = (root: string, scene: string, backend: string, seed: number, variant = 'shuffle+jitter'): Promise<any> =>
  child('quality.ts', ['--root', root, '--scene', scene, '--backend', backend, '--variant', seed ? variant : 'none', '--seed', String(seed)]);
const many = Number(option('many', '4'));

if (mode === 'ref') {
  const out = option('out') ?? 'lab/review-phys/results/quality-ref.jsonl';
  // Long ones first, so that the four processes end together.
  const how = (seed: number): string => (seed <= 3 ? 'jitter' : seed === 4 ? 'reverse+jitter' : 'shuffle+jitter');
  const jobs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((seed) => ALL.map((s) => () => run(HERE, s.id, s.dim === 2 ? 'box2d' : 'box3d', seed, how(seed))));
  const rows = await pool(jobs, many);
  writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const failed = rows.filter((r) => !r.m);
  console.log(`${rows.length} runs, ${failed.length} failed -> ${out}`);
  for (const f of failed) console.log(JSON.stringify(f));
  process.exit(failed.length ? 1 : 0);
} else if (mode === 'limits') {
  const rows = readFileSync(process.argv[3], 'utf8').trim().split('\n').map((l) => JSON.parse(l)), r6 = (x: number): number => +x.toPrecision(6);
  const all: Record<string, { bodies: number; joints: number; values: Record<string, Limit> }> = {};
  for (const s of ALL) {
    const mine = rows.filter((r) => r.scene === s.id), values: Record<string, Limit> = {};
    for (const key of Object.keys(mine[0].m)) {
      const rule = RULES[key];
      if (!rule) throw new Error(`no rule for ${key}`);
      if (Array.isArray(rule[2]) && !(rule[2] as string[]).includes(s.id)) continue;
      const xs = mine.map((r) => r.m[key] as number), lo = Math.min(...xs), hi = Math.max(...xs), mid = median(xs), floor = rule[1] as number;
      values[key] = { rule: rule[0], ref: [lo, mid, hi], low: null, high: null, one: null };
      const v = values[key];
      if (rule[0] === 'most') { v.high = r6(1.1 * hi + floor); v.one = r6(1.25 * hi + 2 * floor); }
      else if (rule[0] === 'near') { const pad = 0.1 * Math.abs(mid) + floor; v.low = r6(lo - pad); v.high = r6(hi + pad); }
      else if (rule[0] === 'least') v.low = r6(0.98 * lo);
      else { v.low = rule[1] as number; v.high = rule[2] as number; }
    }
    all[s.id] = { bodies: mine[0].bodies, joints: mine[0].joints, values };
  }
  writeFileSync(LIMITS, JSON.stringify(all, null, 1).replace(/\[\s+([^\]]+?)\s+\]/g, (_, x: string) => `[${x.replace(/\s+/g, ' ')}]`) + '\n');
  // The reference itself has to pass.
  const wrong = ALL.flatMap((s) => judge(s.id, rows.filter((r) => r.scene === s.id), all));
  console.log(wrong.length ? wrong.join('\n') : 'the reference passes its own limits');
  process.exit(wrong.length ? 1 : 0);
} else if (mode === 'check') {
  const root = option('root')!, b2 = option('b2', 'box2d')!, b3 = option('b3', 'box3d')!, seeds = Number(option('seeds', '4')), want = option('scenes')?.split(','), first = Number(option('first', '1'));
  const limits = JSON.parse(readFileSync(LIMITS, 'utf8')), scenes = ALL.filter((s) => !want || want.includes(s.id));
  const rows = await pool(scenes.flatMap((s) => Array.from({ length: seeds + 1 }, (_, k) => () => run(root, s.id, s.dim === 2 ? b2 : b3, k && first + k - 1, option('variant')))), many);
  if (option('out')) for (const r of rows) appendFileSync(option('out')!, JSON.stringify(r) + '\n');
  let bad = 0;
  scenes.forEach((s, k) => {
    const wrong = judge(s.id, rows.slice(k * (seeds + 1), (k + 1) * (seeds + 1)), limits);
    bad += wrong.length;
    console.log(`${s.id}: ${wrong.length ? `FAIL ${wrong.length}` : 'ok'}`);
    for (const l of wrong) console.log(`  ${l}`);
  });
  console.log(bad ? `quality: ${bad} values outside the limits` : 'quality: every value inside the limits');
  process.exit(bad ? 1 : 0);
} else { console.error('usage: ruler.ts ref | limits REF.jsonl | check --root DIR (see the header)'); process.exit(2); }

/** What is outside the limits, one line each. */
function judge(id: string, runs: any[], limits: any): string[] {
  const out: string[] = [], lim = limits[id];
  for (const r of runs) if (!r.m) out.push(`a run failed: ${String(r.err).trim().split('\n').slice(-3).join(' / ')}`);
  const good = runs.filter((r) => r.m);
  if (!good.length) return out;
  for (const r of good) {
    if (r.bodies !== lim.bodies || r.joints !== lim.joints) out.push(`${r.bodies} bodies and ${r.joints} joints at the end, not ${lim.bodies} and ${lim.joints}`);
    if (!(r.massError < 1e-5)) out.push(`a body's mass is off by ${r.massError}`);
  }
  for (const [key, v] of Object.entries(lim.values) as [string, Limit][]) {
    const xs = good.map((r) => r.m[key] as number), ref = `reference ${v.ref.join(' / ')}`;
    if (xs.some((x) => typeof x !== 'number' || !Number.isFinite(x))) { out.push(`${key} has no value`); continue; }
    const mid = median(xs), worst = v.rule === 'least' ? Math.min(...xs) : v.rule === 'same' && mid <= v.high! && Math.min(...xs) < v.low! ? Math.min(...xs) : v.rule === 'same' ? Math.max(...xs) : mid;
    if (v.low !== null && worst < v.low) out.push(`${key} ${worst} < ${v.low} (${ref})`);
    else if (v.high !== null && worst > v.high) out.push(`${key} ${worst} > ${v.high} (${ref})`);
    else if (v.one !== null && Math.max(...xs) > v.one) out.push(`${key} in one run ${Math.max(...xs)} > ${v.one} (${ref})`);
  }
  return out;
}
