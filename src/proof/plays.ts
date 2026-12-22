// A game folder as `test DIR` plays it: every scene with its own input, and each NAME.CASE.input, with the file the
// expects of the play came from.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { freeLink } from '../physics.ts';
import { run, splitInput } from '../run.ts';
import { partsOf } from '../segments.ts';
import type { Part } from '../segments.ts';
import type { World } from '../world.ts';

/** `run`, and its physics let go when it is over, whichever way it ends: a backend's worlds are outside the garbage collector, and one thread has room for 128. What the world's own tables say stays. */
export function played(text: string, o: NonNullable<Parameters<typeof run>[1]>): ReturnType<typeof run> {
  let w: World | undefined;
  try { return run(text, { ...o, each: (x) => { w = x; o.each?.(x); } }); } finally { if (w?.physics) freeLink(w); }
}

export interface Case { id: number; scene: string; input?: string; /** the file its expects are written in */ from: string; /** a play that goes through several scenes, `scene` the first of them */ parts?: Part[] }
export interface Game { dir: string; files: Map<string, string>; cases: Case[] }

export function open(dir: string): Game {
  const all = readdirSync(dir).sort(), files = new Map<string, string>(), cases: Case[] = [];
  for (const f of all) if (/\.(kiln|ts|input)$/.test(f)) files.set(f, readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n'));
  const scenes = all.filter((f) => f.endsWith('.kiln'));
  for (const scene of scenes) {
    const stem = scene.replace(/\.kiln$/, ''), own = `${stem}.input`;
    for (const input of [own, ...all.filter((x) => x.startsWith(`${stem}.`) && x.endsWith('.input') && x !== own && !scenes.includes(x.replace(/\.input$/, '.kiln')))]) {
      const text = files.get(input), parts = text === undefined ? undefined : partsOf(scene, text);
      cases.push({ id: cases.length, scene, ...(text === undefined ? {} : { input }), from: text !== undefined && splitInput(text).expects.length ? input : scene, ...(parts ? { parts } : {}) });
    }
  }
  return { dir, files, cases };
}
/** The scripts a scene uses. */
export const usesOf = (text: string): string[] => [...text.matchAll(/^use \.?\/?(\S+\.ts)/gm)].map((m) => m[1]);
/** The input of a play in its first scene. */
export const firstInput = (g: Game, c: Case): string | undefined => c.parts?.[0].text ?? (c.input === undefined ? undefined : g.files.get(c.input));
/** The scenes a play goes through. */
export const scenesOf = (c: Case): string[] => (c.parts ? c.parts.map((p) => p.scene) : [c.scene]);
/** Can a change of this file make the play another one? */
export const touches = (g: Game, c: Case, file: string): boolean => scenesOf(c).some((s) => { const uses = usesOf(g.files.get(s) ?? ''); return s === file || uses.includes(file) || (file.endsWith('.ts') && uses.some((f) => g.files.get(f)?.includes(file))); });
/** The scene of a play, and the input of it, that a line of its file belongs to. */
export function partAt(g: Game, c: Case, line: number): { scene: string; input: string } {
  const p = c.parts?.find((x) => c.from === c.input && x.text.split('\n')[line - 1]?.trim());
  return p ? { scene: p.scene, input: p.text } : { scene: c.scene, input: c.input ? g.files.get(c.input)! : '' };
}
