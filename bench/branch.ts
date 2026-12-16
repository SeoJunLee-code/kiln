// What the Time Machine saves (plan 2026-12-16 §8.2): N branches from tick T played by kiln
// branch (the ticks before T once, then each branch from the saved state) against the same N
// ways each held against the trunk by kiln diff's own code (before.ts parting: both runs from
// the start, then both again to the tick they part). Times are this machine's, the best of five.
//   node bench/branch.ts [SCENE] [--at T] [--ticks N] [--branches N]
import { readFileSync } from 'node:fs';
import { branch } from '../src/branch.ts';
import { loadMods } from '../src/load.ts';
import { parting } from '../src/before.ts';

const args = process.argv.slice(2), flag = (k: string, d: number): number => (args.includes(k) ? +args[args.indexOf(k) + 1] : d);
const file = args.find((a) => a.endsWith('.kiln')) ?? 'examples/quest.kiln', text = readFileSync(file, 'utf8'), mods = await loadMods(text, file);
const at = flag('--at', 1500), ticks = flag('--ticks', 300), n = flag('--branches', 16);
const trunk = readFileSync(file.replace(/\.kiln$/, '.input'), 'utf8');
// Branch k: the trunk, then from T one key held for 10 + 10k ticks.
const keys = ['left', 'right', 'up', 'down'];
const ways = Array.from({ length: n }, (_, k) => ({ name: `b${k}`, input: `${at} ${keys[k % 4]} down\n${at + 10 + 10 * k} ${keys[k % 4]} up\n` }));
const best = async (f: () => unknown): Promise<number> => {
  let ms = Infinity;
  for (let i = 0; i < 5; i++) { const t = performance.now(); await f(); ms = Math.min(ms, performance.now() - t); }
  return ms;
};
const tm = await best(() => branch({ text, file, mods, input: trunk, at, ticks, branches: ways }));
const prefix = trunk.split('\n').filter((l) => l && +l.split(' ')[0] < at).join('\n') + '\n';
const whole = await best(async () => {
  for (const w of ways) await parting({ file, text, input: trunk }, { file, text, input: prefix + w.input }, at + ticks);
});
console.log(JSON.stringify({ scene: file, at, ticks, branches: n, branchMs: +tm.toFixed(1), fromStartMs: +whole.toFixed(1), ratio: +(whole / tm).toFixed(2) }));
