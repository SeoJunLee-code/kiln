// Break a game of bench/page/new one line at a time, by the rule of bench/versus3/plant.ts. Of the breaks a player would see against the request
// (blind.ts), how many do the game's own checks notice?   node bench/page/new/plant.ts GAME DIR [N] [CHECKOUT]
// CHECKOUT: another checkout of Kiln whose judge is asked about the same breaks.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng } from '../../../scripts/ttvg.ts';
import { backendOf } from '../../../src/page/build.ts';
import { judge as here } from '../../../src/page/judge.ts';
import { ready } from '../../../src/page/words.ts';
import { defects } from '../../versus3/plant.ts';
import { blind } from './blind.ts';

const [game, dir, count = '12', beside] = process.argv.slice(2), src = readFileSync(join(dir, 'game.js'), 'utf8'), n = backendOf(src), backend = n ? (await import(`../../../backends/${n}/index.ts`)).default : undefined;
const other = beside ? (await import(join(beside, 'src/page/judge.ts'))).judge as typeof here : undefined;
const wrong = (s: string, judge = here): string[] => { const j = judge(s, backend, 60000); return j.broken ? [j.broken.why] : [...j.checks, ...j.own].filter((c) => !c.ok && !c.note).map((c) => `${c.name}: ${c.why}`); };
const r = ready(src, false), end = src.slice(0, r.words[r.shape.checks[0][0]].at).split('\n').length;
console.log(`${game} as it is: ${wrong(src).join('; ') || 'nothing wrong found'}`);
const lines = [...Map.groupBy(defects('game.js', src, 'kiln').filter((d) => d.line < end), (d) => d.line).values()], next = rng(`new ${game}`); let broke = 0, caught = 0, tried = 0, theirs = 0;
while (tried < Number(count) && lines.length) {
  const l = lines.splice(Math.floor(next() * lines.length), 1)[0], d = l[Math.floor(next() * l.length)], text = src.split('\n'); text[d.line - 1] = d.to; const s = text.join('\n'); tried++;
  const mine = wrong(s); let b; try { b = await blind(game, s, true); } catch (e) { b = { not: [['it runs', String(e)]] }; }
  // A checker that ran out of time has found nothing.
  b.not = b.not.filter(([, why]) => !why.startsWith('Late'));
  if (!b.not.length) { if (!mine.length) console.log(`  ${game} seen by neither ${d.line}: ${d.from.trim().slice(0, 90)} => ${d.to.trim().slice(0, 90)}`); continue; }
  broke++; if (other && wrong(s, other).length) theirs++; if (mine.length) caught++; else console.log(`  ${game} MISSED ${d.line}: ${d.from.trim().slice(0, 120)} => ${d.to.trim().slice(0, 120)}\n      ${b.not[0].join(': ').slice(0, 200)}`);
}
console.log(`${game} of ${tried} breaks ${broke} are against the request, ${caught} of those noticed${other ? `, ${theirs} by the other checkout` : ''}`);
