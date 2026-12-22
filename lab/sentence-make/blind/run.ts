// Every sentence of a blind set through the command's own answer, once, as an agent would get it.
//   node lab/sentence-make/blind/run.ts 2 [--games DIR]    writes 2-answers.txt beside the set
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answer } from '../answer.ts';
import { counted } from '../read.ts';

const set = process.argv[2], i = process.argv.indexOf('--games'), games = i > 0 ? process.argv[i + 1] : join(tmpdir(), `kiln-blind-${set}`);
const list = JSON.parse(readFileSync(new URL(`./${set}.json`, import.meta.url), 'utf8')) as { s: string }[], n = { ok: 0, part: 0, fail: 0, refused: 0 }, words = { all: 0, missed: 0 };
const out = list.map((x, k) => {
  const a = answer(x.s, join(games, String(k + 1))), last = a.text.trim().split('\n').at(-1)!, is = !a.dir ? 'refused' : /^ok/.test(last) ? 'ok' : /^part/.test(last) ? 'part' : 'fail';
  n[is]++; words.all += counted(x.s).length; words.missed += a.dir ? +(/^sentence open: (\d+) of/m.exec(a.text)?.[1] ?? 0) : counted(x.s).length;
  return `## ${k + 1} ${is}\n${x.s}\n${a.text.replaceAll(join(games, String(k + 1)), `GAME ${k + 1}`).replace(/\d+\.\d ms/g, '- ms')}`;
});
const sum = `ok ${n.ok}, part ${n.part}, no input ${n.fail}, refused ${n.refused}; words not understood ${words.missed} of ${words.all}`;
writeFileSync(new URL(`./${set}-answers.txt`, import.meta.url), `${sum}\n\n${out.join('\n')}`);
console.log(sum, games);
