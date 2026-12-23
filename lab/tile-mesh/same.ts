// Do two checkouts give a backend the same bodies for the same tile maps?   node lab/tile-mesh/same.ts ROOT-A ROOT-B [box2d|rapier]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const on = process.argv[4] ?? 'rapier', out: string[][] = [];
for (const root of process.argv.slice(2, 4)) {
  const R = pathToFileURL(resolve(root) + '/').href, { parseScene } = await import(R + 'src/scene.ts'), { sync } = await import(R + 'src/rigid.ts');
  let seed = 3; const r = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296, got: string[] = [];
  for (let k = 0; k < 600; k++) {
    const W = 2 + Math.floor(r() * 14), H = 2 + Math.floor(r() * 14), full = r(), deep = r() < 0.6 && on !== 'box2d', rows = Array.from({ length: H }, () => '    ' + Array.from({ length: W }, () => (r() < full ? (r() < 0.3 ? '=' : '#') : '.')).join('')).join('\n');
    const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}entity m\n  pos 1 2${deep ? ' 3' : ''}\n  tiles ${deep && r() < 0.6 ? 'plane=xz ' : ''}solid=#= size=${[0.25, 1, 2][k % 3]}${deep ? ` depth=${[0.02, 0.5, 2][(k >> 2) % 3]}` : ''}\n${rows}\n${r() < 0.4 ? '  surface friction=0.1 chars==\n' : ''}`).world;
    const list: string[] = [], world: any = { boxes: on === 'rapier' || undefined, planar: on === 'box2d' || undefined, groups: 32, mix() {}, addBody: (key: number, b: unknown) => list.push(key + JSON.stringify(b)), removeBody: (key: number) => list.push('-' + key), filter() {}, mass: () => 1 };
    const be: any = { name: on, most: 9, create: () => world };
    sync(w, be);
    const t = w.get(w.ids.get('m'), 'tiles'), l = t.rows.split('\n'), y = Math.floor(r() * H), x = Math.floor(r() * W); l[y] = l[y].slice(0, x) + (l[y][x] === '.' ? '#' : '.') + l[y].slice(x + 1); t.rows = l.join('\n');
    sync(w, be); got.push(list.join('\n'));
  }
  out.push(got);
}
console.log(`${on}: maps with other bodies ${out[0]!.filter((x, i) => x !== out[1]![i]).length} of ${out[0]!.length}, bodies ${out[0]!.join('\n').split('\n').length}`);
