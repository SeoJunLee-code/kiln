// A scene of entities rather than tiles, for what the view does per thing per frame:
//   node things.ts OUT.kiln [STILL] [MOVING] [TURNING]
// STILL solid boxes on a grid, MOVING boxes that drift to and fro (pace), TURNING boxes that spin
// about y (rot) or tumble (quat, every other one). No gravity, nothing collides with anything.
import { writeFileSync } from 'node:fs';

const [out, still = '3000', moving = '1000', turning = '500'] = process.argv.slice(2);
const lines: string[] = ['world hz=60 gravity=0,0', '', 'entity hero', '  pos 0 -1 0', '  box 0.8 1 0.8', '  vel', '  eye 0 -14 16', '  sprite @ dodgerblue', ''];
const side = Math.ceil(Math.sqrt(Number(still) + Number(moving) + Number(turning)));
let n = 0;
const cell = (): [number, number] => { const c = n % side, r = (n / side) | 0; n++; return [(c - side / 2) * 1.5, (r - side / 2) * 1.5]; };
for (let i = 0; i < Number(still); i++) { const [x, z] = cell(); lines.push(`entity s${i}`, `  pos ${x} 0 ${z}`, '  box 1 1 1', '  sprite color=slategray', ''); }
for (let i = 0; i < Number(moving); i++) { const [x, z] = cell(); lines.push(`entity m${i}`, `  pos ${x} -2 ${z}`, '  box 0.6 0.6 0.6', `  vel ${i % 2 ? 1 : -1} 0 0`, '  sprite color=gold', ''); }
for (let i = 0; i < Number(turning); i++) { const [x, z] = cell(); lines.push(`entity t${i}`, `  pos ${x} -4 ${z}`, '  box 1 0.5 1', i % 2 ? '  quat sx=80 sy=140 sz=30' : '  rot spin=240 axis=y', '  sprite color=tomato', ''); }
writeFileSync(out, lines.join('\n'));
console.log(`${out}: ${still} still, ${moving} moving, ${turning} turning`);
