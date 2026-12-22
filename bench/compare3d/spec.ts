// The spec a maker is given (CONTRACT.ko.md): what an object is, in meaning only, no coordinates. And
// what follows from it to be measured: facts(spec) is the whole answer key, so a spec and its answer
// cannot differ.
import type { Axis, Fact } from './glb.ts'

export type XYZ = 'x' | 'y' | 'z'
export interface Size { width?: number, height?: number, depth?: number, thick?: number, long?: number }
export type Place =
  | { word: 'above' | 'below' | 'left' | 'right' | 'front' | 'back' | 'sides' | 'inside' | 'corners', of: string }
  | { word: 'row', along: XYZ } | { word: 'ring', about: XYZ }
export interface Move { kind: 'turn' | 'slide' | 'spin', axis: XYZ, amount?: number, together?: boolean }
export interface Part { role: string, count: number, color: string, size?: Size, place?: Place[], move?: Move, with?: string }
export interface Spec { name: string, size: { width?: number, height?: number, depth?: number }, parts: Part[] }

const AXIS: Record<keyof Size, Axis> = { width: 'x', height: 'y', depth: 'z', thick: 'min', long: 'max' }
export function facts(s: Spec): Fact[] {
  const out: Fact[] = [], color = (role: string): string => {
    const p = s.parts.find((q) => q.role === role)
    if (!p) throw new Error(`no part '${role}' in ${s.name}`)
    return p.color
  }
  for (const [k, m] of Object.entries(s.size)) out.push({ k: 'size', axis: AXIS[k as keyof Size], m })
  for (const p of s.parts) {
    out.push(p.count > 1 ? { k: 'count', color: p.color, n: p.count } : { k: 'has', color: p.color })
    for (const [k, m] of Object.entries(p.size ?? {})) out.push({ k: 'part', color: p.color, axis: AXIS[k as keyof Size], m })
    for (const w of p.place ?? []) out.push('of' in w ? { k: 'place', color: p.color, word: w.word, of: color(w.of) } : { k: 'place', color: p.color, word: w.word, axis: 'along' in w ? w.along : w.about })
    if (p.move) out.push({ k: 'move', how: p.move.kind, axis: p.move.axis, colors: [p.color, ...s.parts.filter((q) => q.with === p.role).map((q) => q.color)], ...(p.move.amount === undefined ? {} : { amount: p.move.amount }), ...(p.move.together ? {} : { n: p.count }) })
  }
  return out
}
