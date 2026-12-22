// Which engine's answer a game was made with, kept from the one who judges it.
//   node lab/sentence-review/blind.ts hide LIST.json OUT KEY.json      LIST: [{ "request", "arm", "dir", "verdict": "ok"|"fail"|"none", "rounds"? }]
//        copies every game to OUT/NN in a random order, without what could tell the arm: the promise (CHECKS.md, SPEC.md), expect and
//        check lines, answers and logs. KEY.json says which is which: not opened until the labels are committed.
//   node lab/sentence-review/blind.ts count KEY.json LABELS.json       LABELS: [{ "game": "07", "label": "right"|"wrong"|"unknown", "why", "together"? }]
//        joins them and counts by arm. `together`, filled in after the key is open and only for a wrong game the engine passed: true when the
//        promise is wrong in the same way as the game (the request misread), false when the promise was right or loose and let it through.
import { randomInt } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [mode, a, b, c] = process.argv.slice(2), json = (f: string): any => JSON.parse(readFileSync(f, 'utf8'));
if (mode === 'hide' && c) {
  const list = json(a) as any[], order = list.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  mkdirSync(b, { recursive: true });
  const key = order.map((i, k) => {
    const game = String(k + 1).padStart(2, '0'), to = join(b, game);
    cpSync(list[i].dir, to, { recursive: true });
    const clean = (dir: string): void => { for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) { clean(p); continue; }
      if (/\.(md|txt|log|jsonl)$/i.test(f)) rmSync(p);
      else if (/\.(kiln|input)$/.test(f)) writeFileSync(p, readFileSync(p, 'utf8').split('\n').filter((l) => !/^\s*(expect\b|# *(check|judge)\b)/.test(l)).join('\n'));
    } };
    clean(to); writeFileSync(join(to, 'REQUEST.txt'), list[i].request + '\n');
    return { game, ...list[i] };
  });
  writeFileSync(c, JSON.stringify(key, null, 1) + '\n');
  console.log(`${key.length} games in ${b}; do not open ${c} before the labels are committed`);
} else if (mode === 'count' && b) {
  const key = json(a) as any[], labels = new Map((json(b) as any[]).map((l) => [l.game, l]));
  const none = key.filter((k) => !['right', 'wrong', 'unknown'].includes(labels.get(k.game)?.label)); if (none.length) { console.error(`no label: ${none.map((k) => k.game).join(' ')}`); process.exit(1); }
  console.log('| 팔 | 게임 | 옳음 | 틀림 | 모름 | 틀린데 ok(거짓 통과) | 그중 약속도 함께 틀림 | 옳은데 fail(거짓 불합격) | 틀린 것을 막음 | 옳고 ok | 평균 고친 횟수 |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const arm of [...new Set(key.map((k) => k.arm))].sort()) {
    const ks = key.filter((k) => k.arm === arm).map((k) => ({ ...k, ...labels.get(k.game) })), n = (f: (k: any) => boolean): number => ks.filter(f).length, passed = ks.filter((k) => k.label === 'wrong' && k.verdict === 'ok'), open = passed.filter((k) => typeof k.together !== 'boolean').length, rounds = ks.filter((k) => typeof k.rounds === 'number').map((k) => k.rounds);
    console.log(`| ${arm} | ${ks.length} | ${n((k) => k.label === 'right')} | ${n((k) => k.label === 'wrong')} | ${n((k) => k.label === 'unknown')} | **${passed.length}** | ${passed.filter((k) => k.together === true).length}${open ? ` (아직 안 본 것 ${open})` : ''} | ${n((k) => k.label === 'right' && k.verdict !== 'ok')} | ${n((k) => k.label === 'wrong' && k.verdict !== 'ok')} | ${n((k) => k.label === 'right' && k.verdict === 'ok')} | ${rounds.length ? (rounds.reduce((x, y) => x + y, 0) / rounds.length).toFixed(1) : ''} |`);
  }
} else { console.error('usage: blind.ts hide LIST.json OUT KEY.json | count KEY.json LABELS.json'); process.exit(2); }
