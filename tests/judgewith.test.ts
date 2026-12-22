// The judge command's message and how it reads the reply. The model is not called here.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { packetText } from '../scripts/autojudge.ts';
import { answerFrom, blind, message, readPacket } from '../scripts/judgewith.ts';

const CHECKS = [{ n: 1, do: 'Start.', see: 'A menu.' }, { n: 2, do: 'Press Enter.', see: 'Level 1.' }];
const KILN = packetText({ id: 'H3-kiln-1', spec: 'H3' }, CHECKS, [
  { file: 'menu@0.png', what: 'scene `menu.kiln` at tick 0, untouched' },
  { file: 'level1@75.png', what: 'scene `level1.kiln` at tick 75, replaying the input its agent saved' },
]);
const GODOT = packetText({ id: 'H3-godot-mcp-2', spec: 'H3' }, CHECKS, [{ file: 'godot00000060.png', what: 'the game 1 s after it started, with no key pressed' }]);

test('judgewith: reads the pictures and checks autojudge wrote', () => {
  const p = readPacket(KILN);
  assert.deepEqual(p.pictures.map((x) => x.file), ['menu@0.png', 'level1@75.png']);
  assert.match(p.intro, /^# Judge H3-kiln-1/);
  assert.match(p.checks, /^## Checks[\s\S]*\| 2 \| Press Enter\. \| Level 1\. \|/);
  assert.throws(() => readPacket('# nothing'), /K003/);
});

test('judgewith: the judge is not told which engine made the game', () => {
  for (const md of [KILN, GODOT]) {
    const words = message('x', md, () => Buffer.from('png')).filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n');
    assert.doesNotMatch(words, /kiln|godot|H3-|\.png/i);
    assert.match(words, /^# Judge this game from its pictures/);
    assert.match(words, /`unsure` whenever the pictures do not/);
    assert.match(words, /^Reply with one JSON object first: \{"1":"pass","2":"unsure",\.\.\.\}\. After it, one line for each `pass` or `fail`/m);
  }
  assert.equal(blind(readPacket(KILN)).pictures[1].what, 'scene `level1` at tick 75, replaying the input its agent saved');
});

test('judgewith: each picture follows its line, read from the packet folder', () => {
  const seen: string[] = [];
  const m = message('DIR', KILN, (f) => { seen.push(f.replace(/\\/g, '/')); return Buffer.from('abc'); });
  assert.deepEqual(seen, ['DIR/menu@0.png', 'DIR/level1@75.png']);
  assert.deepEqual(m.map((b) => b.type), ['text', 'text', 'image', 'text', 'image', 'text']);
  assert.equal((m[1] as { text: string }).text, 'picture 1: scene `menu` at tick 0, untouched');
  assert.equal((m[2] as { source: { data: string } }).source.data, Buffer.from('abc').toString('base64'));
});

test('judgewith: the reply\'s first JSON object, or {} when there is none', () => {
  const log = (result: string) => ['{"type":"system","subtype":"init"}', JSON.stringify({ type: 'result', result, total_cost_usd: 0.0123 })].join('\n');
  assert.deepEqual(answerFrom(log('Picture 1 is a menu.\n{"1": "pass", "2":"unsure"}')), { reply: 'Picture 1 is a menu.\n{"1": "pass", "2":"unsure"}', json: '{"1":"pass","2":"unsure"}', usd: 0.0123 });
  assert.equal(answerFrom(log('I cannot tell.')).json, '{}');
  assert.equal(answerFrom(log('{1: pass}')).json, '{}');
  assert.equal(answerFrom('').json, '{}');
});

test('judgewith: the effort is always said, and kept beside the answer', { skip: process.platform === 'win32' && 'the stand-in for claude is a #! script' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-judgewith-')), fake = join(dir, 'claude');
  writeFileSync(join(dir, 'PACKET.md'), '# Judge x\n\n## Pictures\n\n## Checks\n');
  writeFileSync(fake, `#!${process.execPath}\nconst a = process.argv; console.log(JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0, result: '{"1":"pass"} ' + a[a.indexOf('--effort') + 1] }))\n`);
  chmodSync(fake, 0o755);
  for (const [more, want] of [[[], 'high'], [['--model', 'claude-sonnet-5-6', '--effort', 'medium'], 'medium']] as const) {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/judgewith.ts', import.meta.url)), '--claude', fake, ...more, dir], { encoding: 'utf8' });
    const a = JSON.parse(readFileSync(join(dir, 'answer.json'), 'utf8'));
    assert.deepEqual([r.stdout.trim(), a.effort, a.reply, a.valid], ['{"1":"pass"}', want, `{"1":"pass"} ${want}`, true]);
  }
});
