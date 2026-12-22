// Answers made by hand for the grader of the 3D comparison (tests/compare3d.test.ts): three specs, each
// with the boxes that are right for it, and one fault at a time put in on purpose. This is not a tool
// that reads specs: it knows these and nothing else.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Bad, Word } from '../../bench/compare3d/score.ts'
import type { Spec } from '../../bench/compare3d/spec.ts'

/** One box of the object: colour, centre x, bottom y (up), centre z, and size, in metres. `part`: it moves. */
interface Block { color: string, at: number[], size: number[], part?: boolean }
interface Design { spec: Spec, blocks: Block[], move?: { how: 'turn' | 'slide', amount: number } }
const HEX: Record<string, string> = { gray: '#808080', orange: '#ff8000', black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0050ff', green: '#00a000', yellow: '#ffe000' }

const plinth = (name: string, w: number, h: number, feet: number, top: string, foot: string): Design => ({
  spec: { name, size: { width: w, height: h }, parts: [{ role: 'slab', count: 1, color: top }, { role: 'feet', count: feet, color: foot, place: [{ word: 'below', of: 'slab' }, { word: 'row', along: 'x' }] }] },
  blocks: [{ color: top, at: [0, 0.2, 0], size: [w, h - 0.2, 0.6] }, ...Array.from({ length: feet }, (_, i) => ({ color: foot, at: [(i / (feet - 1) - 0.5) * (w - 0.1), 0, 0], size: [0.1, 0.2, 0.5] }))],
})
const turnstile = (name: string, h: number, arms: number, deg: number, post: string, arm: string): Design => ({
  spec: { name, size: { height: h }, parts: [{ role: '기둥', count: 1, color: post }, { role: '팔', count: 1, color: arm, size: { long: arms }, place: [{ word: 'front', of: '기둥' }], move: { kind: 'turn', axis: 'y', amount: deg } }] },
  blocks: [{ color: post, at: [0, 0, 0], size: [0.2, h, 0.2] }, { color: arm, at: [0, h * 0.6, 0.2], size: [arms, 0.15, 0.2], part: true }],
  move: { how: 'turn', amount: deg },
})
const press = (name: string, w: number, h: number, go: number, frame: string, plate: string): Design => ({
  spec: { name, size: { width: w, height: h }, parts: [{ role: 'columns', count: 2, color: frame, place: [{ word: 'sides', of: 'plate' }] }, { role: 'plate', count: 1, color: plate, move: { kind: 'slide', axis: 'y', amount: go } }] },
  blocks: [-1, 1].map((s): Block => ({ color: frame, at: [s * (w / 2 - 0.1), 0, 0], size: [0.2, h, 0.4] })).concat({ color: plate, at: [0, 0.2, 0], size: [w - 0.4, 0.3, 0.4], part: true }),
  move: { how: 'slide', amount: go },
})

const SETS: [string, Design, Design, Design][] = [
  ['h-1', plinth('plinth', 1.1, 0.7, 3, 'gray', 'orange'), plinth('plinth', 1.4, 0.8, 4, 'blue', 'black'), plinth('dais', 1.1, 0.7, 3, 'gray', 'orange')],
  ['h-2', turnstile('회전문', 1.2, 1.4, 80, 'black', 'red'), turnstile('회전문', 1.35, 1.6, 65, 'white', 'green'), turnstile('차단기', 1.2, 1.4, 80, 'black', 'red')],
  ['h-3', press('press', 1.3, 1.5, 0.35, 'white', 'blue'), press('press', 1.6, 1.25, 0.45, 'gray', 'yellow'), press('clamp', 1.3, 1.5, 0.35, 'white', 'blue')],
]
export const WORDS: Word[] = SETS.map(([id, a, alt, other]) => ({ id, spec: a.spec, alt: alt.spec, other: other.spec.name }))
/** A wrong spec: a field no spec has. */
export const BAD: Bad = { id: 'h-bad', spec: { ...SETS[0][1].spec, parts: SETS[0][1].spec.parts.map((p, i) => i ? { ...p, material: 'oak' } : p) }, fields: ['parts[1].material'] }

/** Each fault, and the item it must fail. */
export const FAULTS = {
  exit: 'glb', bounds: 'validator', hole: 'check', loose: 'check', warned: 'check', count: 'words', size: 'words', color: 'words', stored: 'words', place: 'words',
  ghost: 'scene', walled: 'scene', squashed: 'scene', still: 'scene', short: 'scene', 'hinged-half': 'scene', 'hinged-axis': 'scene', 'hinged-pair': 'scene', easy: 'scene', axis: 'scene', bystander: 'scene',
} as const
export type Fault = keyof typeof FAULTS | 'none' | 'hinged' | 'nothing' | 'agrees'

const linear = (hex: string): number[] => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
const FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]]
/** A GLB of boxes, a node and a material each. */
export function boxes(blocks: Block[], fault: Fault = 'none'): Uint8Array {
  const bins: Buffer[] = [], views: object[] = [], accessors: object[] = []
  let at = 0
  const view = (b: Buffer, target: number): number => { bins.push(b); views.push({ buffer: 0, byteOffset: at, byteLength: b.length, target }); at += b.length; return views.length - 1 }
  blocks.forEach((b, i) => {
    const [x, y, z] = b.at, [w, h, d] = b.size, lo = [x - w / 2, y, z - d / 2].map(Math.fround), hi = [x + w / 2, y + h, z + d / 2].map(Math.fround)
    const pos = new Float32Array([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].flatMap((c) => c.map((on, k) => on ? hi[k] : lo[k])))
    const idx = new Uint32Array((fault === 'hole' && i === 0 ? FACES.slice(1) : FACES).flat())
    accessors.push({ bufferView: view(Buffer.from(pos.buffer), 34962), componentType: 5126, count: 8, type: 'VEC3', min: lo, max: fault === 'bounds' && i === 0 ? hi.map((v) => v + 1) : hi })
    accessors.push({ bufferView: view(Buffer.from(idx.buffer), 34963), componentType: 5125, count: idx.length, type: 'SCALAR' })
  })
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: blocks.map((_, i) => i) }], nodes: blocks.map((_, i) => ({ mesh: i })),
    meshes: blocks.map((_, i) => ({ primitives: [{ attributes: { POSITION: i * 2 }, indices: i * 2 + 1, material: i }] })),
    materials: blocks.map((b) => ({ pbrMetallicRoughness: { baseColorFactor: [...linear(HEX[b.color]), 1], metallicFactor: 0 } })),
    buffers: [{ byteLength: at }], bufferViews: views, accessors,
  }))
  const text = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, ' ')]), head = Buffer.alloc(20), mid = Buffer.alloc(8)
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + at, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16)
  mid.writeUInt32LE(at, 0); mid.writeUInt32LE(0x004e4942, 4)
  return new Uint8Array(Buffer.concat([head, text, mid, ...bins]))
}

const f = (v: number): string => String(Math.round(v * 1e4) / 1e4)
/** What the command of the contract does, for the three specs. */
export function tool(argv: string[], fault: Fault): number {
  const spec = JSON.parse(readFileSync(argv[0], 'utf8')) as Spec, dir = argv[argv.indexOf('--out') + 1]
  const odd = spec.parts.findIndex((p) => 'material' in p)
  if (odd >= 0) {
    if (fault === 'agrees') return 0
    console.log(`E parts[${odd}].material is not a field of a part`)
    return 1
  }
  const key = JSON.stringify(spec), set = SETS.find((s) => s.slice(1).some((d) => JSON.stringify((d as Design).spec) === key))
  if (!set || fault === 'nothing') { console.error('cannot make that'); return 1 }
  let design = (set.slice(1) as Design[]).find((d) => JSON.stringify(d.spec) === key)!
  if (fault === 'stored') design = set[1]
  const blocks = design.blocks.map((b) => ({ ...b, at: [...b.at], size: [...b.size] })), last = blocks[blocks.length - 1]
  // One more of what is counted: a small one, set into the top.
  if (fault === 'count') blocks.push({ color: (design.spec.parts.find((p) => p.count > 1) ?? design.spec.parts[1]).color, at: [blocks[0].at[0] + 0.013, blocks[0].at[1] + blocks[0].size[1] - 0.01, 0.017], size: [0.11, 0.02, 0.09] })
  if (fault === 'size') for (const b of blocks) { b.at = b.at.map((v) => v * 1.12); b.size = b.size.map((v) => v * 1.12) }
  if (fault === 'color') for (const b of blocks) if (b.color === last.color) b.color = blocks[0].color
  // The feet on top of the slab: every size, count and colour still right.
  if (fault === 'place') { blocks[0].at[1] = 0; for (const b of blocks.slice(1)) b.at[1] = blocks[0].size[1] }
  if (fault === 'loose') blocks[0].at[2] += 1.5
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'object.glb'), boxes(blocks, fault))
  const still = blocks.filter((b) => !b.part), part = blocks.filter((b) => b.part)
  if (part.length) { writeFileSync(join(dir, 'fixed.glb'), boxes(still, fault === 'hole' ? fault : 'none')); writeFileSync(join(dir, 'part.glb'), boxes(part)) }
  // The scene: y grows down, the floor's top is y=0, the object's middle at x=6, z=5.
  const entity = (name: string, of: Block[], mesh: string, squash = 1): string => {
    const lo = [0, 1, 2].map((k) => Math.min(...of.map((b) => k === 1 ? b.at[1] : b.at[k] - b.size[k] / 2))), hi = [0, 1, 2].map((k) => Math.max(...of.map((b) => k === 1 ? b.at[1] + b.size[1] : b.at[k] + b.size[k] / 2)))
    return `entity ${name}\n  pos ${f(6 + lo[0])} ${f(-lo[1] - (hi[1] - lo[1]) * squash)} ${f(5 + lo[2])}\n  box ${f(hi[0] - lo[0])} ${f((hi[1] - lo[1]) * squash)} ${f(hi[2] - lo[2])}\n${fault === 'ghost' ? '' : '  solid\n'}  sprite mesh=${mesh}\n`
  }
  const move = design.move, amount = move ? move.amount * (fault === 'short' ? 0.8 : fault === 'hinged-half' ? 0.5 : 1) : 0, easy = fault === 'easy'
  // 'bystander': what stands still is called the moving part, and the other way round.
  const names = fault === 'bystander' ? ['object_moving', 'object'] : ['object', 'object_moving'], pair = [[names[0], still, 'fixed.glb'], [names[1], part, 'part.glb']]
  // 'hinged': the part hangs on a pivot at its end, which turns; as right as turning in place. '-half', '-axis', '-pair' are not.
  const hinged = fault.startsWith('hinged') && move?.how === 'turn', arm = part[0]?.size ?? [], mid = part[0]?.at ?? [], turns = fault === 'hinged-axis' ? 'x' : 'y'
  const hung = (name: string, by: number): string => `entity ${name}\n  parent pivot ${f(arm[0] / 2)} ${by} 0\n  box ${arm.map(f).join(' ')}\n  solid\n  sprite mesh=part.glb\n`
  const scene = [
    'world hz=60 gravity=0,30\n', ...(move ? ['use ./move.ts\n'] : []),
    `entity player\n  pos 1 -1 4.6\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 0 xz\n  eye 0 -6 8\n  sprite color=dodgerblue\n`,
    'entity floor\n  pos 0 0 0\n  box 12 1 10\n  solid\n  sprite color=dimgray\n',
    ...(fault === 'walled' ? ['entity wall\n  pos 8.5 -3 0\n  box 0.5 3 10\n  solid\n  sprite color=slategray\n'] : []),
    ...(hinged ? [entity('object', still, 'fixed.glb'), `entity pivot\n  pos ${f(6 + mid[0] - arm[0] / 2 - 0.05)} ${f(-mid[1] - arm[1] / 2 - 0.05)} ${f(5 + mid[2] - 0.05)}\n  box 0.1 0.1 0.1\n  rot 0 axis=${turns}\n`, hung('object_moving', 0), ...(fault === 'hinged-pair' ? [hung('object_moving2', 0.0)] : [])] : part.length ? pair.map(([name, of, mesh], i) => entity(name as string, of as Block[], mesh as string, fault === 'squashed' && !i ? 0.7 : 1).trimEnd() + (name === 'object_moving' ? `\n  rot 0 axis=${fault === 'axis' ? 'x' : 'y'}\n` : '\n')) : [entity('object', blocks, 'object.glb', fault === 'squashed' ? 0.7 : 1)]),
    ...(fault === 'warned' ? ['entity lamp\n  pos 3 -2 1\n  box 0.2 0.2 0.2\n  bounce\n  sprite color=white\n'] : []),
    `entity goal\n  pos ${easy ? 2 : 9} -1 4.4\n  box 1.2 1 1.2\n  sprite color=limegreen\n`,
    'expect reach player goal by 600\n',
  ].join('\n')
  writeFileSync(join(dir, 'scene.kiln'), scene)
  if (move) writeFileSync(join(dir, 'move.ts'), `// From tick 30 on, a little every tick, until it has gone all the way.
export default (k) => {
  k.system((w) => {
    const id = w.ids.get('${hinged ? 'pivot' : 'object_moving'}'), n = Math.min(Math.max(w.tick - 30, 0), 120);
    const now = ${fault === 'still' ? '0' : `Math.trunc(k.fx(${f(amount)}) * n / 120)`}, was = ${fault === 'still' ? '0' : `Math.trunc(k.fx(${f(amount)}) * Math.max(n - 1, 0) / 120)`};
    if (n > 0 && w.tick <= 150) ${move.how === 'turn' ? "w.get(id, 'rot').angle = now" : "w.get(id, 'pos').y -= now - was"};
  });
};
`)
  return fault === 'exit' ? 1 : 0
}
