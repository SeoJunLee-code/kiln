// Compare two folders of PNGs pixel for pixel (no tolerance): node same.ts A B
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare, decodePng } from '/home/user/kiln/src/png.ts';

const [a, b] = process.argv.slice(2);
let differ = 0;
for (const f of readdirSync(a).filter((x) => x.endsWith('.png')).sort()) {
  const d = compare(decodePng(readFileSync(join(a, f))), decodePng(readFileSync(join(b, f))), 0);
  const same = d.sameSize && d.changed === 0;
  if (!same) differ++;
  console.log(`${same ? 'same  ' : 'DIFFER'} ${f}${same ? '' : ` changed=${(d.changed * 100).toFixed(4)}% worst=${d.worst}`}`);
}
console.log(`${differ} differ`);
