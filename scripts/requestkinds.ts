// What each request of recorded runs was for, by the calls in it, and which kinds one arm of a paired trial has more of
// (docs/EXP-ENGINEWASTE-2026-12-23.ko.md, "80번 대 50번"). It calls no model and prints counts, never the text of a game or a spec.
//   node scripts/requestkinds.ts DIR        DIR/NAME-on/log.jsonl and DIR/NAME-off/log.jsonl (scripts/askedab.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cost, kilnFailed, priceOf, requests } from './agentcost.ts';

type Block = { type: string; name?: string; id?: string; input?: Record<string, any>; tool_use_id?: string; content?: unknown; is_error?: boolean };
/** A request is of the first of these that it does anything of. */
export const KINDS = ['writes the game', 'writes only checks', 'plays to see values', 'asks only for a verdict', 'only reads files', 'only reads the manual', 'says it is done'] as const;
const said = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b.text ?? '').join('\n') : '');
/** The lines of a scene that make the game: without its expects and comments. */
const game = (text: string): string => text.split('\n').map((l) => l.trim()).filter((l) => l && !/^(expect|#)/.test(l)).join('\n');
/** An edit that checks more and changes nothing: of an input, of CHECKS.md, or of a scene's expects and comments. */
const onlyChecks = (path: string, old: string, now: string): boolean => /\.(input|md)$/.test(path) || (path.endsWith('.kiln') && game(old) === game(now));

export interface Asked { kind: typeof KINDS[number]; /** the last verdict before it was a failure */ mending: boolean; /** nothing had been written yet */ first: boolean; output: number; usd: number }
export function kinds(log: string): Asked[] {
  const rs = requests(log), at = new Map(rs.map((r, i) => [r.id, i])), p = priceOf(cost(log).model)!;
  const does = rs.map(() => new Set<number>()), uses = new Map<string, { b: Block; req: number }>(), verdict: (boolean | undefined)[] = [];
  for (const l of log.split('\n').filter((x) => x.trim())) {
    let m: any;
    try { m = JSON.parse(l); } catch { continue; }
    for (const b of (Array.isArray(m.message?.content) ? m.message.content : []) as Block[]) {
      if (b.type === 'tool_result') {
        const u = uses.get(b.tool_use_id!);
        if (u?.b.name === 'mcp__kiln__kiln' && /^(test|done|apply)$/.test(u.b.input!.cmd)) verdict[u.req] = (verdict[u.req] ?? true) && !b.is_error && !kilnFailed(said(b.content));
      }
      if (b.type !== 'tool_use') continue;
      const req = at.get(m.message.id)!, i = b.input!;
      uses.set(b.id!, { b, req });
      const edits: [string, string, string][] = b.name === 'Write' ? [[i.file_path, '', i.content]] : b.name === 'Edit' ? [[i.file_path, i.old_string, i.new_string]]
        : [...(Array.isArray(i.files) ? i.files : []).map((f: any): [string, string, string] => [String(f.path), '', String(f.content)]),
          ...(Array.isArray(i.edits) ? i.edits : []).map((e: any): [string, string, string] => [String(e.path), String(e.old), String(e.new)])];
      if (edits.length) does[req].add(edits.every((e) => onlyChecks(...e)) ? 1 : 0);
      else if (b.name !== 'mcp__kiln__kiln') does[req].add(4);
      else does[req].add(/^(guide|schema)$/.test(i.cmd) ? 5 : /^(run|look|try|vary)$/.test(i.cmd) || i.watch ? 2 : 3);
    }
  }
  let bad = false, wrote = false;
  return rs.map((r, i) => {
    const k = Math.min(...does[i], 6);
    const usd = (r.input * p.input + r.write5m * p.input * 1.25 + r.write1h * p.input * 2 + r.read * p.read + r.output * p.output) / 1e6;
    const out: Asked = { kind: KINDS[k], mending: bad, first: !wrote, output: r.output, usd };
    if (k < 2) wrote = true;
    if (verdict[i] !== undefined && wrote) bad = !verdict[i];
    return out;
  });
}

if (process.argv[1] && basename(process.argv[1]) === 'requestkinds.ts') {
  const dir = process.argv[2], names = readdirSync(dir).filter((f) => f.endsWith('-on')).map((f) => f.slice(0, -3)).sort();
  const of = (arm: string): Asked[] => names.flatMap((n) => kinds(readFileSync(join(dir, `${n}-${arm}`, 'log.jsonl'), 'utf8')));
  const on = of('on'), off = of('off');
  const sum = (xs: Asked[]): string => `${String(xs.length).padStart(3)} $${xs.reduce((s, x) => s + x.usd, 0).toFixed(3)} ${String(xs.reduce((s, x) => s + x.output, 0)).padStart(6)}`;
  const row = (what: string, f: (x: Asked) => boolean): void => {
    const a = on.filter(f), b = off.filter(f), more = a.length - b.length;
    if (a.length + b.length) console.log(`  ${what.padEnd(28)} ${sum(a)} | ${sum(b)} | ${more < 0 ? '' : '+'}${more}`);
  };
  console.log(`${names.length} pairs: requests, dollars, tokens written; with the first line of done | without | more`);
  row('all', () => true);
  console.log('before anything is written');
  for (const k of KINDS) row(k, (x) => x.first && x.kind === k);
  console.log('after');
  for (const k of KINDS) row(k, (x) => !x.first && x.kind === k);
  console.log('of these, while the last verdict was a failure');
  for (const k of KINDS) row(k, (x) => x.mending && x.kind === k);
}
