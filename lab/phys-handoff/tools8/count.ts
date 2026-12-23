// how many casts, touching, read etc. a tick of review-536b/time.ts scene, per checkout; and where JS time goes with --cpu-prof
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs';
const [on, sc, ...dirs] = process.argv.slice(2); const src = readFileSync(process.env.S + '/rv/lab/review-536b/time.ts', 'utf8');
const body = src.slice(src.indexOf('let s = 5;'), src.indexOf('const text = make()')).replace(/const K = await[^\n]*\n/, '');
const make = new Function('on', 'sc', 'deep', 'z', body.replace(/\(\{ lifts40/, '({ lifts40').replace(/ as any/g, '').replace(/: (number|string)(?=[ ,)=])/g, '').replace(/\(\): (string|number) =>/g, '() =>').replace(/: string =>/g, '=>') + '; return make();');
for (const d of dirs) {
  const R = pathToFileURL(resolve(d) + '/').href, k = { ...await import(R + 'src/scene.ts'), ...await import(R + 'src/sim.ts'), ...await import(R + 'src/physics.ts') }; await k.loadBackend(on);
  const deep = on === 'box3d', text = make(on, sc, deep, (v: number) => deep ? ` ${+v.toFixed(3)}` : ''); const w = k.parseScene(text).world; k.step(w);
  const lw = w.link.world, n: Record<string, number> = {}; if (!process.env.PROF) for (const m of ['cast', 'touching', 'read', 'push', 'mass', 'near', 'moveKinematic', 'hold', 'asleep']) if (typeof lw[m] === 'function') { const f = lw[m].bind(lw); lw[m] = (...a: any[]) => { n[m] = (n[m] ?? 0) + 1; return f(...a); }; }
  const N = Number(process.env.PROF ?? 600); for (let t = 0; t < N; t++) k.step(w);
  console.log(d.split('/').pop(), on, sc, Object.entries(n).map(([m, c]) => `${m} ${(c / N).toFixed(1)}`).join('  '));
}
