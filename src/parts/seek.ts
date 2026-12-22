// An input that meets a check's goals, found by beam search: the search `find` uses for a
// `check NAME solve` (src/find.ts). Unlike `solve` it tries only the keys the game reads (the
// rules name them), holds each choice for a few ticks, and keeps a bounded beam of the most
// different states it has seen (positions and speeds rounded), so a long run (a runner kept alive
// for a minute) is a few thousand short simulations rather than a search that never gets far.
//
// A state is dropped when a check's `never` breaks or when the game says a run is over (the event
// `over`, or any event a `count NAME == 0` line names). The goals are its `reach`, `gone` and
// `event` lines. The answer is the input from the start of the check: its own lines, then the
// keys found. Nothing here reads a clock: the same scene gives the same answer everywhere.
import { evalTick, lastTick, parseExpects } from '../expect.ts';
import type { Expect } from '../expect.ts';
import { freeLink } from '../physics.ts';
import { read } from '../run.ts';
import type { Mods } from '../run.ts';
import { cloneWorld } from '../solve.ts';
import { parseInput, step } from '../sim.ts';
import type { InputScript } from '../sim.ts';
import type { World } from '../world.ts';

export interface SeekOptions { keys: string[]; hold?: number; beam?: number; maxTicks?: number }
export interface SeekResult { ok: boolean; input: string; tick: number; note: string; sims: number }

interface State { w: World; ex: Expect[]; lines: string[]; held: string[] }

const GOAL = new Set(['reach', 'gone', 'event']);

/** The combinations of keys tried at each choice: none, each alone, and (up to three keys) each pair. */
function choices(keys: string[]): string[][] {
  const out: string[][] = [[]];
  for (const k of keys) out.push([k]);
  if (keys.length <= 3) for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) out.push([keys[i], keys[j]]);
  return out;
}

/** What makes two states the same for the search: where things are and how fast they go, rounded. */
function key(w: World): string {
  const parts: number[] = [w.tick];
  const pos = w.comps.get('pos'), vel = w.comps.get('vel');
  if (vel && pos) for (const id of w.query('vel', 'pos')) {
    const p = w.get(id, 'pos')!, v = w.get(id, 'vel')!;
    parts.push(id, p.x >> 14, p.y >> 14, p.z >> 14, v.x >> 16, v.y >> 16, v.z >> 16);
  }
  return parts.join(',');
}

export function seek(scene: string, file: string, mods: Mods, prefix: string, expectLines: string[], o: SeekOptions): SeekResult {
  const hold = o.hold ?? 6, beam = o.beam ?? 24;
  const s = read(scene, file);
  const w0 = s.world;
  w0.pre = mods.pre; w0.post = mods.post;
  const ex0 = parseExpects(expectLines.map((text, i) => ({ line: i + 1, text })), w0, file);
  const goals = ex0.filter((e) => GOAL.has(e.kind));
  if (!goals.length) return { ok: false, input: prefix, tick: 0, note: 'the check has no reach, gone or event line to seek', sims: 0 };
  const deaths = new Set(['over', ...ex0.filter((e) => e.kind === 'count' && !e.b && e.op === '==' && e.val === 0).map((e) => e.a)]);
  const end = Math.min(o.maxTicks ?? Infinity, Math.max(lastTick(goals), lastTick(ex0)) || 3600);
  // the check's own input lines first, as `test` plays them
  const script: InputScript = parseInput(prefix, 'check');
  const lead = prefix.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^\d+\s/.test(l));
  const leadEnd = script.size ? Math.max(...script.keys()) + 1 : 0;
  evalTick(w0, ex0);
  while (w0.tick < leadEnd) { step(w0, script); evalTick(w0, ex0); }
  if (w0.physics) freeLink(w0);
  // met: the goals are, and every other line of the check is decided and holds (a `never` holds
  // while it is not broken), so the input it gives keeps the game alive to the check's last tick
  const met = (ex: Expect[]) => ex.every((e) => e.ok === true || (e.ok === undefined && e.kind === 'never'));
  // the run ending is a death only before the goals are met (a flag that ends the level is not one)
  const goalsMet = (ex: Expect[]) => ex.filter((e) => GOAL.has(e.kind)).every((e) => e.ok === true);
  const dead = (st: State, from: number) => st.ex.some((e) => e.ok === false) || (!goalsMet(st.ex) && st.w.events.slice(from).some((e) => deaths.has(e.name)));
  // keys still held at the end of the lead are let go there
  const held0 = [...w0.pressed].sort();
  let beamStates: State[] = [{ w: w0, ex: ex0, lines: [...lead], held: held0 }];
  let sims = 0, furthest = w0.tick;
  if (met(ex0)) return { ok: true, input: lead.join('\n') + '\n', tick: w0.tick, note: '', sims };
  const opts = choices(o.keys);
  // the movers: what the player drives (ctrl), else what falls (body), else what moves (vel)
  const movers = (['ctrl', 'body', 'vel'] as const).map((c) => [...w0.query(c, 'pos')]).find((l) => l.length) ?? [];
  const visits = new Map<string, number>();
  const cellOf = (w: World): string => movers.map((id) => { const p = w.get(id, 'pos'); return p ? `${p.x >> 16},${p.y >> 16},${p.z >> 16}` : '-'; }).join(';');
  while (beamStates.length && beamStates[0].w.tick < end) {
    const next = new Map<string, State>();
    for (const st of beamStates) {
      for (const want of opts) {
        const w = cloneWorld(st.w), ex = structuredClone(st.ex), t = w.tick, lines = [...st.lines];
        const sc: InputScript = new Map();
        const changes: [string, boolean][] = [];
        for (const k of st.held) if (!want.includes(k)) { changes.push([k, false]); lines.push(`${t} ${k} up`); }
        for (const k of want) if (!st.held.includes(k)) { changes.push([k, true]); lines.push(`${t} ${k} down`); }
        if (changes.length) sc.set(t, changes);
        const from = w.events.length;
        const child: State = { w, ex, lines, held: [...want] };
        let ok = true;
        for (let i = 0; i < hold && w.tick < end; i++) {
          step(w, sc);
          evalTick(w, ex);
          sims++;
          // a goal met on the tick the run ends (the flag that ends the level) counts as met
          if (met(ex) && !ex.some((e) => e.ok === false)) {
            // let go of what is held, as the input file ends
            const tail = child.held.map((k) => `${w.tick} ${k} up`);
            if (w.physics) freeLink(w);
            return { ok: true, input: [...lines, ...tail].join('\n') + '\n', tick: w.tick, note: '', sims };
          }
          if (dead(child, from)) { ok = false; break; }
          // the goals are met and the rest of the check waits on a later tick: play on with the keys
          // let go; if nothing breaks by the check's last tick, that is the answer
          if (goalsMet(ex)) {
            const fw = cloneWorld(w), fex = structuredClone(ex), at = fw.tick;
            const go: InputScript = new Map(child.held.length ? [[at, child.held.map((k) => [k, false] as [string, boolean])]] : []);
            let fine = true;
            while (fw.tick < end) {
              step(fw, go); evalTick(fw, fex); sims++;
              if (fex.some((e) => e.ok === false)) { fine = false; break; }
              if (met(fex)) break;
            }
            if (fw.physics) freeLink(fw);
            if (fine && (met(fex) || fw.tick >= end) && !fex.some((e) => e.ok === false)) {
              if (w.physics) freeLink(w);
              return { ok: true, input: [...lines, ...child.held.map((k) => `${at} ${k} up`)].join('\n') + '\n', tick: fw.tick, note: '', sims };
            }
          }
        }
        // (A copy begins without the backend's world, so this one is needed no more.)
        if (w.physics) freeLink(w);
        if (!ok) continue;
        furthest = Math.max(furthest, w.tick);
        const k = key(w);
        if (!next.has(k)) next.set(k, child);
      }
    }
    // The beam keeps states spread over what makes them differ (sorted by their key, evenly
    // picked), and first those whose movers stand in a cell the search has been in least often:
    // the frontier moves on into places not yet seen (as Go-Explore does), toward a goal far away.
    const all = [...next.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((e) => e[1]);
    if (all.length <= beam) beamStates = all;
    else {
      const spread = all.map((st, i) => ({ st, i, c: cellOf(st.w) }));
      spread.sort((a, b) => (visits.get(a.c) ?? 0) - (visits.get(b.c) ?? 0) || (a.i % 7) - (b.i % 7) || a.i - b.i);
      const half = beam >> 1, picked = new Set<number>();
      for (const x of spread) { if (picked.size >= half) break; picked.add(x.i); }
      for (let i = 0; picked.size < beam && i < all.length * 2; i++) picked.add(Math.floor((i * all.length) / beam) % all.length);
      beamStates = [...picked].sort((a, b) => a - b).map((i) => all[i]);
    }
    for (const st of beamStates) { const c = cellOf(st.w); visits.set(c, (visits.get(c) ?? 0) + 1); }
  }
  return { ok: false, input: lead.join('\n') + '\n', tick: furthest, note: `no input kept the game going to its goals: every way ended by tick ${furthest}${furthest >= end ? ` (the deadline ${end})` : ''}`, sims };
}
