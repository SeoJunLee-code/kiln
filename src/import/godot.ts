/**
 * Reader for Godot 4 projects (docs/IMPORT.md): project.godot, text scenes (.tscn) and the text
 * resources they load (.tres). Builds the import project of src/import/ir.ts: 2D nodes become
 * entities in cells, scripts become stubs, everything else a note saying why it did not come over.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { crop, decodePng, encodePng } from '../png.ts';
import { type ImportOptions, type IrAsset, type IrEntity, type IrInput, type IrProject, type IrScene, type IrScript, type Note, type Reader, type Status, fileName } from './ir.ts';
import { type Section, type V, bytesOf, isCall, nums, parseResource } from './variant.ts';

// ---- files ------------------------------------------------------------------------------

interface Ctx { file: string; ext: Map<string, { type: string; path: string }>; sub: Map<string, Section> }
interface Prop { v: V; ctx: Ctx }
interface GNode {
  name: string;
  type: string;
  props: Map<string, Prop>;
  children: GNode[];
  groups: string[];
  instance?: string;   // res:// path of the scene it is an instance of
}
interface Connection { signal: string; from: string; to: string; method: string }
interface Tree { root: GNode; connections: Connection[] }

const SKIP_DIRS = new Set(['.godot', '.import', '.git', 'node_modules', 'addons']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p, out); } else out.push(p);
  }
  return out;
}

/** 4.4+ refers to files by uid:// too; every scene and resource says its own uid in its first line. */
function uidMap(files: string[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of files) {
    if (/\.(tscn|tres)$/.test(f)) {
      const head = /^\[gd_(?:scene|resource)[^\]]*\buid="(uid:\/\/[^"]+)"/.exec(readFileSync(f, 'utf8'));
      if (head) m.set(head[1], f);
    } else if (f.endsWith('.uid')) m.set(readFileSync(f, 'utf8').trim(), f.slice(0, -4)); // 4.4: script.gd.uid
  }
  return m;
}

// ---- 2D transforms ----------------------------------------------------------------------

/** x' = a x + c y + e, y' = b x + d y + f (Godot 2D is y-down like Kiln). */
type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const mul = (p: M, q: M): M => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const angleOf = (m: M): number => (Math.atan2(m[1], m[0]) * 180) / Math.PI;
const scaleOf = (m: M): [number, number] => [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])];
/** Turned by a multiple of 90 degrees, so boxes stay boxes. */
const axisAligned = (m: M): boolean => (near(m[1], 0) && near(m[2], 0)) || (near(m[0], 0) && near(m[3], 0));

// ---- keys -------------------------------------------------------------------------------

const SPECIAL = 1 << 22;
const KEY_NAMES: Record<number, string> = {
  1: 'Escape', 2: 'Tab', 4: 'Backspace', 5: 'Enter', 6: 'Kp Enter', 15: 'Left', 16: 'Up', 17: 'Right', 18: 'Down',
  21: 'Shift', 22: 'Ctrl', 23: 'Meta', 24: 'Alt',
};
function keyName(code: number): string {
  if (code >= SPECIAL) return KEY_NAMES[code - SPECIAL] ?? `key ${code}`;
  if (code === 32) return 'Space';
  return code > 32 && code < 127 ? String.fromCharCode(code).toUpperCase() : `key ${code}`;
}
const KEY_ACTION: Record<string, string> = {
  Left: 'left', A: 'left', Right: 'right', D: 'right', Up: 'up', W: 'up', Down: 'down', S: 'down',
  Space: 'a', Z: 'a', J: 'a', X: 'b', K: 'b', Enter: 'enter', 'Kp Enter': 'enter',
};

/** A Godot action, its keys, and the Kiln action closest to it. */
function inputOf(name: string, v: V): IrInput {
  const events = (v && typeof v === 'object' && !Array.isArray(v) && !isCall(v) ? (v as Record<string, V>).events : []) as V[] ?? [];
  const keys: string[] = [];
  for (const e of Array.isArray(events) ? events : []) {
    if (!isCall(e, 'Object')) continue;
    const [cls, props] = e.args as [string, Record<string, V>];
    if (cls === 'InputEventKey') {
      const code = Number(props.physical_keycode) || Number(props.keycode) || 0;
      if (code) keys.push(keyName(code));
    } else if (cls === 'InputEventJoypadButton') keys.push(`joypad button ${props.button_index}`);
    else if (cls === 'InputEventJoypadMotion') keys.push(`joypad axis ${props.axis}${Number(props.axis_value) < 0 ? '-' : '+'}`);
    else if (cls === 'InputEventMouseButton') keys.push(`mouse button ${props.button_index}`);
    else keys.push(cls);
  }
  const bare = name.toLowerCase().replace(/^(ui|move|walk|run|go|player|p1)_/, '');
  for (const dir of ['left', 'right', 'up', 'down']) if (bare === dir) return { name, keys, kiln: dir, status: 'moved' };
  if (bare === 'jump') return { name, keys, kiln: 'up', status: 'close' };
  if (bare === 'accept' || bare === 'start' || bare === 'pause') return { name, keys, kiln: 'enter', status: 'close' };
  const byKey = keys.map((k) => KEY_ACTION[k]).find(Boolean);
  if (byKey) return { name, keys, kiln: byKey, status: ['left', 'right', 'up', 'down'].includes(byKey) ? 'moved' : 'close' };
  return { name, keys, kiln: 'none', status: 'lost' };
}

// ---- images -----------------------------------------------------------------------------

function imageSize(path: string): [number, number] | null {
  try {
    const b = readFileSync(path);
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
    if (path.toLowerCase().endsWith('.svg')) {
      const t = b.toString('utf8', 0, 4096);
      const w = /\swidth="([\d.]+)(?:px)?"/.exec(t), h = /\sheight="([\d.]+)(?:px)?"/.exec(t);
      if (w && h) return [+w[1], +h[1]];
      const vb = /viewBox="[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)"/.exec(t);
      if (vb) return [+vb[1], +vb[2]];
    }
  } catch { /* no size: the caller notes it */ }
  return null;
}

// ---- the reader -------------------------------------------------------------------------

const BODIES = new Set(['StaticBody2D', 'AnimatableBody2D', 'CharacterBody2D', 'RigidBody2D', 'Area2D']);
const SHAPES = new Set(['CollisionShape2D', 'CollisionPolygon2D']);
const CONTAINERS = new Set(['Node', 'Node2D', 'Marker2D', 'CanvasLayer', 'CanvasGroup', 'ParallaxBackground', 'ParallaxLayer', 'RemoteTransform2D', 'VisibleOnScreenNotifier2D']);
const LOST_WHY: Record<string, string> = {
  AnimatedSprite2D: 'no SpriteFrames in Kiln: draw the frames side by side and use anim (guide view)',
  AnimationPlayer: 'no keyframe animation in Kiln: anim for frames, a script for the rest',
  AnimationTree: 'no animation blending in Kiln',
  Timer: 'use rules timer (guide rules) or a script',
  AudioStreamPlayer: 'sounds play on events: sound (guide audio)',
  AudioStreamPlayer2D: 'sounds play on events: sound (guide audio)',
  GPUParticles2D: 'particles (guide view) is close: set it by hand',
  CPUParticles2D: 'particles (guide view) is close: set it by hand',
  NavigationRegion2D: 'nav (guide nav) finds its way on tiles: set it by hand',
  NavigationAgent2D: 'nav (guide nav) finds its way on tiles: set it by hand',
  RayCast2D: 'no ray casts in the scene: a script calls w.ray (guide rays)',
  PointLight2D: 'no 2D lights',
  DirectionalLight2D: 'no 2D lights',
  Line2D: 'no lines: a sprite or a poly solid',
  Polygon2D: 'no filled polygons: a sprite, or a poly solid if it blocks',
  Path2D: 'no paths: pace walks between two points',
  PathFollow2D: 'no paths: pace walks between two points',
  SubViewport: 'one view per game',
};
/** Properties that only the Godot editor reads. */
const EDITOR = /^(metadata\/_edit_|metadata\/_custom_type_script$|unique_name_in_owner$|editor_description$)/;

class Godot {
  files: string[];
  uids: Map<string, string>;
  project: Map<string, V> = new Map();
  px = 16;
  assets: IrAsset[] = [];
  taken = new Set<string>();
  assetOf = new Map<string, string>();         // source path or tile key -> asset name
  scripts = new Map<string, IrScript>();       // source path -> stub
  scriptNames = new Set<string>();
  sceneNames = new Set<string>();
  notes: Note[] = [];

  root: string;
  options: ImportOptions;
  constructor(root: string, options: ImportOptions) {
    this.root = root;
    this.options = options;
    this.files = walk(root);
    this.uids = uidMap(this.files);
  }

  res(p: string): string {
    if (p.startsWith('uid://')) return this.uids.get(p) ?? p;
    return p.startsWith('res://') ? join(this.root, p.slice(6)) : resolve(this.root, p);
  }
  rel(abs: string): string { return 'res://' + relative(this.root, abs).replaceAll('\\', '/'); }

  // ---- loading scenes

  ctxOf(file: string, sections: Section[]): Ctx {
    const ctx: Ctx = { file, ext: new Map(), sub: new Map() };
    for (const s of sections) {
      if (s.tag === 'ext_resource') {
        const path = String(s.attrs.path ?? s.attrs.uid ?? '');
        const uidPath = typeof s.attrs.uid === 'string' ? this.uids.get(s.attrs.uid) : undefined;
        const abs = path && existsSync(this.res(path)) ? this.res(path) : uidPath ?? this.res(path);
        ctx.ext.set(String(s.attrs.id), { type: String(s.attrs.type ?? ''), path: abs });
      } else if (s.tag === 'sub_resource') ctx.sub.set(String(s.attrs.id), s);
    }
    return ctx;
  }

  loadTree(file: string, stack: string[] = []): Tree {
    if (stack.includes(file) || stack.length > 16) throw new Error(`${this.rel(file)} is an instance of itself`);
    const parsed = parseResource(readFileSync(file, 'utf8'), this.rel(file));
    const first = parsed.sections[0];
    if (first?.tag === 'gd_scene' && Number(first.attrs.format) < 3) throw new Error(`${this.rel(file)} is a Godot 3 scene (format=${first.attrs.format}): open the project in Godot 4 once to convert it`);
    const ctx = this.ctxOf(file, parsed.sections);
    let root: GNode | undefined;
    const byPath = new Map<string, GNode>();
    const connections: Connection[] = [];
    for (const s of parsed.sections) {
      if (s.tag === 'connection') {
        connections.push({ signal: String(s.attrs.signal), from: String(s.attrs.from), to: String(s.attrs.to), method: String(s.attrs.method) });
        continue;
      }
      if (s.tag !== 'node') continue;
      const name = String(s.attrs.name ?? 'Node');
      const parentPath = s.attrs.parent === undefined ? null : String(s.attrs.parent);
      const path = parentPath === null ? '.' : parentPath === '.' ? name : `${parentPath}/${name}`;
      const props = new Map<string, Prop>([...s.props].map(([k, v]) => [k, { v, ctx }]));
      let node = byPath.get(path);
      if (s.attrs.instance !== undefined) {
        const inst = isCall(s.attrs.instance, 'ExtResource') ? ctx.ext.get(String(s.attrs.instance.args[0])) : undefined;
        if (!inst || !existsSync(inst.path)) throw new Error(`${this.rel(file)}:${s.line}: instance of a scene that is not there (${inst?.path ?? s.attrs.instance})`);
        const sub = this.loadTree(inst.path, [...stack, file]);
        node = sub.root;
        node.name = name;
        node.instance = this.rel(inst.path);
        if (s.attrs.type) node.type = String(s.attrs.type);
        for (const [k, v] of props) node.props.set(k, v);
        const index = (n: GNode, p: string): void => { byPath.set(p, n); for (const c of n.children) index(c, p === '.' ? c.name : `${p}/${c.name}`); };
        index(node, path);
        for (const c of sub.connections) connections.push({ ...c, from: join2(path, c.from), to: join2(path, c.to) });
      } else if (node && s.attrs.type === undefined) {
        for (const [k, v] of props) node.props.set(k, v); // a change to a node of an instanced scene
        continue;
      } else {
        node = { name, type: String(s.attrs.type ?? 'Node'), props, children: [], groups: [] };
        byPath.set(path, node);
      }
      if (Array.isArray(s.attrs.groups)) node.groups = [...node.groups, ...s.attrs.groups.map(String)];
      if (parentPath === null) root = node;
      else {
        const parent = byPath.get(parentPath === '.' ? '.' : parentPath);
        if (!parent) throw new Error(`${this.rel(file)}:${s.line}: node '${name}' names parent '${parentPath}', which is not above it`);
        parent.children.push(node);
      }
    }
    if (!root) throw new Error(`${this.rel(file)} has no nodes`);
    return { root, connections };
  }

  // ---- resources

  resource(p: Prop | undefined): { type: string; props: Map<string, Prop>; path?: string } | null {
    if (!p) return null;
    if (isCall(p.v, 'SubResource')) {
      const s = p.ctx.sub.get(String(p.v.args[0]));
      return s ? { type: String(s.attrs.type), props: new Map([...s.props].map(([k, v]) => [k, { v, ctx: p.ctx }])) } : null;
    }
    if (isCall(p.v, 'ExtResource')) {
      const e = p.ctx.ext.get(String(p.v.args[0]));
      if (!e) return null;
      if (e.path.endsWith('.tres') && existsSync(e.path)) {
        const parsed = parseResource(readFileSync(e.path, 'utf8'), this.rel(e.path));
        const ctx = this.ctxOf(e.path, parsed.sections);
        const r = parsed.sections.find((s) => s.tag === 'resource');
        const head = parsed.sections[0];
        return { type: String(head?.attrs.type ?? e.type), props: new Map([...(r?.props ?? [])].map(([k, v]) => [k, { v, ctx }])), path: e.path };
      }
      return { type: e.type, props: new Map(), path: e.path };
    }
    return null;
  }

  asset(path: string): string {
    let name = this.assetOf.get(path);
    if (!name) {
      name = fileName(this.taken, basename(path));
      this.assetOf.set(path, name);
      this.assets.push({ name, src: path });
    }
    return name;
  }

  // ---- the project

  read(): IrProject {
    const projectFile = join(this.root, 'project.godot');
    const parsed = parseResource(readFileSync(projectFile, 'utf8'), 'project.godot');
    if (Number(parsed.head.get('config_version')) < 5) throw new Error('a Godot 3 project (config_version < 5): open it in Godot 4 once to convert it');
    for (const s of parsed.sections) for (const [k, v] of s.props) this.project.set(`${s.tag}/${k}`, v);
    const inputs: IrInput[] = [];
    for (const s of parsed.sections) if (s.tag === 'input') for (const [k, v] of s.props) inputs.push(inputOf(k, v));

    const scenes = this.files.filter((f) => f.endsWith('.tscn'));
    const tileSize = this.options.px ? null : scenes.map((f) => /tile_size = Vector2i\((\d+)/.exec(readFileSync(f, 'utf8'))?.[1]).find(Boolean)
      ?? this.files.filter((f) => f.endsWith('.tres')).map((f) => /tile_size = Vector2i\((\d+)/.exec(readFileSync(f, 'utf8'))?.[1]).find(Boolean);
    const anyTiles = scenes.some((f) => /type="TileMap(Layer)?"/.test(readFileSync(f, 'utf8')));
    this.px = this.options.px ?? (anyTiles && tileSize ? +tileSize : 16);

    const mainPath = this.project.get('application/run/main_scene');
    const mainFile = typeof mainPath === 'string' ? this.res(mainPath) : undefined;
    const out: IrScene[] = [];
    let main: string | undefined;
    for (const f of scenes) {
      const scene = this.scene(f);
      out.push(scene);
      if (mainFile && resolve(mainFile) === resolve(f)) main = scene.name;
    }
    if (!scenes.length) this.notes.push({ node: '(project)', what: 'scenes', status: 'lost', why: 'no .tscn files (binary .scn scenes are not read: save them as .tscn)' });
    for (const f of this.files.filter((x) => x.endsWith('.scn'))) this.notes.push({ node: this.rel(f), what: 'binary scene', status: 'lost', why: 'save it as .tscn in Godot' });
    if (typeof mainPath === 'string' && !main) this.notes.push({ node: '(project)', what: 'application/run/main_scene', status: 'lost', why: `${mainPath} is not a .tscn here` });
    return { engine: 'godot', root: this.root, main, scenes: out, scripts: [...this.scripts.values()], inputs, assets: this.assets, notes: this.notes };
  }

  scene(file: string): IrScene {
    const tree = this.loadTree(file);
    const name = fileName(this.sceneNames, basename(file, '.tscn')).replace(/\.[^.]*$/, '') || 'scene';
    const scene: IrScene = { name, from: this.rel(file), entities: [], scripts: [], notes: [] };
    const hz = Number(this.project.get('physics/common/physics_ticks_per_second') ?? 60);
    if (hz !== 60) scene.hz = hz;
    const characters: IrEntity[] = [];
    const areas: { e: IrEntity; path: string; name: string }[] = [];
    const vw = Number(this.project.get('display/window/size/viewport_width') ?? 1152);
    const vh = Number(this.project.get('display/window/size/viewport_height') ?? 648);
    const px = this.px;
    const fmtPath = (p: string): string => (p === '.' ? tree.root.name : `${tree.root.name}/${p}`);

    const note = (path: string, what: string, status: Status, why?: string): void => { scene.notes.push({ node: fmtPath(path), what, status, ...(why ? { why } : {}) }); };
    const local = (n: GNode): M => {
      const pos = nums(n.props.get('position')?.v) ?? (n.type === 'Label' || n.type.endsWith('Container') || n.type === 'Control' ? [num(n, 'offset_left'), num(n, 'offset_top')] : [0, 0]);
      const rot = num(n, 'rotation');
      const [sx, sy] = nums(n.props.get('scale')?.v) ?? [1, 1];
      const c = Math.cos(rot), s = Math.sin(rot);
      return [c * sx, s * sx, -s * sy, c * sy, pos[0], pos[1]];
    };
    const used = (n: GNode, ...keys: string[]): void => { for (const k of keys) n.props.delete(k); };

    /** Notes for every property no converter took: on a node with a script they are its variables. */
    const leftovers = (n: GNode, path: string, script?: IrScript): void => {
      for (const [k, p] of n.props) {
        if (EDITOR.test(k)) continue;
        if (script) { script.values.push(`${fmtPath(path)}: ${k} = ${show(p.v)}`); note(path, k, 'close', `kept in ${script.id}.ts for the port`); }
        else note(path, k, 'lost', 'not read');
      }
    };

    const scriptOf = (n: GNode, path: string): IrScript | undefined => {
      const r = this.resource(n.props.get('script'));
      used(n, 'script');
      if (!r?.path) return undefined;
      let s = this.scripts.get(r.path);
      if (!s) {
        const id = fileName(this.scriptNames, basename(r.path).replace(/\.[^.]+$/, '') + '.ts').slice(0, -3);
        const lang = r.path.endsWith('.cs') ? 'C#' : r.path.endsWith('.gd') ? 'GDScript' : 'script';
        s = { id, from: this.rel(r.path), lang, source: existsSync(r.path) ? readFileSync(r.path, 'utf8') : '(file not found)', attached: [], values: [], signals: [] };
        this.scripts.set(r.path, s);
      }
      s.attached.push(`${fmtPath(path)} (${n.type}) in ${scene.name}.kiln`);
      if (!scene.scripts.includes(s)) scene.scripts.push(s);
      note(path, 'script', 'lost', `${s.lang} is not translated: port ${s.id}.ts`);
      return s;
    };

    const spriteOf = (n: GNode, g: M, path: string): { image?: string; frames?: number; rect?: [number, number, number, number] } => {
      const tex = this.resource(n.props.get('texture'));
      used(n, 'texture');
      if (!tex?.path) { note(path, 'texture', 'lost', 'no texture'); return {}; }
      if (!existsSync(tex.path)) { note(path, 'texture', 'lost', `${this.rel(tex.path)} is not there`); return {}; }
      if (!/\.(png|svg)$/i.test(tex.path)) { note(path, 'texture', 'lost', `${basename(tex.path)}: Kiln draws PNG and SVG`); return {}; }
      const image = this.asset(tex.path);
      const size = imageSize(tex.path);
      const hf = num(n, 'hframes', 1), vf = num(n, 'vframes', 1);
      used(n, 'hframes', 'vframes');
      let frames: number | undefined;
      if (hf > 1 && vf === 1) frames = hf;
      else if (vf > 1) note(path, 'vframes', 'close', 'Kiln frames are side by side in one row: the whole sheet is drawn');
      if (n.props.has('frame')) { note(path, 'frame', 'close', 'Kiln picks the frame from the tick (anim)'); used(n, 'frame'); }
      if (n.props.has('region_enabled')) { note(path, 'region_enabled', 'close', 'the whole texture is drawn'); used(n, 'region_enabled', 'region_rect'); }
      if (!size) { note(path, 'texture', 'close', `size of ${basename(tex.path)} not read: drawn 1x1`); return { image, frames }; }
      const fw = size[0] / (frames ?? 1), fh = size[1];
      const centered = n.props.get('centered')?.v !== false;
      const [ox, oy] = nums(n.props.get('offset')?.v) ?? [0, 0];
      used(n, 'centered', 'offset');
      const x0 = (centered ? -fw / 2 : 0) + ox, y0 = (centered ? -fh / 2 : 0) + oy;
      const pts = [apply(g, x0, y0), apply(g, x0 + fw, y0), apply(g, x0, y0 + fh), apply(g, x0 + fw, y0 + fh)];
      return { image, frames, rect: bounds(pts) };
    };

    /** The outline of a collision shape node, in pixels: a box, and a circle or polygon in it. */
    const outlineOf = (n: GNode, g: M, path: string): { rect: [number, number, number, number]; round?: true; poly?: number[] } | null => {
      if (n.props.get('disabled')?.v === true) { note(path, n.type, 'lost', 'disabled'); used(n, 'disabled'); return null; }
      if (n.props.has('one_way_collision')) { note(path, 'one_way_collision', 'close', 'blocks from every side'); used(n, 'one_way_collision', 'one_way_collision_margin'); }
      const polyOf = (pts: number[]): { rect: [number, number, number, number]; poly: number[] } => {
        const abs: [number, number][] = [];
        for (let i = 0; i + 1 < pts.length; i += 2) abs.push(apply(g, pts[i], pts[i + 1]));
        return { rect: bounds(abs), poly: abs.flat() };
      };
      if (n.type === 'CollisionPolygon2D') {
        const pts = nums(n.props.get('polygon')?.v);
        used(n, 'polygon');
        if (n.props.get('build_mode')?.v === 1) { note(path, 'build_mode', 'lost', 'segments: Kiln outlines are filled'); used(n, 'build_mode'); }
        if (!pts || pts.length < 6) { note(path, n.type, 'lost', 'fewer than 3 points'); return null; }
        note(path, n.type, 'moved');
        return polyOf(pts);
      }
      const shape = this.resource(n.props.get('shape'));
      used(n, 'shape');
      if (!shape) { note(path, n.type, 'lost', 'no shape'); return null; }
      const sp = (k: string): Prop | undefined => shape.props.get(k);
      if (shape.type === 'RectangleShape2D') {
        const [w, h] = nums(sp('size')?.v) ?? [20, 20];
        const corners = [apply(g, -w / 2, -h / 2), apply(g, w / 2, -h / 2), apply(g, w / 2, h / 2), apply(g, -w / 2, h / 2)];
        note(path, `${n.type} RectangleShape2D`, 'moved', axisAligned(g) ? undefined : 'turned: a poly');
        return axisAligned(g) ? { rect: bounds(corners) } : { rect: bounds(corners), poly: corners.flat() };
      }
      if (shape.type === 'CircleShape2D') {
        const r = Number(sp('radius')?.v ?? 10);
        const [sx, sy] = scaleOf(g);
        const [cx, cy] = apply(g, 0, 0);
        const rr = r * Math.max(sx, sy);
        note(path, `${n.type} CircleShape2D`, near(sx, sy) ? 'moved' : 'close', near(sx, sy) ? undefined : 'scaled unevenly: the circle in its larger side');
        return { rect: [cx - rr, cy - rr, 2 * rr, 2 * rr], round: true };
      }
      if (shape.type === 'CapsuleShape2D') {
        const r = Number(sp('radius')?.v ?? 10), h = Number(sp('height')?.v ?? 30);
        const corners = [apply(g, -r, -h / 2), apply(g, r, -h / 2), apply(g, r, h / 2), apply(g, -r, h / 2)];
        note(path, `${n.type} CapsuleShape2D`, 'close', 'its box: the round ends are square');
        return { rect: bounds(corners) };
      }
      if (shape.type === 'ConvexPolygonShape2D') {
        const pts = nums(sp('points')?.v);
        if (!pts || pts.length < 6) { note(path, n.type, 'lost', 'fewer than 3 points'); return null; }
        note(path, `${n.type} ConvexPolygonShape2D`, 'moved');
        return polyOf(pts);
      }
      note(path, `${n.type} ${shape.type}`, 'lost', shape.type === 'WorldBoundaryShape2D' ? 'no endless planes: a long solid box' : 'no Kiln outline like it');
      return null;
    };

    const units = (r: [number, number, number, number]): { x: number; y: number; w: number; h: number } => ({ x: r[0] / px, y: r[1] / px, w: r[2] / px, h: r[3] / px });

    const tilesOf = (n: GNode, g: M, path: string, base: string): IrEntity[] => {
      const ts = this.resource(n.props.get('tile_set'));
      used(n, 'tile_set');
      if (!ts) { note(path, n.type, 'lost', 'no tile_set'); return []; }
      const [tw, th] = nums(ts.props.get('tile_size')?.v) ?? [16, 16];
      if (tw !== th) note(path, 'tile_size', 'close', `tiles are square in Kiln: ${tw}x${th} drawn ${tw}x${tw}`);
      if (!near(g[1], 0) || !near(g[2], 0) || !near(g[0], g[3])) note(path, n.type, 'close', 'turned or scaled unevenly: drawn straight');
      for (const k of ts.props.keys()) if (/^(terrain_set|navigation_layer|occlusion_layer|custom_data_layer)_/.test(k)) { note(path, `tile_set ${k.replace(/\/.*/, '')}`, 'lost', 'tiles only block or not'); break; }
      interface Src { tex?: string; region: [number, number]; margin: [number, number]; sep: [number, number]; solid: Map<string, boolean | 'part'> }
      const sources = new Map<number, Src | null>();
      for (const [k, p] of ts.props) {
        const m = /^sources\/(\d+)$/.exec(k);
        if (!m) continue;
        const src = this.resource(p);
        if (!src || src.type !== 'TileSetAtlasSource') { sources.set(+m[1], null); continue; }
        const tex = this.resource(src.props.get('texture'));
        const solid = new Map<string, boolean | 'part'>();
        const region = (nums(src.props.get('texture_region_size')?.v) ?? [tw, th]) as [number, number];
        for (const [sk, sv] of src.props) {
          const t = /^(\d+):(\d+)\/(\d+)\/physics_layer_\d+\/polygon_\d+\/points$/.exec(sk);
          if (!t) continue;
          const pts = nums(sv.v) ?? [];
          const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
          const full = pts.length === 8 && near(Math.min(...xs), -region[0] / 2) && near(Math.max(...xs), region[0] / 2) && near(Math.min(...ys), -region[1] / 2) && near(Math.max(...ys), region[1] / 2);
          const key = `${t[1]}:${t[2]}:${t[3]}`;
          if (solid.get(key) !== true) solid.set(key, full ? true : 'part');
        }
        sources.set(+m[1], { tex: tex?.path, region, margin: (nums(src.props.get('margins')?.v) ?? [0, 0]) as [number, number], sep: (nums(src.props.get('separation')?.v) ?? [0, 0]) as [number, number], solid });
      }
      // The layers: TileMapLayer (4.3+) has one, TileMap (4.0-4.2) layer_N.
      const layers: { name: string; cells: [number, number, number, number, number, number][] }[] = [];
      if (n.type === 'TileMapLayer') {
        const b = bytesOf(n.props.get('tile_map_data')?.v);
        used(n, 'tile_map_data');
        const cells: [number, number, number, number, number, number][] = [];
        if (b && b.length >= 2) {
          const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
          for (let o = 2; o + 12 <= b.length; o += 12) cells.push([dv.getInt16(o, true), dv.getInt16(o + 2, true), dv.getUint16(o + 4, true), dv.getUint16(o + 6, true), dv.getUint16(o + 8, true), dv.getUint16(o + 10, true)]);
        }
        layers.push({ name: base, cells });
      } else {
        if (n.props.has('format') && Number(n.props.get('format')?.v) < 2) note(path, 'format', 'lost', 'an old TileMap format: open the scene in Godot 4.2+ and save it');
        used(n, 'format');
        for (const k of [...n.props.keys()].filter((x) => /^layer_\d+\/tile_data$/.test(x)).sort()) {
          const i = +k.split('/')[0].slice(6);
          const d = nums(n.props.get(k)?.v) ?? [];
          const cells: [number, number, number, number, number, number][] = [];
          for (let j = 0; j + 2 < d.length; j += 3) cells.push([(d[j] << 16) >> 16, d[j] >> 16, d[j + 1] & 0xffff, d[j + 1] >>> 16, d[j + 2] & 0xffff, d[j + 2] >>> 16]);
          const lname = n.props.get(`layer_${i}/name`)?.v;
          layers.push({ name: i === 0 ? base : `${base}_${typeof lname === 'string' && lname ? lname : i}`, cells });
          used(n, k, `layer_${i}/name`);
          if (n.props.get(`layer_${i}/enabled`)?.v === false) { note(path, `layer_${i}`, 'lost', 'disabled'); layers.pop(); }
          used(n, `layer_${i}/enabled`);
        }
      }
      const out: IrEntity[] = [];
      const CHARS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789%&*+';
      for (const layer of layers) {
        if (!layer.cells.length) continue;
        const chars = new Map<string, string>();
        let nextSolid = 0, nextOpen = 1;
        const xs = layer.cells.map((c) => c[0]), ys = layer.cells.map((c) => c[1]);
        const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
        const grid = Array.from({ length: y1 - y0 + 1 }, () => Array(x1 - x0 + 1).fill('.'));
        const solidChars = new Set<string>();
        const paint: Record<string, string> = {};
        let full = false;
        for (const [cx, cy, sid, ax, ay, alt] of layer.cells) {
          const key = `${sid}:${ax}:${ay}:${alt}`;
          let ch = chars.get(key);
          if (!ch) {
            const src = sources.get(sid);
            if (src === undefined || src === null) { note(path, `tile source ${sid}`, 'lost', src === null ? 'scene tiles: not read' : 'not in the tile set'); chars.set(key, '.'); continue; }
            const solid = src.solid.get(`${ax}:${ay}:${alt}`) ?? src.solid.get(`${ax}:${ay}:0`);
            if (solid === 'part') note(path, `tile ${ax}:${ay}`, 'close', 'its collision polygon covers part of the cell: the whole cell blocks');
            if (alt) note(path, `tile ${ax}:${ay} alternative ${alt}`, 'close', 'drawn as the plain tile');
            // '#' and the start of the list for tiles that block, the end of the list for the rest.
            if (solid) ch = nextSolid < CHARS.length - nextOpen + 1 ? CHARS[nextSolid++] : CHARS[CHARS.length - 1];
            else ch = CHARS.length - nextOpen >= nextSolid ? CHARS[CHARS.length - nextOpen++] : CHARS[CHARS.length - 1];
            if (chars.size >= CHARS.length && !full) { full = true; note(path, n.type, 'close', `more than ${CHARS.length} kinds of tile: the rest share a character`); }
            chars.set(key, ch);
            if (solid) solidChars.add(ch);
            const img = this.tileImage(src, ax, ay);
            if (img) paint[ch] = img;
            else if (src.tex) note(path, `tile ${ax}:${ay}`, 'close', `not cut out of ${basename(src.tex)} (Kiln cuts PNG atlases): drawn plain`);
          }
          if (ch !== '.') grid[cy - y0][cx - x0] = ch;
        }
        const [ox, oy] = apply(g, x0 * tw, y0 * th);
        out.push({
          name: layer.name, from: `${fmtPath(path)} (${n.type})`, at: { x: ox / px, y: oy / px }, kind: 'none',
          tiles: { size: (tw * scaleOf(g)[0]) / px, rows: grid.map((r) => r.join('')), solid: [...solidChars].join(''), paint },
        });
      }
      note(path, n.type, 'moved');
      return out;
    };

    const visit = (n: GNode, path: string, parentG: M, owner: IrEntity | undefined): void => {
      const g = mul(parentG, local(n));
      used(n, 'position', 'rotation', 'scale');
      const script = scriptOf(n, path);
      const tag = n.groups[0] ? ident(n.groups[0]) : undefined;
      if (n.groups.length > 1) note(path, 'groups', 'close', `Kiln has one tag: ${tag} (also ${n.groups.slice(1).join(', ')})`);
      let entity: IrEntity | undefined;
      const consumed = new Set<GNode>();
      const childPath = (c: GNode): string => (path === '.' ? c.name : `${path}/${c.name}`);
      const kids = (types: Set<string> | string): GNode[] => n.children.filter((c) => (typeof types === 'string' ? c.type === types : types.has(c.type)) && !consumed.has(c));

      if (BODIES.has(n.type)) {
        const kind = n.type === 'CharacterBody2D' ? 'mover' : n.type === 'RigidBody2D' ? 'falling' : n.type === 'Area2D' ? 'none' : 'solid';
        const shapes = kids(SHAPES);
        const outlines: { rect: [number, number, number, number]; round?: true; poly?: number[] }[] = [];
        for (const s of shapes) {
          consumed.add(s);
          const o = outlineOf(s, mul(g, local(s)), childPath(s));
          used(s, 'position', 'rotation', 'scale');
          leftovers(s, childPath(s));
          if (o) outlines.push(o);
        }
        const sprite = kids('Sprite2D')[0];
        let sp: ReturnType<typeof spriteOf> = {};
        if (sprite) {
          consumed.add(sprite);
          const sg = mul(g, local(sprite));
          used(sprite, 'position', 'rotation', 'scale');
          sp = spriteOf(sprite, sg, childPath(sprite));
          leftovers(sprite, childPath(sprite));
        }
        const first = outlines[0];
        const rect = first?.rect ?? sp.rect;
        const [gx, gy] = apply(g, 0, 0);
        entity = {
          name: n.name, from: `${fmtPath(path)} (${n.type}${n.instance ? `, instance of ${n.instance}` : ''})`, at: { x: gx / px, y: gy / px },
          box: rect ? units(rect) : { x: gx / px - 0.5, y: gy / px - 0.5, w: 1, h: 1 }, kind, tag,
        };
        if (first?.round) entity.outline = { round: true };
        if (first?.poly) entity.outline = { poly: first.poly.map((v) => v / px) };
        if (sp.image) entity.sprite = { image: sp.image, ...(sp.frames ? { frames: sp.frames } : {}) };
        if (sprite && sp.rect && rect && sp.rect !== rect && !sameRect(sp.rect, rect)) note(childPath(sprite), 'Sprite2D', 'close', `drawn over the collision box (${fmtN(rect[2] / px)}x${fmtN(rect[3] / px)}), its texture is ${fmtN(sp.rect[2] / px)}x${fmtN(sp.rect[3] / px)}`);
        else if (sprite) note(childPath(sprite), 'Sprite2D', 'moved');
        const status: Status = n.type === 'RigidBody2D' || n.type === 'Area2D' ? 'close' : rect === undefined ? 'close' : 'moved';
        const why = n.type === 'RigidBody2D' ? 'body: falls and lands, does not tumble (rigid tumbles it: a 2D scene runs rigid bodies on Box2D)'
          : n.type === 'Area2D' ? 'trigger: watches the CharacterBody2D' : !first ? 'no collision shape: a 1x1 box' : n.type === 'CharacterBody2D' ? 'vel: its script moves it' : undefined;
        note(path, n.type, status, why);
        if (n.type === 'CharacterBody2D') characters.push(entity);
        if (n.type === 'Area2D') areas.push({ e: entity, path, name: n.name });
        if (n.type === 'RigidBody2D') {
          for (const k of ['mass', 'physics_material_override', 'gravity_scale', 'linear_velocity', 'angular_velocity', 'lock_rotation']) if (n.props.has(k)) { note(path, k, 'lost', 'body has no mass, material or spin'); used(n, k); }
        }
        if (n.type === 'AnimatableBody2D' && n.props.has('sync_to_physics')) used(n, 'sync_to_physics');
        scene.entities.push(entity);
        // More outlines: a static body's become solids of their own; a mover has one outline.
        outlines.slice(1).forEach((o, i) => {
          if (kind === 'solid') scene.entities.push({ name: `${n.name}_${i + 2}`, from: `${fmtPath(path)} (${n.type}, shape ${i + 2})`, at: { x: o.rect[0] / px, y: o.rect[1] / px }, box: units(o.rect), kind: 'solid', ...(o.round ? { outline: { round: true } } : o.poly ? { outline: { poly: o.poly.map((v) => v / px) } } : {}), tag });
          else note(path, `shape ${i + 2}`, 'lost', 'an entity that moves has one outline');
        });
      } else if (n.type === 'Sprite2D') {
        const sp = spriteOf(n, g, path);
        const [gx, gy] = apply(g, 0, 0);
        const rect = sp.rect ?? [gx - px / 2, gy - px / 2, px, px];
        // The box of a turned sprite is its unturned size about the same centre: rot turns it.
        const ang = angleOf(g);
        const [sx, sy] = scaleOf(g);
        const r = sp.rect && !axisAligned(g) && sp.image ? centreBox(rect, imageSize(this.assets.find((a) => a.name === sp.image)!.src!)!, sx, sy, sp.frames ?? 1) : rect;
        entity = { name: n.name, from: `${fmtPath(path)} (Sprite2D)`, at: { x: r[0] / px, y: r[1] / px }, box: units(r), kind: 'none', tag, ...(sp.image ? { sprite: { image: sp.image, ...(sp.frames ? { frames: sp.frames } : {}) } } : {}) };
        if (!axisAligned(g)) entity.rot = Math.round(ang * 1000) / 1000;
        if (owner && owner.kind !== 'solid' && owner.kind !== 'none') note(path, 'Sprite2D', 'close', `drawn where it starts: it does not follow ${owner.name}`);
        else note(path, 'Sprite2D', 'moved');
        scene.entities.push(entity);
      } else if (n.type === 'TileMap' || n.type === 'TileMapLayer') {
        for (const e of tilesOf(n, g, path, n.name)) scene.entities.push(e);
        used(n, 'rendering_quadrant_size', 'collision_animatable', 'collision_visibility_mode', 'navigation_visibility_mode', 'y_sort_enabled');
      } else if (n.type === 'Camera2D') {
        const [zx, zy] = nums(n.props.get('zoom')?.v) ?? [1, 1];
        used(n, 'zoom');
        if (n.props.get('enabled')?.v === false) { note(path, 'Camera2D', 'lost', 'disabled'); used(n, 'enabled'); }
        else {
          used(n, 'enabled');
          const cam = { w: vw / zx / px, h: vh / zy / px };
          if (owner && !owner.camera) { owner.camera = cam; note(path, 'Camera2D', 'moved', `camera on ${owner.name}`); }
          else {
            const [gx, gy] = apply(g, 0, 0);
            entity = { name: n.name, from: `${fmtPath(path)} (Camera2D)`, at: { x: gx / px, y: gy / px }, kind: 'none', camera: cam };
            scene.entities.push(entity);
            note(path, 'Camera2D', 'moved', 'a camera that stays where it is');
          }
        }
      } else if (n.type === 'Label') {
        const text = n.props.get('text')?.v;
        used(n, 'text', 'offset_left', 'offset_top', 'offset_right', 'offset_bottom', 'layout_mode', 'anchors_preset', 'horizontal_alignment', 'vertical_alignment');
        const [gx, gy] = apply(g, 0, 0);
        entity = { name: n.name, from: `${fmtPath(path)} (Label)`, at: { x: gx / px, y: gy / px }, kind: 'none', label: typeof text === 'string' ? text : '', tag };
        scene.entities.push(entity);
        note(path, 'Label', 'close', 'label: text drawn above a point, in its own font');
      } else if (CONTAINERS.has(n.type) || n.type === '') {
        if (script) {
          const [gx, gy] = apply(g, 0, 0);
          entity = { name: n.name, from: `${fmtPath(path)} (${n.type})`, at: { x: gx / px, y: gy / px }, kind: 'none', tag };
          scene.entities.push(entity);
        }
        if (n.type === 'CanvasLayer') note(path, n.type, 'close', 'what is under it is drawn in the world, not fixed to the screen (pin, guide ui)');
        else note(path, n.type, 'moved', script ? 'an entity for its script' : n.instance ? `instance of ${n.instance}: its nodes are here` : 'its place goes to what is under it');
        if (tag && !entity) note(path, 'groups', 'lost', 'a group on a node that is not an entity');
      } else if (/3D$/.test(n.type) || n.type === 'WorldEnvironment') {
        note(path, n.type, 'lost', '3D nodes are not read yet');
      } else {
        note(path, n.type, 'lost', LOST_WHY[n.type] ?? (/^(Control|Button|Panel|.*Container|TextureRect|ColorRect|RichTextLabel|LineEdit|ProgressBar)/.test(n.type) ? 'UI: button and pin (guide ui) by hand' : 'no Kiln match'));
        // Its properties are not read: one note for the node is enough.
        for (const k of [...n.props.keys()]) if (!EDITOR.test(k) && !script) used(n, k);
      }
      if (script && entity) entity.from += `, script ${script.id}.ts`;
      leftovers(n, path, script);
      for (const c of n.children) if (!consumed.has(c)) visit(c, childPath(c), g, entity ?? owner);
    };

    visit(tree.root, '.', ID, undefined);

    // Signals: where a script reads them, and which event an Area2D's trigger emits.
    for (const c of tree.connections) {
      const toNode = c.to === '.' ? tree.root : find(tree.root, c.to);
      const line = `${fmtPath(c.from)}.${c.signal} -> ${fmtPath(c.to)}.${c.method}()`;
      const target = [...this.scripts.values()].find((s) => s.attached.includes(`${fmtPath(c.to)} (${(toNode ?? tree.root).type}) in ${scene.name}.kiln`));
      if (target) target.signals.push(line);
      note(c.from, `signal ${c.signal}`, target ? 'close' : 'lost', target ? `listed in ${target.id}.ts` : 'its handler has no script here');
    }
    for (const a of areas) {
      const sig = tree.connections.find((c) => c.from === a.path && /^(body|area)_entered$/.test(c.signal));
      const event = ident(sig?.method ?? `${a.name}_entered`);
      if (characters.length === 1) a.e.trigger = { target: characters[0], event };
      else if (characters.length > 1) {
        for (const ch of characters) if (!ch.tag) ch.tag = 'character';
        a.e.trigger = { target: '#character', event };
      } else {
        const n = scene.notes.find((x) => x.node === fmtPath(a.path) && x.what === 'Area2D');
        if (n) Object.assign(n, { status: 'lost', why: 'no CharacterBody2D in the scene to watch: a box only' });
      }
    }
    if (scene.entities.some((e) => e.kind === 'falling')) {
      const gv = Number(this.project.get('physics/2d/default_gravity') ?? 980);
      const [dx, dy] = nums(this.project.get('physics/2d/default_gravity_vector')) ?? [0, 1];
      scene.gravity = [(gv * dx) / px, (gv * dy) / px];
    }
    return scene;
  }

  tileImage(src: { tex?: string; region: [number, number]; margin: [number, number]; sep: [number, number] }, ax: number, ay: number): string | undefined {
    if (!src.tex || !src.tex.toLowerCase().endsWith('.png') || !existsSync(src.tex)) return undefined;
    const key = `${src.tex}#${ax}:${ay}`;
    const had = this.assetOf.get(key);
    if (had !== undefined) return had || undefined;
    let name = '';
    try {
      const pic = decodePng(readFileSync(src.tex));
      const x = src.margin[0] + ax * (src.region[0] + src.sep[0]), y = src.margin[1] + ay * (src.region[1] + src.sep[1]);
      const part = crop(pic, x, y, src.region[0], src.region[1]);
      if (part) {
        name = fileName(this.taken, `${basename(src.tex, '.png')}_${ax}_${ay}.png`);
        this.assets.push({ name, bytes: encodePng(part) });
      }
    } catch { /* not decoded: drawn plain */ }
    this.assetOf.set(key, name);
    return name || undefined;
  }
}

// ---- small helpers ----------------------------------------------------------------------

function num(n: GNode, k: string, def = 0): number {
  const v = n.props.get(k)?.v;
  return typeof v === 'number' ? v : def;
}
function join2(base: string, p: string): string { return p === '.' ? base : base === '.' ? p : `${base}/${p}`; }
function find(root: GNode, path: string): GNode | undefined {
  let n: GNode | undefined = root;
  for (const part of path.split('/')) n = n?.children.find((c) => c.name === part);
  return n;
}
function bounds(pts: [number, number][]): [number, number, number, number] {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}
function sameRect(a: number[], b: number[]): boolean { return a.every((v, i) => Math.abs(v - b[i]) < 0.01); }
function centreBox(rect: [number, number, number, number], size: [number, number], sx: number, sy: number, frames: number): [number, number, number, number] {
  const cx = rect[0] + rect[2] / 2, cy = rect[1] + rect[3] / 2, w = (size[0] / frames) * sx, h = size[1] * sy;
  return [cx - w / 2, cy - h / 2, w, h];
}
const fmtN = (v: number): string => String(Math.round(v * 100) / 100);
/** A legal Kiln name or tag. */
export function ident(s: string): string {
  const t = s.replace(/[^\w-]+/g, '_');
  return /^[A-Za-z_]/.test(t) ? t : `_${t}`;
}
function show(v: V): string {
  if (isCall(v)) return `${v.call}(${v.args.map(show).join(', ')})`;
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(show).join(', ')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${show(x)}`).join(', ')}}`;
  return String(v);
}

export const godot: Reader = {
  name: 'godot',
  detect: (dir) => existsSync(join(dir, 'project.godot')),
  read: (dir, options) => new Godot(resolve(dir), options).read(),
};
