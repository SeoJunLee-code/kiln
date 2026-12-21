// What agents did after a failed `solve` or `done`, from recorded build logs (stream-json of a
// headless Claude Code run, the TTVG proof runs), and whether the reason and next step Kiln now
// gives (src/failnext.ts) name what the agent did in the end.
//   node scripts/failnext.ts [LOG.jsonl ...] [--list] [--json]
// No logs: every kiln build log under proof/ttvg (build-*.jsonl in a *kiln* run folder), except
// the void runs (rate limit, cut off). The H series (H1-H3) kept only summaries, no logs.
//
// Definitions (fixed here, before scoring):
//   call      a Kiln call: the MCP tool mcp__kiln__kiln, or a shell command running `kiln CMD` or `cli.ts CMD`.
//   failed    agentcost.ts kilnFailed: an E K line, a FAIL line, or a last line that starts with fail.
//   target    solve: the scene file; done: the folder (one per build in practice).
//   episode   a failed solve/done call and the failed calls of the same cmd and target after it, up to
//             the first call of the same cmd and target that passes, or for solve a done that passes
//             (resolved), or the end of the log (open).
//   turns     model messages (distinct message ids) from the episode's first failure to the passing call.
//   repeats   failed calls in the episode after its first.
//   action    any tool call inside the episode: what it touched (a file it wrote or edited) and, for
//             Kiln calls, its cmd and arguments.
//   matched   a resolved episode whose first failure's next steps (failNext on the recorded reply)
//             include one whose tag an action of the episode satisfies:
//               edit:F     a write or edit of a file named F (base name)
//               solve:step a later solve of the target with a larger step than the failed one (default 5)
//               solve:budget a later solve of the target with a larger budget (default 45)
//               solve:input  a later solve of the target with an input
//               solve:none   no further solve of the target in the episode (the agent stopped solving)
//               file       a later call of the same cmd with a file argument
//             `last` is the same test on the last action before the passing call only.
// The match is a reading of text replies, not a re-run: the scenes as they were at each failure
// are not rebuilt.

import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { basename } from 'node:path';
import { kilnFailed } from './agentcost.ts';
import { failNext, type Next } from '../src/failnext.ts';

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: boolean; text?: string };
export type Act = { turn: number; tool: string; cmd: string; args: Record<string, unknown>; touched: string[]; failed: boolean; reply: string };

const text = (c: unknown): string => typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (b as Block).text ?? '').join('') : '';

/** A shell command's Kiln call: `kiln solve a.kiln --step 10` or `node .../cli.ts solve ...`. */
function shellKiln(cmd: string): { cmd: string; args: Record<string, unknown> } | null {
  const m = /(?:^|[\s;&|])(?:kiln|\S*cli\.ts)\s+(\w+)((?:\s+(?![;&|])\S+)*)/.exec(cmd);
  if (!m) return null;
  const args: Record<string, unknown> = {}, words = m[2].trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith('--')) { const v = words[i + 1] && !words[i + 1].startsWith('--') ? words[++i] : true; args[w.slice(2) === 'input' ? 'input_file' : w.slice(2)] = v; }
    else if (args.file === undefined) args.file = w;
  }
  return { cmd: m[1], args };
}

/** The tool calls of a log in order, with the model message each was asked in. */
export function acts(log: string): Act[] {
  const out: Act[] = [], open = new Map<string, Act>(), turns = new Set<string>();
  for (const raw of log.split('\n')) {
    let m: { type?: string; message?: { id?: string; content?: unknown } };
    try { m = JSON.parse(raw); } catch { continue; }
    if (m.type === 'assistant' && m.message?.id) turns.add(m.message.id);
    const blocks = Array.isArray(m.message?.content) ? m.message!.content as Block[] : [];
    for (const b of blocks) {
      if (b.type === 'tool_use' && b.id) {
        const input = b.input ?? {}, a: Act = { turn: turns.size, tool: b.name ?? '?', cmd: '', args: {}, touched: [], failed: false, reply: '' };
        if (b.name === 'mcp__kiln__kiln') {
          a.tool = 'kiln'; a.cmd = String(input.cmd ?? '?'); a.args = input;
          const files = Array.isArray(input.files) ? input.files : [], edits = Array.isArray(input.edits) ? input.edits : [];
          if (a.cmd === 'apply') a.touched = [...files, ...edits].map((f) => basename(String((f as { path?: string }).path ?? '')));
        } else if (b.name === 'Bash') {
          const k = shellKiln(String(input.command ?? ''));
          if (k) { a.tool = 'kiln'; a.cmd = k.cmd; a.args = k.args; }
          a.touched = [...String(input.command ?? '').matchAll(/>\s*(\S+)/g)].map((x) => basename(x[1]));
        } else if (b.name === 'Write' || b.name === 'Edit' || b.name === 'MultiEdit') a.touched = [basename(String(input.file_path ?? ''))];
        open.set(b.id, a);
        out.push(a);
      } else if (b.type === 'tool_result' && b.tool_use_id && open.has(b.tool_use_id)) {
        const a = open.get(b.tool_use_id)!;
        a.reply = text(b.content);
        a.failed = !!b.is_error || (a.tool === 'kiln' && kilnFailed(a.reply));
      }
    }
  }
  return out;
}

export type Episode = { log: string; cmd: string; target: string; first: Act; fails: number; turns: number; resolved: boolean; next: Next[]; matched: string[]; last: string[] };

const targetOf = (a: Act): string => a.cmd === 'done' ? 'game' : a.args.file !== undefined ? basename(String(a.args.file)) : 'scene';
const num = (v: unknown, d: number): number => Number.isFinite(Number(v)) ? Number(v) : d;

/** Does this action satisfy the tag, for an episode that began with `first`? */
function satisfies(tag: string, act: Act, first: Act): boolean {
  const [kind, arg] = tag.split(':');
  const sameSolve = act.tool === 'kiln' && act.cmd === 'solve' && targetOf(act) === targetOf(first);
  if (kind === 'edit') return act.touched.includes(arg);
  if (kind === 'solve' && arg === 'step') return sameSolve && num(act.args.step, 5) > num(first.args.step, 5);
  if (kind === 'solve' && arg === 'budget') return sameSolve && num(act.args.budget, 45) > num(first.args.budget, 45);
  if (kind === 'solve' && arg === 'input') return sameSolve && !!act.args.input_file;
  if (kind === 'file') return act.tool === 'kiln' && act.cmd === first.cmd && act.args.file !== undefined;
  return false;
}

export function episodes(name: string, log: string): Episode[] {
  const all = acts(log), out: Episode[] = [];
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    if (a.tool !== 'kiln' || (a.cmd !== 'solve' && a.cmd !== 'done') || !a.failed) continue;
    // Only the first failure of an episode opens one.
    const before = all.slice(0, i).reverse().find((b) => b.tool === 'kiln' && b.cmd === a.cmd && targetOf(b) === targetOf(a));
    if (before?.failed) continue;
    let fails = 1, j = i + 1;
    for (; j < all.length; j++) {
      const b = all[j];
      // A solve is also settled by a later done that passes: the game was finished another way.
      if (a.cmd === 'solve' && b.tool === 'kiln' && b.cmd === 'done' && !b.failed) break;
      if (b.tool !== 'kiln' || b.cmd !== a.cmd || targetOf(b) !== targetOf(a)) continue;
      if (!b.failed) break;
      fails++;
    }
    const resolved = j < all.length, inside = all.slice(i + 1, j);
    const next = failNext(a.cmd, a.reply);
    const ok = (tag: string, xs: Act[]): boolean => tag === 'solve:none' ? !xs.some((b) => b.tool === 'kiln' && b.cmd === 'solve' && targetOf(b) === targetOf(a)) : xs.some((b) => satisfies(tag, b, a));
    const lastAct = inside.filter((b) => b.touched.length || b.tool === 'kiln').at(-1);
    out.push({
      log: name, cmd: a.cmd, target: targetOf(a), first: a, fails, resolved,
      turns: (resolved ? all[j].turn : all.at(-1)!.turn) - a.turn,
      next, matched: resolved ? next.filter((n) => ok(n.tag, inside)).map((n) => n.tag) : [],
      last: resolved && lastAct ? next.filter((n) => n.tag === 'solve:none' ? ok(n.tag, inside) : satisfies(n.tag, lastAct, a)).map((n) => n.tag) : [],
    });
  }
  return out;
}

export function defaultLogs(): string[] {
  return execSync("find proof/ttvg -name 'build-*.jsonl' -path '*kiln*'", { encoding: 'utf8' }).trim().split('\n').filter((f) => f && !/void/.test(f)).sort();
}

export function summary(logs: string[]): { builds: number; withFail: number; episodes: Episode[]; byKind: Record<string, { n: number; resolved: number; matched: number; last: number; fails: number; turns: number }> } {
  const eps = logs.flatMap((f) => episodes(f, readFileSync(f, 'utf8')));
  const byKind: Record<string, { n: number; resolved: number; matched: number; last: number; fails: number; turns: number }> = {};
  for (const e of eps) {
    const k = `${e.cmd} ${e.next[0]?.why ?? '?'}`;
    const r = (byKind[k] ??= { n: 0, resolved: 0, matched: 0, last: 0, fails: 0, turns: 0 });
    r.n++; r.fails += e.fails;
    if (e.resolved) { r.resolved++; r.turns += e.turns; if (e.matched.length) r.matched++; if (e.last.length) r.last++; }
  }
  return { builds: logs.length, withFail: new Set(eps.map((e) => e.log)).size, episodes: eps, byKind };
}

if (import.meta.main) {
  const args = process.argv.slice(2), logs = args.filter((a) => !a.startsWith('--'));
  const s = summary(logs.length ? logs : defaultLogs());
  if (args.includes('--json')) { console.log(JSON.stringify({ ...s, episodes: s.episodes.map((e) => ({ ...e, first: { args: e.first.args, reply: e.first.reply } })) }, null, 1)); process.exit(0); }
  const eps = s.episodes, res = eps.filter((e) => e.resolved);
  const fails = eps.reduce((n, e) => n + e.fails, 0), turns = res.reduce((n, e) => n + e.turns, 0);
  console.log(`builds=${s.builds} with a failed solve/done=${s.withFail}`);
  console.log(`episodes=${eps.length} (solve ${eps.filter((e) => e.cmd === 'solve').length}, done ${eps.filter((e) => e.cmd === 'done').length}) failed calls=${fails} (${(fails / s.builds).toFixed(2)} per build) repeats=${fails - eps.length}`);
  console.log(`resolved=${res.length} turns from failure to pass=${turns} (mean ${(turns / Math.max(1, res.length)).toFixed(1)}) open=${eps.length - res.length}`);
  console.log(`next matched what the agent did: any action ${res.filter((e) => e.matched.length).length}/${res.length}, the last action before the pass ${res.filter((e) => e.last.length).length}/${res.length}`);
  console.log('kind | episodes | failed calls | resolved | turns to pass (resolved) | matched | last');
  for (const [k, r] of Object.entries(s.byKind).sort()) console.log(`${k} | ${r.n} | ${r.fails} | ${r.resolved} | ${r.turns} | ${r.matched} | ${r.last}`);
  if (args.includes('--list')) for (const e of eps) {
    console.log(`\n${e.log.replace('proof/ttvg/', '')} ${e.cmd} ${e.target} fails=${e.fails} turns=${e.turns} ${e.resolved ? 'resolved' : 'open'} matched=${e.matched.join(',') || '-'} last=${e.last.join(',') || '-'}`);
    console.log(`  reply: ${e.first.reply.trimEnd().split('\n').filter((l) => /^\s*(fail|E K|FAIL)/.test(l)).slice(0, 3).join(' / ').slice(0, 240)}`);
    for (const n of e.next) console.log(`  why=${n.why} next: ${n.say} [${n.tag}]`);
  }
}
