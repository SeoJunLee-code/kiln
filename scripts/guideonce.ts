// What one page of guide instead of several would have taken out of recorded first builds: the requests that asked only for what the core
// guide now holds, their money and seconds, and the characters read again by every request after. No model is called. An estimate: a request
// that is gone may have thought of something else too, and what a model does with the longer page is not known until it is run.
//   node scripts/guideonce.ts [LOG.jsonl …]      (default: every first build with Kiln under proof/ttvg, void ones left out)
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { guideText, topicText } from '../src/guide.ts';
import { priceOf, requests } from './agentcost.ts';

const TTVG = fileURLToPath(new URL('../proof/ttvg/', import.meta.url));
/** Topics the core answers, and the ones it answers for most (a 2D view's camera and order, a title screen to copy). */
const NOW = new Set(['script', 'ui', 'rules', 'SCREEN', 'schema']), MOST = new Set([...NOW, 'view', 'recipes/title']);
/** The core as it was in the record is told by its own answer. */
type Call = { id: string; topics?: string[]; core?: boolean };
type Out = { log: string; requests: number; guides: number; first: number; gone: number; usd: number; tokens: number; seconds: number; whole: number };
const text = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: { text?: string }) => b.text ?? '').join('') : '');

export function replay(log: string, held: Set<string>, name = ''): Out | undefined {
  const req = requests(log), at = new Map(req.map((r, i) => [r.id, i])), calls: Call[][] = req.map(() => []), size = new Map<string, number>(), began: number[] = [], ended: number[] = [], heard: string[] = [];
  let model = '', last = 0, start = NaN, first = -1;
  for (const l of log.split('\n')) {
    let j: any; try { j = JSON.parse(l); } catch { continue; }
    const t = Date.parse(j.timestamp ?? ''); if (!Number.isNaN(t)) { if (Number.isNaN(start)) start = t; }
    if (j.type === 'assistant') {
      model ||= j.message.model; const i = at.get(j.message.id); if (i === undefined) continue;
      began[i] ??= last || start; ended[i] = t;
      for (const b of j.message.content ?? []) if (b.type === 'tool_use') {
        const c = b.input ?? {}, guide = /kiln/.test(b.name) && c.cmd === 'guide', schema = /kiln/.test(b.name) && c.cmd === 'schema';
        calls[i].push({ id: b.id, ...(guide && c.topic === undefined ? { core: true } : guide ? { topics: String(c.topic).split(',') } : schema ? { topics: ['schema'] } : {}) });
        if (first < 0 && /kiln/.test(b.name) && c.cmd === 'apply') first = i;
      }
    } else if (j.type === 'user' && Array.isArray(j.message?.content)) for (const b of j.message.content) if (b.type === 'tool_result') { size.set(b.tool_use_id, text(b.content).length); heard.push(b.tool_use_id); }
    if (!Number.isNaN(t)) last = t;
  }
  const price = priceOf(model); if (!price || !req.length) return undefined;
  const now = guideText().length; let gone = 0, usd = 0, tokens = 0, seconds = 0;
  // Characters at 4 a token: written into the cache once (the 5 minute price), read by each request after.
  const chars = (n: number, i: number): void => { const k = n / 4; tokens += k; usd += (k * (price.input * 1.25 + price.read * Math.max(0, req.length - i - 2))) / 1e6; };
  calls.forEach((cs, i) => {
    for (const c of cs) if (c.core) chars((size.get(c.id) ?? 0) - now, i); else if (c.topics) {
      const n = size.get(c.id) ?? 0, len = (t: string): number => { try { return topicText(t).length; } catch { return 2400; } }, all = c.topics.reduce((a, t) => a + len(t), 0) || 1;
      chars(n * (c.topics.filter((t) => held.has(t)).reduce((a, t) => a + len(t), 0) / all), i);
    }
    if (cs.length && cs.every((c) => c.topics?.every((t) => held.has(t)))) { gone++; const r = req[i]; usd += (r.read * price.read + r.output * price.output) / 1e6; seconds += (ended[i] - began[i]) / 1000 || 0; }
  });
  const whole = req.reduce((a, r) => a + (r.input * price.input + r.write5m * price.input * 1.25 + r.write1h * price.input * 2 + r.read * price.read + r.output * price.output) / 1e6, 0);
  return { log: name, requests: req.length, guides: calls.filter((cs) => cs.some((c) => c.core || c.topics)).length, first: first + 1, gone, usd, tokens, seconds, whole };
}
const mid = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const given = process.argv.slice(2), logs = given.length ? given : (readdirSync(TTVG, { recursive: true }) as string[]).filter((f) => /kiln-\d+[\\/]build-0\.jsonl$/.test(f) && !/void/.test(f)).sort().map((f) => TTVG + f);
  for (const [says, held] of [['only script, ui, rules and schema', NOW], ['view and the title recipe too', MOST]] as const) {
    const all = logs.map((f) => replay(readFileSync(f, 'utf8'), held, f.replace(TTVG, '').replace(/[\\/]build-0\.jsonl$/, ''))).filter((r) => r !== undefined);
    console.log(`\n${says}\n| run | requests | that asked for guide | first game at | gone | s | tokens read | $ | of $ |\n|---|---|---|---|---|---|---|---|---|`);
    for (const r of all) console.log(`| ${r.log} | ${r.requests} | ${r.guides} | ${r.first} | ${r.gone} | ${r.seconds.toFixed(0)} | ${Math.round(r.tokens)} | ${r.usd.toFixed(3)} | ${r.whole.toFixed(3)} |`);
    console.log(`| middle of ${all.length} | ${mid(all.map((r) => r.requests))} | ${mid(all.map((r) => r.guides))} | ${mid(all.map((r) => r.first))} | ${mid(all.map((r) => r.gone))} | ${mid(all.map((r) => r.seconds)).toFixed(1)} | ${Math.round(mid(all.map((r) => r.tokens)))} | ${mid(all.map((r) => r.usd)).toFixed(3)} | ${mid(all.map((r) => r.whole)).toFixed(3)} |`);
  }
}
