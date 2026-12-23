// node q.ts box3d|box2d name=ROOT ... : every scene of physversus on Kiln checkouts side by side; * where the last is worse than the first by over 0.02 and 2%
import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
const ex = promisify(execFile), [phys, ...vs] = process.argv.slice(2), V = vs.map((v) => v.split('=') as [string, string]), B = '/home/user/kiln/bench/physversus/';
const { measure } = await import(B + 'ruler.ts'), { SCENES, sceneOf } = await import(B + 'scenes.ts'), flat = phys === 'box2d';
const ids = (process.env.SC?.split(',') ?? Object.keys(SCENES)).filter((id) => !flat || !SCENES[id]().space), jobs: [string, string, number][] = [];
for (const id of ids) { const r = SCENES[id]().runs; for (const x of r ? Array.from({ length: r }, (_, k) => `${id}@${k}`) : [id]) V.forEach((_, i) => jobs.push([id, x, i])); }
const got: Record<string, any[][]> = {}; let n = 0;
await Promise.all([0, 1, 2, 3].map(async () => { while (n < jobs.length) { const [id, x, i] = jobs[n++]; const { stdout } = await ex(process.execPath, [V[i][1] + '/bench/physversus/kiln.ts', x, phys], { maxBuffer: 1 << 30 }); ((got[id] ??= V.map(() => []))[i]).push(measure(sceneOf(x), JSON.parse(stdout), flat)); } }));
console.log('scene: error'.padEnd(64) + V.map(([v]) => v.padStart(10)).join(''));
for (const id of ids) for (const k of Object.keys(got[id][0][0])) { const m = got[id].map((a) => a.map((e) => e[k]).sort((x, y) => x - y)[a.length >> 1]); const a = m[0], b = m.at(-1); console.log(`${id}: ${k}`.slice(0, 62).padEnd(64) + m.map((x) => String(+x.toPrecision(3)).padStart(10)).join('') + (b > a + 0.02 && b > a * 1.02 ? ' *' : '')); }
