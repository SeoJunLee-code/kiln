// The third sealed set, opened with bench/sealgame.ts, as folders the engine can be handed; the answers as plain JSON.
//   node lab/sentence-review/open3.ts DIR/games.json.br.b64 OUT          OUT/e01 .. OUT/e40, one game each
//   node lab/sentence-review/open3.ts DIR/answers.json.br.b64 OUT.json   after the one run only
//   node lab/sentence-review/open3.ts lab/sentence-review/results/third/games.json OUT   the same, now that it is open
// Nothing in the first file says which games are wrong.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';

const [from, to] = process.argv.slice(2);
if (!to) { console.error('usage: open3.ts FILE.json.br.b64 OUT'); process.exit(2); }
const text = from.endsWith('.json') ? readFileSync(from, 'utf8') : brotliDecompressSync(Buffer.from(readFileSync(from, 'utf8'), 'base64')).toString('utf8'), all = JSON.parse(text);
if (all.boards) {
  for (const [id, files] of Object.entries(all.boards as Record<string, Record<string, string>>)) { mkdirSync(join(to, id), { recursive: true }); for (const [f, t] of Object.entries(files)) writeFileSync(join(to, id, f), t); }
  console.log(`${Object.keys(all.boards).length} games in ${to}`);
} else { writeFileSync(to, text); console.log(`${Object.keys(all).length} answers in ${to}`); }
