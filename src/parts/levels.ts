// Level generators for a sketch's `level GEN NAME=VALUE ...` lines (src/sketch.ts). Each takes
// its arguments (some of them holes the search fills, often `seed`) and writes ordinary scene
// text: entities `like` the prefabs the sketch defines, or a `tiles` map. Same arguments, same
// text, on every machine: the only randomness is mulberry32 of the seed.
//
//   level course len=400 top=1 bottom=16 every=?8..16 gap=?4..7 sweeps=0.3 coins=0.5 seed=?1..50
//       a strip of obstacles along x for a runner: bars from the floor, from the ceiling and
//       floating (prefab bar), sweepers going up and down (prefab sweep), coins (prefab coin);
//       every gap left open is at least `gap` high. Recycle them with `recycle` in the game.
//   level maze w=15 h=11 seed=?1..99 loops=0.1 coins=3 [hero=hero exit=exit coin=coin] [x=0 y=0]
//       a tiles map: walls #, the hero in the top-left cell, the exit in the cell farthest from
//       it, coins in dead ends.
//   level platforms len=60 seed=?1..99 pit=?2..4 rise=?1..3 coins=3 [ground=12] [hero=hero goal=goal coin=coin]
//       a tiles map seen from the side: ground with pits up to `pit` wide and ledges up to
//       `rise` high, the hero at the left, the goal at the right, coins over the ground.

type Gen = (a: Args) => string;
type Args = Record<string, string>;

export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const num = (a: Args, k: string, d: number): number => {
  if (a[k] === undefined) return d;
  const v = Number(a[k]);
  if (!Number.isFinite(v)) throw new Error(`level: ${k}=${a[k]} is not a number`);
  return v;
};
const str = (a: Args, k: string, d: string): string => a[k] ?? d;
const r2 = (v: number): string => String(+v.toFixed(2));

const course: Gen = (a) => {
  const len = num(a, 'len', 400), top = num(a, 'top', 1), bottom = num(a, 'bottom', 16), x0 = num(a, 'x', 0);
  const every = num(a, 'every', 12), gap = num(a, 'gap', 5), sweep = num(a, 'sweeps', 0.3), coin = num(a, 'coins', 0.5);
  const start = num(a, 'start', 24), barw = num(a, 'barw', 2), sweeph = num(a, 'sweeph', 3), sweepspeed = num(a, 'sweepspeed', 4);
  const rnd = mulberry32(num(a, 'seed', 1) * 7919 + 13);
  const H = bottom - top;
  if (H < gap + 2) throw new Error(`level course: from top=${top} to bottom=${bottom} leaves no room for a gap of ${gap} and a bar`);
  if (every < barw + 2) throw new Error(`level course: every=${every} is too close for bars ${barw} wide`);
  const out: string[] = [];
  const n = { bar: 0, sweep: 0, coin: 0 };
  const ent = (kind: 'bar' | 'sweep' | 'coin', lines: string[]) => out.push(`entity ${kind}${++n[kind]}`, `  like ${str(a, kind, kind)}`, ...lines.map((l) => `  ${l}`), '');
  // whole cells keep the course readable; the end leaves a run-in as long as the start, so a recycled strip joins
  const end = x0 + len - start / 2;
  const kinds: string[] = [];
  for (let x = x0 + start, k = 0; x + barw <= end; x += every, k++) {
    const pick = rnd();
    // every third slot of the first three kinds is chosen in turn, so each kind is seen early
    const kind = k < 3 ? ['floor', 'ceiling', 'float'][k] : pick < sweep ? 'sweep' : ['floor', 'ceiling', 'float'][Math.floor(rnd() * 3)];
    kinds.push(kind);
    if (kind === 'sweep') {
      ent('sweep', [`pos ${x} ${r2(top + rnd() * (H - sweeph))}`, `box ${barw} ${sweeph}`, 'vel', `pace y ${top} ${r2(bottom - sweeph)} ${sweepspeed}`]);
    } else {
      const most = kind === 'float' ? H - 2 * gap : H - gap;
      const h = Math.max(1, Math.round(2 + rnd() * Math.max(0, most - 2)));
      const y = kind === 'floor' ? bottom - h : kind === 'ceiling' ? top : Math.round(top + gap + rnd() * Math.max(0, H - 2 * gap - h));
      ent('bar', [`pos ${x} ${y}`, `box ${barw} ${h}`]);
    }
    if (rnd() < coin && x + every / 2 + 1 <= end) ent('coin', [`pos ${r2(x + every / 2)} ${Math.round(top + 1 + rnd() * (H - 3))}`]);
  }
  return `# level course: ${kinds.length} obstacles over ${len} (${n.bar} bars, ${n.sweep} sweepers, ${n.coin} coins)\n` + out.join('\n');
};

/** Cells of a grid as rows of characters. */
const rowsText = (g: string[][]): string => g.map((r) => '    ' + r.join('')).join('\n');

const maze: Gen = (a) => {
  const cw = Math.max(2, Math.floor(num(a, 'w', 15) / 2)), ch = Math.max(2, Math.floor(num(a, 'h', 11) / 2));
  const W = cw * 2 + 1, H = ch * 2 + 1, rnd = mulberry32(num(a, 'seed', 1) * 104729 + 7);
  const g = Array.from({ length: H }, () => Array.from({ length: W }, () => '#'));
  const seen = new Set<number>(), stack: [number, number][] = [[0, 0]];
  seen.add(0);
  g[1][1] = '.';
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => [cx + dx, cy + dy]).filter(([x, y]) => x >= 0 && y >= 0 && x < cw && y < ch && !seen.has(y * cw + x));
    if (!next.length) { stack.pop(); continue; }
    const [nx, ny] = next[Math.floor(rnd() * next.length)];
    seen.add(ny * cw + nx);
    g[cy * 2 + 1 + (ny - cy)][cx * 2 + 1 + (nx - cx)] = '.';
    g[ny * 2 + 1][nx * 2 + 1] = '.';
    stack.push([nx, ny]);
  }
  // extra openings make loops
  const loops = num(a, 'loops', 0);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (g[y][x] !== '#') continue;
    const across = (g[y][x - 1] === '.' && g[y][x + 1] === '.' && g[y - 1][x] === '#' && g[y + 1][x] === '#') || (g[y - 1][x] === '.' && g[y + 1][x] === '.' && g[y][x - 1] === '#' && g[y][x + 1] === '#');
    if (across && rnd() < loops) g[y][x] = '.';
  }
  // distances from the start, for the exit and the dead ends
  const dist = new Map<number, number>([[W + 1, 0]]), q = [W + 1];
  for (let i = 0; i < q.length; i++) {
    const p = q[i], x = p % W, y = Math.floor(p / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const np = (y + dy) * W + x + dx;
      if (g[y + dy][x + dx] === '.' && !dist.has(np)) { dist.set(np, dist.get(p)! + 1); q.push(np); }
    }
  }
  let far = W + 1;
  for (const [p, d] of dist) if (d > dist.get(far)! || (d === dist.get(far)! && p > far)) far = p;
  const open = (p: number) => [1, -1, W, -W].filter((d) => g[Math.floor((p + d) / W)][(p + d) % W] === '.').length;
  const ends = [...dist.keys()].filter((p) => p !== far && p !== W + 1 && open(p) === 1).sort((x, y) => dist.get(y)! - dist.get(x)! || x - y);
  const coins = Math.min(num(a, 'coins', 0), ends.length);
  g[1][1] = '@';
  g[Math.floor(far / W)][far % W] = 'X';
  for (let i = 0; i < coins; i++) g[Math.floor(ends[i] / W)][ends[i] % W] = 'o';
  const spawn = `@:${str(a, 'hero', 'hero')},X:${str(a, 'exit', 'exit')}${coins ? `,o:${str(a, 'coin', 'coin')}` : ''}`;
  return [`# level maze: ${W} x ${H}, the exit ${dist.get(far)} steps from the start, ${coins} coins in dead ends`,
    `entity ${str(a, 'name', 'map')}`, `  pos ${num(a, 'x', 0)} ${num(a, 'y', 0)}`, `  tiles spawn=${spawn}${a.paint ? ` paint=${a.paint}` : ''}`, rowsText(g), ''].join('\n');
};

const platforms: Gen = (a) => {
  const len = Math.max(20, num(a, 'len', 60)), ground = num(a, 'ground', 12), H = ground + 3;
  const pit = num(a, 'pit', 3), rise = num(a, 'rise', 2), rnd = mulberry32(num(a, 'seed', 1) * 15485863 + 3);
  const g = Array.from({ length: H }, () => Array.from({ length: len }, () => '.'));
  const heights: number[] = [];
  let x = 0, h = ground;
  while (x < len) {
    const run = x === 0 ? 6 : 3 + Math.floor(rnd() * 5);
    for (let i = 0; i < run && x < len; i++, x++) heights[x] = h;
    if (x >= len - 6) { while (x < len) heights[x++] = h; break; }
    if (rnd() < 0.5) {
      const w = 1 + Math.floor(rnd() * pit);
      for (let i = 0; i < w && x < len - 6; i++, x++) heights[x] = H; // a pit: no ground
    } else {
      h = Math.max(ground - 3 * rise, Math.min(ground, h + (rnd() < 0.5 ? -1 : 1) * (1 + Math.floor(rnd() * rise))));
    }
  }
  for (let c = 0; c < len; c++) for (let r = heights[c]; r < H; r++) g[r][c] = '#';
  for (let r = 0; r < H; r++) { g[r][0] = '#'; }
  const coins = num(a, 'coins', 0), spots = [...Array(len).keys()].filter((c) => c > 3 && c < len - 3 && heights[c] < H);
  for (let i = 0; i < coins && spots.length; i++) { const c = spots.splice(Math.floor(rnd() * spots.length), 1)[0]; g[heights[c] - 2][c] = 'o'; }
  g[heights[1] - 1][1] = '@';
  g[heights[len - 2] - 1][len - 2] = 'X';
  const spawn = `@:${str(a, 'hero', 'hero')},X:${str(a, 'goal', 'goal')}${coins ? `,o:${str(a, 'coin', 'coin')}` : ''}`;
  return [`# level platforms: ${len} wide, pits up to ${pit}, ledges up to ${rise} high`,
    `entity ${str(a, 'name', 'map')}`, `  pos ${num(a, 'x', 0)} ${num(a, 'y', 0)}`, `  tiles spawn=${spawn}${a.paint ? ` paint=${a.paint}` : ''}`, rowsText(g), ''].join('\n');
};

export const LEVELS: Record<string, Gen> = { course, maze, platforms };
export function makeLevel(gen: string, args: Args): string {
  const f = LEVELS[gen];
  if (!f) throw new Error(`no level generator '${gen}'`);
  return f(args);
}
