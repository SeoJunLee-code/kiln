// Is the ruler right? It must read next to nothing from the written-down answers, and see each answer that is bent a little.
//   node bench/physversus/check.ts
import { measure, truth } from './ruler.ts';
import { SCENES } from './scenes.ts';

let bad = 0;
const say = (ok: boolean, what: string): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const LIMIT = 0.35; // of each figure's own unit: %, mm, degrees
for (const id of Object.keys(SCENES)) {
  const e = measure(SCENES[id](), truth(id));
  for (const [k, v] of Object.entries(e)) say(v <= LIMIT, `${id}: the right answer reads ${v.toPrecision(3)} (${k})`);
}
const BENT: [string, Parameters<typeof truth>[1], string, number][] = [
  ['slope', { mu: 0.55 }, 'lets go, degrees off', 1], ['slope', { mu: 0.45 }, 'lets go, degrees off', 1], ['slope', { mu: 0.51 }, 'pull at 35 degrees, %', 3], ['slope', { g: 9.8 }, 'pull at 45 degrees, %', 1.5],
  ['bounce', { e: 0.98 }, 'first rebound at e=1, % of the fall', 3], ['bounce', { e: 0.98 }, 'first rebound at e=0.8, % of the fall', 2],
  // 0.2% less gravity: 0.1% longer swings, 0.01 s late after 10 s, at most 157 degrees/s: 1.57 degrees at the very most.
  ['pendulum', { g: 9.98 }, 'angle after 10 s, degrees', 1.2], ['pendulum', { gap: 0.002 }, 'pin open, mm', 1.9],
  ['chain', { gap: 0.002 }, 'joint open at worst, mm', 1.9], ['tower', { sink: 0.0005 }, 'top sunk, mm', 4.9], ['tower50', { sink: 0.0001 }, 'top sunk, mm', 4.9], ['pyramid', { sink: 0.001 }, 'top sunk, mm', 0.99], ['rest', { creep: 1e-6 }, 'crept from minute 1 to 10, mm', 0.53], ['motor', { motor: 0.98 }, 'speed kept in the last second, %', 1.9],
  ['motor', { motor: 0.98 }, 'speed at 0.5 s, %', 1.9], ['limit', { past: 0.5 }, 'past the stop at worst, degrees', 0.49], ['cart', { motor: 0.99 }, 'speed from 2 to 10 s, %', 0.99], ['cart', { gap: 0.002 }, 'wheel pin open at worst, mm', 1.9], ['platform', { slip: 1.02 }, 'second slip off by, mm', 30], ['platform', { slip: 1.02 }, 'first slip off by, mm', 7],
  ['lift', { sink: 0.002 }, 'the same in the last second, mm', 1.9], ['doll', { gap: 0.002 }, 'joint open at worst, mm', 1.9], ['rope', { gap: 0.002 }, '1 m/s: longer in the worst 5% of ticks, mm', 1.9], ['spring', { period: 1.01 }, 'period, %', 0.9], ['bullet', { pass: true }, 'balls through the wall', 12],
];
for (const [id, how, key, least] of BENT) { const v = measure(SCENES[id](), truth(id, how))[key]; say(v >= least, `${id} bent by ${JSON.stringify(how)} reads ${v.toPrecision(3)} (${key}), at least ${least}`); }
console.log(bad ? `fail ${bad}` : 'ok ruler');
process.exit(bad ? 1 : 0);
