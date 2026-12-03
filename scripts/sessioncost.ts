// Where an engine session's context comes from, read from a Claude Code transcript.
//   node scripts/sessioncost.ts [transcript.jsonl]   default: newest transcript of this folder
//   --top N   how many biggest tool results to list (default 8)
// Exact: the context size of every model call (usage). Estimate: tool-result sizes in tokens
// (characters x 0.7, see scripts/ctxbudget.ts). No model reads anything here.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const TOK = 0.7;
const args = process.argv.slice(2);
const topN = Number(args[args.indexOf('--top') + 1]) || 8;
const given = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--top');

function newest(): string {
  const dir = join(homedir(), '.claude', 'projects', resolve(process.cwd()).replace(/[/.]/g, '-'));
  const files = readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => join(dir, f));
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!files.length) throw new Error(`no transcript in ${dir}`);
  return files[0];
}

type Use = { name: string; label: string; chars: number };
const calls = new Map<string, { name: string; label: string }>();
const uses: Use[] = [];
const ctx: number[] = [];
const seen = new Set<string>();

for (const line of readFileSync(given ?? newest(), 'utf8').split('\n')) {
  let d: any;
  try { d = JSON.parse(line); } catch { continue; }
  const m = d.message;
  if (!m || typeof m !== 'object') continue;
  if (d.type === 'assistant' && m.usage && !seen.has(m.id)) {
    seen.add(m.id);
    const u = m.usage;
    ctx.push((u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0));
  }
  if (!Array.isArray(m.content)) continue;
  for (const c of m.content) {
    if (c.type === 'tool_use') {
      const i = c.input ?? {};
      calls.set(c.id, { name: c.name, label: String(i.file_path ?? i.command ?? i.pattern ?? i.description ?? '').replace(/\s+/g, ' ').slice(0, 70) });
    } else if (c.type === 'tool_result') {
      const t = typeof c.content === 'string' ? c.content : (c.content ?? []).map((x: any) => x.text ?? '').join('');
      const k = calls.get(c.tool_use_id) ?? { name: '?', label: '' };
      uses.push({ ...k, chars: [...t].length });
    }
  }
}

const k = (n: number) => `${(n / 1000).toFixed(1)}k`;
console.log(`model calls: ${ctx.length}`);
console.log(`first call context (system, tools, skills, CLAUDE.md, your first message): ${k(ctx[0] ?? 0)} tokens`);
console.log(`last call context: ${k(ctx.at(-1) ?? 0)} tokens (+${k((ctx.at(-1) ?? 0) - (ctx[0] ?? 0))} since the first call)`);
console.log(`sum over calls of the context (what every turn re-reads): ${k(ctx.reduce((a, b) => a + b, 0))} tokens`);

const by = new Map<string, { n: number; chars: number }>();
for (const u of uses) {
  const e = by.get(u.name) ?? { n: 0, chars: 0 };
  e.n++; e.chars += u.chars; by.set(u.name, e);
}
console.log('\ntool results by tool (estimated tokens):');
for (const [n, e] of [...by].sort((a, b) => b[1].chars - a[1].chars)) {
  console.log(`  ${n.padEnd(14)} ${String(e.n).padStart(3)} calls  ${k(e.chars * TOK).padStart(7)}`);
}
console.log(`\nbiggest ${topN} tool results:`);
for (const u of [...uses].sort((a, b) => b.chars - a.chars).slice(0, topN)) {
  console.log(`  ${k(u.chars * TOK).padStart(7)}  ${u.name.padEnd(8)} ${u.label}`);
}
