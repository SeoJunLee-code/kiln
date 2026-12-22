// Where the slowest ticks of a falling heap are: early on (threads waking, memory growing, code warming up) or at any time.
//   node bench/physversus/slow.ts [SCENE] [RUNS]      Kiln 2D and native Box2D 3.2, 1 and 4 threads
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { plain, sceneOf } from './scenes.ts';
const [id = 'flat1000', runs = '10'] = process.argv.slice(2), here = fileURLToPath(new URL('.', import.meta.url)), file = `${here}.deps/${id}.txt`;
writeFileSync(file, plain(sceneOf(id)));
const SIDES: [string, (th: string) => number[]][] = [
  ['Kiln 2D', (th) => JSON.parse(execFileSync(process.execPath, [`${here}kiln.ts`, id, 'box2d', 'time'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, KILN_PHYS_THREADS: th } })).ms],
  ['Box2D 3.2', (th) => execFileSync(`${here}.deps/box2d3-run`, [file, '4', th], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')[0].trim().split(' ').map(Number)],
];
const mid = (a: number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1], f = (x: number): string => x.toPrecision(3);
console.log(`| ${id}, ${runs} runs in turn, middle value, ms | tick 1 | slowest of 2-20 | of 21-60 | of 61-300 | middle tick | which tick was slowest after the first |\n|---|---:|---:|---:|---:|---:|---|`);
const got = SIDES.flatMap(([n, go]) => ['1', '4'].map((th) => ({ name: `${n}, ${th} thread${th === '1' ? '' : 's'}`, go: () => go(th), all: [] as number[][] })));
for (let r = 0; r < Number(runs); r++) for (let k = 0; k < got.length; k++) { const g = got[(k + r) % got.length]; g.all.push(g.go()); }
for (const g of got) {
  const top = (a: number, b: number): string => f(mid(g.all.map((ms) => Math.max(...ms.slice(a - 1, b)))));
  console.log(`| ${g.name} | ${f(mid(g.all.map((ms) => ms[0])))} | ${top(2, 20)} | ${top(21, 60)} | ${top(61, 300)} | ${f(mid(g.all.map(mid)))} | ${g.all.map((ms) => { const m = Math.max(...ms.slice(1)); return `${ms.indexOf(m, 1) + 1} (${f(m)})`; }).join(' ')} |`);
}
