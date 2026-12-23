// What `kiln check` says of the shaders a scene and its scripts name (src/shadertext.ts): every fault in the file, with its
// line, and what a `shader` line asks for that will not be. No browser: the text is read by the module the page runs.
import type { Diag, Scene } from './scene.ts';
import { values } from './shader.ts';
import { compile } from './shadertext.ts';
import { pictured } from './sign.ts';
import type { Shader } from './shader.ts';

const FILE = /[\w./-]+\.gdshader\b/g;

/** `read`: a file beside the scene, or null when it is not there. */
export function shaderFaults(scene: Scene, file: string, scripts: string, read: (name: string) => string | null): { errors: Diag[]; warnings: Diag[] } {
  const w = scene.world, errors: Diag[] = [], warnings: Diag[] = [], known = new Map<string, Shader | null>();
  const warn = (msg: string, hint?: string, code = 'K411'): void => { if (!warnings.some((d) => d.msg === msg)) warnings.push({ code, file, line: 0, msg, hint }); };
  const get = (name: string, by: string): Shader | null => {
    let sh = known.get(name);
    if (sh !== undefined) return sh;
    const text = read(name);
    if (text === null) warn(`${by} uses '${name}', which is not next to the scene`, 'write it there: shader_type canvas_item; void fragment() { ... } (guide shader)', 'K312');
    known.set(name, (sh = text === null ? null : compile(text, name)));
    for (const x of sh?.faults ?? []) if (x.warn) warn(`${name} line ${x.line}: ${x.msg}`, x.hint); else errors.push({ code: 'K410', file: name, line: x.line, msg: x.msg, ...(x.hint ? { hint: x.hint } : {}) });
    return sh;
  };
  const three = w.query('eye', 'pos').length > 0;
  for (const id of w.query('shader')) {
    const c = w.get(id, 'shader')!, name = c.file as string, who = `shader on '${w.names[id]}'`, sh = get(name, who);
    if (w.has(id, 'tiles')) { warn(`${who} does nothing: tiles are drawn without one`, 'put it on an entity with a box over them, or on one with no box for the whole view'); continue; }
    if (!sh || sh.faults.some((x) => !x.warn)) continue;
    const box = w.has(id, 'box'), flat = !three || w.has(id, 'pin') || w.has(id, 'in');
    if (!box && (w.has(id, 'pos') || w.has(id, 'pin') || w.has(id, 'sprite'))) warn(`${who} is for the whole view, for '${w.names[id]}' has no box`, `add box to '${w.names[id]}', or give the shader an entity of its own`);
    const want = !box ? ['canvas_item', 'sky'] : flat ? ['canvas_item'] : ['spatial'];
    if (!want.includes(sh.kind)) {
      warn(`${who}: ${name} is shader_type ${sh.kind}, and ${!box ? 'an entity with no box takes canvas_item (the whole view) or sky' : flat ? `what is drawn in 2D${three ? ' or pinned' : ''} takes canvas_item` : 'a thing in a 3D scene takes spatial'}, so it is drawn without it`, `write shader_type ${want[0]};`);
      continue;
    }
    if (sh.kind === 'sky' && !three) warn(`${who}: a sky is drawn only in 3D, and no entity has 'eye'`, 'for a 2D backdrop: a canvas_item shader on a box as large as the level');
    if (three && box && flat && sh.reads.has('SCREEN_TEXTURE')) warn(`${who}: a pinned thing over a 3D view cannot read the 3D picture, only what is pinned under it`, 'put it on an entity with no box: the whole view');
    if (three && box && !flat && pictured(w, id) === 1) warn(`${who} does nothing: in 3D its picture is drawn in place of its box, without one`, 'sprite image=FILE flat=1 draws the picture on its box, or put the shader on a thing of its own');
    const v = values(sh, c.set as string, 1, (msg, hint) => warn(`${who}: ${msg}`, hint)), own = sh.uniforms.find((u) => u.name === 'amount');
    if (c.amount !== 65536 && !own) warn(`${who} has amount=, and ${name} has no uniform float amount`, 'add: uniform float amount = 1.0;');
    else if (own && c.amount === 65536 && own.def[0] !== 1 && own.def[0] !== 0) warn(`${name} gives amount ${own.def[0]}, which is not read: ${who} gives it 1`, `write amount=${own.def[0]} on the shader line`);
    for (const u of sh.uniforms) if (u.tex) {
      const f = v.files.get(u.name);
      if (!f) warn(`${who} gives its texture '${u.name}' no picture, so it is ${u.tex.black ? 'black' : 'white'}`, `set=${u.name}:FILE.png`);
      else if (read(f) === null) warn(`${who} uses '${f}', which is not next to the scene`, undefined, 'K312');
    }
    if (flat && box && sh.writes.has('VERTEX') && !c.grow) warn(`${who} moves corners, and what leaves its box is cut`, 'grow=0.5 gives it half a unit of room on every side');
  }
  for (const [name, lines] of scene.prefabs ?? []) for (const { tok } of lines) if (tok[0] === 'shader') for (const [f] of tok.slice(1).join(' ').matchAll(FILE)) get(f, `prefab '${name}'`);
  for (const [f] of scripts.matchAll(FILE)) get(f, 'a script');
  return { errors, warnings };
}
