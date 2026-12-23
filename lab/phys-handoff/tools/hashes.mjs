// hashes.mjs ROOT PHYS : the hash of every physversus scene, both hash scenes and 3 lots of dolls after 600 ticks
import { readFileSync } from 'node:fs'; const [root, phys] = process.argv.slice(2);
const { parseScene } = await import(root + '/src/scene.ts'), { step, hash } = await import(root + '/src/sim.ts'), { loadBackend } = await import(root + '/src/physics.ts'); await loadBackend(phys);
await import(root + '/src/round.ts'); const { textOf } = await import('/home/user/kiln/bench/physversus/kiln.ts'), S = await import('/home/user/kiln/bench/physversus/scenes.ts'), flat = phys === 'box2d', o = [];
const go = (n, t) => { const w = parseScene(t).world; for (let i = 0; i < 600; i++) step(w); o.push(`${n} ${hash(w)}`); };
for (const s of [...Object.keys(S.SCENES), 'chains800', 'wall820']) { let x; try { x = S.sceneOf(s); } catch { continue; } if (!(flat && x.space)) go(s, textOf(x, phys)); }
if (!flat) { let src = readFileSync('/tmp/h/lab/c1-handoff/wtd.mjs', 'utf8'); src = src.slice(src.indexOf('let t='), src.indexOf('const go=')).replace('process.env.OFF', 'OFF'); const make = new Function('OFF', 'kind', src + ';return t'); for (const k of [0, 60, 120]) go('dolls' + k, make(k, 'dolls')); go('weights', make(0, 'weights')); }
go('file', readFileSync(`/home/user/kiln/tests/hashes/joints${flat ? 2 : 3}d.kiln`, 'utf8')); console.log(o.join('\n')); process.exit();
