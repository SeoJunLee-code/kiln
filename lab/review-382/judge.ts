// Two checkouts' runs of the same scenes, pair by pair: node lab/review-382/judge.ts MAIN.json,.. NEW.json,.. [--all] [--p 0.01]
// Metrics that are true or false, true being the failure. For what a load does on a lift (deep), also only the pairs where main carried
// every load to the end ("carried"). Prints the cells where the new one fails in more pairs, and with --all every cell that differs.
import { readFileSync } from 'node:fs';
type Out = Record<string, Record<string, (number | boolean)[]>>;
const read = (l: string): Out => { const o: Out = {}; for (const f of l.split(',')) for (const [c, m] of Object.entries(JSON.parse(readFileSync(f, 'utf8')) as Out)) for (const [k, x] of Object.entries(m)) ((o[c] ??= {})[k] ??= []).push(...x); return o; };
const a = read(process.argv[2]!), b = read(process.argv[3]!), all = process.argv.includes('--all'), i = process.argv.indexOf('--p'), P = i > 0 ? Number(process.argv[i + 1]) : 0.01;
/** The chance of `two` or more of `one + two` pairs falling this way by tossing a coin. */
export function sign(one: number, two: number): number { const n = one + two; let p = 0, l = -n * Math.LN2; for (let k = 0; k <= n; k++) { if (k >= two) p += Math.exp(l); l += Math.log((n - k) / (k + 1)); } return Math.min(1, p); }
let flagged = 0, cells = 0;
console.log('| cell | failure | pairs | main | new | only main | only new | chance |\n|---|---|---:|---:|---:|---:|---:|---:|');
for (const c of Object.keys(a)) for (const k of Object.keys(a[c]!)) {
  const x = a[c]![k]!, y = b[c]![k]!;
  if (typeof x[0] !== 'boolean') continue;
  if (x.length !== y.length) throw new Error(`${c} ${k}: ${x.length} and ${y.length} runs`);
  const kept = k === 'deep' && a[c]!.fell ? [false, true] : [false];
  for (const only of kept) {
    const idx = x.map((_, j) => j).filter((j) => !only || !a[c]!.fell![j]), one = idx.filter((j) => x[j] && !y[j]).length, two = idx.filter((j) => y[j] && !x[j]).length, p = sign(one, two), bad = two > one && p < P;
    cells++; if (bad) flagged++;
    if (bad || (all && one + two > 0)) console.log(`| ${c} | ${k}${only ? ' (main carried)' : ''} | ${idx.length} | ${idx.filter((j) => x[j]).length} | ${idx.filter((j) => y[j]).length} | ${one} | ${two} | ${two > one ? p.toExponential(1) : ''}${bad ? ' **worse**' : ''} |`);
  }
}
console.log(`\n${cells} cells, ${flagged} worse at p < ${P}`);
