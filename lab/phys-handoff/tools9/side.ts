import { pathToFileURL } from 'node:url'; const [root, phys] = process.argv.slice(2), R = pathToFileURL(root + '/').href;
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { loadBackend } = await import(R + 'src/physics.ts'); await loadBackend(phys);
const z = phys === 'box2d' ? '' : ' 0', d = phys === 'box2d' ? '' : ' 1', G = process.argv[4] ?? 'x';
const t = `world gravity=20,0 physics=${phys}\n${d && 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n'}entity k\n  pos 6 0${z}\n  box 1 1${d}\n  solid\n  push\n  vel\nentity c\n  pos 4.98 0${z}\n  box 1 1${d}\n  rigid\nentity hero\n  pos 7.05 0${z}\n  box 0.8 1${d}\n  vel -3 0${z}\n`;
const w = parseScene(t).world, x = (n: string) => (w.get(w.ids.get(n), 'pos').x / 65536).toFixed(3); const o = [];
for (let n = 0; n < 8; n++) { step(w); const A = new Float64Array(13); w.link.world.read(w.ids.get('k'), A); const v = A[7]; w.link.world.read(w.ids.get('c'), A); o.push(`k ${x('k')} v ${v.toFixed(2)} c ${x('c')} v ${A[7].toFixed(2)}`); } console.log(root.split('/').pop(), phys + '\n  ' + o.join('\n  '));
