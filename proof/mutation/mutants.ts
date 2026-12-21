// Games with one bug planted in each, made from the examples and the starter templates by rule and
// seed: the same seed gives the same mutants on every machine. measure.ts runs the checkers on them.
// A mutant changes the game (a scene, a script, an asset, kiln.json), never its expects or inputs.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { stream } from '../../src/fuzz.ts';

/** A game folder as it is measured: the files it needs and no others. `main` is the scene it is named for. */
export interface Game { name: string; from: string; files: string[]; main: string; add?: Record<string, string> }
/** `scene`: the scene the bug shows in. `put`: the files changed (null: taken away). */
export interface Mutant { id: string; kind: string; game: Game; scene: string; what: string; put: Record<string, string | Uint8Array | null> }
type Made = Pick<Mutant, 'scene' | 'what' | 'put'>;
type Rand = () => number;

export const KINDS: Record<string, string> = {
  'rule-drop': 'a trigger, tally, when, button, keep or push line is gone',
  'rule-flip': 'a rule does the opposite, or acts on the other one',
  'collision-drop': 'a solid, or a wall cell of the map, no longer stops anything',
  'goal-drop': 'the thing an expect names as the goal is not in the level',
  'goal-blocked': 'the goal is there, shut inside a wall',
  boundary: 'a number of a rule or a body is doubled, halved, zero, negative or one more',
  misplace: 'an entity stands somewhere else',
  control: 'the keys do nothing, the wrong key does it, or they are reversed',
  reference: 'a name or a file name is misspelled',
  flow: 'the event that ends the scene, or the scene it loads, is another one',
  look: 'a sprite is gone or black, a label says something else, or the camera shows less',
  nondet: 'a script writes a value that differs from run to run',
  script: 'one operator or number in a script is another one',
  'asset-broken': 'a picture, sound or mesh file is missing or cut short',
  'mesh-shape': 'a mesh loses faces, has faces turned, or an index or a vertex that is wrong',
  'asset-heavy': 'an asset that works, and is many times too big',
};

const NAMED = /[\w.-]+\.(?:kiln|ts|svg|png|glb|gltf|obj|wav|bin)\b/g;

/** Every example and every template, each with only the files it names. */
export function games(root: string): Game[] {
  const out: Game[] = [], ex = join(root, 'examples'), all = new Set(readdirSync(ex));
  for (const f of [...all].filter((x) => x.endsWith('.kiln')).sort()) {
    const files = new Set<string>(), todo = [f];
    while (todo.length) {
      const x = todo.pop()!;
      if (files.has(x) || !all.has(x)) continue;
      files.add(x);
      const stem = x.replace(/\.kiln$/, '');
      if (stem !== x) todo.push(...[...all].filter((y) => y.startsWith(`${stem}.`) && y.endsWith('.input')));
      if (/\.(kiln|gltf|ts)$/.test(x)) todo.push(...(readFileSync(join(ex, x), 'utf8').match(NAMED) ?? []));
    }
    out.push({ name: f.replace(/\.kiln$/, ''), from: ex, files: [...files].sort(), main: f, add: { 'kiln.json': `{"start": "${f}"}\n` } });
  }
  for (const t of readdirSync(join(root, 'templates'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const from = join(root, 'templates', t), files = readdirSync(from).sort();
    const main = files.filter((x) => x.endsWith('.kiln')).sort((a, b) => readFileSync(join(from, b)).length - readFileSync(join(from, a)).length || (a < b ? -1 : 1))[0];
    out.push({ name: `templates/${t}`, from, files, main });
  }
  return out;
}

const read = (g: Game, f: string): string => (existsSync(join(g.from, f)) ? readFileSync(join(g.from, f), 'utf8') : g.add![f]).replace(/\r\n/g, '\n');
const bytes = (g: Game, f: string): Uint8Array => new Uint8Array(readFileSync(join(g.from, f)));
/** The scenes a mutant of this game may change: an example's own, all of a template's. */
const scenesOf = (g: Game): string[] => (g.name.startsWith('templates/') ? g.files.filter((f) => f.endsWith('.kiln')) : [g.main]);

interface Block { head: string; name: string; at: number; end: number }
/** `entity NAME` and `prefab NAME` with the lines indented under each. */
function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  lines.forEach((l, i) => {
    const m = /^(entity|prefab) (\S+)/.exec(l);
    if (m) out.push({ head: m[1], name: m[2], at: i, end: i + 1 });
    else if (/^\s+\S/.test(l) && out.length && out.at(-1)!.end === i) out.at(-1)!.end = i + 1;
  });
  return out;
}
/** Lines of components (two spaces), without the rows of a map (four). */
const comps = (lines: string[]): { i: number; comp: string; rest: string; block: string }[] =>
  blocks(lines).flatMap((b) => lines.slice(b.at + 1, b.end).flatMap((l, k) => {
    const m = /^ {2}([a-z]\w*)(.*)$/.exec(l);
    return m ? [{ i: b.at + 1 + k, comp: m[1], rest: m[2], block: b.name }] : [];
  }));

/** The scene with some lines replaced (undefined: gone). */
const swap = (lines: string[], to: Record<number, string | undefined>): string => lines.flatMap((l, i) => (i in to ? (to[i] === undefined ? [] : [to[i]!]) : [l])).join('\n');
const pick = <T>(xs: T[], r: Rand): T | undefined => (xs.length ? xs[r() % xs.length] : undefined);
const num = (v: number): string => String(+v.toFixed(3));

/** Names the expects call goals: what is to be reached, gone, or to emit an event. */
function goals(lines: string[]): { name: string; block: Block }[] {
  const bs = blocks(lines), out = new Map<string, Block>();
  const has = (b: Block, re: RegExp): boolean => lines.slice(b.at + 1, b.end).some((l) => re.test(l));
  for (const l of lines) {
    const m = /^expect (?:reach \S+ (\S+)|gone (\S+)|event (\S+))/.exec(l);
    if (!m) continue;
    const ref = m[1] ?? m[2];
    for (const b of bs) {
      if (ref ? (ref[0] === '#' ? has(b, new RegExp(`^  tag ${ref.slice(1)}$`)) : b.name === ref) : has(b, new RegExp(`^  trigger \\S+ ${m[3]}( |$)`))) out.set(b.name, b);
    }
  }
  return [...out].map(([name, block]) => ({ name, block }));
}
/** The cells of the map that spawn this prefab. */
function cells(lines: string[], prefab: string): { i: number; x: number; ch: string }[] {
  const head = lines.findIndex((l) => /^ {2}tiles\b/.test(l));
  const ch = head < 0 ? undefined : /spawn=(\S+)/.exec(lines[head])?.[1].split(',').find((s) => s.slice(2) === prefab)?.[0];
  if (!ch) return [];
  return rows(lines).flatMap((i) => [...lines[i].slice(4)].flatMap((c, x) => (c === ch ? [{ i, x, ch }] : [])));
}
/** The line numbers of the map's rows. */
function rows(lines: string[]): number[] {
  const head = lines.findIndex((l) => /^ {2}tiles\b/.test(l)), out: number[] = [];
  if (head >= 0) for (let i = head + 1; /^ {4}\S/.test(lines[i] ?? ''); i++) out.push(i);
  return out;
}
const setAt = (l: string, x: number, c: string): string => l.slice(0, 4 + x) + c + l.slice(5 + x);

/** `n`: how many of its kind there are so far. */
type Maker = (g: Game, r: Rand, n: number) => Made | undefined;
/** A maker for one scene of the game, picked by the seed. */
const inScene = (make: (lines: string[], r: Rand, g: Game, file: string) => { what: string; text: string } | undefined): Maker => (g, r) => {
  // From a scene picked by the seed on, the first the rule has something to do in.
  const list = scenesOf(g), from = r() % list.length;
  for (let i = 0; i < list.length; i++) {
    const file = list[(from + i) % list.length], text = read(g, file), m = make(text.split('\n'), r, g, file);
    if (m && m.text !== text) return { scene: file, what: `${file}: ${m.what}`, put: { [file]: m.text } };
  }
  return undefined;
};
/** A maker that changes one line of a component. */
const onLine = (which: (comp: string, rest: string) => boolean, change: (line: string, r: Rand, all: string[], g: Game, file: string) => string | undefined | null): Maker => inScene((lines, r, g, file) => {
  const c = pick(comps(lines).filter((x) => which(x.comp, x.rest)), r);
  if (!c) return undefined;
  const now = change(lines[c.i], r, lines, g, file);
  return now === null ? undefined : { what: `${c.block}: '${lines[c.i].trim()}' ${now === undefined ? 'gone' : `-> '${now.trim()}'`}`, text: swap(lines, { [c.i]: now }) };
});

const NUMBER = /(?<=[ =,])-?\d+(?:\.\d+)?(?=$|[ ,])/g;
const drop = (): undefined => undefined;

/** A GLB's JSON and binary chunk, and back. */
function glbParts(b: Uint8Array): { json: any; bin: Uint8Array } | undefined {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = dv.getUint32(12, true);
  if (28 + n > b.length) return undefined;
  return { json: JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + n))), bin: b.slice(28 + n, 28 + n + dv.getUint32(20 + n, true)) };
}
function glbOf(json: any, bin: Uint8Array): Uint8Array {
  const pad = (bin.length + 3) & ~3;
  json.buffers[0].byteLength = pad;
  let text = JSON.stringify(json);
  while (new TextEncoder().encode(text).length % 4) text += ' ';
  const j = new TextEncoder().encode(text), out = new Uint8Array(28 + j.length + pad), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(j, 20);
  dv.setUint32(20 + j.length, pad, true); dv.setUint32(24 + j.length, 0x004e4942, true); out.set(bin, 28 + j.length);
  return out;
}
/** The first primitive's indices, in a plain (not compressed) GLB. */
function indexed(b: Uint8Array): { json: any; bin: Uint8Array; acc: any; at: number; size: number; pos: number } | undefined {
  const p = glbParts(b);
  if (!p) return undefined;
  const prim = p.json.meshes?.[0]?.primitives?.[0], acc = p.json.accessors?.[prim?.indices], view = p.json.bufferViews?.[acc?.bufferView];
  const pa = p.json.accessors?.[prim?.attributes?.POSITION], pv = p.json.bufferViews?.[pa?.bufferView];
  if (!acc || !view || !pv || view.extensions || pv.extensions || pa.componentType !== 5126 || ![5123, 5125].includes(acc.componentType)) return undefined;
  return { ...p, acc, at: (view.byteOffset ?? 0) + (acc.byteOffset ?? 0), size: acc.componentType === 5125 ? 4 : 2, pos: (pv.byteOffset ?? 0) + (pa.byteOffset ?? 0) };
}

const meshes = (g: Game): string[] => g.files.filter((f) => /\.(glb|obj)$/.test(f));
const asset = (g: Game, file: string, what: string, now: string | Uint8Array | null): Made => ({ scene: g.main, what: `${file}: ${what}`, put: { [file]: now } });

const NONDET: [what: string, top: string, inside: string, value: string][] = [
  ['Math.random()', '', '', 'Math.floor(Math.random() * 1e9)'],
  ["Math['random']()", '', '', "Math.floor(Math['random']() * 1e9)"],
  ['crypto.getRandomValues', '', '', '(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000000)'],
  ['a count kept in a variable of the script', '', '  let n = 0;\n', '++n'],
  ['a count kept in a variable of the module', 'let n = 0;\n', '', '++n'],
];

const MAKERS: Record<string, Maker> = {
  'rule-drop': onLine((c) => ['trigger', 'tally', 'when', 'button', 'keep', 'push', 'race'].includes(c), drop),
  'rule-flip': onLine((c, rest) => c === 'trigger' || c === 'tally' || (c === 'pace' && /\d/.test(rest)), (l, r, all) => {
    if (/^ {2}tally/.test(l)) { const m = /^( {2}tally \S+)(?: (\S+) (-?\d+))?(.*)$/.exec(l)!; return m[3] ? `${m[1]} ${m[2]} ${-+m[3]}${m[4]}` : `${m[1]} 0 -1${m[4]}`; }
    if (/^ {2}pace/.test(l)) return l.replace(/ (-?[\d.]+)$/, (_, v) => ` ${num(-+v)}`);
    const acts = [
      ...(l.includes('despawn-self') ? [l.replace('despawn-self', 'despawn-other')] : []),
      ...(l.includes('despawn-other') ? [l.replace('despawn-other', 'despawn-self')] : []),
      ...(/\+?despawn:[^+ ]+/.test(l) ? [l.replace(/\+?despawn:[^+ ]+/, '')] : []),
      ...blocks(all).filter((b) => all.slice(b.at + 1, b.end).some((x) => /^ {2}(vel|solid)\b/.test(x)) && b.name !== l.split(' ')[3]).slice(0, 3).map((b) => l.replace(/^( {2}trigger )\S+/, `$1${b.name}`)),
    ];
    return pick(acts, r) ?? null;
  }),
  'collision-drop': inScene((lines, r) => {
    const solid = comps(lines).filter((c) => c.comp === 'solid'), walls = rows(lines).flatMap((i) => [...lines[i].slice(4)].flatMap((c, x) => (c === '#' ? [{ i, x }] : [])));
    if (solid.length && (!walls.length || r() % 2)) { const c = pick(solid, r)!; return { what: `${c.block}: 'solid' gone`, text: swap(lines, { [c.i]: undefined }) }; }
    const w = pick(walls, r);
    return w && { what: `the wall cell ${w.x},${w.i - rows(lines)[0]} of the map is open`, text: swap(lines, { [w.i]: setAt(lines[w.i], w.x, '.') }) };
  }),
  'goal-drop': inScene((lines, r) => {
    const g = pick(goals(lines), r);
    if (!g) return undefined;
    const at = cells(lines, g.name);
    if (at.length) { const to: Record<number, string> = {}; for (const c of at) to[c.i] = setAt(to[c.i] ?? lines[c.i], c.x, '.'); return { what: `${g.name} is not in the map`, text: swap(lines, to) }; }
    return { what: `${g.block.head} ${g.name} gone`, text: [...lines.slice(0, g.block.at), ...lines.slice(g.block.end)].join('\n') };
  }),
  'goal-blocked': inScene((lines, r) => {
    const list = goals(lines).flatMap((g) => {
      const own = comps(lines).filter((c) => c.block === g.name), at = cells(lines, g.name), box = own.find((c) => c.comp === 'box')?.rest.trim().split(' ').map(Number) ?? [1, 1];
      if (own.some((c) => ['vel', 'pace', 'ctrl', 'parent'].includes(c.comp))) return [];
      const pos = at.length ? [at[0].x, at[0].i - rows(lines)[0]] : own.find((c) => c.comp === 'pos')?.rest.trim().split(' ').map(Number);
      return pos && ![...pos, ...box].some(Number.isNaN) ? [{ name: g.name, pos, box }] : [];
    });
    const g = pick(list, r);
    if (!g) return undefined;
    const pos = g.pos.map((v) => num(v - 0.25)).join(' '), box = g.pos.map((_, i) => num((g.box[i] ?? 1) + 0.5)).join(' ');
    return { what: `a wall stands over ${g.name} (${pos}, ${box})`, text: `${lines.join('\n').trimEnd()}\n\nentity shut\n  pos ${pos}\n  box ${box}\n  solid\n` };
  }),
  boundary: inScene((lines, r) => {
    const list = [
      ...comps(lines).filter((c) => ['vel', 'ctrl', 'body', 'pace', 'box', 'tally', 'car', 'drive', 'race', 'bounce', 'friction', 'rigid', 'push', 'rot'].includes(c.comp)).map((c) => ({ i: c.i, block: c.block, comp: c.comp })),
      ...lines.flatMap((l, i) => (/^world /.test(l) ? [{ i, block: 'world', comp: 'world' }] : [])),
    ].filter((c) => lines[c.i].match(NUMBER));
    // The component first, then one of its lines: most lines are boxes.
    const comp = pick([...new Set(list.map((c) => c.comp))], r), c = pick(list.filter((x) => x.comp === comp), r);
    if (!c) return undefined;
    const all = [...lines[c.i].matchAll(NUMBER)], m = pick(all, r)!, v = +m[0];
    const now = pick([v * 2, v / 2, 0, -v, v + 1].map(num).filter((x) => x !== m[0] && x !== '-0'), r)!;
    const line = lines[c.i].slice(0, m.index) + (c.block === 'world' && /hz=$/.test(lines[c.i].slice(0, m.index)) ? '30' : now) + lines[c.i].slice(m.index + m[0].length);
    return { what: `${c.block}: '${lines[c.i].trim()}' -> '${line.trim()}'`, text: swap(lines, { [c.i]: line }) };
  }),
  misplace: onLine((c) => c === 'pos', (l, r) => {
    const v = l.trim().split(' ').slice(1).map(Number);
    if (v.some(Number.isNaN)) return null;
    const k = r() % v.length, by = pick([50, -50, 3, -3], r)!;
    return `  pos ${v.map((x, i) => num(i === k ? x + by : x)).join(' ')}`;
  }),
  control: onLine((c, rest) => ['ctrl', 'drive', 'car'].includes(c) || (c === 'button' && / key=/.test(rest)), (l, r) => {
    if (/ key=/.test(l)) return l.replace(/ key=\S+/, r() % 2 ? ' key=q' : '');
    return r() % 2 || !/^ {2}ctrl \d/.test(l) ? undefined : l.replace(/^ {2}ctrl /, '  ctrl -');
  }),
  reference: onLine((c, rest) => ['trigger', 'like', 'parent'].includes(c) || /\b[\w-]+\.(svg|png|glb|gltf|obj|wav|kiln)\b/.test(rest), (l, r) => {
    const names = [...l.matchAll(/[\w-]+(?=\.(?:svg|png|glb|gltf|obj|wav|kiln)\b)/g)], m = pick(names, r);
    if (m && (!/^ {2}trigger/.test(l) || r() % 2)) return l.slice(0, m.index) + m[0].slice(0, -1) + 'x' + l.slice(m.index + m[0].length);
    return l.replace(/^( {2}\w+ \S*)\S/, '$1x');
  }),
  flow: (g, r) => {
    const start = g.name.startsWith('templates/') && g.files.includes('kiln.json') && r() % 4 === 0 ? pick(scenesOf(g).filter((f) => !read(g, 'kiln.json').includes(f)), r) : undefined;
    if (start) return { scene: g.main, what: `kiln.json: the game starts in ${start}`, put: { 'kiln.json': `{"start": "${start}"}\n` } };
    return onLine((c, rest) => /load:/.test(rest) || (c === 'trigger' && /^ \S+ \w+/.test(rest)), (l, q, _, _g, file) => {
      if (/load:/.test(l)) return q() % 2 ? l.replace(/load:[^+ ]+/, `load:${file}`) : l.replace(/[ +]load:[^+ ]+/, '');
      return l.replace(/^( {2}trigger \S+ \w+)/, '$1x');
    })(g, r, 0);
  },
  look: onLine((c) => ['sprite', 'label', 'camera', 'eye', 'pin'].includes(c), (l, r) => {
    if (/^ {2}label/.test(l)) return l.replace(/^( {2}label )(\S+)/, r() % 2 ? '$1Lorem' : '$1$2_x');
    if (/^ {2}camera/.test(l)) return l.replace(/ ([\d.]+)/, (_, v) => ` ${num(+v / 4)}`);
    if (/^ {2}eye/.test(l)) return l.replace(/(-?[\d.]+)$/, (v) => num(-+v));
    if (/^ {2}pin/.test(l)) return '  pin top-left 40 40';
    return r() % 2 || !/ (color=)?#?\w+$/.test(l) || /\.\w+$/.test(l) ? undefined : l.replace(/ (color=)?\S+$/, ' $1#000000');
  }),
  nondet: (g, _, n) => {
    const [what, top, inside, value] = NONDET[n % NONDET.length], scene = g.main, text = read(g, scene), lines = text.split('\n'), w = lines.findIndex((l) => /^world\b/.test(l));
    if (w < 0) return undefined;
    // The value goes into a component nothing reads, so the run differs and the play does not.
    const script = `${top}export default (k) => {\n${inside}  k.component('drift', 'a value', [{ name: 'n', type: 'int', def: 0 }]);\n  k.system((w) => { w.get(w.ids.get('drift'), 'drift').n = ${value}; });\n};\n`;
    return { scene, what: `${scene}: a script writes ${what} into a component`, put: { [scene]: `${swap(lines, { [w]: `${lines[w]}\nuse ./drift.ts` }).trimEnd()}\n\nentity drift\n  drift\n`, 'drift.ts': script } };
  },
  script: (g, r) => {
    const file = pick(g.files.filter((f) => f.endsWith('.ts')), r);
    if (!file) return undefined;
    const lines = read(g, file).split('\n');
    const OPS: [RegExp, (m: string) => string][] = [
      [/ < /g, () => ' <= '], [/ > /g, () => ' >= '], [/ >= /g, () => ' > '], [/ <= /g, () => ' < '], [/ === /g, () => ' !== '], [/ && /g, () => ' || '], [/ \+ /g, () => ' - '], [/ - /g, () => ' + '],
      [/Math\.min/g, () => 'Math.max'], [/Math\.max/g, () => 'Math.min'], [/(?<=[ (])\d+(?=[ );,])/g, (m) => String(+m + 1)],
    ];
    const sites = lines.flatMap((l, i) => (/^\s*(\/\/|import|k\.component|\{ name)/.test(l) ? [] : OPS.flatMap(([re, to]) => [...l.replace(/\/\/.*$/, '').matchAll(re)].map((m) => ({ i, at: m.index, was: m[0], now: to(m[0]) })))));
    const s = pick(sites, r);
    if (!s) return undefined;
    const line = lines[s.i].slice(0, s.at) + s.now + lines[s.i].slice(s.at + s.was.length);
    return { scene: g.main, what: `${file}:${s.i + 1} '${s.was.trim()}' -> '${s.now.trim()}' in '${lines[s.i].trim().slice(0, 70)}'`, put: { [file]: swap(lines, { [s.i]: line }) } };
  },
  'asset-broken': (g, r) => {
    const file = pick(g.files.filter((f) => /\.(svg|png|wav|glb|gltf|obj|bin)$/.test(f)), r);
    if (!file) return undefined;
    return r() % 3 === 0 ? asset(g, file, 'missing', null) : asset(g, file, 'cut to its first third', bytes(g, file).slice(0, Math.floor(bytes(g, file).length / 3)));
  },
  'mesh-shape': (g, r) => {
    const file = pick(meshes(g), r), how = r() % 4;
    if (!file) return undefined;
    if (file.endsWith('.obj')) {
      const lines = read(g, file).split('\n'), f = lines.flatMap((l, i) => (/^f /.test(l) ? [i] : [])), i = pick(f, r)!;
      if (how < 2) return asset(g, file, `face ${f.indexOf(i)} gone`, swap(lines, { [i]: undefined }));
      return how === 2 ? asset(g, file, `face ${f.indexOf(i)} turned`, swap(lines, { [i]: `f ${lines[i].trim().split(/\s+/).slice(1).reverse().join(' ')}` })) : asset(g, file, `face ${f.indexOf(i)} names vertex 9999`, swap(lines, { [i]: lines[i].replace(/\d+/, '9999') }));
    }
    const m = indexed(bytes(g, file));
    if (!m) return undefined;
    const dv = new DataView(m.bin.buffer), get = (i: number): number => (m.size === 4 ? dv.getUint32(m.at + 4 * i, true) : dv.getUint16(m.at + 2 * i, true)), set = (i: number, v: number): void => (m.size === 4 ? dv.setUint32(m.at + 4 * i, v, true) : dv.setUint16(m.at + 2 * i, v, true));
    const tris = m.acc.count / 3, t = r() % tris;
    if (how === 0) { const n = Math.max(1, Math.floor(tris / 10)); m.acc.count -= 3 * n; return asset(g, file, `its last ${n} faces gone`, glbOf(m.json, m.bin)); }
    if (how === 1) { const a = get(3 * t + 1), b = get(3 * t + 2); set(3 * t + 1, b); set(3 * t + 2, a); return asset(g, file, `face ${t} turned`, glbOf(m.json, m.bin)); }
    if (how === 2) { set(3 * t, 65000); return asset(g, file, `face ${t} names vertex 65000`, glbOf(m.json, m.bin)); }
    dv.setFloat32(m.pos, NaN, true);
    return asset(g, file, 'its first vertex is not a number', glbOf(m.json, m.bin));
  },
  'asset-heavy': (g, r) => {
    const file = pick(g.files.filter((f) => /\.(svg|wav|glb|obj)$/.test(f)), r), MB = 1 << 20;
    if (!file) return undefined;
    if (file.endsWith('.glb')) {
      const m = indexed(bytes(g, file));
      if (!m) return undefined;
      const one = m.bin.slice(m.at, m.at + m.acc.count * m.size), times = Math.ceil(360_000 / m.acc.count), start = (m.bin.length + 3) & ~3, bin = new Uint8Array(start + one.length * times);
      bin.set(m.bin);
      for (let i = 0; i < times; i++) bin.set(one, start + i * one.length);
      m.json.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: one.length * times, target: 34963 });
      m.acc.bufferView = m.json.bufferViews.length - 1; m.acc.byteOffset = 0; m.acc.count *= times;
      return asset(g, file, `each face ${times} times, ${m.acc.count / 3} in all`, glbOf(m.json, bin));
    }
    if (file.endsWith('.wav')) {
      const b = bytes(g, file), out = new Uint8Array(b.length + 12 * MB), dv = new DataView(out.buffer);
      let d = 12;
      while (d + 8 < b.length && new TextDecoder().decode(b.subarray(d, d + 4)) !== 'data') d += 8 + dv0(b, d + 4);
      out.set(b); dv.setUint32(4, out.length - 8, true); dv.setUint32(d + 4, out.length - d - 8, true);
      return asset(g, file, '12 MB of silence after it', out);
    }
    const note = 'x'.repeat(1023) + '\n';
    return file.endsWith('.obj') ? asset(g, file, '12 MB of comments', `${read(g, file)}\n${('#' + note).repeat(12 * 1024)}`) : asset(g, file, '12 MB of comments', read(g, file).replace(/<\/svg>\s*$/, () => `<!--${note.repeat(12 * 1024)}--></svg>\n`));
  },
};
const dv0 = (b: Uint8Array, at: number): number => new DataView(b.buffer, b.byteOffset).getUint32(at, true);

/** `per` mutants of each kind, over as many games as it can: a second one in a game only when every game has one. */
export function mutants(all: Game[], seed: number, per: number): Mutant[] {
  const out: Mutant[] = [];
  Object.keys(KINDS).forEach((kind, k) => {
    const r = stream(seed, k), order = [...all];
    for (let i = order.length - 1; i > 0; i--) { const j = r() % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    const seen = new Set<string>();
    let n = 0;
    for (let round = 0; round < 12 && n < per; round++) for (const game of order) {
      if (n >= per) break;
      const m = MAKERS[kind](game, r, n);
      if (!m || seen.has(`${game.name} ${m.what}`)) continue;
      seen.add(`${game.name} ${m.what}`);
      out.push({ id: `${kind}-${++n}`, kind, game, ...m });
    }
  });
  return out;
}
