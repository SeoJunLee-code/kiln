// What held the cores during each slow tick: node lab/safari/off.ts SAMPLES RUNLOG
import { readFileSync } from 'node:fs';
const on = readFileSync(process.argv[2], 'utf8').split('\n').map((l) => l.match(/^(\d+) (\d+) (\d+) (\d+) (.*)$/)).filter((m) => m).map((m) => ({ t: +m![1], tid: m![3], pri: +m![4], who: m![5] })).sort((a, b) => a.t - b.t);
console.log(`${on.length} samples`);
let arm = ''; const lines = readFileSync(process.argv[3], 'utf8').split('\n');
const table = (a: number, b: number): string => { const by: Record<string, number> = {}; let n = 0; for (const s of on) if (s.t >= a && s.t < b) { const k = s.pri === 0 ? 'idle' : s.who.includes('WebContent') ? `page t${s.tid}/${s.pri}` : `${s.who}/${s.pri}`; by[k] = (by[k] ?? 0) + 1; n++; } return Object.entries(by).sort((x, y) => y[1] - x[1]).slice(0, 9).map(([k, v]) => `${k} ${(3 * v / n).toFixed(2)}`).join(', '); };
for (const l of lines) {
  if (/^(ok|BAD)/.test(l)) arm = l.split(' threads')[0]!;
  const m = l.match(/^\s+(\d+) tick (\d+): (\S+) \(near (\S+)\) on (\d)/); if (!m || +m[3]! - +m[4]! < 22) continue;
  const t = +m[1]!, d = +m[3]!;
  console.log(`${arm} tick ${m[2]} ${d} ms (near ${m[4]}) on ${m[5]}, cores held: ${table(t, t + d)} || 200 ms before: ${table(t - 200, t)}`);
}
