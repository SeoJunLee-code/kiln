/**
 * The one writer of `kiln import` (docs/IMPORT.md): a project read from any engine
 * (src/import/ir.ts) becomes scenes, images, script stubs and IMPORT.md in a folder.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IrEntity, IrProject, IrScene, IrScript, Note, Status } from './ir.ts';

/** A number as a scene writes it: at most 4 decimals, no -0. */
export function fmt(v: number): string {
  const r = Math.round(v * 10000) / 10000;
  return String(Object.is(r, -0) ? 0 : r);
}

const legal = (s: string): string => {
  const t = s.replace(/[^\w-]+/g, '_');
  return /^[A-Za-z_]/.test(t) ? t : `_${t}`;
};

/** The text of one scene, entity names made legal and unique within it. */
export function sceneText(scene: IrScene, engine: string): string {
  const names = new Map<IrEntity, string>();
  const taken = new Set<string>();
  for (const e of scene.entities) {
    const base = legal(e.name);
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
    taken.add(name);
    names.set(e, name);
  }
  const lines: string[] = [`# imported from ${engine}: ${scene.from} (kiln import; what did not come over: IMPORT.md)`];
  const world: string[] = [];
  if (scene.hz) world.push(`hz=${scene.hz}`);
  if (scene.gravity) world.push(`gravity=${fmt(scene.gravity[0])},${fmt(scene.gravity[1])}`);
  if (world.length) lines.push(`world ${world.join(' ')}`);
  for (const s of scene.scripts) lines.push(`use ./${s.id}.ts   # TODO port ${s.from}`);
  for (const e of scene.entities) {
    lines.push('', `# ${e.from}`, `entity ${names.get(e)}`);
    const b = e.box;
    if (b) {
      lines.push(`  pos ${fmt(b.x)} ${fmt(b.y)}${b.z !== undefined ? ` ${fmt(b.z)}` : ''}`);
      lines.push(`  box ${fmt(b.w)} ${fmt(b.h)}${b.d !== undefined ? ` ${fmt(b.d)}` : ''}`);
    } else lines.push(`  pos ${fmt(e.at.x)} ${fmt(e.at.y)}${e.at.z !== undefined ? ` ${fmt(e.at.z)}` : ''}`);
    if (e.outline && 'round' in e.outline) lines.push('  round');
    if (e.outline && 'poly' in e.outline && b) {
      const p = e.outline.poly;
      lines.push(`  poly ${p.map((v, i) => fmt(Math.min(i % 2 ? b.h : b.w, Math.max(0, v - (i % 2 ? b.y : b.x))))).join(',')}`);
    }
    if (e.kind === 'solid') lines.push('  solid');
    if (e.kind === 'mover' || e.kind === 'falling') lines.push('  vel');
    if (e.kind === 'falling') lines.push('  body');
    if (e.trigger) {
      const t = e.trigger.target;
      lines.push(`  trigger ${typeof t === 'string' ? t : names.get(t)} ${legal(e.trigger.event)}`);
    }
    if (e.sprite) {
      const parts = [e.sprite.image && `image=${e.sprite.image}`, e.sprite.color && `color=${e.sprite.color}`].filter(Boolean);
      lines.push(`  sprite${parts.length ? ' ' + parts.join(' ') : ''}`);
      if (e.sprite.frames && e.sprite.image) lines.push(`  anim ${e.sprite.frames}`);
    }
    if (e.rot) lines.push(`  rot ${fmt(e.rot)}`);
    if (e.camera) lines.push(`  camera ${fmt(e.camera.w)} ${fmt(e.camera.h)}`);
    if (e.tag) lines.push(`  tag ${legal(e.tag)}`);
    if (e.label !== undefined) lines.push(`  label ${e.label.replace(/[\s=]+/g, '_') || '_'}`);
    if (e.tiles) {
      const t = e.tiles;
      const opts = [t.size !== 1 && `size=${fmt(t.size)}`, t.solid && t.solid !== '#' && `solid=${t.solid}`,
        Object.keys(t.paint).length && `paint=${Object.entries(t.paint).map(([c, v]) => `${c}:${v}`).join(',')}`].filter(Boolean);
      lines.push(`  tiles${opts.length ? ' ' + opts.join(' ') : ''}`);
      for (const r of t.rows) lines.push(`    ${r}`);
    }
  }
  return lines.join('\n') + '\n';
}

/** A script that does nothing yet, the original in a comment for whoever ports it. */
export function stubText(s: IrScript, project: IrProject): string {
  const list = (title: string, xs: string[]): string => (xs.length ? `// ${title}:\n${xs.map((x) => `//   ${x}`).join('\n')}\n` : '');
  const inputs = project.inputs.filter((i) => i.kiln !== 'none').map((i) => `${i.name} -> w.on('${i.kiln}')`);
  return `// TODO port: ${s.from} (${s.lang}), imported by kiln import. It is not translated; read \`guide import\`.
${list('attached to', s.attached)}${list('values set on those nodes', s.values)}${list('signals connected to it', s.signals)}${inputs.length ? `// input actions: ${inputs.join(', ')}\n` : ''}export default (k) => {
  // k.system((w) => { ... });
};

/* ${s.from}:
${s.source.replaceAll('*/', '*\\/')}
*/
`;
}

const WORD: Record<Status, string> = { moved: 'moved', close: 'close', lost: 'not moved' };

export function counts(notes: Note[]): Record<Status, number> {
  const c = { moved: 0, close: 0, lost: 0 };
  for (const n of notes) c[n.status]++;
  return c;
}

/** The report: every note of every scene; `all` false leaves out what moved as it was. */
export function reportText(p: IrProject, all: boolean): string {
  const lines: string[] = [];
  const row = (n: Note): string => `  ${WORD[n.status].padEnd(9)}  ${n.node}  ${n.what}${n.why ? `: ${n.why}` : ''}`;
  if (p.notes.length) lines.push('project', ...p.notes.filter((n) => all || n.status !== 'moved').map(row));
  for (const s of p.scenes) {
    const c = counts(s.notes);
    const shown = s.notes.filter((n) => all || n.status !== 'moved');
    lines.push(`${s.name}.kiln (from ${s.from}): ${c.moved} moved, ${c.close} close, ${c.lost} not moved`, ...shown.map(row));
  }
  if (p.inputs.length) {
    lines.push('input actions (Godot name: keys -> Kiln action)');
    for (const i of p.inputs.filter((x) => all || x.status !== 'moved')) lines.push(`  ${WORD[i.status].padEnd(9)}  ${i.name}: ${i.keys.join(' ') || 'no keys'} -> ${i.kiln}`);
  }
  if (p.scripts.length) {
    lines.push('to port by hand (scripts are not translated)');
    for (const s of p.scripts) lines.push(`  ${s.id}.ts  from ${s.from} (${s.lang}), on ${s.attached.join('; ')}`);
  }
  return lines.join('\n');
}

export function reportJson(p: IrProject): object {
  return {
    engine: p.engine, main: p.main,
    scenes: p.scenes.map((s) => ({ file: `${s.name}.kiln`, from: s.from, counts: counts(s.notes), notes: s.notes, scripts: s.scripts.map((x) => `${x.id}.ts`) })),
    inputs: p.inputs,
    scripts: p.scripts.map((s) => ({ file: `${s.id}.ts`, from: s.from, lang: s.lang, attached: s.attached, values: s.values, signals: s.signals })),
    notes: p.notes,
  };
}

/** Write the game. Returns the files written, relative to out. */
export function writeProject(p: IrProject, out: string): string[] {
  mkdirSync(out, { recursive: true });
  const files: string[] = [];
  const put = (name: string, data: string | Uint8Array): void => { writeFileSync(join(out, name), data); files.push(name); };
  for (const s of p.scenes) put(`${s.name}.kiln`, sceneText(s, p.engine));
  for (const s of p.scripts) put(`${s.id}.ts`, stubText(s, p));
  for (const a of p.assets) {
    if (a.bytes) put(a.name, a.bytes);
    else if (a.src) { copyFileSync(a.src, join(out, a.name)); files.push(a.name); }
  }
  const c = counts(p.scenes.flatMap((s) => s.notes).concat(p.notes));
  put('IMPORT.md', `# Imported from ${p.engine}

\`kiln import\` wrote this game from ${p.root}. Main scene: ${p.main ? `${p.main}.kiln` : 'none named'}.
${c.moved} moved, ${c.close} close (moved, not the same), ${c.lost} not moved.

What to do next: port each script stub (its original is in a comment at its end), using the input
table below for keys; then add expects and run \`test\` and \`solve\` (\`guide import\`, \`guide\`).

\`\`\`
${reportText(p, true)}
\`\`\`
`);
  return files;
}
