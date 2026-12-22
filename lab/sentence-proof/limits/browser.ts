// What a browser costs a proof: start, a page, a picture on a page that is open.
import { fileURLToPath } from 'node:url';
import { launch } from '../../../src/chrome.ts';
import { GPU_SWITCHES, look, openPlayer } from '../../../src/look.ts';
const T = (t: number) => (performance.now() - t).toFixed(0);
let t = performance.now(); const b = await launch({ args: GPU_SWITCHES }); console.log('launch ms', T(t));
const R = fileURLToPath(new URL('../../../', import.meta.url));
for (const f of ['examples/maze.kiln', 'examples/maze.kiln', 'templates/platformer/level.kiln', 'templates/runner/run.kiln', 'examples/mist3d.kiln', 'examples/mist3d.kiln', 'templates/race/race.kiln']) {
  t = performance.now(); const r = await look(R + f, { tick: 60, browser: b, closePage: true, width: 960, height: 540 }); console.log(f, r.renderer, 'open+60 ticks+picture ms', T(t));
}
t = performance.now(); const p = await openPlayer(R + 'templates/platformer/level.kiln', { browser: b }); console.log('open page ms', T(t));
for (let i = 1; i <= 4; i++) { t = performance.now(); await p.page.eval(`(async()=>{kiln.runTo(${i * 60}); const s=await kiln.shot(); return s.tick})()`); console.log('another picture on the open page ms', T(t)); }
await p.close(); t = performance.now(); await b.close(); console.log('close ms', T(t));
