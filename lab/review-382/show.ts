// One checkout's failures a cell: node lab/review-382/show.ts F
import { readFileSync } from 'node:fs';
for (const [cell, c] of Object.entries(JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Record<string, Record<string, (number | boolean)[]>>)) {
  console.log(`${cell} [${Object.values(c)[0]!.length}] ${Object.entries(c).map(([k, x]) => (typeof x[0] === 'boolean' ? `${k} ${x.filter(Boolean).length}` : `${k}~${(x as number[]).slice().sort((a, b) => a - b)[x.length >> 1]}`)).join('  ')}`);
}
