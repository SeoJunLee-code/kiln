// In a 3D view: what moves, known from the first frame on, so that no slabs (web/gl.ts `paved`) come or go while a game is played.
import type { Vals, World } from './world.ts';

const MOVES = ['vel', 'ctrl', 'rigid', 'car', 'push', 'pace', 'nav', 'parent'];
/**
 * Whether an entity moves, by what the scene says of it and what its scripts (`text`, all of them) do: it has a component a script defines, or a
 * script has its name, whole ('door'), with something in it (`cone${i}`), or its start or end ('car' + n, n + '_body'). Not by whether it has moved
 * yet: a picture of a tick is the same whatever was drawn before it. Asked once of each entity of a world, and it stays so.
 */
export function movers(text: string): (w: World, id: number) => boolean {
  const code = text.replace(/\/\*[^]*?\*\/|(^|[^:])\/\/.*/gm, '$1'), all = (re: RegExp): string[] => [...code.matchAll(re)].map((m) => m[2]), part = (re: RegExp): string[] => all(re).filter((s) => s.length > 1);
  const own = all(/\.component\(\s*(['"`])([\w-]+)\1/g), said = new Set(all(/(['"`])([\w-]+)\1/g)), starts = part(/(['"`])([\w-]+)\1\s*\+/g), ends = part(/\+\s*(['"`])([\w-]+)\1/g);
  const like = [...code.matchAll(/`([\w-]*\$\{[^`]*)`/g)].map((m) => m[1].split(/\$\{[^}]*\}/)).filter((p) => p.join('').length > 1 && p.every((s) => /^[\w-]*$/.test(s))).map((p) => new RegExp(`^${p.join('.+')}$`));
  const known = new WeakMap<World, Map<number, [string | undefined, boolean]>>();
  return (w, id) => {
    let of = known.get(w);
    if (!of) known.set(w, of = new Map());
    const name = w.names[id], was = of.get(id);
    if (was && was[0] === name) return was[1];
    const q: Vals | undefined = w.get(id, 'quat'), it = MOVES.some((c) => w.has(id, c)) || !!w.get(id, 'rot')?.spin || !!(q && (q.sx || q.sy || q.sz)) || own.some((c) => w.has(id, c))
      || (!!name && (said.has(name) || starts.some((s) => name.startsWith(s)) || ends.some((s) => name.endsWith(s)) || like.some((r) => r.test(name))));
    of.set(id, [name, it]);
    return it;
  };
}
