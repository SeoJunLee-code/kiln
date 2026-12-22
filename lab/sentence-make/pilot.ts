// Plays a composed game to its end, so the game comes with an input that wins and one that loses.
// It reads the game's own `rule` lines and works back from `win` (or `lose`): a count that must
// grow leads to the rules that add to it, a touch leads to walking there, a shot to lining up. It
// plays the real ticks and looks at the state only every REACT ticks, as slow as a hand; what it
// pressed is an ordinary Kiln input. Nothing here knows a sentence, a genre or a layout by name.
import '../../src/round.ts';
import { useScript } from '../../src/api.ts';
import type { Mods } from '../../src/run.ts';
import { parseScene } from '../../src/scene.ts';
import { hash, parseInput, step } from '../../src/sim.ts';
import type { InputScript } from '../../src/sim.ts';
import type { World } from '../../src/world.ts';
import type { Game } from './place.ts';

/** fired: the rules that happened, each with the tick it first did. */
export interface Played { input: string; script: InputScript; end: 0 | 1 | 2; by: number; tick: number; hash: string; ms: number; fired: Record<string, number> }
const firedIn = (w: World): Record<string, number> => { const out: Record<string, number> = {}; for (const e of w.events) if (/^r\d+$/.test(e.name)) out[e.name] ??= e.tick; return out; };
interface R { when: string[]; if: string[] | null; do: string[][] }
type Any = any;
/** Kept from the start: a thread that proves given code has no clock left to give it (givenwork.ts). */
const now = performance.now.bind(performance);
/** The scripts of a game: parts.ts, and what was given with it. */
export type Scripts = { default: unknown } | { default: unknown }[];
const ONE = 65536, KEYS = ['left', 'right', 'up', 'down', 'space'];

export function open(game: Game, script: Scripts, seed = 0): World {
  const mods: Mods = { pre: [], post: [] };
  // First: they bring the components the scene names.
  for (const s of Array.isArray(script) ? script : [script]) { const why = useScript(s as Any, mods); if (why) throw new Error(why); }
  const w = parseScene(seed ? game.scene.replace(/seed=\d+/, `seed=${seed}`) : game.scene, 'game.kiln').world;
  w.pre = mods.pre; w.post = mods.post;
  return w;
}

export function pilot(game: Game, script: Scripts, aim: 'win' | 'lose' | `r${number}`, opts: { react?: number; seed?: number; ticks?: number; idle?: boolean } = {}): Played {
  const t0 = now(), w = open(game, script, opts.seed), react = opts.react ?? 8, inputs: InputScript = new Map(), lines: string[] = [], G: (c: string, id: number) => Any = (c, id) => w.get(id, c);
  const rules: R[] = w.query('rule').map((id) => { const c = G('rule', id); return { when: c.when.split(':'), if: c.if === '-' ? null : c.if.split(':'), do: c.do.split('+').map((d: string) => d.split(':')) }; });
  const F = G('arena', w.ids.get('game')!), players = w.query('thing').filter((id) => G('thing', id).who).sort((a, b) => G('thing', a).who - G('thing', b).who), held = new Set<string>();
  const on = (tag: string): number[] => w.match(`#${tag}`).filter((id) => G('thing', id)?.on), num = (id: string): number => { const e = w.ids.get(id); return e === undefined ? 0 : G('count', e).n; };
  const holds = (c: string[]): boolean => { const n = num(c[1]), v = +c[3]; return c[2] === '>=' ? n >= v : c[2] === '<=' ? n <= v : c[2] === '==' ? n === v : c[2] === '>' ? n > v : n < v; };
  const tagOf = (id: number): string => G('tag', id).name;
  /** Aimed at one rule: its own happening is what is wanted, and the end is when it has happened. */
  const one = aim === 'win' || aim === 'lose' ? undefined : rules[w.query('rule').findIndex((id) => w.names[id] === aim)];
  const reached = (): boolean => !!one && w.events.some((e) => e.name === aim);
  const ends = (what: string, who: number): R[] => rules.filter((r) => r.do.some((d) => d[0] === what && (!d[1] || !who || +d[1] === who)));

  /** The happenings that bring a rule about, from the state as it is: what to make happen, one step back at a time. */
  type Want = { kind: 'touch' | 'shoot' | 'leave' | 'cover' | 'wait'; a: string; b: string };
  const lead = (r: R, me: string, depth = 0): Want[] => {
    if (depth > 5) return [];
    if (r.if && !holds(r.if)) return counts(r.if, me, depth);
    const [k, a, b] = r.when;
    if (k === 'touch') return a === 'shot' || b === 'shot' ? [{ kind: 'shoot', a: 'shot', b: a === 'shot' ? b : a }] : [{ kind: 'touch', a, b }];
    if (k === 'leave') return [{ kind: 'leave', a, b }];
    if (k === 'cover') return [{ kind: 'cover', a, b }];
    if (k === 'count') return counts(r.when, me, depth);
    if (k === 'none') return rules.filter((q) => q.do.some((d) => d[0] === 'gone' && d[1] === a)).flatMap((q) => lead(q, me, depth + 1));
    // There must be a body long enough to run into.
    if (k === 'touch-self') return on(`${a}-body`).length < 5 ? rules.filter((q) => q.do.some((d) => d[0] === 'grow' && d[1] === a)).flatMap((q) => lead(q, me, depth + 1)) : [{ kind: 'touch', a, b: `${a}-body` }];
    return [{ kind: 'wait', a: '', b: '' }];
  };
  const counts = (c: string[], me: string, depth: number): Want[] => {
    const up = c[2] === '>=' || c[2] === '>' || (c[2] === '==' && num(c[1]) < +c[3]);
    return rules.filter((q) => q.do.some((d) => d[0] === 'add' && d[1] === c[1] && (up ? +d[2] > 0 : +d[2] < 0))).flatMap((q) => lead(q, me, depth + 1));
  };

  const was = new Map<number, [number, number]>(), vel = new Map<number, [number, number]>();
  const mid = (id: number): [number, number] => { const p = G('pos', id), b = G('box', id); return [(p.x + b.w / 2) / ONE, (p.y + b.h / 2) / ONE]; };
  const half = (id: number): [number, number] => { const b = G('box', id); return [b.w / 2 / ONE, b.h / 2 / ONE]; };
  const at = (id: number, s: number): [number, number] => { const [x, y] = mid(id), [vx, vy] = vel.get(id) ?? [0, 0]; let fx = x + vx * s; if (G('thing', id).move === 'bounce') { const W = F.w; fx = Math.abs(fx); fx = fx > W ? 2 * W - fx : fx; } return [fx, y + vy * s]; };
  const cell = (id: number): [number, number] => { const [x, y] = mid(id); return [Math.floor(x), Math.floor(y)]; };

  const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let steps = 0;
  const hold = new Map<string, number>();
  function choose(me: number): Set<string> {
    const t = G('thing', me), my = tagOf(me), out = new Set<string>(), pre = t.who === 2 ? '2:' : '';
    const good = aim === 'lose' ? 'lose' : 'win', bad = aim === 'lose' ? 'win' : 'lose', side = t.who === 2 ? 2 : players.length > 1 ? 1 : 0;
    // Of two at one keyboard a rule may be about one of them: that one plays for it and the other stands still.
    const whose = !one ? (players.length > 1 ? (aim === 'win' ? 1 : 2) : 0) : players.length > 1 ? +(one.do.find((d) => d[0] === 'win')?.[1] ?? /_([12])$/.exec([...one.when, ...one.do.flat()].find((v) => /_[12]$/.test(v)) ?? '')?.[1] ?? 0) : 0;
    if (whose && t.who !== whose) return out;
    const wants = whose ? ends('win', whose).flatMap((r) => lead(r, my)) : one ? lead(one, my) : ends(good, side).concat(aim === 'lose' && players.length > 1 ? ends('win', 2) : []).flatMap((r) => lead(r, my));
    const fears = ends(bad, 0).filter((r) => !(players.length > 1 && r.do.some((d) => d[0] === 'win'))).flatMap((r) => lead({ ...r, if: null }, my));
    if (aim !== 'lose') for (const r of rules) for (const d of r.do) if (d[0] === 'add' && ((+d[2] < 0 && !fears.length) || +d[2] < 0) && ends('win', 0).some((q) => q.when[1] === d[1] || q.if?.[1] === d[1])) fears.push(...lead({ ...r, if: null }, my));
    // Whom to go to, and whom to keep from: what is feared to leave is gone to, what is wanted to leave is let go.
    const other = (x: Want): string | null => (x.a === my ? x.b : x.b === my ? x.a : null);
    const go: number[] = [], shun: number[] = [], shoot: number[] = [];
    for (const x of wants) { if (x.kind === 'touch' && other(x)) go.push(...on(other(x)!)); else if (x.kind === 'shoot') shoot.push(...on(x.b)); else if (x.kind === 'leave' && x.a !== my) { const mine = players.length > 1 && x.b === (mid(me)[0] < F.w / 2 ? 'left' : 'right'); (players.length > 1 && !mine ? go : shun).push(...on(x.a)); } } // (past the other one: send it back)
    const spares = (tag: string): boolean => rules.some((r) => r.when[0] === 'touch' && r.when.includes(tag) && r.when.includes(my) && r.do.some((d) => d[0] === 'push' || d[0] === 'gone')) || on(tag).some((id) => G('thing', id).move === 'bounce');
    const save: number[] = [];
    for (const x of fears) {
      if (x.kind === 'touch' && other(x)) shun.push(...on(other(x)!));
      else if (x.kind === 'leave' && x.a !== my) save.push(...on(x.a));
      else if (x.kind === 'touch') { for (const tag of [x.a, x.b]) if (spares(tag)) save.push(...on(tag)); if (rules.some((r) => r.when.includes('shot') && (r.when.includes(x.a) || r.when.includes(x.b)))) shoot.push(...on(x.a).concat(on(x.b)).filter((id) => G('thing', id).move !== 'still')); }
    }
    if (aim === 'win' && !shoot.length && rules.some((r) => r.when[0] === 'key')) for (const r of rules) if (r.when.includes('shot')) shoot.push(...on(r.when[1] === 'shot' ? r.when[2] : r.when[1]));
    // A door is gone through when what opens it is had; until then that is gone for as well.
    for (const r of rules) for (const d of r.do) if (d[0] === 'open' && r.if && !holds(r.if) && on(d[1]).length) for (const x of counts(r.if, my, 0)) if (x.kind === 'touch' && other(x)) go.push(...on(other(x)!));
    const bads = shun.filter((id) => !go.includes(id));
    if (game.solution && wants.some((x) => x.kind === 'cover')) {
      if (t.gx < 0 && steps < game.solution.length) { const [x, y] = game.solution[steps++]; out.add(x > 0 ? 'right' : x < 0 ? 'left' : y > 0 ? 'down' : 'up'); }
      return out;
    }
    const [mx, my0] = mid(me), [hw, hh] = half(me), speed = t.speed / ONE, axisX = t.move !== 'keys-y', axisY = t.move !== 'keys-x';
    // To run into the edge, or off it: straight on to the nearest.
    const off = wants.find((x) => x.kind === 'leave' && x.a === my);
    if (off) { const d: [string, number][] = [['left', mx], ['right', F.w - mx], ['up', my0], ['down', F.h - my0]], [k] = d.filter(([n]) => ((n === 'left' || n === 'right') ? axisX : axisY) && !(t.move === 'keys-turn' && ((n === 'left' && t.hx > 0) || (n === 'right' && t.hx < 0) || (n === 'up' && t.hy > 0) || (n === 'down' && t.hy < 0)))).sort((a, b) => a[1] - b[1])[0]; out.add(pre + k); return out; }
    if (t.cell) return walk(me, t, go.concat(save), bads, out, pre);
    // Lined up with what is shot at? The shot flies along (hx, hy).
    let aimAt: number | undefined;
    const shot = w.match('#shot')[0];
    if (shoot.length && shot !== undefined) {
      const s = G('thing', shot), upward = s.hy !== 0 || (!s.hx && t.move === 'keys-x'), fly = s.speed / ONE;
      const near = shoot.filter((id) => (upward ? (mid(id)[1] - my0) * (s.hy || -1) > 0 : true)).sort((a, b) => Math.hypot(mid(a)[0] - mx, mid(a)[1] - my0) - Math.hypot(mid(b)[0] - mx, mid(b)[1] - my0))[0];
      if (near !== undefined) {
        const [nx, ny] = mid(near), lead1 = at(near, (upward ? Math.abs(ny - my0) : Math.abs(nx - mx)) / fly);
        if (upward) { aimAt = lead1[0]; if (Math.abs(lead1[0] - mx) < half(near)[0]) out.add('space'); }
        else { const dx = nx - mx, dy = ny - my0; if (Math.min(Math.abs(dx), Math.abs(dy)) < 0.6 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 0.6) out.add('space'); if (!s.hx) { out.add(Math.abs(dx) > 0.6 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'); if (Math.abs(dx) > 0.6 && Math.abs(dy) > 0.6) out.add(dy > 0 ? 'down' : 'up'); if (!bads.some((id) => Math.hypot(mid(id)[0] - mx, mid(id)[1] - my0) < 3)) return new Set([...out].map((k) => pre + k)); } }
      }
    }
    // The one to meet: what would be lost soonest, else the nearest.
    const soon = (id: number): number => { const [x, y] = mid(id), [vx, vy] = vel.get(id) ?? [0, 0]; if (!axisY && vy > 0.1) return (my0 - hh - half(id)[1] - y) / vy; if (!axisX && Math.abs(vx) > 0.1) { const s = (mx - x) / vx; return s > 0 ? s : 9; } const foe = save.includes(id) ? on(wantsNear(id)).map(mid)[0] : undefined; return foe ? Math.hypot(foe[0] - x, foe[1] - y) / 4 : Math.hypot(x - mx, y - my0) / speed; };
    const wantsNear = (id: number): string => { const x = fears.find((q) => q.kind === 'touch' && (q.a === tagOf(id) || q.b === tagOf(id))); return x ? (x.a === tagOf(id) ? x.b : x.a) : ''; };
    const cand = (save.length ? save : go).map((id) => ({ id, s: soon(id) })).filter((c) => axisX && axisY ? true : c.s > -0.1 && (Math.abs((axisX ? at(c.id, Math.max(0, c.s))[0] - mx : at(c.id, Math.max(0, c.s))[1] - my0)) - (axisX ? hw : hh)) / speed <= c.s + 0.15).sort((a, b) => a.s - b.s)[0] ?? (save.length ? save : go).map((id) => ({ id, s: soon(id) })).filter((c) => c.s > 0).sort((a, b) => a.s - b.s)[0];
    const tgt = cand ? at(cand.id, axisX && axisY ? Math.min(0.5, Math.max(0, cand.s)) : Math.max(0, cand.s)) : aimAt !== undefined ? [aimAt, my0] : undefined;
    // Off the middle of a paddle, now to one side and now to the other, so the ball does not go up and down one line.
    if (tgt && cand && G('thing', cand.id).move === 'bounce') { const o = ((Math.floor(w.tick / 97) % 5) - 2) * 0.3; if (axisX) tgt[0] += o * hw; else tgt[1] += o * hh; }
    // About a field: by a way through the cells no danger is near, not straight at it.
    const free2 = axisX && axisY && cand && G('thing', cand.id).move !== 'bounce';
    if (free2 && bads.length) {
      const goals = new Set((save.length ? [cand.id] : go).map((id) => { const [x, y] = mid(id); return `${Math.floor(x)},${Math.floor(y)}`; }));
      for (const air of [0.9, 0.35]) {
        const near = (x: number, y: number): boolean => bads.some((id) => { const far = Math.min(0.6, Math.hypot(x - mx, y - my0) / speed), [bx, by] = at(id, far), [ex, ey] = half(id); return Math.abs(bx - x) < ex + hw + air && Math.abs(by - y) < ey + hh + air; });
        const from: [number, number] = [Math.floor(mx), Math.floor(my0)], prev = new Map<string, [number, number] | null>([[`${from}`, null]]), q = [from];
        let end: [number, number] | undefined;
        for (let i = 0; i < q.length && !end; i++) for (const [a, b] of [...DIRS, [1, 1], [1, -1], [-1, 1], [-1, -1]] as [number, number][]) {
          const c: [number, number] = [q[i][0] + a, q[i][1] + b];
          if (c[0] < 0 || c[1] < 0 || c[0] >= F.w || c[1] >= F.h || prev.has(`${c}`) || near(c[0] + 0.5, c[1] + 0.5)) continue;
          prev.set(`${c}`, q[i]); q.push(c);
          if (goals.has(`${c}`)) { end = c; break; }
        }
        if (!end) continue;
        const path: [number, number][] = [];
        for (let c: [number, number] | null = end; c; c = prev.get(`${c}`)!) path.unshift(c);
        if (path.length > 3) { tgt![0] = path[2][0] + 0.5; tgt![1] = path[2][1] + 0.5; } else { const id = (save.length ? [cand.id] : go).find((g) => { const [x, y] = mid(g); return `${Math.floor(x)},${Math.floor(y)}` === `${end}`; }); if (id !== undefined) [tgt![0], tgt![1]] = mid(id); }
        break;
      }
    }
    let best = Infinity, pick: [number, number] = [0, 0];
    for (const dx of axisX ? [0, 1, -1] : [0]) for (const dy of axisY ? [0, 1, -1] : [0]) {
      const d = dx && dy ? 0.707 : 1; let cost = 0;
      for (const s of free2 ? [0.05, 0.12, 0.2, 0.3] : [0.05, 0.15, 0.25, 0.4, 0.55, 0.75, 1]) {
        const x = Math.max(hw, Math.min(F.w - hw, mx + dx * d * speed * s)), y = Math.max(hh, Math.min(F.h - hh, my0 + dy * d * speed * s));
        for (const id of bads) { const [bx, by] = at(id, s), [ex, ey] = half(id), gx = Math.abs(bx - x) - ex - hw, gy = Math.abs(by - y) - ey - hh, gap = Math.max(gx, gy); if (gap < 0.12) cost += 60 / (s + 0.1); else if (gap < 1.2 && !free2) cost += (1.2 - gap) * 2; }
      }
      if (tgt) cost += Math.min(...[0.1, 0.25].map((s) => Math.hypot(axisX ? mx + dx * d * speed * s - tgt[0] : 0, axisY ? my0 + dy * d * speed * s - tgt[1] : 0))) * 3;
      else if (aim !== 'lose') cost += Math.hypot(mx + dx * 2 - F.w / 2, (my0 + dy * 2 - F.h / 2) * (axisY ? 1 : 0)) * 0.1;
      if (cost < best - 1e-9) { best = cost; pick = [dx, dy]; }
    }
    // Nearly there: the key is let go sooner than the next look.
    if (tgt) for (const [i, d] of pick.entries()) { const left = i ? tgt[1] - my0 : tgt[0] - mx; if (d && Math.sign(left) === d) hold.set(pre + (i ? (d > 0 ? 'down' : 'up') : d > 0 ? 'right' : 'left'), Math.max(1, Math.ceil((Math.abs(left) / speed) * w.hz))); }
    if (tgt && !bads.length && Math.abs(tgt[0] - mx) < 0.15 && Math.abs(tgt[1] - my0) < 0.15) pick = [0, 0];
    if (!(out.size > 1)) { if (pick[0]) out.add(pick[0] > 0 ? 'right' : 'left'); if (pick[1]) out.add(pick[1] > 0 ? 'down' : 'up'); }
    return new Set([...out].map((k) => pre + k));
  }

  function walk(me: number, t: Any, go: number[], bads: number[], out: Set<string>, pre: string): Set<string> {
    if (!go.length && !bads.length && t.move !== 'keys-turn') return out;
    const map = w.ids.get('map'), rows: string[] | undefined = map === undefined ? undefined : (G('tiles', map).rows as string).split('\n'), dig = rules.some((r) => r.when[2] === 'soil');
    const from: [number, number] = t.gx >= 0 ? [t.gx, t.gy] : cell(me), body = on(`${tagOf(me)}-body`).map((id) => `${cell(id)}`), goals = new Set(go.map((id) => `${cell(id)}`));
    // Walls that are things stand in the way unless they are what is gone to.
    const shut = new Set([...w.query('thing').filter((id) => { const u = G('thing', id); return u.on && u.wall && !rules.some((r) => r.do.some((d) => d[0] === 'open' && d[1] === tagOf(id)) && (!r.if || holds(r.if))); }).map((id) => `${cell(id)}`), ...body]);
    for (const wide of [3, 2, 1, 0]) {
      const danger = new Set<string>();
      if (wide) for (const id of bads) { const [x, y] = cell(id), r = G('thing', id).move === 'still' ? 0 : wide; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (Math.abs(a) + Math.abs(b) <= r) danger.add(`${x + a},${y + b}`); }
      const first = new Map<string, number>([[`${from}`, -1]]), q: [number, number][] = [from];
      const wrap = t.move === 'keys-turn' && !rules.some((r) => r.when[0] === 'leave' && r.when[1] === tagOf(me));
      for (let i = 0; i < q.length; i++) for (let d = 0; d < 4; d++) {
        if (i === 0 && t.move === 'keys-turn' && DIRS[d][0] === -t.hx && DIRS[d][1] === -t.hy && (t.hx || t.hy)) continue;
        let x = q[i][0] + DIRS[d][0], y = q[i][1] + DIRS[d][1];
        if (wrap) { x = (x + F.w) % F.w; y = (y + F.h) % F.h; }
        const c = `${x},${y}`, ch = rows ? rows[y]?.[x] ?? '#' : x < 0 || y < 0 || x >= F.w || y >= F.h ? '#' : '.';
        if (first.has(c) || ch === '#' || (ch === '=' && !dig) || (danger.has(c) && !(goals.has(c) && wide < 2)) || (shut.has(c) && !goals.has(c))) continue;
        const f = first.get(`${q[i]}`)!; first.set(c, f < 0 ? d : f);
        if (goals.has(c)) { const [a, b] = DIRS[f < 0 ? d : f]; out.add(pre + (a > 0 ? 'right' : a < 0 ? 'left' : b > 0 ? 'down' : 'up')); return out; }
        q.push([x, y]);
      }
      // No way there now: step to the free cell with the most room.
      if (wide <= 1 && bads.length + body.length) {
        const room = DIRS.map((d, i) => ({ d, n: [...first.values()].filter((f) => f === i).length })).sort((a, b) => b.n - a.n)[0];
        if (room.n) { const [a, b] = room.d; out.add(pre + (a > 0 ? 'right' : a < 0 ? 'left' : b > 0 ? 'down' : 'up')); return out; }
      }
    }
    return out;
  }

  const most = opts.ticks ?? 60 * 150;
  while (!F.end && !reached() && w.tick < most) {
    for (const id of w.query('thing', 'pos')) { const p = G('pos', id), q = was.get(id); if (q && Math.abs(p.x - q[0]) < ONE && Math.abs(p.y - q[1]) < ONE) vel.set(id, [((p.x - q[0]) / ONE) * w.hz, ((p.y - q[1]) / ONE) * w.hz]); else vel.delete(id); was.set(id, [p.x, p.y]); }
    const cellwise = players.some((id) => G('thing', id).cell);
    if (!opts.idle && w.tick > 0 && (cellwise ? players.some((id) => G('thing', id).gx < 0) || w.tick % react === 0 : w.tick % react === 0)) {
      hold.clear();
      const now = new Set(players.flatMap((id) => [...choose(id)])), put: [string, boolean][] = [];
      for (const k of held) if (!now.has(k)) put.push([k, false]);
      for (const k of now) if (!held.has(k)) put.push([k, true]);
      if (put.length) { inputs.set(w.tick, put); for (const [k, d] of put) { if (d) held.add(k); else held.delete(k); lines.push(`${w.tick} ${k} ${d ? 'down' : 'up'}`); } }
      for (const [k, n] of hold) if (held.has(k) && n < react) { inputs.set(w.tick + n, [...(inputs.get(w.tick + n) ?? []), [k, false]]); held.delete(k); lines.push(`${w.tick + n} ${k} up`); }
    }
    step(w, inputs);
  }
  return { input: lines.join('\n') + '\n', script: inputs, end: F.end, by: F.by, tick: w.tick, hash: hash(w), ms: now() - t0, fired: firedIn(w) };
}

/** An input someone else found, played to its end. */
export function played(game: Game, script: Scripts, text: string, seed = 0, most = 60 * 150): Played {
  const t0 = now(), w = open(game, script, seed), F = w.get(w.ids.get('game')!, 'arena') as Any, input = parseInput(text);
  while (!F.end && w.tick < most) step(w, input);
  return { input: text.trim() + '\n', script: input, end: F.end, by: F.by, tick: w.tick, hash: hash(w), ms: now() - t0, fired: firedIn(w) };
}

/** The input played again from the start: the same end, at the same tick, or it is no proof. */
export function replay(game: Game, script: Scripts, p: Played, seed = 0): boolean {
  const w = open(game, script, seed), F = w.get(w.ids.get('game')!, 'arena') as Any;
  while (!F.end && w.tick < p.tick) step(w, p.script);
  return F.end === p.end && w.tick === p.tick && hash(w) === p.hash;
}
export { KEYS };
