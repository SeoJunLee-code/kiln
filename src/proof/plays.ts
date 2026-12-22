// A game folder as `test DIR` plays it: every scene with its own input, and each NAME.CASE.input, with the file the
// expects of the play came from.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { splitInput } from '../run.ts';

export interface Case { id: number; scene: string; input?: string; /** the file its expects are written in */ from: string }
export interface Game { dir: string; files: Map<string, string>; cases: Case[] }

export function open(dir: string): Game {
  const all = readdirSync(dir).sort(), files = new Map<string, string>(), cases: Case[] = [];
  for (const f of all) if (/\.(kiln|ts|input)$/.test(f)) files.set(f, readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n'));
  const scenes = all.filter((f) => f.endsWith('.kiln'));
  for (const scene of scenes) {
    const stem = scene.replace(/\.kiln$/, ''), own = `${stem}.input`;
    for (const input of [own, ...all.filter((x) => x.startsWith(`${stem}.`) && x.endsWith('.input') && x !== own && !scenes.includes(x.replace(/\.input$/, '.kiln')))]) {
      const text = files.get(input);
      cases.push({ id: cases.length, scene, ...(text === undefined ? {} : { input }), from: text !== undefined && splitInput(text).expects.length ? input : scene });
    }
  }
  return { dir, files, cases };
}
/** The scripts a scene uses. */
export const usesOf = (text: string): string[] => [...text.matchAll(/^use \.?\/?(\S+\.ts)/gm)].map((m) => m[1]);
/** Can a change of this file make the play another one? */
export const touches = (g: Game, c: Case, file: string): boolean => c.scene === file || usesOf(g.files.get(c.scene)!).includes(file) || (file.endsWith('.ts') && usesOf(g.files.get(c.scene)!).some((f) => g.files.get(f)?.includes(file)));
