// Runs every example (and starter template scene) with its recorded input and compares the final state hash with
// examples/HASHES. CI runs this on Linux, macOS and Windows, so a hash that differs
// between machines shows up as a failure. It also runs `gen` on each rules module in
// examples/gen/ and compares what it says with NAME.won beside it (ROADMAP N9): the seeds
// won and the input that wins each must be the same on every machine.
//   node scripts/hashes.ts           print current hashes
//   node scripts/hashes.ts --check   compare with examples/HASHES (exit 1 on mismatch)
//   node scripts/hashes.ts --write   update examples/HASHES after an intended change
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gen } from '../src/gen.ts';
import { loadMods } from '../src/load.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { run } from '../src/run.ts';

const dir = fileURLToPath(new URL('../examples/', import.meta.url));
// The starter templates' scenes too (templates/NAME/, `kiln new DIR --from NAME`), named from examples/.
const templates = fileURLToPath(new URL('../templates/', import.meta.url));
const scenes = [
  ...readdirSync(dir).filter((x) => x.endsWith('.kiln')).sort().map((f) => [dir, f, f]),
  ...readdirSync(templates).sort().flatMap((t) => readdirSync(templates + t).filter((x) => x.endsWith('.kiln')).sort().map((f) => [`${templates}${t}/`, f, `../templates/${t}/${f}`])),
];
const lines: string[] = [];
for (const [at, f, shown] of scenes) {
  const scene = readFileSync(at + f, 'utf8');
  const inputFile = at + f.replace(/\.kiln$/, '.input');
  const input = existsSync(inputFile) ? readFileSync(inputFile, 'utf8') : undefined;
  await loadBackend(physicsOf(scene), at + f, scene);
  const r = run(scene, { input, file: f, mods: await loadMods(scene, at + f) });
  lines.push(`${shown} tick=${r.world.tick} hash=${r.hash} expects=${r.ok ? 'pass' : 'FAIL'}`);
}
const now = lines.join('\n') + '\n';
const file = dir + 'HASHES';
const mode = process.argv[2];

if (mode === '--write') writeFileSync(file, now);
process.stdout.write(now);
if (mode === '--check') {
  const want = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (want !== now) {
    console.log(`E K900 hashes differ from examples/HASHES. expected:\n${want}`);
    process.exitCode = 1;
  } else console.log('ok hashes match');
}
if (lines.some((l) => l.endsWith('FAIL'))) process.exitCode = 1;

const genDir = dir + 'gen/';
for (const f of existsSync(genDir) ? readdirSync(genDir).filter((x) => x.endsWith('.ts')).sort() : []) {
  const g = await gen(genDir + f), won = genDir + f.replace(/\.ts$/, '.won');
  if (mode === '--write' && g.code === 0) writeFileSync(won, g.text);
  const same = existsSync(won) && readFileSync(won, 'utf8').replace(/\r\n/g, '\n') === g.text;
  console.log(`gen ${f} ${g.text.trimEnd().split('\n').at(-1)} record=${same ? 'match' : 'DIFFERS'}`);
  if (g.code !== 0 || (mode === '--check' && !same)) {
    if (!same) console.log(`E K900 gen ${f} differs from gen/${f.replace(/\.ts$/, '.won')}. now:\n${g.text}`);
    process.exitCode = 1;
  }
}
