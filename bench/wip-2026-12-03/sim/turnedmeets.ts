// Item 1. A mover that stands turned (`poly turned`) against a ball, a polygon and another turned solid.
//   node turnedmeets.ts [ROOT]      ROOT: the engine tree (default /home/user/kiln)
// Every scene: a square 1 x 1 turned 45 (a diamond, half a diagonal 0.7071; the box that holds it is 1.4142 wide)
// goes right at 3 a second with its middle at y=2.5. Each line says where its pos.x ends as the box that holds it
// (the engine before the change) and as it stands turned (worked out by hand; see the comments).
const ROOT = process.argv[2] ?? '/home/user/kiln';
const { parseScene } = await import(`${ROOT}/src/scene.ts`);
const { hash, step } = await import(`${ROOT}/src/sim.ts`);
await import(`${ROOT}/src/round.ts`);

const fx = (n: number): string => (n / 65536).toFixed(4);
const at = (w: any, name: string): string => { const p = w.get(w.ids.get(name), 'pos'); return `${name}(${fx(p.x)}, ${fx(p.y)}, ${fx(p.z)}) [${p.x} ${p.y} ${p.z}]`; };
const run = (text: string, ticks: number, names: string[], every = 0): void => {
  const w = parseScene(text).world;
  for (let i = 0; i < ticks; i++) { step(w); if (every && i % every === every - 1) console.log(`  t${i + 1} ` + names.map((n) => at(w, n)).join(' ')); }
  console.log('  end ' + names.map((n) => at(w, n)).join(' ') + ' ' + hash(w));
};

export const SCENES: Record<string, [string, string, string[]]> = {
  I: ['a ball of radius 1 with its centre at (6, 1.3), 1.2 above the diamond\'s middle. As its box: the box\'s top right corner meets the ball, x=3.9228. Turned: its upper right side meets it, x=4.5787', `world hz=60
entity ball
  pos 5 0.3
  box 2 2
  solid
  round
entity die
  pos 1 2
  box 1 1
  vel 3 0
  rot 45
  poly turned
`, ['die']],
  II: ['a wedge whose slanted side runs from (5,4) to (8,1), along the diamond\'s lower right side. As its box: the box\'s corner meets the slant, x=4.5858. Turned: side on side, x=5.2929', `world hz=60
entity wedge
  pos 5 1
  box 3 3
  solid
  poly 3,0,3,3,0,3
entity die
  pos 1 2
  box 1 1
  vel 3 0
  rot 45
  poly turned
`, ['die']],
  III: ['a solid 2 x 2 turned 45 with its middle at (6, 2.9). As its box: the box\'s right face meets the solid\'s left tip, x=3.3787. Turned: side on side, x=3.7787', `world hz=60
entity block
  pos 5 1.9
  box 2 2
  solid
  rot 45
  poly turned
entity die
  pos 1 2
  box 1 1
  vel 3 0
  rot 45
  poly turned
`, ['die']],
  IV: ['III in a floor plan (x and z, both turned about y): the same two numbers, x=3.3787 as its box, 3.7787 turned', `world hz=60
entity block
  pos 5 0 1.9
  box 2 1 2
  solid
  rot 45 axis=y
  poly turned
entity die
  pos 1 0 2
  box 1 1 1
  vel 3 0 0
  rot 45 axis=y
  poly turned
`, ['die']],
  V: ['III with the solid turned by a quat (45 about z) and not a rot: stays as its box against the turned solid, x=3.3787 (not changed by this pass)', `world hz=60
entity block
  pos 5 1.9
  box 2 2
  solid
  quat 0 0 0.3826834 0.9238795
  poly turned
entity die
  pos 1 2
  box 1 1
  vel 3 0
  rot 45
  poly turned
`, ['die']],
  VI: ['I with the diamond turned about y in 3D (it lies in x and z, the ball in x and y): stays as its box (not changed by this pass)', `world hz=60
entity ball
  pos 5 0.3 0
  box 2 2 2
  solid
  round
entity die
  pos 1 2 0.5
  box 1 1 1
  vel 3 0 0
  rot 45 axis=y
  poly turned
`, ['die']],
  VII: ['a crate that stands turned 45, shoved right by a walker into the wedge of II: the crate ends as the diamond of II does', `world hz=60
entity wedge
  pos 5 1
  box 3 3
  solid
  poly 3,0,3,3,0,3
entity crate
  pos 2.5 2
  box 1 1
  solid
  push
  rot 45
  poly turned
entity walker
  pos 0.5 2.25
  box 0.5 0.5
  vel 3 0
`, ['crate', 'walker']],
  VIII: ['the diamond falls (gravity 30) onto a ball of radius 1 centred at (2, 6), 0.3 to the right of its middle: as its box it rests on the ball\'s top, y=3.7929; turned, its lowest corner rests on the ball beside the top, y=3.8390', `world hz=60 gravity=0,30
entity ball
  pos 1 5
  box 2 2
  solid
  round
entity die
  pos 1.2 1
  box 1 1
  vel
  body
  rot 45
  poly turned
`, ['die']],
  IX: ['a square 1 x 1 that spins 90 a second lies on a floor at y=5 that is a polygon (the corners of its box): on a plain box it goes between y=4 (flat) and 3.793 (a corner down)', `world hz=60 gravity=0,30
entity floor
  pos 0 5
  box 10 1
  solid
  poly 0,0,10,0,10,1,0,1
entity die
  pos 4 2
  box 1 1
  vel
  body
  rot 0 spin=90
  poly turned
`, ['die']],
  X: ['the same on a plain box floor (what IX should look like)', `world hz=60 gravity=0,30
entity floor
  pos 0 5
  box 10 1
  solid
entity die
  pos 4 2
  box 1 1
  vel
  body
  rot 0 spin=90
  poly turned
`, ['die']],
  XI: ['not a turned one: a mover that is a triangle (0,0 4,0 0,4) goes down at 3 a second, its slanted side along that of the wedge of II, 1.5 of it beside the wedge. Before: it goes on through (its middle is past the wedge\'s when they touch), y=17 at tick 240. Now: it stops where they touch, y=11.5', `world hz=60
entity wedge
  pos 10 10
  box 3 3
  solid
  poly 3,0,3,3,0,3
entity die
  pos 7.5 5
  box 4 4
  vel 0 3
  poly 0,0,4,0,0,4
`, ['die']],
};

const EVERY = Number(process.argv[4] ?? 0);
if (import.meta.main) for (const [name, [says, text, names]] of Object.entries(SCENES)) {
  if (process.argv[3] && process.argv[3] !== name) continue;
  console.log(`${name}. ${says}`);
  try { run(text, 240, names, EVERY); } catch (e) { console.log('  ERR ' + (e as Error).message); }
}
