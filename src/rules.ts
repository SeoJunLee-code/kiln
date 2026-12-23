// Rules a scene states as lines: `timer`, `when`, and the action `reset:`.
//
// A part of its own: loaded when a game uses one of them, others do not carry it. The
// step in sim.ts calls in here at fixed places, so the order of a tick is the same as
// when this was written into it.
import { ONE } from './fx.ts';
import { parseScene, serialize } from './scene.ts';
import { HEARD, TIMER, WHEN, act, countHeard, find, rules } from './sim.ts';
import { schemaOf } from './store.ts';
import { registry } from './world.ts';
import type { World } from './world.ts';

/** Does any rule of this world put things back? Then the scene as it began has to be kept. */
function resets(w: World): boolean {
  for (const comp of ['trigger', 'button', 'timer', 'when']) {
    const m = w.comps.get(comp);
    if (m) for (const c of m.values()) if ((c.action as string).includes('reset:')) return true;
  }
  return false;
}

// Parsed origins, by their text. Not on the World: solve keeps a great many of those.
const ORIGINS = new Map<string, World>();

/**
 * Put `ref` (a name, a #tag, or `all`) back to what the scene held when its run began:
 * every component as it was, and whoever was despawned since is there again. With `all`,
 * what the scene did not begin with leaves, and a tally that counts `cause` keeps its
 * number: the life just lost stays lost.
 */
function restore(w: World, ref: string, cause: string): void {
  if (!w.origin) return;
  let o = ORIGINS.get(w.origin);
  if (!o) {
    if (ORIGINS.size >= 8) ORIGINS.clear();
    ORIGINS.set(w.origin, o = parseScene(w.origin, 'origin').world);
  }
  const all = ref === 'all';
  const from = all ? o.names.map((n, i) => (n == null ? -1 : i)).filter((i) => i >= 0) : o.match(ref);
  for (const oid of from) {
    const name = o.names[oid]!;
    let id = w.ids.get(name);
    if (id === undefined) id = w.born(name);
    for (const comp of registry.keys()) {
      const then = o.get(oid, comp), now = w.get(id, comp);
      if (all && comp === 'tally' && now && then && now.event === cause) continue;
      if (then) w.add(id, comp, then);
      // A rigid body gained these two while running; back at its start it is at rest and unturned. (One that has a `rot`
      // is given its quat by it again, as when it was new: src/rigid.ts `startQuat`.)
      else if (now && comp === 'vel' && o.has(oid, 'rigid')) w.add(id, comp, { x: 0, y: 0, z: 0 });
      else if (now && comp === 'quat' && o.has(oid, 'rigid') && !o.has(oid, 'rot')) w.add(id, comp, { x: 0, y: 0, z: 0, w: ONE, sx: 0, sy: 0, sz: 0 });
      else if (now) w.drop(id, comp);
    }
    // Whatever it overlapped it may meet again. (But a trigger with `exit` goes by where things are: it says so if this
    // took one out of it, and nothing if it did not. When all is put back nothing has left: the scene begins again.)
    if (w.overlaps.size) for (const k of [...w.overlaps]) {
      const pair = k.split(':');
      if (pair.includes(name)/*exit*/ && (all || !w.get(w.ids.get(pair[0]) ?? -1, 'trigger')?.exit)/*/exit*/) w.overlaps.delete(k);
    }
  }
  if (all) w.overlaps.clear();
  if (all) for (let id = 0; id < w.names.length; id++) {
    const name = w.names[id];
    if (name != null && !o.ids.has(name)) w.despawn(id);
  }
}

/** A timer counts ticks down; at zero it emits its event once (or, with loop, starts over). */
function timers(w: World): void {
  // By columns (src/store.ts): seconds event action loop left on.
  for (let n = 0, ids = find(w, TIMER), t = TIMER.t[0]; n < ids.length; n++) {
    const id = ids[n], r = TIMER.r[0][n];
    if (!t!.read(ON)[r]) continue;
    let left = t!.read(LEFT)[r] as number;
    if (left < 0) t!.put(LEFT, r, (left = Math.max(1, Math.round(((t!.read(SECONDS)[r] as number) * w.hz) / ONE))));
    if (left === 0) continue;
    t!.put(LEFT, r, --left);
    if (left !== 0) continue;
    if (t!.read(LOOP)[r]) t!.put(LEFT, r, -1);
    const event = t!.read(EVENT)[r] as string;
    w.events.push({ tick: w.tick, name: event, a: w.names[id]!, b: '' });
    act(w, t!.read(ACTION)[r] as string, id, undefined, w.names[id]!, event);
  }
}
const at = (f: string): number => schemaOf('timer').at.get(f)!;
const SECONDS = at('seconds'), EVENT = at('event'), ACTION = at('action'), LOOP = at('loop'), LEFT = at('left'), ON = at('on');

/**
 * A `when` answers the events numbered from..end with its action, once for each event of its name:
 * the same calls in the same order as reading them all (one `when` after another by id), counted once.
 */
function answer(w: World, from: number, end: number): void {
  if (from === end) return;
  const counted = countHeard(w, from, end);
  for (let n = 0, ids = find(w, WHEN); n < ids.length; n++) {
    const id = ids[n];
    const wh = w.get(id, 'when')!;
    let times = 0;
    if (counted) times = HEARD.get(wh.event as string) ?? 0;
    else for (let i = from; i < end; i++) if (w.events[i].name === wh.event) times++;
    for (; times > 0; times--) act(w, wh.action as string, id, undefined, w.names[id]!, wh.event as string);
  }
}

// The scene as its run began, kept only when a rule can ask to go back to it.
rules.begin = (w) => (resets(w) ? serialize(w) : '');
rules.timers = timers;
rules.answer = answer;
rules.restore = restore;
