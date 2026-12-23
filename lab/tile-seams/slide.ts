// Do things slide and roll over a tile map as over one solid of the same shape? Each case is run on both and held to each other tick by tick.
// node lab/tile-seams/slide.ts ROOT [backend,...] [part of a case's name] [speed,...]   (ROOT: a checkout, so that two can be compared)
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const from = (f: string): string => pathToFileURL(resolve(process.argv[2], f)).href;
const { freeLink, loadBackend } = await import(from('src/physics.ts'));
const { parseScene } = await import(from('src/scene.ts'));
const { step } = await import(from('src/sim.ts'));
type World = any;
const ONE = 65536;
const at = (w: World, n: string, c: string, f: string): number => (w.get(w.ids.get(n)!, c)![f] as number) / ONE;
interface Case { name: string; deep: boolean; g?: string; map: string; rigid: string; box?: string; pos: (i: number) => string; vel: string; force?: string; axis: 'x' | 'y' | 'z'; /** speed along axis expected to be kept (friction 0) */ v: number; ticks: number; more?: string; /** the rectangle whose face it slides on, for the one body it is held to */ one: number[] }
const N = 12;
const wide = (r: string, n: number): string => `    ${r.repeat(n)}`;
const floor = `  tiles solid=#\n${wide('#', 60)}\n`;
// A floor on pillars, a floor two thick with holes, a stair of walls below it.
const pillars = `  tiles solid=#\n${wide('#', 60)}\n${wide('#...', 15)}\n${wide('#...', 15)}\n`;
const wall = `  tiles solid=#\n${Array.from({ length: 60 }, () => '    #').join('\n')}\n`;
const ledges = `  tiles solid=#\n${Array.from({ length: 60 }, (_, i) => (i % 3 ? '    ###' : i % 2 ? '    ######' : '    #####')).join('\n')}\n`;
const out: Case[] = [];
const speeds = (process.argv[5] ?? "1,3,6,12,25").split(",").map(Number);
for (const v of speeds) {
  const ticks = Math.min(600, Math.round((40 / v) * 60)), j = (i: number): number => i * 0.0413;
  out.push({ name: `box ${v}`, deep: false, map: floor, rigid: 'friction=0', pos: (i) => `${3 + j(i)} -1`, vel: `${v} 0`, axis: 'x', v, ticks, one: [0, 0, 1, 60] });
  out.push({ name: `box pillars ${v}`, deep: false, map: pillars, rigid: 'friction=0', pos: (i) => `${3 + j(i)} -1`, vel: `${v} 0`, axis: 'x', v, ticks, one: [0, 0, 1, 60] });
  out.push({ name: `ball ${v}`, deep: false, map: floor, rigid: 'ball friction=0', pos: (i) => `${3 + j(i)} -1`, vel: `${v} 0`, axis: 'x', v, ticks, one: [0, 0, 1, 60] });
  out.push({ name: `lying capsule ${v}`, deep: false, map: floor, rigid: 'capsule friction=0', box: '0.6 1.6 0.6', pos: (i) => `${3 + j(i)} -1.1`, vel: `${v} 0`, more: '  rot 90\n', axis: 'x', v, ticks, one: [0, 0, 1, 60] });
  // Pressed to the wall on its left by a sideways gravity and moving down it; the same under a ceiling.
  out.push({ name: `wall ${v}`, deep: false, g: '-20,0', map: wall, rigid: 'friction=0', pos: (i) => `1 ${3 + j(i)}`, vel: `0 ${v}`, axis: 'y', v, ticks, one: [0, 0, 60, 1] });
  out.push({ name: `wall ledges ${v}`, deep: false, g: '20,0', map: ledges, rigid: 'friction=0', pos: (i) => `-1 ${3 + j(i)}`, vel: `0 ${v}`, axis: 'y', v, ticks, one: [0, 0, 60, 3] });
  out.push({ name: `ceiling ${v}`, deep: false, g: '0,-20', map: pillars.replace(/\n(.*)\n(.*)\n(.*)\n$/, '\n$2\n$2\n$1\n'), rigid: 'friction=0', pos: (i) => `${3 + j(i)} 3`, vel: `${v} 0`, axis: 'x', v, ticks, one: [2, 0, 3, 60] });
  // 3D: a floor plan's top, straight and askew, a floor of pieces (a ring, crossings), and a wall's long side.
  const plate = `  tiles solid=# plane=xz depth=1\n${Array.from({ length: 60 }, () => wide('#', 60)).join('\n')}\n`;
  const cross = `  tiles solid=# plane=xz depth=1\n${Array.from({ length: 60 }, (_, r) => (r % 7 < 3 || r === 59 ? wide('#', 60) : `    ${Array.from({ length: 60 }, (_, c) => (c % 9 < 4 || (r < 12) ? '#' : '.')).join('')}`)).join('\n')}\n`;
  out.push({ name: `3D box ${v}`, deep: true, map: plate, rigid: 'friction=0', pos: (i) => `${3 + j(i)} -1 ${5.2 + j(i)}`, vel: `${v} 0 0`, axis: 'x', v, ticks, one: [0, 0, 60, 60] });
  out.push({ name: `3D box askew ${v}`, deep: true, map: plate, rigid: 'friction=0', pos: (i) => `${3 + j(i)} -1 ${5.2 + j(i)}`, vel: `${v} 0 ${v * 0.7}`, axis: 'x', v, ticks, one: [0, 0, 60, 60] });
  out.push({ name: `3D box cross ${v}`, deep: true, map: cross, rigid: 'friction=0', pos: (i) => `${3 + j(i)} -1 ${7.9 + j(i) * 0.5}`, vel: `${v} 0 0`, axis: 'x', v, ticks, one: [0, 0, 60, 60] });
  out.push({ name: `3D box down cross ${v}`, deep: true, map: cross, rigid: 'friction=0', pos: (i) => `${0.7 + j(i)} -1 ${3 + j(i)}`, vel: `0 0 ${v}`, axis: 'z', v, ticks, one: [0, 0, 60, 60] });
  out.push({ name: `3D ball cross ${v}`, deep: true, map: cross, rigid: 'ball friction=0', pos: (i) => `${3 + j(i)} -1 ${7.9 + j(i) * 0.5}`, vel: `${v} 0 0`, axis: 'x', v, ticks, one: [0, 0, 60, 60] });
  out.push({ name: `3D wall ${v}`, deep: true, g: '0,0,-20', map: cross.replace('depth=1', 'depth=3'), rigid: 'friction=0', pos: (i) => `${3 + j(i)} 1 60`, vel: `${v} 0 0`, axis: 'x', v, ticks, one: [59, 0, 60, 60] });
}
function run(c: Case, on: string, i: number, tiles: boolean): number[] {
  const [r0, c0, r1, c1] = c.one, flat = c.map.includes('plane=xz'), depth = Number(/depth=(\d)/.exec(c.map)?.[1] ?? 1);
  const one = flat ? `  pos ${c0} 0 ${r0}\n  box ${c1 - c0} ${depth} ${r1 - r0}\n  solid\n` : `  pos ${c0} ${r0}\n  box ${c1 - c0} ${r1 - r0}\n  solid\n`;
  const text = `world hz=60 gravity=${c.g ?? '0,20'} physics=${on}\n${c.deep ? 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n' : ''}entity floor\n${tiles ? `  pos 0 0${c.deep ? ' 0' : ''}\n${c.map}` : one}entity c\n  pos ${c.pos(i)}\n  box ${c.box ?? '1 1 1'}\n  rigid ${c.rigid}\n  vel ${c.vel}\n${c.more ?? ''}`;
  const w = parseScene(text).world, v: number[] = [];
  for (let t = 0; t < c.ticks; t++) { step(w); v.push(at(w, 'c', 'vel', c.axis)); }
  freeLink(w);
  return v;
}
const only = process.argv[4];
for (const on of (process.argv[3] ?? 'box2d,box3d,rapier').split(',')) {
  await loadBackend(on);
  console.log(`\n${on}: of ${N} runs, how many were at some tick over 2% of the first speed off (the worst, as a share of it)`);
  for (const c of out) {
    if ((c.deep ? on === 'box2d' : on === 'box3d') || (only && !c.name.includes(only))) continue;
    let bad = 0, worst = 0;
    for (let i = 0; i < N; i++) {
      const got = run(c, on, i, true), want = run(c, on, i, false);
      let off = 0;
      for (let t = 0; t < got.length; t++) off = Math.max(off, Math.abs(got[t] - want[t]) / c.v);
      if (off > 0.02) bad++;
      worst = Math.max(worst, off);
    }
    console.log(`${c.name.padEnd(22)}${bad} (${worst.toFixed(2)})`);
  }
}
