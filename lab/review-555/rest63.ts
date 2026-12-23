// tests/rigid2d.test.ts:63: how far and how fast do crate and under move from tick 300 on, and which slide would each question see?   node rest63.ts ROOT [--slope]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs';
const R = pathToFileURL(resolve(process.argv[2]!) + '/').href;
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { loadBackend, freeLink } = await import(R + 'src/physics.ts');
const ROOM = readFileSync(new URL(R + 'tests/fixtures/flat/room.kiln'), 'utf8'), HOLD = new Map([[0, [['right', true]]], [180, [['right', false]]]]) as any, out = new Float64Array(13);
await import(R + 'src/round.ts');
for (const on of ['rapier', 'box2d']) { await loadBackend(on); for (const gx of [0, 1, 4, 16, 64, 256, 1024, 4096]) {
  // gx: a sideways push of so many 1/65536 a second given to `under` each tick after 300 (a slide that friction would not stop).
  const w = parseScene(ROOM.replace('physics=rapier', `physics=${on}`)).world, at: number[][] = []; let fast = 0, moved = 0, vmoved = 0;
  for (let t = 1; t <= 400; t++) { step(w, HOLD); const now: number[] = []; for (const b of ['crate', 'under']) { const id = w.ids.get(b); w.link.world.read(id, out); now.push(...out.slice(0, 3)); if (t > 300) { const v = Math.abs(w.get(id, 'vel').x); fast = Math.max(fast, v); if (v) vmoved++; } } if (t === 300) at.push(now); if (t > 300 && now.some((v, i) => v !== at[0]![i])) moved++; if (t >= 300 && gx) w.get(w.ids.get('under'), 'vel').x = gx; if (t === 400) console.log(`${on} pushed ${gx}/65536: fastest ${fast}/65536, ticks with a speed ${vmoved}/200, ticks elsewhere than at 300: ${moved}/100, last tick ${JSON.stringify(now.map((v, i) => +((v - at[0]![i]!) * 1e6).toFixed(2)))} millionths, end speed ${w.get(w.ids.get('under'), 'vel').x}`); }
  freeLink(w); } }
process.exit(0);
