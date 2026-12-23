// What ran while a WebContent thread was kept off its core for over 20 ms though it could run (off.d's file; the state it left in, 2: runnable).
import { readFileSync } from 'node:fs';
const on: [number, string, string][] = [], off: number[][] = [];
for (const l of readFileSync(process.argv[2], 'utf8').split('\n')) { const p = l.split(' '); if (p[0] === 'ON') on.push([+p[1], `${p.slice(3, -2).join(' ')} pri ${p.at(-1)}`, p.at(-2)!]); else if (p[0] === 'OFF') off.push(p.slice(1).map(Number)); }
const states: Record<string, number> = {}; for (const o of off) states[o[3]] = (states[o[3]] ?? 0) + 1;
console.log(`${on.length} samples, ${off.length} times off over 20 ms, by state left in: ${JSON.stringify(states)}`);
for (const [end, tid, ms, st, pri] of off.filter((o) => o[3] === 2).sort((a, b) => b[2] - a[2]).slice(0, 40)) {
  const by: Record<string, number> = {}; let n = 0; for (const [t, who, w] of on) if (t <= end && t > end - ms) { by[who + (who.startsWith('com.apple.WebKit.WebC') ? ` t${w}` : '')] = (by[who + (who.startsWith('com.apple.WebKit.WebC') ? ` t${w}` : '')] ?? 0) + 1; n++; }
  console.log(`at ${end} t${tid} pri ${pri} off ${ms} ms (state ${st}); on the cores: ${Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, v]) => `${k} ${Math.round(100 * v / n * 3)}%`).join(', ')}`);
}
