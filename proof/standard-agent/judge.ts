// Spec-side checks of a kept Standard proof run (proof/standard-agent/runN), measured from the
// game's scenes and runs, not from its own expects. They hold what JUDGE.md (run 1) found thin:
//   B  title to end in one command from one recorded input (its `scene NAME.kiln` lines split it
//      per scene; not one NAME.input per scene), no life lost, 12 gems shown, and the 12 carried,
//      not written into the end screen;
//   C  with 3 gems of 4 the hero touches the exit or what shuts it, and nothing loads;
//   D  after a fall: one life less, the hero at the start, every gem of the level back, after at
//      least one gem was taken;
//   G  game over, then Enter: level 1 again with 3 lives and no gems;
//   P  spec item 3: every level has empty space inside its footprint, and falling there costs one
//      life and puts the hero back at the start.
// The game's names (hero, the gem and life counters, the inputs) differ from run to run, so each
// run has a judge.json written by the judge, not by the agent. Usage:
//   node proof/standard-agent/judge.ts proof/standard-agent/run1     (exit 1 if a check fails)
// It is a tool beside the game, not part of any engine build.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { segments } from '../../src/commands.ts';

const CLI = fileURLToPath(new URL('../../src/cli.ts', import.meta.url));

export type Names = {
  hero: string; gems: string; lives: string; title: string; levels: string[]; end: string; gameover: string;
  inputs: { B: string; C: string; D: string; G: string };
};
export type Verdict = { check: string; ok: boolean; note: string };

const kiln = (dir: string, args: string[]): string => {
  try { return execFileSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return String((e as { stdout?: string }).stdout ?? ''); }
};
type Sample = { tick: number; v: Record<string, string> };
const samples = (out: string): Sample[] => out.split('\n').filter((l) => l.startsWith('watch ')).map((l) => {
  const [, t, ...kv] = l.split(' ');
  return { tick: +t, v: Object.fromEntries(kv.map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)])) };
});
const vec = (s: string): number[] => s.split(',').map(Number);
const ticks = (n: number): string => Array.from({ length: n + 1 }, (_, i) => i).join(',');
const lastTick = (out: string): number => +(/tick=(\d+)/.exec(out.trim().split('\n').at(-1) ?? '')?.[1] ?? 0);

// The scene as boxes: each entity with its prefab's lines first, then its own.
type Box = { name: string; pos: number[]; size: number[]; solid: boolean; lines: string[] };
export function boxes(text: string): Box[] {
  const blocks = new Map<string, { kind: string; lines: string[] }>(), order: string[] = [];
  let cur: string[] | undefined;
  for (const raw of text.split('\n')) {
    const m = /^(prefab|entity) (\S+)/.exec(raw);
    if (m) { cur = []; blocks.set(`${m[1]} ${m[2]}`, { kind: m[1], lines: cur }); if (m[1] === 'entity') order.push(m[2]); continue; }
    if (/^\S/.test(raw)) cur = undefined; else if (cur && raw.trim()) cur.push(raw.trim());
  }
  const flat = (lines: string[]): string[] => lines.flatMap((l) => l.startsWith('like ') ? flat(blocks.get(`prefab ${l.slice(5)}`)?.lines ?? []) : [l]);
  return order.map((name) => {
    const lines = flat(blocks.get(`entity ${name}`)!.lines);
    const num = (k: string): number[] | undefined => { const l = lines.findLast((x) => x.startsWith(`${k} `)); return l?.split(/\s+/).slice(1, 4).map(Number); };
    return { name, pos: num('pos') ?? [0, 0, 0], size: num('box') ?? [0, 0, 0], solid: lines.includes('solid'), lines };
  });
}
// The walls of a tile map on the ground plane, a box per cell that is not '.' (taken as solid: a
// hole under a wall is no hole).
function cells(b: Box): Box[] {
  const t = b.lines.findIndex((l) => l.startsWith('tiles ') && l.includes('plane=xz'));
  if (t < 0) return [];
  const depth = +(/depth=([\d.]+)/.exec(b.lines[t])?.[1] ?? 1), out: Box[] = [];
  for (let r = t + 1, z = 0; r < b.lines.length && !b.lines[r].includes(' '); r++, z++)
    [...b.lines[r]].forEach((c, x) => { if (c !== '.') out.push({ name: b.name, pos: [b.pos[0] + x, b.pos[1], b.pos[2] + z], size: [1, depth, 1], solid: true, lines: [] }); });
  return out;
}
const gap = (a: number[], as: number[], b: number[], bs: number[]): number =>
  Math.max(...[0, 1, 2].map((i) => Math.max(b[i] - (a[i] + as[i]), a[i] - (b[i] + bs[i]), 0)));

export function judge(game: string, n: Names, only = 'BCDGP'): Verdict[] {
  const out: Verdict[] = [], text = (f: string): string => readFileSync(join(game, f), 'utf8');
  const watch = `${n.gems},${n.lives}`;

  // B: one command from the title screen to the end screen.
  if (only.includes('B')) {
    const r = kiln(game, ['test', n.title, '--input', n.inputs.B, '--follow', '--watch', watch, '--at', '1']);
    const path = /path=(\S+)/.exec(r)?.[1] ?? '', s = samples(r), end = s.at(-1);
    const want = [n.title, ...n.levels, n.end].join('>');
    const lost = s.some((x) => +x.v[n.lives] < 3);
    const alone = samples(kiln(game, ['run', n.end, '--ticks', '30', '--watch', watch]));
    const carried = alone.at(-1)?.v[n.gems] !== '12';
    // One recording: the B input holds every scene's part (test --follow then reads no NAME.input),
    // or no scene after the first has a NAME.input of its own that --follow would take.
    const parts = segments(readFileSync(join(game, n.inputs.B), 'utf8'));
    const own = [...n.levels, n.end].map((f) => f.replace(/\.kiln$/, '.input')).filter((f) => existsSync(join(game, f)));
    const one = Array.isArray(parts) || !own.length;
    const ok = path === want && /^ok /m.test(r) && end?.v[n.gems] === '12' && !lost && carried && one;
    out.push({ check: 'B', ok, note: `path ${path || 'none'}; end gems ${end?.v[n.gems]} lives ${end?.v[n.lives]}; a life lost: ${lost}; the end screen alone shows ${alone.at(-1)?.v[n.gems]} gems (${carried ? 'carried' : 'written into it, not carried'}); ${Array.isArray(parts) ? `one recorded input, ${parts.length} part(s)` : one ? 'one input, the later scenes with none' : `not one recording: ${n.inputs.B}, then ${own.join(', ')} by --follow`}${/^E /m.test(r) ? `; ${r.split('\n').find((l) => l.startsWith('E '))}` : ''}` });
  }

  const [l1] = n.levels, scene1 = boxes(text(l1));
  const hero = scene1.find((b) => b.name === n.hero)!;

  // C: three gems of four, the hero touches the exit or the solid that shuts it, nothing loads.
  if (only.includes('C')) {
    const exit = scene1.filter((b) => b.lines.some((l) => l.startsWith('trigger ') && / load:/.test(l)));
    const shut = new Set(scene1.flatMap((b) => b.lines.flatMap((l) => [...l.matchAll(/despawn:(\S+)/g)].map((m) => m[1]))));
    const targets = [...exit, ...scene1.filter((b) => shut.has(b.name) && b.solid)];
    const len = lastTick(kiln(game, ['run', l1, '--input', n.inputs.C]));
    const r = kiln(game, ['run', l1, '--input', n.inputs.C, '--watch', `${n.gems},${n.hero}.pos`, '--at', ticks(len)]);
    let closest = Infinity, touched = -1;
    for (const x of samples(r)) {
      if (x.v[n.gems] !== '3') continue;
      const d = Math.min(...targets.map((t) => gap(vec(x.v[`${n.hero}.pos`]), hero.size, t.pos, t.size)));
      if (d < closest) closest = d;
      if (d <= 0.05 && touched < 0) touched = x.tick;
    }
    const loaded = / load=/.test(r.trim().split('\n').at(-1) ?? '');
    out.push({ check: 'C', ok: touched >= 0 && !loaded, note: `with 3 gems the hero ${touched >= 0 ? `touches ${targets.map((t) => t.name).join('/')} at tick ${touched}` : `comes no nearer than ${closest === Infinity ? 'n/a' : closest.toFixed(2)} to ${targets.map((t) => t.name).join('/')}`}; loads: ${loaded}` });
  }

  // D: a fall in level 1 costs one life, puts the hero at the start and every gem back.
  if (only.includes('D')) {
    const len = lastTick(kiln(game, ['run', l1, '--input', n.inputs.D]));
    const s = samples(kiln(game, ['run', l1, '--input', n.inputs.D, '--watch', `${n.gems},${n.lives},${n.hero}.pos`, '--at', ticks(len)]));
    const fall = s.findIndex((x, i) => i > 0 && +x.v[n.lives] === +s[i - 1].v[n.lives] - 1);
    const before = s.slice(0, Math.max(fall, 0)), taken = before.some((x) => +x.v[n.gems] > +s[0].v[n.gems]);
    const after = s.at(-1)!, count = (t: number): number => kiln(game, ['run', l1, '--input', n.inputs.D, '--ticks', String(t), '--observe']).split('\n').filter((l) => /^\S+ pos=/.test(l)).length;
    const back = fall > 0 && after.v[`${n.hero}.pos`] === hero.pos.join(',') && after.v[n.gems] === s[0].v[n.gems] && count(len) === count(1);
    out.push({ check: 'D', ok: fall > 0 && taken && back && +after.v[n.lives] === +s[0].v[n.lives] - 1, note: `fall at tick ${fall > 0 ? s[fall].tick : 'none'}; a gem taken before it: ${taken}; at the end lives ${after.v[n.lives]}, gems ${after.v[n.gems]}, hero ${after.v[`${n.hero}.pos`]} (start ${hero.pos.join(',')}), placed entities ${count(len)} of ${count(1)}` });
  }

  // G: the third life lost is game over; Enter there gives level 1 with 3 lives and no gems.
  if (only.includes('G')) {
    const r = kiln(game, ['test', l1, '--input', n.inputs.G, '--follow', '--watch', watch, '--at', '1']);
    const lines = r.split('\n'), i = lines.findIndex((l) => l.startsWith(`scene ${n.gameover}`));
    const next = i < 0 ? undefined : samples(lines.slice(i + 1).join('\n'))[0];
    const ok = i > 0 && /^scene /.test(lines[i]) && lines[i].includes(`load=${l1}`) && next?.v[n.lives] === '3' && next?.v[n.gems] === '0';
    out.push({ check: 'G', ok, note: i < 0 ? 'no game over screen on the way' : `after ${n.gameover}: ${/load=(\S+)/.exec(lines[i])?.[1]} with lives ${next?.v[n.lives]}, gems ${next?.v[n.gems]}` });
  }

  // P (spec item 3): in every level, a hole inside the footprint of its solids, and a fall there.
  for (const level of only.includes('P') ? n.levels : []) {
    const all = boxes(text(level)), h = all.find((b) => b.name === n.hero)!;
    const solids = [...all.filter((b) => b.solid && b.name !== n.hero), ...all.flatMap(cells)];
    const lo = [0, 2].map((i) => Math.min(...solids.map((b) => b.pos[i]))), hi = [0, 2].map((i) => Math.max(...solids.map((b) => b.pos[i] + b.size[i])));
    let hole: number[] | undefined;
    for (let i = 0; lo[0] + i / 4 + h.size[0] <= hi[0]; i++) for (let j = 0; lo[1] + j / 4 + h.size[2] <= hi[1]; j++) {
      const x = +(lo[0] + i / 4).toFixed(3), z = +(lo[1] + j / 4).toFixed(3);
      if (solids.some((b) => x < b.pos[0] + b.size[0] && b.pos[0] < x + h.size[0] && z < b.pos[2] + b.size[2] && b.pos[2] < z + h.size[2])) continue;
      if (!hole || Math.hypot(x - h.pos[0], z - h.pos[2]) < Math.hypot(hole[0] - h.pos[0], hole[1] - h.pos[2])) hole = [x, z];
    }
    if (!hole) { out.push({ check: `P ${level}`, ok: false, note: `no empty space inside the footprint x ${lo[0]}..${hi[0]}, z ${lo[1]}..${hi[1]}: nothing to fall from` }); continue; }
    const s = samples(kiln(game, ['run', level, '--set', `10 ${n.hero} pos x=${hole[0]} z=${hole[1]}`, '--ticks', '300', '--watch', `${n.lives},${n.hero}.pos`, '--at', '9,300']));
    const [a, b] = s, ok = !!b && +b.v[n.lives] === +a.v[n.lives] - 1 && b.v[`${n.hero}.pos`] === h.pos.join(',');
    out.push({ check: `P ${level}`, ok, note: `hero put over the hole at x ${hole[0]}, z ${hole[1]}: lives ${a?.v[n.lives]} -> ${b?.v[n.lives]}, hero at ${b?.v[`${n.hero}.pos`]} (start ${h.pos.join(',')})` });
  }
  return out;
}

// A copy of a game folder to change and judge again (the tests take parts out or put them in).
export function copy(game: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-judge-'));
  cpSync(game, dir, { recursive: true });
  return dir;
}
export const edit = (dir: string, file: string, from: string | RegExp, to: string): void => {
  const t = readFileSync(join(dir, file), 'utf8'), u = t.replace(from, to);
  if (u === t) throw new Error(`${file}: nothing to change for ${from}`);
  writeFileSync(join(dir, file), u);
};

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('judge.ts')) {
  const run = process.argv[2];
  if (!run) { console.error('usage: node proof/standard-agent/judge.ts RUNDIR'); process.exit(2); }
  const names = JSON.parse(readFileSync(join(run, 'judge.json'), 'utf8')) as Names;
  const v = judge(join(run, 'game'), names);
  for (const x of v) console.log(`${x.ok ? 'pass' : 'FAIL'} ${x.check}: ${x.note}`);
  process.exit(v.every((x) => x.ok) ? 0 : 1);
}
