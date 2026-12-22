// One scene of the 3D comparison (CONTRACT.ko.md), played by this checkout's engine in a process of its
// own (a scene's scripts register components once). score.ts starts it; it prints one JSON line.
//
//   node bench/compare3d/play.ts DIR hit               the scene as it starts, and walking right with and without the object
//   node bench/compare3d/play.ts DIR answer FILE       the input FILE played to the last expect: does it pass, and what moved
//   node bench/compare3d/play.ts DIR hash FILE         the state hash after walking right, and after FILE if there is one
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ONE } from '../../src/fx.ts'
import { loadMods } from '../../src/load.ts'
import { loadBackend, physicsOf } from '../../src/physics.ts'
import { run } from '../../src/run.ts'
import { sinCos } from '../../src/fx.ts'
import type { World } from '../../src/world.ts'

export const WALK = 600
const RIGHT = '0 right down\n'
/** A mover stops a hair before what it meets; in one tick a fast one covers this much. */
const NEAR = 0.2

type Box = { lo: number[], hi: number[] }
type Quat = number[]
export interface Item extends Box { name: string, mesh: string, blocks: boolean, turned: boolean }
export interface Hit { player: boolean, goal: boolean, items: Item[], playerLeft: boolean, goalBeyond: boolean, hit: boolean, why: string }
/** The most it turned (degrees) and went, and which way each was then, as a vector of length 1. */
export interface Moved { name: string, mesh: string, turn: number, about: number[], slide: number, along: number[] }
export interface Answer { ok: boolean, emptyOk: boolean, ticks: number, moved: Moved[], why: string }

const object = (name: string | null): name is string => !!name && name.startsWith('object')
const moving = (name: string | null): name is string => !!name && name.startsWith('object_moving')
const boxOf = (w: World, id: number): Box | undefined => {
  const p = w.get(id, 'pos') as any, b = w.get(id, 'box') as any
  if (!p || !b) return undefined
  const lo = [p.x / ONE, p.y / ONE, p.z / ONE], size = [b.w / ONE, b.h / ONE, b.d / ONE]
  return { lo, hi: lo.map((v, k) => v + size[k]) }
}
/** The box around an entity however it is turned: a turned one is given its half diagonal every way. */
const loose = (w: World, id: number): Box | undefined => {
  const b = boxOf(w, id), q = quatOf(w, id)
  if (!b || Math.abs(q[3]) > 0.99999) return b
  const mid = b.lo.map((v, k) => (v + b.hi[k]) / 2), r = Math.hypot(...b.lo.map((v, k) => b.hi[k] - v)) / 2
  return { lo: mid.map((v) => v - r), hi: mid.map((v) => v + r) }
}
const apart = (a: Box, b: Box): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.lo[k] - b.hi[k], b.lo[k] - a.hi[k])))
const times = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
/** How an entity is turned: its quat, or its rot, on top of its parent's. */
function quatOf(w: World, id: number, depth = 0): Quat {
  const c = w.get(id, 'quat') as any, r = w.get(id, 'rot') as any, up = w.get(id, 'parent') as any
  let q: Quat = [0, 0, 0, 1]
  if (c) { const v = [c.x, c.y, c.z, c.w].map((n: number) => n / ONE), l = Math.hypot(...v) || 1; q = v.map((n) => n / l) }
  else if (r) { const [s, k] = sinCos(Math.trunc(r.angle / 2)), a = 'xyz'.indexOf(r.axis); q = [0, 0, 0, k / ONE]; q[a] = s / ONE }
  const by = up && depth < 16 ? w.ids.get(up.to) : undefined
  return by === undefined ? q : times(quatOf(w, by, depth + 1), q)
}

const [dir, mode, input] = process.argv.slice(2)
const file = join(dir, 'scene.kiln'), text = readFileSync(file, 'utf8')
await loadBackend(physicsOf(text), file, text)
const mods = await loadMods(text, file)
const play = (o: { input: string, ticks?: number, each?: (w: World) => void, gone?: boolean }): ReturnType<typeof run> =>
  run(text, {
    input: o.input, ticks: o.ticks, file, each: o.each,
    // Without the object: nothing named object... blocks any more. The entities stay, for the scripts that move them.
    mods: o.gone ? { pre: [(w: World) => { if (w.tick === 0) w.names.forEach((n, id) => { if (object(n)) for (const c of ['joint', 'rigid', 'solid', 'push']) if (w.has(id, c)) w.drop(id, c) }) }, ...mods.pre], post: mods.post } : mods,
  })
const print = (v: unknown): void => { process.stdout.write(`\nRESULT ${JSON.stringify(v)}\n`) }

if (mode === 'hit') {
  const items: Item[] = [], out: Hit = { player: false, goal: false, items, playerLeft: false, goalBeyond: false, hit: false, why: '' }
  const walked: (Box | undefined)[] = [], gaps: number[] = []
  play({
    input: RIGHT, ticks: WALK, each: (w) => {
      const me = w.ids.get('player'), box = me === undefined ? undefined : boxOf(w, me)
      let near = Infinity
      w.names.forEach((n, id) => { const b = object(n) ? loose(w, id) : undefined; if (b && box) near = Math.min(near, apart(b, box)) })
      walked.push(box); gaps.push(near)
      if (w.tick !== 0) return
      out.player = me !== undefined && w.has(me, 'ctrl') && !!box
      const goal = w.ids.get('goal'), at = goal === undefined ? undefined : boxOf(w, goal)
      out.goal = !!at
      w.names.forEach((n, id) => {
        const b = object(n) ? boxOf(w, id) : undefined
        if (b) items.push({ ...b, name: n!, mesh: (w.get(id, 'sprite')?.mesh as string) ?? '', blocks: w.has(id, 'solid') || w.has(id, 'rigid') || w.has(id, 'push'), turned: Math.abs(quatOf(w, id)[3]) < 0.99999 })
      })
      if (!items.length || !box) return
      const lo = Math.min(...items.map((b) => b.lo[0])), hi = Math.max(...items.map((b) => b.hi[0]))
      out.playerLeft = box.hi[0] <= lo + 1e-3
      out.goalBeyond = !!at && at.lo[0] >= (lo + hi) / 2
    },
  })
  const free: (Box | undefined)[] = []
  play({ input: RIGHT, ticks: WALK, gone: true, each: (w) => { const me = w.ids.get('player'); free.push(me === undefined ? undefined : boxOf(w, me)) } })
  const at = walked.findIndex((b, i) => { const f = free[i]; return b && f && Math.hypot(...b.lo.map((v, k) => v - f.lo[k])) > 0.01 })
  if (at < 0) out.why = `the player walks right for ${WALK} ticks as if the object were not there`
  else if (Math.min(gaps[at], gaps[at - 1] ?? Infinity) > NEAR) out.why = `the player's way changes at tick ${at}, ${gaps[at].toFixed(2)} away from the object`
  else out.hit = true
  print(out)
} else if (mode === 'answer') {
  const base = new Map<string, { q: Quat, mid: number[], last: Quat, sum: number[], mesh: string, turn: number, about: number[], slide: number, along: number[] }>()
  const r = play({
    input: readFileSync(input, 'utf8'), each: (w) => w.names.forEach((n, id) => {
      const b = moving(n) ? boxOf(w, id) : undefined
      if (!b) return
      const q = quatOf(w, id), mid = b.lo.map((v, k) => (v + b.hi[k]) / 2), s = base.get(n!)
      if (!s) { base.set(n!, { q, mid, last: q, sum: [0, 0, 0], mesh: (w.get(id, 'sprite')?.mesh as string) ?? '', turn: 0, about: [0, 0, 0], slide: 0, along: [0, 0, 0] }); return }
      // This tick's turn as a vector along its axis, added up: a wheel's rounds count, and a tremble at the start picks no axis.
      let d = times(q, [-s.last[0], -s.last[1], -s.last[2], s.last[3]])
      if (d[3] < 0) d = d.map((v) => -v)
      const sin = Math.hypot(d[0], d[1], d[2]), angle = 2 * Math.atan2(sin, d[3]) * 180 / Math.PI
      if (angle > 0.02) {
        for (let k = 0; k < 3; k++) s.sum[k] += angle * d[k] / sin
        const all = Math.hypot(...s.sum)
        if (all > s.turn) { s.turn = all; s.about = s.sum.map((v) => v / all) }
        s.last = q
      }
      const way = mid.map((v, k) => v - s.mid[k]), far = Math.hypot(...way)
      if (far > s.slide) { s.slide = far; s.along = way.map((v) => v / far) }
    }),
  })
  const empty = play({ input: '' })
  const failed = r.expects.find((e) => e.ok === false)
  print({ ok: r.ok, emptyOk: empty.ok, ticks: r.world.tick, moved: [...base].map(([name, s]) => ({ name, mesh: s.mesh, turn: s.turn, about: s.about, slide: s.slide, along: s.along })), why: failed ? failed.text : '' } satisfies Answer)
} else if (mode === 'hash') {
  const walk = play({ input: RIGHT, ticks: WALK }).hash
  print({ walk, answer: input && existsSync(input) ? play({ input: readFileSync(input, 'utf8') }).hash : '' })
} else process.exitCode = 2
