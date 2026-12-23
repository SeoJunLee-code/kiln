// Bodies thrown about in random caves of small cells: how many end inside a wall. node lab/tile-seams/caves.ts ROOT [backend,...]
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const from = (f: string): string => pathToFileURL(resolve(process.argv[2], f)).href;
const { freeLink, loadBackend } = await import(from('src/physics.ts')), { parseScene } = await import(from('src/scene.ts')), { step } = await import(from('src/sim.ts'));
let seed = 3;
const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
for (const on of (process.argv[3] ?? 'box2d,box3d,rapier').split(',')) {
  await loadBackend(on);
  for (const deep of on === 'rapier' ? [false, true] : [on === 'box3d']) {
    const out: string[] = [];
    for (const S of [0.25, 0.5, 1, 2]) {
      let inside = 0, all = 0;
      for (let i = 0; i < 15; i++) {
        const rows = Array.from({ length: 16 }, (_, r) => Array.from({ length: 24 }, (_, c) => (!r || !c || r === 15 || c === 23 || rnd() < 0.3 ? '#' : '.')).join('')), z = (v: number): string => (deep ? ` ${v}` : '');
        let text = `world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n' : ''}entity map\n  pos 0 0${z(-4 * S)}\n  tiles solid=# size=${S} depth=${8 * S}\n${rows.map((r) => `    ${r}\n`).join('')}`, n = 0;
        while (n < 10) {
          const r = Math.floor(rnd() * 16), c = Math.floor(rnd() * 24), v = (5 + rnd() * 35) * S * (rnd() < 0.5 ? -1 : 1);
          if (rows[r][c] === '.') text += `entity b${n++}\n  pos ${(c + 0.3) * S} ${(r + 0.3) * S}${z(-0.2 * S)}\n  box ${0.4 * S} ${0.4 * S} ${0.4 * S}\n  rigid ${n % 2 ? 'ball' : ''}\n  vel ${v} ${v / 2}\n`;
        }
        const w = parseScene(text).world;
        for (let t = 0; t < 180; t++) step(w);
        for (let k = 0; k < 10; k++) {
          const p = w.get(w.ids.get(`b${k}`), 'pos'), ch = rows[Math.floor((p.y / 65536 + 0.2 * S) / S)]?.[Math.floor((p.x / 65536 + 0.2 * S) / S)];
          all++; if (ch !== '.') inside++;
        }
        freeLink(w);
      }
      out.push(`${S}: ${inside}/${all}`);
    }
    console.log(`${on} ${deep ? '3D' : '2D'}: middle inside a wall or outside at the end, by size of cell: ${out.join(', ')}`);
  }
}
