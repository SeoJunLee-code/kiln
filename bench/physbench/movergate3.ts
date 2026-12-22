// What a mover (a hero, a plate, a lift) does among 3D rigid bodies: the 3D counterpart of movergate.ts. Every run is a scene
// from a seed, so two checkouts play the same ones and are compared run by run.
//   node bench/physbench/movergate3.ts [--root CHECKOUT] [--physics box3d|rapier] [--runs 60] [--seed 0] [--only row|rooms|lift|plate|skim|joint] [--out FILE: for compare]
//   node bench/physbench/movergate3.ts compare OLD NEW      per cell: runs that fail in each, only in one, and whether chance explains it
//   row    a hero walks right over 8 x 3 crates standing side by side, put exactly on them, jumping up onto them, or dropped on them.
//          stuck: not moved 0.01 in the last 100 ticks, short of the wall and off the floor; deep: over 0.1 inside a crate at some tick
//   rooms  a walled floor, 3-9 crates of random size, weight and turn, a hero with random keys (four ways and a jump), 300 ticks.
//          deep: over 0.1 inside one; in: over 0.02; leap: moved over 0.15 in a tick
//   lift   1 crate or 3 on a 3 x 1 x 3 plate without body: up and down, faster, along too, past a crate on a ledge, under a roof (with a second crate that has none over it, too).
//          fell: a crate left it (none has room to under a roof: there, one is pressed over 0.1 into the lift or the roof).
//          held: it covered less than 0.95 of the way its speed makes, up and down or along (not asked under a roof).
//          deep while both carry it (compare only): a load that fell in one checkout is no longer there to go in, so the other's is asked up to that tick
//   plate  a 2 x 1 x 2 plate with 0, 1 or 2 crates on it, pacing over 10 x 2 crates on the floor, 1 to 19 mm above them, the crates touching or
//          apart. stopped: no way made in the last 100 of 1200 ticks; lost: a load fell off; deep: over 0.1 inside a crate
//   skim   a mover that nothing pulls down passes 1-19 mm over crates: did it move one by 0.05
//   joint  a body tied to a hero who walks off at tick 2, 30, 120 or 300: left behind (farther than the joint lets it be)
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2), opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
type Out = Record<string, Record<string, (boolean | number)[]>>;

if (args[0] === 'compare') {
  const [a, b] = [args[1]!, args[2]!].map((f) => JSON.parse(readFileSync(f, 'utf8')) as Out) as [Out, Out];
  let worse = 0;
  console.log('| cell | what fails | runs | before | after | only before | only after | |\n|---|---|---:|---:|---:|---:|---:|---|');
  for (const cell of Object.keys(a)) for (const what of Object.keys(a[cell]!)) {
    // `carried`: the tick a run's load first went in deep, or minus the tick it fell first, or 0. Compared up to the first fall in either.
    const ticks = [a, b].map((o) => o[cell]![what]! as number[]), until = ticks[0]!.map((v, i) => Math.min(...[v, ticks[1]![i]!].map((t) => (t < 0 ? -t : Infinity))));
    const [x, y] = what === 'carried' ? ticks.map((t) => t.map((v, i) => v > 0 && v <= until[i]!)) as [boolean[], boolean[]] : [a[cell]![what]!, b[cell]![what]!], n = x.length, one = x.filter((v, i) => v && !y[i]).length, two = y.filter((v, i) => v && !x[i]).length;
    // Of the runs that changed sides, as many or more this way by tossing a coin (one-sided).
    let p = 0, c = 1; const m = one + two;
    for (let k = 0; k <= m; k++) { if (k >= two) p += c; c = (c * (m - k)) / (k + 1); }
    p /= 2 ** m;
    const more = two > one; if (more) worse++;
    if (x.some(Boolean) || y.some(Boolean)) console.log(`| ${cell} | ${what === 'carried' ? 'deep while both carry it' : what} | ${n} | ${x.filter(Boolean).length} | ${y.filter(Boolean).length} | ${one} | ${two} | ${more ? `more (chance alone: ${p.toFixed(3)})` : one > two ? 'fewer' : 'same'} |`);
  }
  console.log(`\ncells with more failures after: ${worse}`);
  process.exit(0);
}

const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href;
const physics = opt('--physics', 'box3d'), runs = Number(opt('--runs', '60')), only = opt('--only', ''), seed = Number(opt('--seed', '0'));
const { run } = await import(new URL('src/run.ts', root).href) as typeof import('../../src/run.ts');
const { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href) as typeof import('../../src/physics.ts');
await import(new URL('src/round.ts', root).href);
type World = import('../../src/world.ts').World;
await loadBackend(physics);

const ONE = 65536, HEAD = (g = 30): string => `world hz=60 gravity=0,${g} physics=${physics}\nentity view\n  pos 0 -8 0\n  eye 0 -8 20\n`;
const v3 = (w: World, n: string, comp: string, f: string[]): number[] => { const c = w.get(w.ids.get(n)!, comp); return f.map((k) => ((c?.[k] as number | undefined) ?? 0) / ONE); };
const pos = (w: World, n: string): number[] => v3(w, n, 'pos', ['x', 'y', 'z']), box = (w: World, n: string): number[] => v3(w, n, 'box', ['w', 'h', 'd']);
const random = (at: number) => (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
const f = (x: number): string => x.toFixed(4);

/** How deep the unturned mover `m` is in the box `b` as it stands turned: the least overlap over the 15 axes; 0 or less, apart. */
function depth(w: World, m: string, b: string): number {
  const p = pos(w, m), s = box(w, m).map((x) => x / 2), q = pos(w, b), h = box(w, b).map((x) => x / 2), [x, y, z, k] = v3(w, b, 'quat', ['x', 'y', 'z', 'w']) as [number, number, number, number];
  const d = [0, 1, 2].map((i) => q[i]! + h[i]! - p[i]! - s[i]!);
  if (Math.hypot(...d) > Math.hypot(...s) + Math.hypot(...h)) return -1;
  const R = k || x || y || z ? [[1 - 2 * (y * y + z * z), 2 * (x * y + z * k), 2 * (x * z - y * k)], [2 * (x * y - z * k), 1 - 2 * (x * x + z * z), 2 * (y * z + x * k)], [2 * (x * z + y * k), 2 * (y * z - x * k), 1 - 2 * (x * x + y * y)]] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], dot = (a: number[], c: number[]): number => a[0]! * c[0]! + a[1]! * c[1]! + a[2]! * c[2]!;
  let least = Infinity;
  const ask = (a: number[]): void => {
    const l = Math.hypot(...a); if (l < 1e-3) return;
    const o = (s.reduce((t, e, i) => t + e * Math.abs(dot(a, E[i]!)), 0) + h.reduce((t, e, i) => t + e * Math.abs(dot(a, R[i]!)), 0) - Math.abs(dot(a, d))) / l;
    if (o < least) least = o;
  };
  for (const a of E) ask(a); for (const a of R) ask(a);
  for (const a of E) for (const c of R) ask([a[1]! * c[2]! - a[2]! * c[1]!, a[2]! * c[0]! - a[0]! * c[2]!, a[0]! * c[1]! - a[1]! * c[0]!]);
  return least;
}
const play = (text: string, ticks: number, input: string, each?: (w: World) => void): World => { const { world } = run(text, { ticks, input, each }); freeLink(world); return world; };
const out: Out = {};
const tell = (cell: string, r: Record<string, boolean | number>): void => { const c = (out[cell] ??= {}); for (const [k, x] of Object.entries(r)) (c[k] ??= []).push(x); };
const want = (part: string): boolean => !only || only === part;
const crate = (n: string, p: number[], s: number[], more = ''): string => `entity ${n}\n  pos ${p.map(f).join(' ')}\n  box ${s.map(f).join(' ')}\n  rigid${more}\n`;
const FLOOR = 'entity floor\n  pos -9 9 -9\n  box 40 1 22\n  solid\n';

if (want('row')) for (const how of ['flush', 'jump', 'drop']) {
  const r = random(4242 + how.length + seed * 1009);
  for (let k = 0; k < runs; k++) {
    const h = 0.5 + r() * 0.8, den = r() < 0.5 ? 1 : 4, u = r(), y = how === 'jump' ? 8 : how === 'flush' ? 8 - h : 7.9 - h - r() * 3, x = how === 'jump' ? 1.05 + u * 0.9 : 3.2 + u * 6, go = k % 2 ? 60 : 2, n = 8, all: string[] = [];
    let text = `${HEAD([20, 25, 30, 40][Math.floor(r() * 4)])}${FLOOR}entity wall\n  pos 18 2 -9\n  box 1 7 22\n  solid\nentity hero\n  pos ${f(x)} ${f(y)} ${f(0.3 + r() * 1.6)}\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12 xz\n`;
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { all.push(`c${i}x${j}`); text += crate(`c${i}x${j}`, [3 + i, 9 - h, j], [1, h, 1], ` density=${den}`); }
    let deep = 0, was = 0, at: number[] = []; const ticks = go + 420;
    play(text, ticks, `${go} right down\n${how === 'jump' ? `${go + 6} a down\n${go + 26} a up\n` : ''}`, (w) => { at = pos(w, 'hero'); if (w.tick === ticks - 100) was = at[0]!; for (const c of all) deep = Math.max(deep, depth(w, 'hero', c)); });
    tell(`row, ${how}`, { stuck: Math.abs(at[0]! - was) < 0.01 && at[0]! < 17 && at[1]! + 1 < 8.95, deep: deep > 0.1 });
  }
}

if (want('rooms')) {
  const r = random(77 + seed * 1009);
  for (let k = 0; k < runs * 4; k++) {
    let text = `${HEAD()}entity floor\n  pos 0 9 0\n  box 12 1 12\n  solid\nentity w0\n  pos -1 3 -1\n  box 1 7 14\n  solid\nentity w1\n  pos 12 3 -1\n  box 1 7 14\n  solid\nentity w2\n  pos 0 3 -1\n  box 12 7 1\n  solid\nentity w3\n  pos 0 3 12\n  box 12 7 1\n  solid\nentity hero\n  pos 1 8 1\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12 xz\n`;
    const all: string[] = [];
    for (let i = 0, n = 3 + Math.floor(r() * 7); i < n; i++) { const q = [r() - 0.5, r() - 0.5, r() - 0.5, 1]; all.push(`c${i}`); text += crate(`c${i}`, [2.5 + r() * 7.5, 1.5 + r() * 5, 2.5 + r() * 7.5], [0.5 + r(), 0.5 + r(), 0.5 + r()], ` density=${(0.5 + r() * 4).toFixed(1)}${r() < 0.5 ? `\n  quat ${q.map(f).join(' ')}` : ''}`); }
    const keys: [number, string][] = [];
    for (let t = 1; t < 290; t += 10 + Math.floor(r() * 40)) { const key = ['right', 'right', 'down', 'down', 'left', 'up'][Math.floor(r() * 6)]!, len = 10 + Math.floor(r() * 40); keys.push([t, `${key} down`], [t + len, `${key} up`]); if (r() < 0.6) { const u = t + Math.floor(r() * 15); keys.push([u, 'a down'], [u + 12, 'a up']); } }
    let deep = 0, leap = 0, was: number[] | undefined;
    play(text, 300, `${keys.sort((a, b) => a[0] - b[0]).map((e) => e.join(' ')).join('\n')}\n`, (w) => { const at = pos(w, 'hero'); if (was) leap = Math.max(leap, Math.abs(at[0]! - was[0]!), Math.abs(at[2]! - was[2]!)); was = at; for (const c of all) deep = Math.max(deep, depth(w, 'hero', c)); });
    tell('rooms', { in: deep > 0.02, deep: deep > 0.1, leap: leap > 0.15 });
  }
}

if (want('lift')) {
  const r = random(99 + seed * 1009);
  const ride = (cell: string, y: number, tiers: number, how: string, extra = '', roof = NaN): void => {
    let text = `${HEAD()}${extra}entity lift\n  pos 4 ${y} 4\n  box 3 1 3\n  ${how}\n`, fell = false, deep = 0, first = 0, went = 0, at = [4, y, 4];
    for (let i = 0; i < tiers; i++) text += crate(`c${i}`, [4.3 + r() * 1.4, y - 1.005 * (i + 1), 4.3 + r() * 1.4], [1, 1, 1]);
    if (tiers === 3) text = text.replace(/(entity c[12]\n  pos )\S+ (\S+) \S+/g, (_, a: string, b: string) => `${a}${f(5 + r() * 0.3)} ${b} ${f(5 + r() * 0.3)}`).replace(/(entity c0\n  pos )\S+ (\S+) \S+/, (_, a: string, b: string) => `${a}5.1 ${b} 5.1`);
    play(text, 600, '', (w) => { const l = pos(w, 'lift'); went += Math.abs(l[1]! - at[1]!); at = l; for (let i = 0; i < tiers; i++) { const c = pos(w, `c${i}`); if (c[1]! > l[1]! - 0.4 || !Number.isFinite(c[1]!)) { fell = true; first ||= -w.tick; } if (!fell) deep = Math.max(deep, depth(w, 'lift', `c${i}`), Number.isNaN(roof) ? 0 : roof - c[1]!); if (deep > 0.1) first ||= w.tick; } });
    const [, sx = 0, sy = 0] = (/vel ?(\S+)? ?\S* ?\S*\n  pace y \S+ \S+ (\S+)/.exec(how) ?? []).map(Number);
    tell(`lift, ${cell}, ${tiers} on it`, { fell, deep: deep > 0.1, carried: first, ...(Number.isNaN(roof) ? { held: went < sy * 9.5 || at[0]! - 4 < (sx || 0) * 9.5 } : {}) });
  };
  for (const tiers of [1, 3]) for (let k = 0; k < runs; k++) {
    ride('up and down', 6, tiers, `vel\n  pace y 4 8 ${(0.5 + r() * 2.5).toFixed(2)}`);
    if (k % 3 === 0) ride('up and down at speed 5', 6, tiers, 'vel\n  pace y 4 8 5');
    ride('along, up and down', 6, tiers, `vel ${(0.3 + r() * 1.5).toFixed(2)} 0 ${(r() - 0.5).toFixed(2)}\n  pace y 4 8 ${(0.5 + r() * 1.5).toFixed(2)}`);
    if (k % 3 === 0) ride('under a roof', 8, tiers, `vel\n  pace y 4 8 ${(1 + r() * 2).toFixed(2)}`, `entity roof\n  pos 2 ${5 - tiers} 2\n  box 8 1 8\n  solid\n`, 6 - tiers);
    if (tiers === 1) ride('past a crate on a ledge', 8, 1, `vel\n  pace y 3 8 ${(1 + r() * 3).toFixed(2)}`, `entity ledge\n  pos 7.03 8 3\n  box 3 1 5\n  solid\n${crate('beside', [7.002 + r() * 0.02, 7, 4.5], [1, 1, 1])}`);
  }
}

if (want('lift')) {
  const r = random(123 + seed * 1009);
  for (let k = 0; k < runs; k++) {
    const low = 4.4 + r(), free = crate('free', [4.02 + r() * 0.3, 6.995, 4.2 + r() * 1.6], [1, 1, 1]), under = crate('under', [5.7 + r() * 0.25, 6.995, 4.2 + r() * 1.6], [1, 1, 1]);
    let deep = 0;
    play(`${HEAD()}entity roof\n  pos 5.6 ${f(low - 1)} 2\n  box 4 1 8\n  solid\n${k % 2 ? free + under : under + free}entity lift\n  pos 4 8 4\n  box 3 1 3\n  vel\n  pace y 2 8 ${(1 + r() * 2).toFixed(2)}\n`, 400, '', (w) => { deep = Math.max(deep, depth(w, 'lift', 'free'), depth(w, 'lift', 'under'), Math.min(1, low - pos(w, 'under')[1]!)); });
    tell('lift, two crates, a roof over one', { deep: deep > 0.1 });
  }
}

if (want('plate')) for (const load of [0, 1, 2]) for (const apart of [false, true]) {
  const r = random(41 + load + seed * 1009);
  for (let k = 0; k < runs; k++) {
    const sp = apart ? [0.01, 0.1, 0.3, 0.6][k % 4]! : 0, gap = 0.001 + r() * 0.018, all: string[] = [], y = 7 - gap;
    let text = `${HEAD()}${FLOOR}entity m\n  pos 4 ${f(y)} 0\n  box 2 1 2\n  vel\n  pace x 2 12 ${(0.5 + r() * 2.5).toFixed(2)}\n`, last: number[] = [], deep = 0;
    for (let i = 0; i < 10; i++) for (let j = 0; j < 2; j++) { all.push(`k${i}x${j}`); text += crate(`k${i}x${j}`, [3 + i * (1 + sp), 8, j * (1 + sp)], [1, 1, 1]); }
    for (let i = 0; i < load; i++) text += crate(`l${i}`, [4.1 + i * 0.95 * (load - 1) + r() * 0.05, y - 1.002, 0.2 + r() * 0.6], [0.9, 1, 0.9]);
    const w = play(text, 1200, '', (w) => { if (w.tick > 1100) last.push(pos(w, 'm')[0]!); if (w.tick % 3 === 0) for (const c of all) deep = Math.max(deep, depth(w, 'm', c)); });
    let lost = false; for (let i = 0; i < load; i++) if (pos(w, `l${i}`)[1]! > pos(w, 'm')[1]! - 0.4) lost = true;
    tell(`plate with ${load}, crates ${apart ? 'apart' : 'touching'}`, { stopped: Math.max(...last) - Math.min(...last) < 0.01, deep: deep > 0.1, ...(load ? { lost } : {}) });
    last = [];
  }
}

if (want('skim')) for (let k = 0; k < 57; k++) {
  const gap = 0.001 * (1 + (k % 19)), pitch = [1, 1.3, 1.6][Math.floor(k / 19)]!; let text = `${HEAD()}${FLOOR}entity m\n  pos 0 ${f(7 - gap)} 0.1\n  box 0.8 1 0.8\n  vel ${1 + (k % 5)} 0 0\n`;
  for (let i = 0; i < 5; i++) text += crate(`c${i}`, [2 + i * pitch, 8, 0], [1, 1, 1]);
  const w = play(text, 500, '');
  tell('skim', { moved: [0, 1, 2, 3, 4].some((i) => Math.abs(pos(w, `c${i}`)[0]! - 2 - i * pitch) > 0.05) });
}

if (want('joint')) for (const [spec, reach] of [['joint rope hero 0 0 length=3', 3.4], ['joint spring hero 0 0 length=2 stiff=40 damp=2', 4], ['joint hinge hero', 3.4], ['joint fixed hero', 3.4], ['joint ball hero', 3.4]] as const) for (const go of [2, 30, 120, 300]) {
  let far = 0;
  play(`${HEAD()}${FLOOR}entity hero\n  pos 5 8 0\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12 xz\nentity c\n  pos 3 8.4 0\n  box 0.6 0.6 0.6\n  rigid\n  ${spec}\n`, go + 200, `${go} right down\n`, (w) => { const h = pos(w, 'hero'), c = pos(w, 'c'); if (w.tick > go) far = Math.max(far, Math.hypot(h[0]! + 0.1 - c[0]!, h[1]! + 0.2 - c[1]!, h[2]! + 0.1 - c[2]!)); });
  tell(`joint ${spec.split(' ')[1]}`, { left: far > reach });
}

if (args.includes('--out')) writeFileSync(opt('--out', ''), JSON.stringify(out));
for (const [cell, c] of Object.entries(out)) console.log(`${cell}: ${Object.entries(c).map(([k, x]) => `${k} ${x.filter((v) => (k === 'carried' ? (v as number) > 0 : v)).length}/${x.length}`).join(', ')}`);
