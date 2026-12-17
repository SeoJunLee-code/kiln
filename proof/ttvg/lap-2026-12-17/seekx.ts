// Instrumented copy of src/trial.ts seek(), for diagnosis only (src/ is not edited).
// usage: node seekx.ts GAMEDIR '{"pre":[[t,"down"|"up",key],...],"at":4700,"seek":{...},"select":"spread"|"progress","cap":120,"log":40}'
import { Game, Player } from '../../../src/prove.ts';
import { ONE } from '../../../src/fx.ts';
import type { Seen } from '../../../src/prove.ts';

const KEY: Record<string, string> = { Enter: 'Enter', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', Space: ' ' };
const [dir, cfgS] = process.argv.slice(2);
const cfg = JSON.parse(cfgS);
const game = await Game.open(dir);
let p = Player.open(game);
const go = (t: number): void => { while (p.ms < t - 1e-6) p.frame(); };
for (const [t, kind, k] of [[1000, 'down', 'Enter'], [1100, 'up', 'Enter'], ...(cfg.pre ?? [])] as [number, string, string][]) { go(t); kind === 'down' ? p.keyDown(KEY[k]) : p.keyUp(KEY[k]); }
go(cfg.at);
console.log(`at ${p.ms.toFixed(0)} ms screen: ${p.screen().read().replace(/\n/g, ' | ')}`);

const num = (v: unknown): number => (v as number) / ONE;
import { readFileSync } from 'node:fs';
const src = readFileSync(dir + '/race.kiln', 'utf8');
const pts = /path=([\d.,;-]+)/.exec(src)![1].split(';').map((xy) => xy.split(',').map(Number));
const segs: { ax: number; az: number; dx: number; dz: number; len: number; s0: number }[] = [];
let L = 0;
for (let i = 0; i < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length]; const len = Math.hypot(bx - ax, bz - az); segs.push({ ax, az, dx: bx - ax, dz: bz - az, len, s0: L }); L += len; }
function along(x: number, z: number): number {
  let best = 1e9, bs = 0;
  for (const g of segs) { let u = ((x - g.ax) * g.dx + (z - g.az) * g.dz) / (g.len * g.len); u = Math.max(0, Math.min(1, u)); const d = Math.hypot(g.ax + u * g.dx - x, g.az + u * g.dz - z); if (d < best) { best = d; bs = g.s0 + u * g.len; } }
  return bs;
}
function prog(q: Player): { lap: number; gate: number; x: number; y: number; z: number; speed: number; dir: number; score: number } {
  const w = q.world, id = w.match('player')[0];
  const c = w.get(id, 'car')!, pos = w.get(id, 'pos')!;
  const lap = c.lap as number, gate = c.gate as number;
  const x = num(pos.x), y = num(pos.y), z = num(pos.z);
  let sa = along(x, z);
  if (lap === 1 && sa > 0.5 * L) sa -= L;
  let score = (lap - 1) * L + sa - (y > 2 ? 1000 : 0);
  if (cfg.metric === 'gate') {
    const gates = w.match('#gate').map((g) => [w.names[g] ?? '', g] as [string, number]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((e) => e[1]);
    const n = gates.length, g = gates[gate % n], gp = w.get(g, 'pos')!, gb = w.get(g, 'box')!, b = w.get(id, 'box')!;
    const d = Math.abs(num(gp.x) + num(gb.w) / 2 - x - num(b.w) / 2) + Math.abs(num(gp.z) + num(gb.d) / 2 - z - num(b.d) / 2);
    score = ((lap - 1) * n + gate) * 100 - d - (y > 2 ? 10000 : 0);
  }
  return { lap, gate, x: +x.toFixed(1), y: +y.toFixed(1), z: +z.toFixed(1), speed: +num(c.speed).toFixed(1), dir: +num(c.dir).toFixed(1), score: +score.toFixed(1) };
}
console.log(`start prog ${JSON.stringify(prog(p))}`);
console.log(`track centre line length L=${L.toFixed(1)}`);

const s = cfg.seek, cap = cfg.cap ?? 120, select = cfg.select ?? 'spread', logEvery = cfg.log ?? 40;
const t0 = performance.now(), see = new RegExp(s.see);
const choices = (s.choices ?? [[], ...s.keys.map((k: string) => [k])]).map((c: string[]) => c.map((k) => KEY[k]));
const stepMs = s.step ?? 250, horizon = p.ms + (s.within ?? 120000), width = s.width ?? 24, maxTries = s.tries ?? 40000;
const sees = (x: Seen): boolean => x.read().split('\n').some((l) => see.test(l));
const moved = p.keyed(choices);
console.log(`moved (keyed) ids: ${JSON.stringify(moved)} names ${moved.map((i) => p.world.names[i])}; choices ${JSON.stringify(choices)}`);
const place = (q: Player): number[] => moved.flatMap((id) => { const v = q.world.get(id, 'pos'); return v ? [Math.round((v.y as number) * 4 / ONE), Math.round((v.x as number) * 4 / ONE), Math.round(((v.z as number) ?? 0) * 4 / ONE)] : [0, 0, 0]; });
let front: { p: Player; held: string[] }[] = [{ p: p.fork(), held: [] }], tried = 0, step = 0;
let bestEver = prog(p), bestEverMs = p.ms;
const hist = new Map<string, number>();
outer: while (front.length) {
  const next: { p: Player; held: string[]; at: number[]; k: string; sc: number }[] = [], keys = new Set<string>();
  for (const f of front) {
    for (let ci = 0; ci < choices.length; ci++) {
      if (tried >= maxTries) break;
      if (performance.now() - t0 > cap * 1000) { console.log(`CAP after ${tried} plays at step ${step}`); break outer; }
      const q = f.p.fork(); tried++;
      for (const k of f.held) if (!choices[ci].includes(k)) q.keyUp(k);
      for (const k of choices[ci]) if (!f.held.includes(k)) q.keyDown(k);
      const end = q.ms + stepMs - 1e-6;
      let hit = false;
      while (q.ms < end) { q.frame(); if (sees(q.screen())) { hit = true; break; } }
      if (hit) { console.log(`FOUND after ${tried} plays at ${q.ms.toFixed(0)} ms (${((performance.now() - t0) / 1000).toFixed(1)} s wall)`); const pr = prog(q); console.log(JSON.stringify(pr)); if (cfg.save) { const fs = await import('node:fs'); fs.writeFileSync(cfg.save, JSON.stringify(q.evidence())); } process.exit(0); }
      if (q.ms >= horizon) { q.dispose(); continue; }
      const at = place(q), k = `${at.join(',')}|${ci}`;
      if (keys.has(k)) { q.dispose(); continue; }
      keys.add(k);
      const pr = prog(q);
      if (pr.score > bestEver.score) { bestEver = pr; bestEverMs = q.ms; }
      next.push({ p: q, held: choices[ci], at, k, sc: pr.score });
    }
  }
  for (const f of front) f.p.dispose();
  let keep = next;
  if (next.length > width) {
    if (select === 'progress') {
      next.sort((a, b) => b.sc - a.sc);
      keep = next.slice(0, width); next.slice(width).forEach((x) => x.p.dispose());
    } else {
      next.sort((a, b) => { for (let i = 0; i < a.at.length; i++) if (a.at[i] !== b.at[i]) return a.at[i] - b.at[i]; return a.k < b.k ? -1 : 1; });
      const pick = new Set<number>();
      for (let i = 0; i < width; i++) pick.add(Math.round((i * (next.length - 1)) / (width - 1)));
      keep = next.filter((_, i) => pick.has(i));
      next.forEach((x, i) => { if (!pick.has(i)) x.p.dispose(); });
    }
  }
  front = keep; step++;
  for (const f of front) { const pr = prog(f.p); const key = `L${pr.lap}g${pr.gate}`; hist.set(key, (hist.get(key) ?? 0) + 1); }
  if (step % logEvery === 0 && front.length) {
    const ps = front.map((f) => prog(f.p));
    const bestF = ps.reduce((a, b) => (b.score > a.score ? b : a));
    const meanSpeed = ps.reduce((a, b) => a + b.speed, 0) / ps.length;
    const offY = ps.filter((x) => x.y > 1).length;
    console.log(`step ${step} ms=${front[0].p.ms.toFixed(0)} tried=${tried} wall=${((performance.now() - t0) / 1000).toFixed(0)}s front=${front.length} best-in-front L${bestF.lap} g${bestF.gate} s=${bestF.score} (${bestF.x},${bestF.z}) maxS-in-front/L=${(bestF.score/L).toFixed(2)} bestF=${JSON.stringify(bestF)} meanSpeed=${meanSpeed.toFixed(1)} fallen=${offY} S=[${ps.map((x) => x.score.toFixed(0)).join(' ')}]`);
  }
  if (tried >= maxTries) break;
}
if (front.length) { const w = front[0].p.world; for (const id of w.query('rigid','pos')) { const q = w.get(id,'pos')!; console.log(`rigid ${w.names[id]} at ${num(q.x).toFixed(1)},${num(q.y).toFixed(1)},${num(q.z).toFixed(1)}`); } console.log('front[0] ' + JSON.stringify(prog(front[0].p))); }
console.log(`END tried=${tried} step=${step} best ever: ${JSON.stringify(bestEver)} at ${bestEverMs.toFixed(0)} ms`);
console.log(`front-step histogram (lap/gate of kept plays, summed over steps): ${JSON.stringify(Object.fromEntries(hist))}`);
