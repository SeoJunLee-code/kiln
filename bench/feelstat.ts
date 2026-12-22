// Which of the measures of src/feel.ts tell games apart, by the rule written down before (docs/PLAYFEEL-2026-12-22.ko.md §3):
//   node bench/feelstat.ts A.json [B.json]   two runs of bench/feel.ts, of other seeds
import { readFileSync } from 'node:fs';
import type { Row } from './feel.ts';

const read = (f: string): Row[] => JSON.parse(readFileSync(f, 'utf8'));
const [a, b] = process.argv.slice(2).map(read);
const why = (r: Row): string => (!r.feel ? r.why! : (r.ticks ?? r.feel.far[0] * 3600) < 300 ? 'short' : r.feel.stuck * 2 > r.feel.plays[1] + r.feel.plays[2] ? 'hands got stuck' : '');
const count = new Map<string, number>();
for (const r of a) { const w = why(r).replace(/ .*/, (x) => (x.startsWith(' hero') ? ' hero' : '')); count.set(w || 'measured', (count.get(w || 'measured') ?? 0) + 1); }
console.log([...count].map(([k, n]) => `${k} ${n}`).join(', '));
const rows = a.filter((r) => !why(r)), VALUES: Record<string, (r: Row) => number> = { empty: (r) => r.feel!.empty.share, gap: (r) => r.feel!.gap, spot: (r) => r.feel!.spot, rise: (r) => r.feel!.rise };
const ranks = (x: number[]): number[] => { const s = [...x].sort((p, q) => p - q); return x.map((v) => (s.indexOf(v) + s.lastIndexOf(v)) / 2); };
function spearman(x: number[], y: number[]): number {
  const p = ranks(x), q = ranks(y), m = (v: number[]): number => v.reduce((s, i) => s + i, 0) / v.length, mp = m(p), mq = m(q);
  let c = 0, u = 0, v = 0;
  p.forEach((_, i) => { c += (p[i] - mp) * (q[i] - mq); u += (p[i] - mp) ** 2; v += (q[i] - mq) ** 2; });
  return c / Math.sqrt(u * v);
}
const table = (name: string, of: Row[]): void => {
  for (const [k, get] of Object.entries(VALUES)) {
    const x = of.map(get), bins = new Map<number, number>();
    for (const v of x) { const i = Math.floor(v * 10 + 1e-9); bins.set(i, (bins.get(i) ?? 0) + 1); }
    const [bin, most] = [...bins].sort((p, q) => q[1] - p[1])[0], s = [...x].sort((p, q) => p - q);
    let again = '';
    if (b) { const both = of.map((r) => [r, b.find((q) => q.scene === r.scene)] as const).filter((p) => p[1]?.feel); again = ` again=${spearman(both.map((p) => get(p[0])), both.map((p) => get(p[1]!))).toFixed(2)} same=${both.filter((p) => get(p[0]) === get(p[1]!)).length}/${both.length}`; }
    console.log(`${name} ${k}: n=${x.length} most alike ${(100 * most / x.length).toFixed(0)}% (${(bin / 10).toFixed(1)}..) quarters ${[0, 0.25, 0.5, 0.75, 1].map((q) => s[Math.round(q * (s.length - 1))].toFixed(2)).join(' ')}${again}`);
  }
};
table('all', rows);
table('with a way', rows.filter((r) => r.from !== 'none'));
table('without', rows.filter((r) => r.from === 'none'));
