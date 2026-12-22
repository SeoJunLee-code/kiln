// Gate 1: from Enter in a window that is already open to the first picture, and to the first picture
// after a key had moved something. Each round is a new browser process; every sentence is typed into
// the one open page, in an order that changes by round.
//   node lab/sentence-make/measure.ts [--rounds 5] [--list FILE] [--shots DIR] [--json FILE]
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { make } from './make.ts';
import { PRACTICE } from './practice.ts';
import { serve } from './serve.ts';

const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const { chromium } = createRequire(import.meta.url)('playwright');
const list = opt('--list') ? readFileSync(opt('--list')!, 'utf8').trim().split('\n') : PRACTICE.map((p) => p.text), rounds = +(opt('--rounds') ?? 5), shots = opt('--shots');
const port = 4791, server = await serve(port);
interface Clock { picture: number; react: number; readMs: number; composeMs: number; openMs: number; drawMs: number; proofMs: number; win: boolean; lose: boolean; ok: boolean; tried: number }
const all: Clock[][] = list.map(() => []), boot: number[] = [], memory: number[] = [], first: number[] = [];
for (let r = 0; r < rounds; r++) {
  const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 1280, height: 800 } }), t0 = performance.now(), errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction('window.ready');
  boot.push(performance.now() - t0);
  await page.waitForTimeout(400);
  for (let k = 0; k < list.length; k++) {
    const i = (k * 5 + r * 7) % list.length, m = make(list[i]); // which keys it has is known before the clock starts
    await page.fill('#s', list[i]);
    await page.focus('#s');
    await page.keyboard.down('Enter');
    const two = m.game?.keys.some((x) => x.who === 2), names = (m.game?.keys[0]?.key ?? 'right').split(' ').reverse().map((x) => (two ? { up: 'w', down: 's', left: 'a', right: 'd' } : { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' } as Record<string, string>)[x]);
    for (const n of names.slice(0, 1).concat(names.slice(2, 3))) await page.keyboard.down(n);
    if (m.game) await page.waitForFunction('kilnSentence.clock.react > 0 && kilnSentence.clock.proofMs > 0', undefined, { timeout: 15000 }).catch(() => errors.push(`no answer to a key: ${list[i]}`));
    else await page.waitForFunction('kilnSentence.clock.picture > 0');
    const c = (await page.evaluate('({...kilnSentence.clock})')) as Clock;
    all[i].push(c);
    if (k === 0) first.push(Math.max(c.picture, c.react));
    for (const n of names) await page.keyboard.up(n);
    await page.keyboard.up('Enter');
    if (shots && r === 0) { await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/${i + 1}.png` }); }
  }
  memory.push(((await page.evaluate('performance.memory?.usedJSHeapSize ?? 0')) as number) / 1e6);
  await b.close();
  for (const e of errors) console.log(`E ${e}`);
}
server.close();
const max = (a: number[]): number => Math.max(...a), f = (v: number): string => v.toFixed(0);
console.log(`| # | first picture ms (worst of ${rounds}) | after a key ms | of it: read / compose / open / draw | proved ms | win, lose input | not understood |\n|---|---|---|---|---|---|---|`);
const rows = list.map((s, i) => { const c = all[i], m = make(s); return { n: i + 1, sentence: s, ok: !!m.game, picture: max(c.map((x) => x.picture)), react: max(c.map((x) => x.react)), parts: (['readMs', 'composeMs', 'openMs', 'drawMs'] as const).map((k) => max(c.map((x) => x[k]))), proof: max(c.map((x) => x.proofMs)), win: c.every((x) => x.win), lose: c.every((x) => x.lose), missed: m.missed }; });
for (const r of rows) console.log(`| ${r.n} | ${f(r.picture)} | ${r.ok ? f(r.react) : '-'} | ${r.parts.map((v) => v.toFixed(1)).join(' / ')} | ${r.ok ? f(r.proof) : '-'} | ${r.ok ? `${r.win ? 'yes' : 'NO'}, ${r.lose ? 'yes' : 'NO'}` : 'refused'} | ${r.missed.n}/${r.missed.of} |`);
const made = rows.filter((r) => r.ok), miss = rows.reduce((a, r) => a + r.missed.n, 0), of = rows.reduce((a, r) => a + r.missed.of, 0);
console.log(`\nslowest: first picture ${f(max(rows.map((r) => r.picture)))} ms, after a key ${f(max(made.map((r) => r.react)))} ms, proved ${f(max(made.map((r) => r.proof)))} ms; first sentence of a new window ${first.map(f).join(' ')} ms`);
console.log(`failed: over 100 ms ${made.filter((r) => Math.max(r.picture, r.react) > 100).length}, no winning input ${made.filter((r) => !r.win).length}, no losing input ${made.filter((r) => !r.lose).length}, refused ${rows.length - made.length}; not understood ${miss} of ${of} words (${((100 * miss) / of).toFixed(1)}%)`);
console.log(`window ready after ${boot.map(f).join(' ')} ms; page heap ${memory.map((m) => m.toFixed(0)).join(' ')} MB`);
if (opt('--json')) writeFileSync(opt('--json')!, `${JSON.stringify({ rounds, rows, boot, memory, first }, null, 1)}\n`);
