/**
 * `kiln import SRC --out DIR` (docs/IMPORT.md): pick the reader for the source folder, write the
 * game, check it. A new engine is one reader more in READERS.
 */
import { existsSync, statSync } from 'node:fs';
import { godot } from './godot.ts';
import type { ImportOptions, IrProject, Reader } from './ir.ts';
import { counts, reportJson, reportText, writeProject } from './write.ts';

export const READERS: Reader[] = [godot];

export interface Imported { project: IrProject; files: string[]; check: { code: number; text: string } }

export async function importProject(src: string, out: string, options: ImportOptions & { from?: string } = {}): Promise<Imported> {
  if (!existsSync(src) || !statSync(src).isDirectory()) throw new Error(`${src} is not a folder`);
  const reader = options.from ? READERS.find((r) => r.name === options.from) : READERS.find((r) => r.detect(src));
  if (!reader) throw new Error(options.from ? `no reader '${options.from}' (readers: ${READERS.map((r) => r.name).join(' ')})` : `no engine found in ${src} (readers: ${READERS.map((r) => r.name).join(' ')}; godot needs project.godot)`);
  const project = reader.read(src, options);
  const files = writeProject(project, out);
  const { command } = await import('../commands.ts');
  const check = await command('check', { file: out });
  return { project, files, check };
}

/** What the command prints: what did not move as it was, then the last line. */
export function importText(r: Imported, out: string, json: boolean): string {
  const c = counts(r.project.scenes.flatMap((s) => s.notes).concat(r.project.notes));
  const checkLast = r.check.text.trim().split('\n').at(-1) ?? '';
  if (json) return JSON.stringify({ ok: r.check.code === 0, out, files: r.files, ...reportJson(r.project), check: r.check.text.trim() }, null, 1);
  const head = reportText(r.project, false);
  const tail = r.check.code === 0
    ? `ok imported ${r.project.scenes.length} scene(s) from ${r.project.engine} into ${out}: ${c.moved} moved, ${c.close} close, ${c.lost} not moved, ${r.project.scripts.length} script(s) to port (${out}/IMPORT.md)`
    : `fail the imported game does not pass check (a bug in kiln import): ${checkLast}`;
  return `${head}\n${r.check.code === 0 ? '' : r.check.text.trim() + '\n'}${tail}`;
}
