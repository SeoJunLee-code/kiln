// node tx.ts ROOT SCENE runs "sub,leakC,leakJ"... : time per tick of EXP settings and PhysX recommended/default, taken in turn; ticks with all awake
import { execFileSync } from 'node:child_process'; import { writeFileSync } from 'node:fs';
const [root, id, runs, ...V] = process.argv.slice(2), deps = '/opt/w/e/bench/physversus/.deps', B = '/home/user/kiln/bench/physversus/';
const { sceneOf, plain, dynamics } = await import(B + 'scenes.ts'); const s = sceneOf(id), n = dynamics(s).length; writeFileSync(`${deps}/${id}.txt`, plain(s));
const env = { ...process.env, KILN_PHYS_THREADS: '1' }, o = { encoding: 'utf8' as const, maxBuffer: 1 << 28 };
const kiln = (v: string) => (): any => JSON.parse(execFileSync(process.execPath, [root + '/bench/physversus/kiln.ts', id, 'box3d', 'time'], { ...o, env: { ...env, EXP: v } }));
const px = (...a: any[]) => (): any => { const [ms, awake] = execFileSync(`${deps}/physx`, [`${deps}/${id}.txt`, ...a.map(String), '1'], o).trim().split('\n').map((l) => l.trim().split(' ').map(Number)); return { ms, awake, solver: ms }; };
const S: [string, () => any][] = [...V.map((v): [string, () => any] => ['kiln ' + v, kiln(v)]), ...(process.env.NOPX ? [] : [['physx default', px('pgs', 6, 1, 1, 0)], ['physx recommended', px('tgs', 6, 1, 4, 0)]] as [string, () => any][])];
const got: any[][] = S.map(() => []);
for (let r = 0; r < +runs; r++) for (let i = 0; i < S.length; i++) { const k = (i + r) % S.length; got[k].push(S[k][1]()); }
let to = 1e9; for (const g of got) for (const x of g) { const a = x.awake.findIndex((v: number, i: number) => i > 0 && v < n); if (a > 0) to = Math.min(to, a); to = Math.min(to, x.ms.length); }
const q = (m: number[], p: number): number => { const a = m.slice(1, to).sort((x, y) => x - y); return a[Math.ceil(p * a.length) - 1]; }, mid = (a: number[]): string => { a.sort((x, y) => x - y); return `${a[a.length >> 1].toFixed(2)} (${a[0].toFixed(2)}-${a.at(-1)!.toFixed(2)})`; };
console.log(`${id}: ticks 1..${to}, ms`);
S.forEach(([name], i) => console.log(name.padEnd(20), 'solver p50', mid(got[i].map((x) => q(x.solver, .5))), ' p95', mid(got[i].map((x) => q(x.solver, .95))), ' tick p95', mid(got[i].map((x) => q(x.ms, .95)))));
