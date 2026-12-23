// What an agent spent on checking its Godot game, from the kept logs of a versus3 race (artifact `runs-godot`): node bench/godotcheck/cost.ts DIR
// Before the first game file is written: reading. The request that writes it: split by the letters of game and of check in it. After it nothing
// new is made: a request looks (the godot tools), runs or mends the self-test, mends the game, or says goodbye.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { priceOf, requests } from '../../scripts/agentcost.ts';

const KINDS = ['read', 'game written', 'check written', 'looked at', 'self-test run or mended', 'game mended', 'last words'] as const;
type Kind = typeof KINDS[number];
type Sums = Record<Kind, { usd: number; requests: number }>;
interface Block { type: string; name?: string; text?: string; input?: { command?: string; file_path?: string; content?: string } }

/** Letters of game and of check in what a request writes: a heredoc goes by its file's name, and a self-test inside the game from its line on. */
export function written(text: string): { game: number; check: number } {
  const out = { game: 0, check: 0 }, lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /cat > (\S+) <<'?(\w+)'?/.exec(lines[i]);
    if (!m) continue;
    const end = lines.indexOf(m[2], i + 1), body = lines.slice(i + 1, end < 0 ? undefined : end).join('\n'), at = body.search(/^(# ?-+ ?self ?test|func _?(selftest|make_plan)\b)/im);
    if (/verify|test|check/i.test(m[1])) out.check += body.length;
    else { out.game += at < 0 ? body.length : at; out.check += at < 0 ? 0 : body.length - at; }
    if (end > 0) i = end;
  }
  return out;
}
const none = (): Sums => Object.fromEntries(KINDS.map((k) => [k, { usd: 0, requests: 0 }])) as Sums;
export function spent(log: string): { by: Sums; requests: number; usd: number } {
  const by = none(), blocks = new Map<string, Block[]>(), all = requests(log);
  let model = '', made = false, usd = 0;
  for (const l of log.split('\n')) {
    if (!l.startsWith('{') || !l.includes('"assistant"')) continue;
    const j = JSON.parse(l) as { type: string; message: { id: string; model: string; content: Block[] } };
    if (j.type === 'assistant') { model ||= j.message.model; blocks.set(j.message.id, [...blocks.get(j.message.id) ?? [], ...j.message.content]); }
  }
  const price = priceOf(model);
  if (!price) throw new Error(`no price for ${model}`);
  for (const r of all) {
    const c = (r.input * price.input + r.write5m * price.input * 1.25 + r.write1h * price.input * 2 + r.read * price.read + r.output * price.output) / 1e6, b = blocks.get(r.id) ?? [];
    const cmd = b.map((x) => x.input?.command ?? (x.input?.content !== undefined ? `cat > ${x.input.file_path} <<'E'\n${x.input.content}\nE` : '')).join('\n'), w = written(cmd);
    const add = (k: Kind, share = 1): void => { by[k].usd += c * share; by[k].requests += share; };
    usd += c;
    if (!made) {
      if (w.game > 1500) { made = true; add('game written', w.game / (w.game + w.check)); add('check written', w.check / (w.game + w.check)); } else add('read');
    } else if (w.check > 500 && w.check > w.game) add('check written');
    else if (b.some((x) => x.name?.startsWith('mcp__godot'))) add('looked at');
    else if (/verify|selftest/.test(cmd)) add('self-test run or mended');
    else if (/main\.gd/.test(cmd)) add('game mended');
    else add(b.some((x) => x.type === 'tool_use') ? 'looked at' : 'last words');
  }
  return { by, requests: all.length, usd };
}

if (import.meta.main) {
  const dir = process.argv[2], sum = none(), cell = (x: { usd: number; requests: number }): string => `$${x.usd.toFixed(3)} (${Number(x.requests.toFixed(1))})`;
  let usd = 0, n = 0;
  console.log(`| game | $ | requests | ${KINDS.join(' | ')} |\n|---|---|---|${KINDS.map(() => '---').join('|')}|`);
  for (const d of readdirSync(dir).sort()) {
    const f = join(dir, d, 'log.jsonl');
    if (!existsSync(f)) continue;
    const s = spent(readFileSync(f, 'utf8'));
    usd += s.usd; n += s.requests;
    for (const k of KINDS) { sum[k].usd += s.by[k].usd; sum[k].requests += s.by[k].requests; }
    console.log(`| ${d} | ${s.usd.toFixed(3)} | ${s.requests} | ${KINDS.map((k) => cell(s.by[k])).join(' | ')} |`);
  }
  console.log(`| all | ${usd.toFixed(3)} | ${n} | ${KINDS.map((k) => `${cell(sum[k])} ${Math.round(100 * sum[k].usd / usd)}%`).join(' | ')} |`);
}
