// Closed-loop driver: plays the game from its title like a tester (Enter, then arrow keys), each
// frame reading the player's car (pos, dir, speed) and steering toward waypoints (the rival's
// path, which follows the track). Writes the keys as a trial plan (ms), and prints HUD text over time.
// node drive.ts GAMEDIR OUT.plan.json [--look N] [--laps N]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Game, Player } from '../../../src/prove.ts';

const ONE = 65536;
const [dir, out] = process.argv.slice(2);
const arg = (n: string, d: number): number => { const i = process.argv.indexOf(n); return i >= 0 ? +process.argv[i + 1] : d; };
const look = arg('--look', 3), wantLaps = arg('--laps', 3);
const race = readFileSync(join(dir, 'race.kiln'), 'utf8');
const pathStr = /entity rival[\s\S]*?path=([-\d.,;]+)/.exec(race)![1];
const pts = pathStr.split(';').map((p) => p.split(',').map(Number) as [number, number]);

const game = await Game.open(dir);
const p = Player.open(game);
const events: object[] = [];
const NAME: Record<string, string> = { ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight' };
const held = new Set<string>();
const set = (k: string, on: boolean): void => {
  if (on === held.has(k)) return;
  const t = Math.floor(p.ms + 1e-6);
  if (on) { p.keyDown(k); held.add(k); events.push({ t, down: NAME[k] }); } else { p.keyUp(k); held.delete(k); events.push({ t, up: NAME[k] }); }
};
// Title: press Enter.
p.wait(0.2); events.push({ t: Math.floor(p.ms + 1e-6), down: 'Enter' }); p.keyDown('Enter'); p.wait(0.1); events.push({ t: Math.floor(p.ms + 1e-6), up: 'Enter' }); p.keyUp('Enter');
while (!p.world.ids.has('player') && p.ms < 5000) p.frame();
const raceStartMs = p.ms;
const id = () => p.world.ids.get('player')!;
// First waypoint: the nearest path point ahead of the start heading.
let aim = 0;
{
  const pos = p.world.get(id(), 'pos')!, c = p.world.get(id(), 'car')!, b = p.world.get(id(), 'box')!;
  const mx = (pos.x + b.w / 2) / ONE, mz = (pos.z + b.d / 2) / ONE, d = (c.dir / ONE) * Math.PI / 180;
  let best = 1e9;
  pts.forEach(([x, z], i) => { const ahead = Math.sin(d) * (x - mx) - Math.cos(d) * (z - mz); const dist = Math.hypot(x - mx, z - mz); if (ahead > 0.5 && dist < best) { best = dist; aim = i; } });
}
let lastText = '', lastLap = 1;
const log: string[] = [];
const lapTicks: number[] = [];
const endMs = raceStartMs + 120000;
while (p.ms < endMs) {
  const w = p.world;
  if (!w.ids.has('player')) { // finished scene
    const txt = p.screen().read().replace(/\n/g, ' | ');
    if (txt !== lastText) { log.push(`ms=${Math.round(p.ms)} tick=${w.tick} ${txt}`); lastText = txt; }
    for (const k of [...held]) set(k, false);
    if (p.ms > endMs - 115000 && /Finished/.test(txt)) { p.wait(1); break; }
    p.frame(); continue;
  }
  const pos = w.get(id(), 'pos')!, c = w.get(id(), 'car')!, b = w.get(id(), 'box')!;
  const mx = (pos.x + b.w / 2) / ONE, mz = (pos.z + b.d / 2) / ONE;
  let [tx, tz] = pts[aim];
  if (Math.hypot(tx - mx, tz - mz) < look) { aim = (aim + 1) % pts.length; [tx, tz] = pts[aim]; }
  const want = Math.atan2(tx - mx, -(tz - mz)) * 180 / Math.PI; // 0 is -z, 90 is +x
  let err = want - c.dir / ONE; err = ((err % 360) + 540) % 360 - 180;
  const sp = c.speed / ONE, top = c.top / ONE;
  set('ArrowRight', err > 3); set('ArrowLeft', err < -3);
  const brake = Math.abs(err) > 50 && sp > top * 0.5;
  set('ArrowUp', !brake); set('ArrowDown', brake);
  p.frame();
  const txt = p.screen().read().replace(/\n/g, ' | ');
  const w2 = p.world, pid = w2.ids.get('player'), cc = pid === undefined ? undefined : w2.get(pid, 'car');
  const lap = cc ? (cc.lap as number) : lastLap;
  if (lap !== lastLap) { lapTicks.push(w2.tick); log.push(`ms=${Math.round(p.ms)} race tick=${w2.tick} lap ${lastLap}->${lap}: ${txt}`); lastLap = lap; }
  if (lapTicks.length >= wantLaps + 5) break;
}
for (const k of [...held]) set(k, false);
const ev = p.evidence();
const end = Math.floor(p.ms) + 500;
writeFileSync(out, JSON.stringify({ end, shots: [end - 100], events }) + '\n');
console.log(`race scene began at ${Math.round(raceStartMs)} ms; key events=${events.length}; plan -> ${out}`);
console.log(log.join('\n'));
for (const s of ev.segments) console.log(`segment ${s.scene} ticks=${s.ticks} input_lines=${s.input.split('\n').filter(Boolean).length}`);
const ri = ev.segments.findIndex((s) => s.scene === 'race.kiln');
if (ri >= 0) writeFileSync(out.replace(/\.json$/, '.race.input'), ev.segments[ri].input);
p.dispose();
