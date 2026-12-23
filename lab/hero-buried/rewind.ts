// Rooms where things fall on a hero, played through, and played with a step back of 12 ticks at every 20th: the same end?
import { parseScene } from '../../src/scene.ts'; import { hash as hashWorld, parseInput, step } from '../../src/sim.ts'; import { freeLink, loadBackend } from '../../src/physics.ts'; import { restore, save as snapshot } from '../../src/net.ts'; 
let bad = 0, n = 0;
for (const physics of ['box2d', 'box3d']) {
  await loadBackend(physics); const deep = physics === 'box3d';
  for (let k = 0; k < 40; k++) {
    let at = 99 + k * 7919; const r = (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
    let text = `world gravity=0,30 physics=${physics}\nentity floor\n  pos -20 0 ${deep ? -20 : 0}\n  box 40 1 40\n  solid\nentity hero\n  pos 0 -1 0\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12${deep ? ' xz' : ''}\n`;
    for (let i = 0; i < 8; i++) text += `entity c${i}\n  pos ${(r() * 4 - 1.5).toFixed(3)} ${(-2.5 - i * 1.2 - r()).toFixed(3)} ${deep ? (r() - 0.5).toFixed(3) : 0}\n  box ${(0.4 + r()).toFixed(2)} ${(0.4 + r()).toFixed(2)} 0.8\n  rigid\n`;
    const keys = parseInput('5 right down\n40 right up\n45 left down\n80 left up\n'), a = parseScene(text).world, b = parseScene(text).world;
    for (let t = 0; t < 120; t++) step(a, keys);
    for (let t = 0; t < 120; t++) { if (t % 20 === 19) { const s = snapshot(b); for (let j = 0; j < 12; j++) step(b, keys); restore(b, s); } step(b, keys); }
    n++; if (hashWorld(a) !== hashWorld(b)) bad++; freeLink(a); freeLink(b);
  }
}
console.log(`rewound ${n}: ended otherwise ${bad}`);
