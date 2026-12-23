// The tick times of a scene of lab/review-555/cost.ts (branch claude/review-physics-9), with less noise: the scene goes the same way each time, so it is run
// `--again` times in this process and of each tick the shortest counts. Prints the first tick, the middle one, the 95% one and the mean, in ms.
//   node lab/tile-mesh/ticks.ts COST.ts --root DIR --scene small3 [--again 4] [--seed 7] [--ticks 240] [--heroes N]
import { readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { pathToFileURL } from 'node:url';
const src = readFileSync(process.argv[2]!, 'utf8'), arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
let head = src.slice(0, src.indexOf('{ const w = parseScene(make(true))'));
const heroes = arg('--heroes', ''); if (heroes) head = head.replace('const make = ', `const HEROES = ${+heroes}; const make = `).replace(' as any)[scene]; let t', ' as any)[scene].map((v: number, i: number) => (i === 1 ? HEROES : v)); let t');
const f = `${tmpdir()}/kiln-ticks-${process.pid}.ts`;
writeFileSync(f, `${head}
const again = +arg('--again', '4'), best = new Float64Array(T + 1).fill(1e9), from = s, text = (s = from, make(false));
for (let k = 0; k < again; k++) { s = from; const w = parseScene(text).world, keys = parseInput(Array.from({ length: 8 }, (_, i) => \`\${20 + i * 30} \${i % 2 ? 'left' : 'right'} down\\n\${45 + i * 30} \${i % 2 ? 'left' : 'right'} up\\n\`).join('')); for (let i = 0; i <= T; i++) { const t0 = performance.now(); step(w, keys); best[i] = Math.min(best[i]!, performance.now() - t0); } freeLink(w); }
const a = [...best.subarray(1)].sort((x, y) => x - y); console.log(JSON.stringify({ first: best[0], p50: a[T >> 1], p95: a[Math.floor(T * 0.95)], mean: a.reduce((x, y) => x + y, 0) / T })); process.exit(0);`);
await import(pathToFileURL(f).href);
