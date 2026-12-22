// solve on races nobody looked at while src/racer.ts was written: tracks made from seeds, and saved games that were not
// among the six of docs/SOLVE-RACE-2026-12-22.ko.md.
//   node bench/raceunseen.ts [--tracks 12] [--budget 90] [--keep DIR]
// The rules were committed before the first run:
// - Track n of seed n = 1, 2, 3, ...: a loop of 4 to 10 gates round a middle, a road 3 to 7 wide between walls, 1 to 3
//   laps, 0 to 3 cars the computer drives, the player's car of its own top speed, pull and turn.
// - A track counts only if it can be driven: the engine's own computer driver (`path`, src/car.ts), in the player's car
//   and alone on the road, finishes it within 6,000 ticks. The deadline is that driver's time and a tenth. One that it
//   does not finish is left out and said; so tracks that driver cannot do are not measured here.
// - A saved game keeps its expects. Where it has none for the end of the race, `expect event END by 3000` is added.
// - Solved: solve says so, and the input it wrote passes `test`, with the end of the race given by the player's car.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), cli = join(ROOT, 'src/cli.ts');
const arg = (k: string, d: string): string => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const SAVED = [
  'proof/ttvg/s2-template-2026-12-22/S2-kiln-1/run/game/race.kiln',
  'proof/ttvg/s2-templates-2026-12-21/S2-kiln-2/run/race.kiln',
  'proof/ttvg/s2-templates-2026-12-21/S2-kiln-2/run/game/game.kiln',
  'proof/ttvg/v13-s2-2026-12-17-void/S2-kiln-1/run/game/race.kiln',
];

export interface Track { seed: number; gates: number; wide: number; laps: number; rivals: number; around: number; text: (alone: boolean, by: number) => string }
export function track(seed: number): Track {
  let s = Math.imul(seed, 2654435761) >>> 0;
  const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s >>> 8) / 16777216; }, from = (a: number, b: number): number => a + rnd() * (b - a), whole = (a: number, b: number): number => Math.floor(from(a, b + 1));
  for (let i = 0; i < 20; i++) s = Math.imul(s ^ (s >>> 15), 2246822519) + i >>> 0;   // neighbouring seeds are no neighbours
  const gates = whole(4, 10), wide = whole(3, 7), laps = whole(1, 3), rivals = whole(0, 3), mid = 30, turnAt = from(0, 6.28);
  const pts = Array.from({ length: gates }, (_, i): [number, number] => {
    const a = turnAt + ((i + from(-0.25, 0.25)) / gates) * 2 * Math.PI, r = from(10, 24);
    return [Math.round((mid + Math.cos(a) * r) * 10) / 10, Math.round((mid + Math.sin(a) * r) * 10) / 10];
  });
  const top = whole(8, 13), accel = whole(8, 12), turn = whole(110, 180);
  const off = (x: number, z: number): number => Math.min(...pts.map((a, i) => {
    const b = pts[(i + 1) % gates], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
  }));
  const rows = (mark: (d: number) => string): string => Array.from({ length: 2 * mid }, (_, z) => `    ${Array.from({ length: 2 * mid }, (_, x) => mark(off(x + 0.5, z + 0.5))).join('')}`).join('\n');
  const d = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]], len = Math.hypot(d[0], d[1]), dir = Math.round((Math.atan2(d[0], -d[1]) * 180) / Math.PI + 360) % 360;
  const place = (back: number): string => { const t = wide / 2 + 2 - back; return `${(pts[0][0] + (d[0] / len) * t - 0.4).toFixed(2)} 0.2 ${(pts[0][1] + (d[1] / len) * t - 0.4).toFixed(2)}`; };
  const way = [...pts.slice(1), pts[0]].map((p) => p.join(',')).join(';'), tops = Array.from({ length: rivals }, () => (top * from(0.7, 1)).toFixed(1));
  const car = (name: string, at: string, more: string): string => `entity ${name}\n  car ${more} accel=${accel} turn=${turn} road=road dir=${dir}\n  pos ${at}\n  vel\n  box 0.8 0.5 0.8\n`;
  return {
    seed, gates, wide, laps, rivals, around: Math.round(pts.reduce((n, a, i) => n + Math.hypot(a[0] - pts[(i + 1) % gates][0], a[1] - pts[(i + 1) % gates][1]), 0)),
    text: (alone, by) => ['world hz=60\n', `entity run\n  race laps=${laps} gates=post count=1 end=done\n`,
      ...pts.map((p, i) => `entity post${i + 1}\n  tag post\n  pos ${(p[0] - wide / 2).toFixed(2)} 0 ${(p[1] - wide / 2).toFixed(2)}\n  box ${wide} 1 ${wide}\n`),
      car('mine', place(0), `top=${top}${alone ? ` path=${way}` : ''}`), ...(alone ? [] : tops.map((t, i) => car(`other${i + 1}`, place(2 * (i + 1)), `top=${t} path=${way}`))),
      `entity ground\n  pos 0 0.7 0\n  tag road\n  tiles plane=xz depth=0.05 solid=X\n${rows((o) => (o < wide / 2 ? 'r' : '.'))}\n`, `entity walls\n  pos 0 -1 0\n  tiles plane=xz depth=2\n${rows((o) => (o >= wide / 2 && o < wide / 2 + 1.5 ? '#' : '.'))}\n`,
      `expect event done by ${by}\n`].join('\n'),
  };
}

const kiln = (cwd: string, ...a: string[]): string => { const r = spawnSync(process.execPath, [cli, ...a], { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }); return r.stdout + r.stderr; };

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  const dir = arg('--keep', '') || mkdtempSync(join(tmpdir(), 'kiln-unseen-')), budget = arg('--budget', '90'), want = +arg('--tracks', '12');
  mkdirSync(dir, { recursive: true });
  const rows: { name: string; ok: boolean; s: number }[] = [];
  const one = (name: string, cwd: string, file: string, end: string, what: string): void => {
    const input = join(dir, `${name}.input`), t0 = performance.now(), said = kiln(cwd, 'solve', file, '--budget', budget, '--out', input), s = (performance.now() - t0) / 1000;
    const solved = /^ok solved/m.test(said), t = solved ? kiln(cwd, 'test', file, '--input', input, '--events') : '';
    const by = new RegExp(`^event (\\d+) ${end} (\\S+)`, 'm').exec(t), text = readFileSync(join(cwd, file), 'utf8');
    const mine = by && !new RegExp(`^entity ${by[2]}\\n(?:  .*\\n)*?  car .*path=`, 'm').test(text), ok = solved && /^ok /m.test(t) && !!mine;
    rows.push({ name, ok, s });
    console.log(`${ok ? 'solved' : 'NOT   '} ${name} ${s.toFixed(1)}s ${what} ${ok ? `end at tick ${by![1]} by ${by![2]}` : said.split('\n').find((l) => /^(fail|E |FAIL)/.test(l))?.slice(0, 300) ?? t.slice(-200)}`);
  };
  let made = 0;
  for (let seed = 1; made < want && seed <= want * 4; seed++) {
    const k = track(seed), what = `gates=${k.gates} wide=${k.wide} laps=${k.laps} rivals=${k.rivals} around=${k.around}`;
    writeFileSync(join(dir, `alone${seed}.kiln`), k.text(true, 6000));
    const end = /^event (\d+) lap mine$/gm, laps = [...kiln(dir, 'run', `alone${seed}.kiln`, '--ticks', '6000', '--events').matchAll(end)].map((m) => +m[1]);
    if (laps.length < k.laps) { console.log(`left out: track ${seed} ${what}: the computer's driver does not finish it alone (${laps.length} laps)`); continue; }
    made++;
    const by = Math.ceil(laps[k.laps - 1] * 1.1);
    writeFileSync(join(dir, `track${seed}.kiln`), k.text(false, by));
    one(`track${seed}`, dir, `track${seed}.kiln`, 'done', `${what} by=${by}`);
  }
  SAVED.forEach((f, i) => {
    const at = join(ROOT, dirname(f)), text = readFileSync(join(ROOT, f), 'utf8'), end = /^ {2}race .*\bend=(\S+)/m.exec(text)?.[1] ?? 'finish', has = new RegExp(`^expect event ${end} `, 'm').test(text);
    // Beside the original, where its scripts and pictures are; taken away after.
    const name = `unseen-tmp${i}.kiln`;
    writeFileSync(join(at, name), has ? text : `${text}\nexpect event ${end} by 3000\n`);
    try { one(`saved${i + 1}`, at, name, end, `${f}${has ? '' : ' +goal'}`); } finally { rmSync(join(at, name)); }
  });
  const times = rows.filter((r) => r.ok).map((r) => r.s).sort((a, b) => a - b), n = times.length;
  console.log(`solved ${n} of ${rows.length}; of those: median ${n ? ((times[(n - 1) >> 1] + times[n >> 1]) / 2).toFixed(1) : '-'} s, worst ${n ? times[n - 1].toFixed(1) : '-'} s, over 45 s ${times.filter((t) => t > 45).length}`);
}
