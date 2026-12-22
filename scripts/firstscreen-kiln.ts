// First screens of Kiln games, for scripts/firstscreen.ts: tick 60 with no input (NAME.png) and half a second on (NAME2.png).
//
//   node scripts/firstscreen-kiln.ts OUTDIR LIST [i/n]     LIST: a line each, NAME SCENE; i/n: every n-th from i
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../src/chrome.ts';
import { GPU_SWITCHES, look } from '../src/look.ts';

const [out, list, part = '0/1'] = process.argv.slice(2);
if (!out || !list) { console.log('usage: node scripts/firstscreen-kiln.ts OUTDIR LIST [i/n]'); process.exit(2); }
const [i, n] = part.split('/').map(Number);
mkdirSync(out, { recursive: true });
const browser = await launch({ args: GPU_SWITCHES });
try {
  // A game's script defines its components for the whole process: two games that name one alike go in two parts.
  for (const line of readFileSync(list, 'utf8').trim().split('\n').filter((_, k) => k % n === i)) {
    const [name, scene] = line.split(' ');
    for (const [tick, tail] of [[60, ''], [90, '2']] as const) writeFileSync(join(out, `${name}${tail}.png`), (await look(scene, { tick, browser, closePage: true, width: 1100, height: 600 })).png);
    console.log(`ok ${name}`);
  }
} finally { await browser.close(); }
