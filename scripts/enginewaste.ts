// Where agents that made games went round in circles because of the engine, counted from recorded runs (stream-json logs):
// what the engine refused, the same call made again with nothing changed, answers that were large to read, a file written to
// the wrong place and again. Prints commands, codes and numbers, never the text of a game or a spec.
//   node scripts/enginewaste.ts LOG.jsonl … [--top=12]
// Dollars are what the record holds, not what a change would save: for a refusal the request that came next (the one that
// had to put it right), for an answer its tokens, read when it came and again by every request after.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { cost, kilnFailed, priceOf, requests } from './agentcost.ts';

type Block = { type: string; name?: string; id?: string; input?: Record<string, any>; tool_use_id?: string; content?: unknown; is_error?: boolean };
type Row = { runs: Set<string>; n: number; usd: number; tokens: number; seconds: number };
export type Waste = Record<string, Map<string, Row>>;
const said = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b.text ?? '').join('\n') : '');
const CHANGES = /^(apply|new|set|art|assets|fix)$/;

/** What a refusal was about: its code and its words, with names and numbers left out. */
export function kind(say: string): string {
  const m = /(?:^|\s)(E K\d+)\s+(.*)/m.exec(say);
  if (!m) return /^\s*(?:\S+\s+)?FAIL /m.test(say) ? 'an expect failed' : 'refused by the harness';
  const words = m[2].replace(/\(hint.*/, '').replace(/^\S*\.(kiln|ts|input)(:\d+)?\s*/, '').replace(/^(input|check|test):?\d*\s+/, '');
  return `${m[1]} ${words.replace(/'[^']*'/g, "'…'").replace(/-?\d+(\.\d+)?/g, '#').trim().slice(0, 70)}`;
}

/**
 * Why expects failed, where the engine is why. `alone`: a scene tested by itself while its NAME.input lay beside it. A text
 * that the screen shows as the line asks was failed for how it is written: `_` for a space, or a `{who.comp.field}` not filled in.
 */
export function why(say: string, alone: boolean): string {
  const lines = say.split('\n').filter((l) => /FAIL .* -- actual /.test(l));
  if (!lines.length) return 'other';
  if (alone && lines.some((l) => !/; write expect at /.test(l))) return 'the scene was tested without the NAME.input beside it';
  if (lines.some((l) => /\.label\.text .*(; write expect at |-- actual .*\{)/.test(l))) return 'the text shows on the screen as asked, but is written otherwise';
  return 'the game or the line';
}

/** The rows of one log, added into `into`. */
export function waste(file: string, log: string, into: Waste): void {
  const c = cost(log), p = priceOf(c.model)!, rs = requests(log), name = file.split('/').slice(-3, -1).join('/');
  const at = new Map(rs.map((r, i) => [r.id, i])), msPer = (c.modelSeconds * 1000) / Math.max(1, rs.reduce((n, r) => n + r.output, 0));
  const usd = (i: number): number => {
    const r = rs[i];
    return r ? (r.input * p.input + r.write5m * p.input * 1.25 + r.write1h * p.input * 2 + r.read * p.read + r.output * p.output) / 1e6 : 0;
  };
  const add = (what: string, key: string, u: number, tokens = 0, s = 0): void => {
    const rows = into[what] ??= new Map(), r = rows.get(key) ?? { runs: new Set<string>(), n: 0, usd: 0, tokens: 0, seconds: 0 };
    r.runs.add(name); r.n++; r.usd += u; r.tokens += tokens; r.seconds += s; rows.set(key, r);
  };
  const calls = new Map<string, { b: Block; req: number }>(), last = new Map<string, number>(), wrote = new Map<string, string>(), inputs = new Set<string>(), charged = new Set<string>();
  let req = 0, version = 0;
  for (const raw of log.split('\n')) {
    if (!raw.trim()) continue;
    let m: { type: string; message?: { id?: string; content?: Block[] } };
    try { m = JSON.parse(raw); } catch { continue; }
    if (!Array.isArray(m.message?.content)) continue;
    if (m.type === 'assistant') req = at.get(m.message.id!) ?? req;
    for (const b of m.message.content) {
      if (b.type === 'tool_use') { calls.set(b.id!, { b, req }); continue; }
      const call = b.type === 'tool_result' ? calls.get(b.tool_use_id!) : undefined;
      if (!call) continue;
      const i = call.b.input ?? {}, kiln = call.b.name === 'mcp__kiln__kiln', cmd = kiln ? String(i.cmd ?? '?') : call.b.name!, say = said(b.content);
      const how = ['observe', 'detail', 'events', 'follow'].filter((k) => kiln && i[k] !== undefined).map((k) => ` ${i[k] === true ? k : `${k}=${i[k]}`}`).join('');
      // (Three characters a token: what the answers of these logs come to, scripts/makecost.ts --runs.)
      const tokens = Math.round(say.length / 3), rent = (tokens * (p.input * 1.25 + p.read * Math.max(0, rs.length - call.req - 2))) / 1e6;
      if (kiln) add('answers', `kiln ${cmd}${how}${cmd === 'guide' ? ` ${i.topic ?? '(core)'}` : ''}`, rent, tokens);
      else if (cmd === 'Read') add('answers', /SPEC\.md$/.test(i.file_path) ? 'Read the spec' : 'Read a file of the game', rent, tokens);
      if (kiln && (b.is_error || kilnFailed(say))) {
        const alone = cmd === 'test' && /\.kiln$/.test(String(i.file ?? '')) && !i.input && !i.input_file && inputs.has(basename(String(i.file)).replace('.kiln', '.input'));
        const what = kind(say), k = `${cmd}: ${what}${what === 'an expect failed' ? `: ${why(say, alone)}` : what.startsWith('E K003') ? ` (${i.topic})` : what.startsWith('E K002') ? ` (${/argument '(\w+)'/.exec(say)?.[1] ?? ''})` : ''}`, once = `${call.req} ${k}`;
        if (!charged.has(once)) add(/E K/.test(k) ? 'refused' : 'expects', k, usd(call.req + 1), 0, ((rs[call.req + 1]?.output ?? 0) * msPer) / 1000);
        charged.add(once);
      }
      const files: { path: string; content: string }[] = kiln && Array.isArray(i.files) ? i.files : call.b.name === 'Write' ? [{ path: i.file_path, content: i.content }] : [];
      for (const m of say.matchAll(/[\w.-]+\.input\b/g)) inputs.add(m[0]);
      for (const f of files) {
        inputs.add(basename(String(f.path)));
        const body = String(f.content ?? ''), n = Math.round(body.length / 3);
        for (const [path, was] of wrote) {
          if (path === f.path || basename(path) !== basename(String(f.path)) || body.length < 300 || Math.abs(was.length - body.length) > 0.1 * body.length) continue;
          add('written twice', 'the same file at another path', (n * p.output) / 1e6, n, (n * msPer) / 1000);
        }
        wrote.set(String(f.path), body);
      }
      if (files.length || call.b.name === 'Edit' || (kiln && (CHANGES.test(cmd) || i.edits))) version++;
      else if (kiln) {
        const same = JSON.stringify(i);
        if (last.get(same) === version) add('again', `kiln ${cmd}`, usd(call.req), tokens);
        last.set(same, version);
      }
    }
  }
}

const TITLES: Record<string, string> = {
  refused: 'the engine refused (dollars: the request after)', expects: 'an expect failed (dollars: the request after)',
  again: 'the same call again, nothing changed (dollars: the request)', answers: 'answers read (dollars: their tokens, at once and by every later request)',
  'written twice': 'a file written again at another path (dollars: writing it)',
};
if (process.argv[1] && basename(process.argv[1]) === 'enginewaste.ts') {
  const args = process.argv.slice(2), top = Number(args.find((a) => a.startsWith('--top='))?.slice(6) ?? 12), into: Waste = {};
  let all = 0, used = 0;
  for (const f of args.filter((a) => !a.startsWith('--'))) {
    const log = readFileSync(f, 'utf8'), c = cost(log);
    if (!requests(log).length || !priceOf(c.model)) continue;
    used++; all += c.usd; waste(f, log, into);
  }
  console.log(`${used} runs, $${all.toFixed(2)}`);
  for (const what of Object.keys(TITLES)) {
    const rows = [...(into[what] ?? new Map<string, Row>())].sort((a, b) => b[1].usd - a[1].usd), sum = rows.reduce((n, [, r]) => n + r.usd, 0);
    console.log(`\n${TITLES[what]}: ${rows.reduce((n, [, r]) => n + r.n, 0)} times, $${sum.toFixed(3)} (${((100 * sum) / all).toFixed(1)}%)`);
    for (const [k, r] of rows.slice(0, top)) {
      console.log(`  $${r.usd.toFixed(3)} ${String(r.n).padStart(4)}x in ${String(r.runs.size).padStart(2)} runs${r.tokens ? `, ${Math.round(r.tokens / r.n)} tokens each` : ''}${r.seconds ? `, ${Math.round(r.seconds)} s` : ''}  ${k}`);
    }
  }
}
