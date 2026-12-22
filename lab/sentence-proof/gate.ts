// How far the gate gets on sentences alone, before any game: for each, whether a pass is still
// possible. A sentence with a word in no line of the table can end only `open` or `fail`.
//   node lab/sentence-proof/gate.ts SENTENCES.txt|.json
import { readFileSync } from 'node:fs';
import { read } from './reading/read.ts';
import { uncovered } from './claims.ts';
import { isFunction } from './words.ts';
const text = readFileSync(process.argv[2], 'utf8'), list: string[] = process.argv[2].endsWith('.json') ? JSON.parse(text).map((x: { s: string }) => x.s) : text.split('\n').filter(Boolean);
let can = 0;
list.forEach((s, i) => {
  const t = read(s), miss = t.ok ? [...t.unread.map((u) => t.text.slice(...u.at)), ...uncovered(t, isFunction).map((c) => t.text.slice(...c.at!))] : ['not a game'];
  if (!miss.length) can++;
  console.log(`${String(i + 1).padStart(2)} ${miss.length ? `open  ${miss.join(', ')}` : 'can pass'}`);
});
console.log(`can pass: ${can} of ${list.length}`);
