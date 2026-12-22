// What is wrong with a game whatever it promises: what `kiln check` and the mesh checker call an
// error, and what a person would trip over (a thing never seen, a text covered, a key that the
// screen names and that does nothing). Lines of the game where they are known.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { command } from '../../../src/commands.ts';
import { checkMesh } from '../../../src/meshcheck.ts';
import { folder } from '../../sentence-proof/folder.ts';

/** `errors`: the engine's own; the game is wrong. `unseen`: it cannot be right by what it shows. `notes`: may be so on purpose. */
export interface Looked { errors: string[]; unseen: string[]; notes: string[] }
/** Said of a picture that is a matter of taste or of measure, not of being there: a note. */
const TASTE = /colour of what is around|too small|stands far|left the level|one text over/;

export async function look(dir: string): Promise<Looked> {
  const errors: string[] = [], notes: string[] = [];
  const r = await command('check', { file: dir });
  for (const l of r.text.split('\n')) if (/^\s*(\S+: )?E K\d+/.test(l)) errors.push(l.trim()); else if (/^\s*(\S+: )?W K\d+/.test(l)) notes.push(l.trim());
  for (const f of readdirSync(dir).filter((x) => /\.(glb|gltf|obj)$/.test(x))) try {
    const m = await checkMesh(new Uint8Array(readFileSync(join(dir, f))), f, async (uri) => new Uint8Array(readFileSync(join(dir, uri))));
    errors.push(...m.errors.map((d) => `E ${d.code} ${f} ${d.msg}`)); notes.push(...m.warnings.map((d) => `W ${d.code} ${f} ${d.msg}`));
  } catch (e) { errors.push(`${f}: ${(e as Error).message.split('\n')[0]}`); }
  const s = errors.length ? [] : (await folder(dir, undefined, true)).signals.map((x) => x.replace(/^\w+ /, ''));
  return { errors, unseen: s.filter((x) => !TASTE.test(x)), notes: [...notes, ...s.filter((x) => TASTE.test(x))] };
}
