// One input file for a play that goes through several scenes.
import { splitInput } from './run.ts';

/**
 * One input for a game played through several scenes: a `scene NAME.kiln` line ends the part
 * before it, and what follows is the input of the scene NAME that the game loads next, its ticks
 * counted from that scene's tick 0. A scene line before any input names the scene the input starts
 * in. Each part keeps the file's line numbers (the other parts' lines are blank). An input without
 * scene lines gives undefined; a malformed scene line gives `LINE message`.
 */
export function segments(text: string): { scene: string; line: number; text: string }[] | string | undefined {
  const lines = text.split(/\r?\n/), out: { scene: string; line: number; text: string }[] = [];
  let at = 0, scene = '', line = 0, bad = '';
  const cut = (to: number): void => { out.push({ scene, line, text: lines.map((l, i) => (i >= at && i < to ? l : '')).join('\n') }); };
  lines.forEach((l, i) => {
    const s = l.replace(/#.*$/, '').trim();
    if (!/^scene\b/.test(s)) return;
    const m = /^scene\s+(\S+\.kiln)$/.exec(s);
    if (!m) { bad ||= `${i + 1} a scene line is 'scene NAME.kiln', got '${s}'`; return; }
    // A scene line before any input names the first scene rather than ending an empty part.
    if (line || lines.slice(0, i).some((x) => x.replace(/#.*$/, '').trim())) cut(i);
    at = i + 1; scene = m[1]; line = i + 1;
  });
  if (bad) return bad;
  if (!line) return undefined;
  cut(lines.length);
  return out;
}

/** One part of a play: the scene, its input with its own expects in it, and whether another part follows. */
export interface Part { scene: string; text: string; more: boolean; /** some part has expects of its own: a scene's own were written for another play, and are not read */ own: boolean }
/** The parts of an input that names the scenes it goes through; undefined for one of a single scene (or one that is not well formed, which the run says). */
export function partsOf(first: string, text: string): Part[] | undefined {
  const all = segments(text);
  if (!Array.isArray(all) || all.length < 2) return undefined;
  const own = splitInput(text).expects.length > 0;
  return all.map((p, i) => ({ scene: i ? p.scene : first, text: p.text, more: i < all.length - 1, own }));
}
/** A scene without its expects; every other line keeps its number. */
export const unasked = (scene: string): string => scene.replace(/^[ \t]*expect[ \t].*$/gm, '');
/** A part that another one follows is played until it loads that scene, and at most this long after its last key and its last expect (ticks). */
export const PATIENCE = 600;
/** `text`: its input; `asks`: where its expects are written, that text or the scene's. */
export const longest = (text: string, asks: string): number => Math.max(0, ...[...text.matchAll(/^\s*(\d+)\s/gm), ...asks.matchAll(/^\s*expect\s.*\b(?:by|at)\s+(\d+)/gm)].map((m) => +m[1])) + PATIENCE;
