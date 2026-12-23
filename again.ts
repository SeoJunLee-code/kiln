// The first food right before the snake, a hundred times on a busy machine.
import { breakIt } from './bench/versus3/broken.ts';
import { score } from './bench/versus3/score.ts';
const c = breakIt({ game: 'snake', way: 'web', file: 'rules.js', from: '  feed(g, random);\n  return g;', to: '  g.food = [11, 6];\n  return g;', breaks: 5, says: '' }); let bad = 0;
for (let i = 0; i < 100; i++) for (const k of (await score('snake', 'web', c.dir, { only: [2, 5] })).checks) if (k.v !== 'pass') { bad++; console.log(`WRONG ${i} ${k.n} ${k.v} ${k.why}`); }
c.drop(); console.log(`ahead: ${bad} of 200 checks called wrong as they should be 0`); process.exitCode = bad ? 1 : 0;
