// Rules for `kiln gen` (ROADMAP N9): one walled room per seed, with rocks strewn over its
// floor. The hero starts in the top left corner, picks up the key somewhere in the room and
// leaves by the door in the bottom right. Some seeds wall the key or the door off; `solve`
// proves those lost and `gen` drops them. examples/gen/rooms.won is what `gen` says of seeds
// 1 to 12, the same on every OS (scripts/hashes.ts checks it).
//   node src/cli.ts gen examples/gen/rooms.ts [--seeds N] [--seed S] [--out DIR]

const W = 11, H = 7, ROCKS = 0.3;

/** A small generator of whole numbers (mulberry32): the same numbers for a seed on every machine. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

export function level(seed: number): string {
  const next = rng(seed);
  const rows = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1 ? '#' : '.')));
  const hero = [1, 1], door = [W - 2, H - 2];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if ((x === hero[0] && y === hero[1]) || (x === door[0] && y === door[1])) continue;
      if (next() % 1000 < ROCKS * 1000) rows[y][x] = '#';
    }
  }
  rows[hero[1]][hero[0]] = '@';
  rows[door[1]][door[0]] = 'E';
  // The key goes on a floor cell, any but the two corners.
  const floor: number[][] = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (rows[y][x] === '.') floor.push([x, y]);
  const [kx, ky] = floor[next() % floor.length];
  rows[ky][kx] = 'k';
  return `# rooms.ts seed ${seed}: take the key, then leave by the door.
world hz=60 gravity=0,0

prefab hero
  box 0.8 0.8
  vel
  ctrl 4
  sprite @
prefab key
  box 0.5 0.5
  trigger hero key despawn-self
  sprite k gold
prefab door
  box 1 1
  trigger hero win
  sprite E

entity map
  pos 0 0
  tiles spawn=@:hero,k:key,E:door
${rows.map((r) => '    ' + r.join('')).join('\n')}

expect gone key by 1200
expect reach hero door by 1200
expect event win by 1200
`;
}
