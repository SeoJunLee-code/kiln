// A game's shaders on the page, a part (`shaders`): fetches the .gdshader files the scene names, reads them with the
// module `kiln check` uses (src/shadertext.ts), and keeps for each entity what its shader is given. web/shader2.ts draws with
// it in 2D, web/shader3.ts in the 3D view. A shader that is not there, or is wrong, is said once and its entity is drawn
// as if it had none: the game goes on.
import { ONE } from '../src/fx.ts';
import { unpack, values } from '../src/shader.ts';
import type { Shader } from '../src/shader.ts';
import type { World } from '../src/world.ts';
// A built game's files hold shaders already read, but on the page of links, whose games are strangers' and are read there.
/*gdshader*/import { compile } from '../src/shadertext.ts';/*/gdshader*/

/** What an entity's shader is given: four numbers for each uniform that is no texture, and a picture for each that is. `sh` is the same object for the same file. */
export interface Use { sh: Shader; p: Float32Array; pictures: (HTMLCanvasElement | null)[]; /** Another text when any of it is another. */ key: string; grow: number }

let game: URL, loading: Promise<unknown>[], tell: (text: string) => void = () => {};
const files = new Map<string, Shader | null>(), pictures = new Map<string, HTMLCanvasElement | null>();
const uses = new Map<string, Use | null>();
/** Counts what has arrived: a view that keeps its picture draws again when this is another number. */
export let arrived = 0;

/** Said to the one who writes the game: on the console, which `look` reads, and by the player on its panel. */
export const say = (text: string): void => { console.error(text); tell(text); };
/** The player's side: where the game's files are, the list of what is still on its way, and where a fault is shown. */
export function start(at: URL, on: Promise<unknown>[], show: (text: string) => void): void { game = at; loading = on; tell = show; }

/** Fetches and compiles a file; gives what is wrong with it, which is said, and then the one before stays. */
const load = (path: string, from: URL): Promise<string | void> => fetch(new URL(path, from)).then(async (r) => {
  if (!r.ok) throw new Error('cannot be read');
  const text = await r.text(), sh = /*gdshader*/compile ? compile(text, path) : /*/gdshader*/unpack(text), bad = sh.faults.filter((x) => !x.warn);
  if (bad.length) throw new Error(bad.map((x) => `line ${x.line}: ${x.msg}${x.hint ? ` (${x.hint})` : ''}`).join('; '));
  files.set(path, sh);
}).catch((e) => { const why = `shader ${path}: ${(e as Error).message}`; say(why); return why; }).finally(() => { arrived++; uses.clear(); });
const picture = (path: string): HTMLCanvasElement | null => {
  if (!pictures.has(path)) {
    pictures.set(path, null);
    const im = new Image();
    loading.push(new Promise<void>((done) => {
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth || 256;
        c.height = im.naturalHeight || 256;
        c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
        pictures.set(path, c);
        arrived++;
        uses.clear();
        done();
      };
      im.onerror = () => { say(`shader picture ${path}: cannot be read`); done(); };
    }));
    im.crossOrigin = 'anonymous';
    im.src = new URL(path, game).href;
  }
  return pictures.get(path)!;
};
/** Something a picture is to wait for, after which it is another. */
export function wait(p: Promise<unknown>): void { loading.push(p.then(() => { arrived++; })); }
/** Gives a shader up: the GPU's own compiler refused it, or the GPU was lost. */
export function drop(sh: Shader, why: string): void {
  if (files.get(sh.file) !== sh) return;
  files.set(sh.file, null);
  uses.clear();
  arrived++;
  say(`shader ${sh.file}: ${why}`);
}

/** The shader of an entity, and what it is given; null while there is none that works. */
export function useOf(w: World, id: number): Use | null {
  const c = w.get(id, 'shader');
  if (!c) return null;
  const file = c.file as string, key = `${file} ${c.amount} ${c.grow} ${c.set}`;
  let u = uses.get(key);
  if (u !== undefined) return u;
  if (!files.has(file)) { files.set(file, null); loading.push(load(file, game)); }
  const sh = files.get(file);
  // A script that writes a new `set` every tick leaves the old ones behind.
  if (uses.size > 999) uses.clear();
  if (!sh) return uses.set(key, null), null;
  const v = values(sh, c.set as string, (c.amount as number) / ONE), nums = [...v.numbers.values()];
  u = { sh, key, grow: Math.max(0, (c.grow as number) / ONE), p: new Float32Array(Math.max(nums.length, 1) * 4), pictures: sh.uniforms.filter((x) => x.tex).map((x) => (v.files.has(x.name) ? picture(v.files.get(x.name)!) : null)) };
  nums.forEach((n, i) => u!.p.set(n, i * 4));
  uses.set(key, u);
  return u;
}

/** The entities whose shader is for the whole view (`sky`: for the 3D backdrop): those with no box, in the scene's order. */
export function wholes(w: World, sky = false): Use[] {
  const out: Use[] = [];
  for (const id of w.query('shader')) if (!w.has(id, 'box') && !w.has(id, 'tiles')) { const u = useOf(w, id); if (u && u.sh.kind === (sky ? 'sky' : 'canvas_item')) out.push(u); }
  return out;
}

/** TIME: seconds of the game's own ticks, `along` of the way to the tick from the one before; around again each hour, as Godot's. */
export const timeOf = (w: World, along = 1): number => (Math.max(0, w.tick - 1 + along) / w.hz) % 3600;

/*play*//** Files saved again: the shaders and pictures among them are read anew. The ones before are drawn until then. Gives what is wrong. */
export async function renew(names: Set<string>, base: URL): Promise<string[]> {
  const wrong = (await Promise.all([...files.keys()].filter((f) => names.has(new URL(f, game).href)).map((f) => load(f, base)))).filter((x) => x !== undefined);
  for (const f of [...pictures.keys()]) if (names.has(new URL(f, game).href)) { pictures.delete(f); uses.clear(); arrived++; }
  return wrong;
}/*/play*/
