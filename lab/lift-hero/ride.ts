// A hero rides a lift while crates fall on both: the place where the lifts of #536 meet the sweep of #545. Counts over random rides.
//   node lab/lift-hero/ride.ts [--root DIR] [--physics box2d|box3d|rapier] [--flat (2D)] [--runs 300] [--seed 0] [--how all|up|both|roof|still] [--list]
//   up: the lift goes up and down. both: along too. roof: a ceiling over its way. still: the lift stands (vel, no pace).
// hero: a crate more than 0.1 inside the hero at some tick. lift: more than 0.1 inside the lift. floor: the hero more than 0.05 inside the lift,
// or fallen through it. leapt: the hero went 0.15 further in a tick than its own and the lift's speed. through: a crate that was over the lift is
// under it, though it never left it at a side. stuck: the lift (no roof) did not go half its way. sum: the ticks with more than 0.02, hero and lift. ends: the hash
// of where everything was at the last tick.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(n); return i >= 0 ? args[i + 1]! : d; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href;
const { parseScene } = await import(new URL('src/scene.ts', root).href), { parseInput, step } = await import(new URL('src/sim.ts', root).href), { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href);
const flat = args.includes('--flat'), physics = opt('--physics', flat ? 'box2d' : 'box3d'), runs = Number(opt('--runs', '300')), seed = Number(opt('--seed', '0')), only = opt('--how', 'all'), list = args.includes('--list');
await loadBackend(physics);
const ONE = 65536, random = (at: number) => (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
type V = number[];
const dot = (a: V, b: V): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!, cross = (a: V, b: V): V => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const X: V[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Least overlap of an unturned box (half `h`) and one turned by quat `q` (half `g`), `d` apart; 0 or less: apart. */
function depth(h: V, g: V, d: V, q: V): number {
  const [x, y, z, w] = q as [number, number, number, number], A: V[] = [[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]];
  let least = Infinity;
  for (const n0 of [...X, ...A, ...X.flatMap((e) => A.map((a) => cross(e, a)))]) {
    const l = Math.hypot(...n0); if (l < 1e-3) continue;
    const n = n0.map((c) => c / l);
    least = Math.min(least, h[0]! * Math.abs(n[0]!) + h[1]! * Math.abs(n[1]!) + h[2]! * Math.abs(n[2]!) + g[0]! * Math.abs(dot(A[0]!, n)) + g[1]! * Math.abs(dot(A[1]!, n)) + g[2]! * Math.abs(dot(A[2]!, n)) - Math.abs(dot(d, n)));
  }
  return least;
}
const three = (a: string, b: string): string => (flat ? a : b);
for (const how of only === 'all' ? ['up', 'both', 'roof', 'still'] : [only]) {
  const rnd = random(277 + seed * 1009), hit = { hero: 0, lift: 0, floor: 0, leapt: 0, through: 0, stuck: 0, sum: 0 }, state = createHash('sha256'); let worst = 0, worstLift = 0;
  for (let k = 0; k < runs; k++) {
    const n = 2 + Math.floor(rnd() * 5), S: V[] = [], g = 20 + rnd() * 15, pace = 0.5 + rnd() * 4, along = how === 'both' ? (rnd() - 0.5) * 3 : 0;
    // The lift: 4 wide, its top at 0 to begin with; it goes between y -4 and 0. The hero stands on it.
    let text = `world gravity=0,${g.toFixed(1)} physics=${physics}\nentity lift\n  pos -2 0${three('', ' -2')}\n  box 4 ${three('0.5', '0.5 4')}\n  solid\n  vel ${along.toFixed(3)} 0${three('', ' 0')}\n${how === 'still' ? '' : `  pace y -4 0 ${pace.toFixed(3)}\n`}`;
    text += `entity hero\n  pos -0.4 -1${three('', ' -0.4')}\n  box 0.8 1${three('', ' 0.8')}\n  vel\n  body\n  ctrl 4 12${three('', ' xz')}\n`;
    if (how === 'roof') text += `entity roof\n  pos -8 -7${three('', ' -8')}\n  box 16 1${three('', ' 16')}\n  solid\n`;
    const top = how === 'roof' ? 4 : 12;
    for (let i = 0; i < n; i++) {
      const w = 0.4 + rnd() * 0.8, h = 0.4 + rnd() * 0.8, d = flat ? 1 : 0.4 + rnd() * 0.8; S.push([w / 2, h / 2, d / 2]);
      text += `entity c${i}\n  pos ${(-1.6 + rnd() * 2.2).toFixed(3)} ${(how === 'roof' ? -5.9 + rnd() * 2 : -4 - rnd() * (top - 4)).toFixed(3)}${flat ? '' : ` ${(-1.6 + rnd() * 2.2).toFixed(3)}`}\n  box ${w.toFixed(3)} ${h.toFixed(3)}${flat ? '' : ` ${d.toFixed(3)}`}\n  rigid density=${(0.5 + rnd() * 4).toFixed(1)}\n`;
    }
    const keys: [number, string][] = [];
    for (let t = 1; t < 230; t += 10 + Math.floor(rnd() * 60)) {
      const key = ['right', 'left', 'up', 'down'][Math.floor(rnd() * (flat ? 2 : 4))]!, len = 3 + Math.floor(rnd() * 12); keys.push([t, `${key} down`], [t + len, `${key} up`]);
      if (rnd() < 0.4) { const u = t + Math.floor(rnd() * 15), jump = flat ? 'up' : 'a'; keys.push([u, `${jump} down`], [u + 12, `${jump} up`]); }
    }
    const w = parseScene(text).world, input = parseInput(`${keys.sort((a, b) => a[0] - b[0]).map((e) => e.join(' ')).join('\n')}\n`), hero = w.ids.get('hero')!, lift = w.ids.get('lift')!;
    const at = (id: number, s: V): V => { const p: any = w.get(id, 'pos'); return [p.x / ONE + s[0]!, p.y / ONE + s[1]!, flat ? 0 : p.z / ONE + s[2]!]; };
    const H = [0.4, 0.5, flat ? 0.5 : 0.4], L = [2, 0.25, flat ? 0.5 : 2], over: boolean[] = S.map(() => true);
    let most = 0, mostL = 0, sunk = false, leap = false, thru = false, lo = 0, hi = -9, was: V | null = null, wasL: V | null = null, heroOn = true;
    for (let t = 0; t < 240; t++) {
      step(w, input);
      const c = at(hero, H), l = at(lift, L); lo = Math.min(lo, l[1]!); hi = Math.max(hi, l[1]!);
      if (was && wasL) {
        const move = Math.hypot(c[0]! - was[0]!, c[2]! - was[2]!) - Math.hypot(l[0]! - wasL[0]!, l[2]! - wasL[2]!);
        if (move > 0.15) { if (list) console.log(`  ${how} #${k} tick ${t} the hero leapt ${move.toFixed(3)}: ${was.map((x) => x.toFixed(3))} -> ${c.map((x) => x.toFixed(3))}, the lift ${wasL.map((x) => x.toFixed(3))} -> ${l.map((x) => x.toFixed(3))}`); leap = true; }
      }
      was = c; wasL = l;
      const beyond = Math.max(Math.abs(c[0]! - l[0]!) - 2.4, flat ? -9 : Math.abs(c[2]! - l[2]!) - 2.4);
      if (beyond > 0) heroOn = false;
      if (heroOn && c[1]! + 0.5 - (l[1]! - 0.25) > 0.05) sunk = true;
      for (let i = 0; i < n; i++) {
        const id = w.ids.get(`c${i}`)!, q: any = w.get(id, 'quat'), s = S[i]!, p = at(id, s), Q = q ? [q.x / ONE, q.y / ONE, q.z / ONE, q.w / ONE] : [0, 0, 0, 1], r = Math.hypot(...s);
        const e = depth(H, s, p.map((x, j) => x - c[j]!), Q), f = depth(L, s, p.map((x, j) => x - l[j]!), Q);
        if (list && most <= 0.1 && e > 0.1) console.log(`  ${how} #${k} tick ${t} c${i} in the hero by ${e.toFixed(3)}`);
        if (list && mostL <= 0.1 && f > 0.1) console.log(`  ${how} #${k} tick ${t} c${i} in the lift by ${f.toFixed(3)}`);
        most = Math.max(most, e); mostL = Math.max(mostL, f); if (e > 0.02) hit.sum++; if (f > 0.02) hit.sum++;
        if (Math.abs(p[0]! - l[0]!) > 2 + r || (!flat && Math.abs(p[2]! - l[2]!) > 2 + r)) over[i] = false;
        if (over[i] && p[1]! > l[1]! + 0.25 && Math.abs(p[0]! - l[0]!) < 2 && (flat || Math.abs(p[2]! - l[2]!) < 2)) thru = true;
      }
    }
    for (const id of w.query('pos')) { const p: any = w.get(id, 'pos'), q: any = w.get(id, 'quat'); state.update(`${p.x},${p.y},${p.z},${q?.x},${q?.y},${q?.z},${q?.w};`); }
    freeLink(w);
    worst = Math.max(worst, most); worstLift = Math.max(worstLift, mostL);
    if (most > 0.1) hit.hero++; if (mostL > 0.1) hit.lift++; if (sunk) hit.floor++; if (leap) hit.leapt++; if (thru) hit.through++;
    if ((how === 'up' || how === 'both') && hi - lo < Math.min(4, pace * 4) / 2) hit.stuck++;
  }
  console.log(`${flat ? '2D' : '3D'} ${physics} ${how.padEnd(5)} rides=${runs} hero=${hit.hero} (${worst.toFixed(3)}) lift=${hit.lift} (${worstLift.toFixed(3)}) floor=${hit.floor} leapt=${hit.leapt} through=${hit.through} stuck=${hit.stuck} sum=${hit.sum} ends=${state.digest('hex').slice(0, 8)}`);
}
