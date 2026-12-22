// One writeFileSync at a time, 200 of them 250 ms apart: how many are told of again more than 8 ms after the last notice
// (src/serve.ts tells after 8 ms of quiet), beside BUSY processes that never rest.
import { spawn } from 'node:child_process';
import { mkdtempSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const busy = Number(process.argv[2]), kids = Array.from({ length: busy }, () => spawn(process.execPath, ['-e', 'for(;;);']));
const dir = mkdtempSync(join(tmpdir(), 'notices-')), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let seen = [];
const w = watch(dir, { recursive: true }, (_, name) => seen.push(performance.now()));
await wait(500);
let twice = 0, none = 0; const first = [], late = [];
for (let i = 0; i < 200; i++) {
  seen = []; const t = performance.now();
  writeFileSync(join(dir, i % 2 ? 'a.kiln' : 'b.ts'), `x ${i}\n`.repeat(200));
  await wait(250);
  if (!seen.length) { none++; continue; }
  first.push(seen[0] - t);
  const gaps = seen.map((s, k) => k ? s - seen[k - 1] : 0).filter((g) => g > 8);
  if (gaps.length) { twice++; late.push(Math.round(Math.max(...gaps))); }
}
const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
console.log(`RESULT ${process.platform} busy=${busy}: of 200 saves told of twice (over 8 ms apart) ${twice}, never within 250 ms ${none}; first notice after ${mid(first)?.toFixed(1)} ms (middle), ${Math.max(...first).toFixed(0)} (most); gaps ${late.sort((a, b) => a - b).join(' ')}`);
w.close(); for (const k of kids) k.kill();
