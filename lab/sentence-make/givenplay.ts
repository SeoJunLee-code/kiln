// In the page: a game with given code is proved and then played here, in a locked thread, and never on
// the page's own. The page asks for the next ticks and is sent what to draw. When no answer comes
// it ends this thread and goes back to the game it had, so given code cannot stop the window.
import '../../src/round.ts';
import { boundsOf, screenOf } from '../../src/screen.ts';
import type { Bounds } from '../../src/screen.ts';
import { step } from '../../src/sim.ts';
import type { InputScript } from '../../src/sim.ts';
import type { World } from '../../src/world.ts';
import { lock } from './lock.ts';
import { parts, prove } from './make.ts';
import { open } from './pilot.ts';
import type { Scripts } from './pilot.ts';
import type { Game } from './place.ts';
import type { Table } from './table.ts';

export type Ask = { table: Table; code?: string; win?: string; lose?: string } | { ticks: number; keys: [string, boolean][]; again?: boolean; view: { width: number; height: number } };
const post = (self as unknown as Worker).postMessage.bind(self);
let world: World, bounds: Bounds, game: Game, scripts: Scripts, script: InputScript = new Map();
const begin = (): void => { world = open(game, scripts); bounds = boundsOf(world); script = new Map(); };
self.addEventListener('message', async (e: MessageEvent<Ask>) => {
  const q = e.data;
  try {
    if ('table' in q) {
      const url = q.code === undefined ? undefined : `data:text/javascript,${encodeURIComponent(q.code)}`;
      if (url) lock();
      scripts = [parts, ...(url ? [(await import(url)) as { default: unknown }] : [])];
      const r = prove(q.table, 1, url ? 2 : 6, scripts, { win: q.win, lose: q.lose }), none = Object.entries(r.proof.rules).filter(([, x]) => !x).map(([k]) => k);
      if (!r.proof.win || !r.proof.lose || !r.proof.replayed || none.length) return post({ error: !r.proof.win ? 'no input that wins' : !r.proof.lose ? 'no input that loses' : none.length ? `no input comes to ${none.join(' ')}` : 'the same input does not end the same way twice' });
      game = r.game; begin();
      return post({ game, ms: r.proof.ms });
    }
    if (q.again) begin();
    if (q.keys.length) script.set(world.tick, [...(script.get(world.tick) ?? []), ...q.keys]);
    for (let i = 0; i < q.ticks; i++) step(world, script);
    post({ screen: screenOf(world, bounds, q.view), tick: world.tick });
  } catch (x) { post({ error: String((x as Error)?.message ?? x) }); }
});
