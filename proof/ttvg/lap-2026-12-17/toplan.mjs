// node toplan.mjs RACE.input OUT.json [offsetMs] [endMs] [every] [--title]
// Converts a kiln input (TICK KEY down|up, 60 Hz, race-scene ticks) into a trial plan.
// --title: press Enter at 200 ms on the title, race keys start at offsetMs.
import { readFileSync, writeFileSync } from 'node:fs';
const [inp, out, off = '0', end = '40000', every = '500'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const title = process.argv.includes('--title');
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', enter: 'Enter', space: 'Space' };
const events = [];
if (title) events.push({ t: 200, press: 'Enter' });
for (const line of readFileSync(inp, 'utf8').split('\n')) {
  const m = /^(\d+)\s+(\w+)\s+(down|up)/.exec(line.trim());
  if (!m) { if (/^scene/.test(line.trim()) && events.length > (title ? 1 : 0)) break; continue; }
  const t = Math.floor(+off + (+m[1] * 1000) / 60);
  events.push({ t, [m[3]]: KEY[m[2]] });
}
writeFileSync(out, JSON.stringify({ end: +end, shots: [], every: +every, events }, null, 0));
console.log(`${events.length} events -> ${out}`);
