// The maker's generator (bench/physbench/movergate3.ts --out), several seeds put together and judged by our rule:
//   node lab/review-382/makers.ts OLD1,OLD2,.. NEW1,NEW2,..      (`deep` also over the runs in which main carried to the end)
import { readFileSync } from 'node:fs';
type Out = Record<string, Record<string, (number | boolean)[]>>;
const rd = (l: string): Out => { const o: Out = {}; for (const f of l.split(',')) for (const [c, m] of Object.entries(JSON.parse(readFileSync(f, 'utf8')) as Out)) for (const [k, x] of Object.entries(m)) ((o[c] ??= {})[k] ??= []).push(...x); return o; };
const a = rd(process.argv[2]!), b = rd(process.argv[3]!);
const sign = (o: number, t: number): number => { const n = o + t; let p = 0, l = -n * Math.LN2; for (let k = 0; k <= n; k++) { if (k >= t) p += Math.exp(l); l += Math.log((n - k) / (k + 1)); } return Math.min(1, p); };
for (const c in a) for (const k in a[c]) if (k !== 'carried') for (const kept of k === 'deep' && a[c]!.fell ? [0, 1] : [0]) {
  const x = a[c]![k]!, y = b[c]![k]!, I = x.map((_, i) => i).filter((i) => !kept || !a[c]!.fell![i]), o = I.filter((i) => x[i] && !y[i]).length, t = I.filter((i) => y[i] && !x[i]).length;
  if (o + t) console.log(`${c}: ${k}${kept ? ' (main carried)' : ''}: pairs ${I.length}, main ${I.filter((i) => x[i]).length}, new ${I.filter((i) => y[i]).length}, only main ${o}, only new ${t}, p ${sign(o, t).toFixed(4)}`);
}
