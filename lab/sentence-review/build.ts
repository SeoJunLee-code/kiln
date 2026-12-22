// The sealed games as folders the engine can be handed, and the list answer.ts reads.
//   node lab/sentence-review/build.ts CASES.json OUT_DIR
// CASES.json (sealed: wrong-games.sealed, opened with bench/sealgame.ts) has the right games once and, for every case, the files that differ.
// A case's folder has a name that says nothing, and nothing in it says which kind it is.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

const [from, to] = process.argv.slice(2);
if (!to) { console.error('usage: build.ts CASES.json|CASES.json.gz.b64 OUT_DIR'); process.exit(2); }
const raw = readFileSync(from, 'utf8'), all = JSON.parse(raw[0] === '{' ? raw : gunzipSync(Buffer.from(raw, 'base64')).toString('utf8')), out = resolve(to);
const list = all.cases.map((c: any) => {
  const dir = join(out, c.id); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries({ ...all.games[c.game], ...c.changed })) writeFileSync(join(dir, f), text as string);
  return { id: c.id, dir, truth: c.truth, kind: c.kind, ...(c.at ? { at: c.at } : {}), ...(c.was ? { was: c.was } : {}) };
});
writeFileSync(join(out, 'cases.json'), JSON.stringify(list, null, 1) + '\n');
console.log(`${list.length} games in ${out}, and cases.json for answer.ts`);
