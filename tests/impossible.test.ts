// IMPOSSIBLE.md lists what was tried and failed (and what was put down without trying), so that
// it is tried again when a model or a decision changes (docs/AMBITION-2026-12-08.ko.md). This
// keeps its form: five fields per entry, and a failed check that names a file that exists.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const text = readFileSync(`${root}IMPOSSIBLE.md`, 'utf8').replace(/\r\n/g, '\n');
const FIELDS = ['목표', '시도', '실패한 검사', '원인으로 본 것', '다시 할 때'];

const open = text.split(/^## /m).find((s) => s.startsWith('아직 못 넘은 것')) ?? '';
const entries = open.split(/^### /m).slice(1).map((s) => {
  const [title, ...lines] = s.split('\n');
  const fields = new Map<string, string>();
  for (const l of lines) {
    const m = /^- ([^:]+): (.+)$/.exec(l);
    if (m) fields.set(m[1], m[2]);
  }
  return { title: title.trim(), fields };
});

test('IMPOSSIBLE.md: every open entry has the five fields', () => {
  assert.ok(entries.length > 0, 'no entries under "아직 못 넘은 것"');
  for (const e of entries) {
    assert.deepEqual([...e.fields.keys()], FIELDS, e.title);
  }
});

test('IMPOSSIBLE.md: a failed check names a file in the repository, or says 없음', () => {
  for (const e of entries) {
    const check = e.fields.get('실패한 검사') ?? '';
    if (check === '없음') continue;
    const paths = [...check.matchAll(/`(?:node [^`]*?)?([\w./-]+\.(?:ts|md))[^`]*`/g)].map((m) => m[1]);
    assert.ok(paths.length > 0, `${e.title}: no file in backticks`);
    for (const p of paths) assert.ok(existsSync(`${root}${p}`), `${e.title}: ${p} does not exist`);
  }
});
