// W A S D walk as the arrows do, unless the game asks for W, S or D by name (two players on one keyboard: w.on('w'), a
// button key=s). Then a key that was asked for by its name is only that key: W is no `up` any more, and Space no `a` once
// `space` is asked for. The A key has no name of its own (`a` is the action of Z and Space): it is `a`, not `left`, when
// the scripts ask for both `a` and `d`. Used by the page (web/player.ts) and its model (src/prove.ts).
import type { World } from './world.ts';

/** From here on `asks` holds what the scripts of `w` ask for. The engine asks for `a` too (a jump), and always says whose. */
export function listen(w: World, asks: Set<string>): void {
  const on = w.on;
  w.on = (action, player) => {
    if (player === undefined || action !== 'a') asks.add(action);
    return on.call(w, action, player);
  };
}

/** Does the game ask for a key by its name: a script, or a button's `key`? */
export const asked = (key: string, w: World, asks: Set<string>): boolean => asks.has(key) || w.query('button').some((id) => w.get(id, 'button')!.key === key);

/** Of what a key gives (its action, its own name), what the game means. */
export function meant(key: string, gives: string[], w: World, asks: Set<string>): string[] {
  if (![...'wsd'].some((k) => asked(k, w, asks))) return gives;
  if (key === 'a') return asks.has('a') && asks.has('d') ? ['a'] : gives;
  return gives[1] && asked(gives[1], w, asks) ? [gives[1]] : gives;
}
