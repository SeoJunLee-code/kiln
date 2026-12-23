// awake.mjs ROOT OFFS : 60 dolls (wtds.mjs), per OFF: mean awake bodies over 600 ticks; last tick anything is awake; solver-ish ms
import { readFileSync } from 'node:fs';
const [root, n] = process.argv.slice(2); let src = readFileSync('/tmp/h/lab/c1-handoff/wtds.mjs', 'utf8'); src = src.slice(src.indexOf('let t='), src.indexOf('const go=')).replace('process.env.OFF', 'OFF').replaceAll("let t='world", "t='world");
const { parseScene } = await import(root + '/src/scene.ts'), { step } = await import(root + '/src/sim.ts'), { loadBackend } = await import(root + '/src/physics.ts'); await loadBackend('box3d');
const make = new Function('OFF', 'kind', 'let t;' + src.replace(/^let t=/, 't=').replace(',n=0;', ';let n=0;') + ';return t'); const o = [];
for (let k = 0; k < +n; k++) { const w = parseScene(make(k * 60, 'dolls')).world, ids = [...w.ids].filter(([x]) => /^d\d/.test(x)).map(([, i]) => i); let a = 0, at = []; for (let i = 0; i < 600; i++) { step(w); const c = ids.reduce((s, x) => s + !w.link.world.asleep(x), 0); a += c; if (i === 599) at = c; } o.push([a / 600, at]); }
const s = o.map((x) => x[0]).sort((x, y) => x - y); console.log(root.split('/').pop().padEnd(5), 'mean awake', (s.reduce((x, y) => x + y) / s.length).toFixed(0), `(${s[0].toFixed(0)}..${s.at(-1).toFixed(0)})`, 'still awake at 600:', o.map((x) => x[1]).join(' ')); process.exit();
