// What a session reads when it starts, and whether it stays inside budget.
//   node scripts/ctxbudget.ts            print sizes
//   node scripts/ctxbudget.ts --check    exit 1 when over budget (CI / before push)
// Tokens are an estimate: TOK_PER_CHAR was fitted on one measured read of Korean+code docs
// (2026-12-03, docs/CONTEXT-2026-12-03.ko.md). Characters are exact; tokens are +-20%.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const TOK_PER_CHAR = 0.7;
export const BUDGET = {
  claude: 3500,       // CLAUDE.md, characters
  handoff: 8000,      // HANDOFF.md as a whole
  hub: 8000,          // docs/HUB.ko.md, which a hub session reads on top of the two
  newestSession: 2000, // the one session section at the top
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

export function measure(claude: string, handoff: string, hub = '') {
  const sections = handoff.split(/^(?=## )/m).slice(1);
  const session = sections.find((s) => /^## 20\d\d-\d\d-\d\d/.test(s)) ?? '';
  const sessions = sections.filter((s) => /^## 20\d\d-\d\d-\d\d/.test(s)).length;
  return {
    claude: [...claude].length,
    handoff: [...handoff].length,
    hub: [...hub].length,
    newestSession: [...session].length,
    sessions,
  };
}

export function problems(m: ReturnType<typeof measure>): string[] {
  const out: string[] = [];
  if (m.claude > BUDGET.claude) out.push(`CLAUDE.md ${m.claude} chars > ${BUDGET.claude}`);
  if (m.handoff > BUDGET.handoff) out.push(`HANDOFF.md ${m.handoff} chars > ${BUDGET.handoff}: move text to docs/STATE.md or docs/history/`);
  if (m.hub > BUDGET.hub) out.push(`docs/HUB.ko.md ${m.hub} chars > ${BUDGET.hub}: merge rules that say the same, move old ones to docs/history/`);
  if (m.newestSession > BUDGET.newestSession) out.push(`newest session section ${m.newestSession} chars > ${BUDGET.newestSession}: summarise, the full text goes to docs/history/`);
  if (m.sessions > 1) out.push(`HANDOFF.md has ${m.sessions} session sections, keep one (older ones go to docs/history/ verbatim)`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const m = measure(read('CLAUDE.md'), read('HANDOFF.md'), read('docs/HUB.ko.md'));
  const tok = (n: number) => `~${Math.round((n * TOK_PER_CHAR) / 100) / 10}k tokens`;
  console.log(`CLAUDE.md          ${String(m.claude).padStart(6)} chars (budget ${BUDGET.claude})   ${tok(m.claude)}`);
  console.log(`HANDOFF.md         ${String(m.handoff).padStart(6)} chars (budget ${BUDGET.handoff})   ${tok(m.handoff)}`);
  console.log(`newest session     ${String(m.newestSession).padStart(6)} chars (budget ${BUDGET.newestSession})   ${m.sessions} session section(s)`);
  console.log(`start read set     ${String(m.claude + m.handoff).padStart(6)} chars   ${tok(m.claude + m.handoff)} (estimate)`);
  console.log(`docs/HUB.ko.md     ${String(m.hub).padStart(6)} chars (budget ${BUDGET.hub})   ${tok(m.hub)}, a hub session only`);
  const p = problems(m);
  for (const l of p) console.log(`OVER: ${l}`);
  if (process.argv.includes('--check') && p.length) process.exit(1);
}
