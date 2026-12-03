// Every scene under examples, tests/fixtures and proof that needs no backend, with its input where it has one,
// hashed every 50 ticks over 900.   node corpus.ts [ROOT]   (ROOT: the engine tree, default /home/user/kiln)
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const ROOT = process.argv[2] ?? '/home/user/kiln';
const { parseInput, hash, step } = await import(`${ROOT}/src/sim.ts`);
const { parseScene } = await import(`${ROOT}/src/scene.ts`);
await import(`${ROOT}/src/round.ts`);
await import(`${ROOT}/src/rules.ts`);
await import(`${ROOT}/src/nav.ts`);

const corpus: string[] = [];
for (const dir of ['examples', 'tests/fixtures', 'proof/lite', 'proof/standard']) {
  const at = `/home/user/kiln/${dir}`;
  if (!existsSync(at)) continue;
  for (const f of (readdirSync(at, { recursive: true }) as string[]).sort()) {
    if (!f.endsWith('.kiln')) continue;
    const file = `${at}/${f}`, text = readFileSync(file, 'utf8');
    if (/physics=|^\s*use\s/m.test(text)) continue;
    try {
      const w = parseScene(text, file).world;
      const inp = file.replace(/\.kiln$/, '.input');
      const script = existsSync(inp) ? parseInput(readFileSync(inp, 'utf8')) : undefined;
      let h = '';
      for (let i = 0; i < 900; i++) { step(w, script); if (i % 50 === 49) h += hash(w).slice(0, 4); }
      corpus.push(`${dir}/${f} ${hash(w)} ${h}`);
    } catch (e) { corpus.push(`${dir}/${f} ERR ${(e as Error).message.slice(0, 60)}`); }
  }
}
console.log(corpus.join('\n'));
