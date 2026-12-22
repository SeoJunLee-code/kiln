// A game folder and its promise: the scenes, and every play that is to show something (a scene's own
// input, and each NAME.CASE.input), with the expects under each `# check N`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { checksFile, checksIn, tagsIn } from '../../../src/speccheck.ts';
import type { SpecCheck } from '../../../src/speccheck.ts';
import { splitInput } from '../../../src/run.ts';

export interface Case { id: number; scene: string; input?: string; from: string; tags: { n: number; line: number }[] }
export interface Promised { dir: string; files: Map<string, string>; cases: Case[]; checks: SpecCheck[] }

/** `row`: only the plays that show this check. */
export function open(dir: string, row?: number): Promised {
  const all = readdirSync(dir).sort(), files = new Map<string, string>();
  for (const f of all) if (/\.(kiln|ts|input|json)$/.test(f)) files.set(f, readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n'));
  const scenes = all.filter((f) => f.endsWith('.kiln')), cases: Case[] = [];
  for (const scene of scenes) {
    const stem = scene.replace(/\.kiln$/, '');
    for (const input of [`${stem}.input`, ...all.filter((x) => x.startsWith(`${stem}.`) && x.endsWith('.input') && x !== `${stem}.input` && !scenes.includes(x.replace(/\.input$/, '.kiln')))]) {
      const text = files.get(input), own = text !== undefined && splitInput(text).expects.length > 0, from = own ? input : scene;
      // The expects of the scene file are for its own input; another case without expects of its own says nothing.
      const tags = tagsIn(files.get(from)!, from).filter((t) => t.kind === 'check').flatMap((t) => t.expects.map((line) => ({ n: t.n, line })));
      if (row !== undefined && !tags.some((t) => t.n === row)) continue;
      cases.push({ id: cases.length, scene, ...(text === undefined ? {} : { input }), from, tags });
    }
  }
  const spec = checksFile(dir);
  return { dir, files, cases, checks: spec && existsSync(spec) ? checksIn(readFileSync(spec, 'utf8')) : [] };
}
