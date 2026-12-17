// Runs `solve` on every example from nothing (its recorded input is not read) and prints
// one table row per example: solved or not, the tick of the win, the states searched and the
// time on this machine. The README's solve table is this output; run it again after a change
// to solve and paste what it says, with the machine it ran on.
//   node scripts/solveall.ts              every example, the default budget (45 s each)
//   node scripts/solveall.ts cave maze    only these
//   node scripts/solveall.ts --budget 10  seconds per example
//   node scripts/solveall.ts --threads 4  as `solve --threads 4` (the input and states do not depend on it)
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cpus } from 'node:os';
import { command } from '../src/commands.ts';

const dir = fileURLToPath(new URL('../examples/', import.meta.url));
const args = process.argv.slice(2);
const at = args.indexOf('--budget');
const budget = at >= 0 ? Number(args.splice(at, 2)[1]) : undefined;
const th = args.indexOf('--threads');
const threads = th >= 0 ? Number(args.splice(th, 2)[1]) : undefined;
const only = new Set(args);
const names = readdirSync(dir)
  .filter((f) => f.endsWith('.kiln'))
  .map((f) => f.slice(0, -5))
  .filter((n) => only.size === 0 || only.has(n))
  .sort();

console.log(`solve on ${names.length} examples; node ${process.version}, ${cpus().length} cores (${cpus()[0]?.model ?? '?'})`);
console.log('');
console.log('| Example | Solved | Tick | States | Seconds | Last line |');
console.log('|---|---|---|---|---|---|');
let solved = 0;
for (const name of names) {
  const t0 = performance.now();
  const r = await command('solve', { file: dir + name + '.kiln', ...(budget ? { budget } : {}), ...(threads ? { threads } : {}) });
  const s = ((performance.now() - t0) / 1000).toFixed(1);
  const last = r.text.trim().split('\n').at(-1) ?? '';
  const won = /^ok solved tick=(\d+) states=(\d+)/.exec(last);
  if (won) solved++;
  const said = last.replace(/\|/g, '\\|').slice(0, 120);
  console.log(`| ${name} | ${won ? 'yes' : 'no'} | ${won?.[1] ?? ''} | ${won?.[2] ?? ''} | ${s} | ${won ? '' : said} |`);
}
console.log('');
console.log(`${solved} of ${names.length} solved`);
