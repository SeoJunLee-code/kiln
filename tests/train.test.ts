import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { type Hub, cars, couple, gitIn, land } from '../scripts/train.ts';

/** A repository with main and three branches: a and b go together, c conflicts with a. */
function repo(): { dir: string; git: ReturnType<typeof gitIn>; head: Record<string, string> } {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-train-')), git = gitIn(dir), head: Record<string, string> = {};
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 't'); git('config', 'user.email', 't@example.com'); git('config', 'core.autocrlf', 'false'); git('config', 'commit.gpgsign', 'false');
  const put = (f: string, s: string, m: string): void => { writeFileSync(join(dir, f), s); git('add', '-A'); git('commit', '-q', '-m', m); };
  put('one', '1\n', 'start');
  for (const [b, f, s] of [['a', 'one', 'a\n'], ['b', 'two', 'b\n'], ['c', 'one', 'c\n']]) { git('checkout', '-q', '-b', b, 'main'); put(f, s, `work on ${b}`); put(`${b}2`, s, 'more'); head[b] = git('rev-parse', 'HEAD'); }
  git('checkout', '-q', 'main');
  return { dir, git, head };
}
/** GitHub as `land` sees it, squashing in the same repository. */
function github(git: ReturnType<typeof gitIn>, head: Record<number, string>, o: { ci?: boolean; twist?: (n: number) => void } = {}): Hub & { merged: number[] } {
  const merged: number[] = [];
  return {
    merged, passed: async () => o.ci ?? true, head: async (n) => head[n],
    main: async () => ({ commit: git('rev-parse', 'main'), tree: git('rev-parse', 'main^{tree}') }),
    merge: async (n, sha) => { assert.equal(sha, head[n]); git('checkout', '-q', 'main'); git('merge', '--squash', '-q', sha); git('commit', '-q', '-m', `#${n}`); merged.push(n); o.twist?.(n); },
  };
}

test('train: heads are squashed in order, a conflict is left out, and main lands on the very tree that was tested', async () => {
  const { dir, git, head } = repo();
  try {
    const t = couple(git, 'main', [{ number: 1, head: head.a, title: 'A\nTrain-PR: 9' }, { number: 3, head: head.c, title: 'C' }, { number: 2, head: head.b, title: 'B' }]);
    assert.deepEqual(t.out, [{ number: 3, why: 'conflicts in one' }]);
    git('branch', 'train', 'HEAD');
    const read = cars(git, 'train');
    assert.deepEqual(read, { base: git('rev-parse', 'main'), cars: t.cars });
    assert.deepEqual(read.cars.map((c) => [c.number, c.head]), [[1, head.a], [2, head.b]]);
    const base = { commit: read.base, tree: git('rev-parse', 'main^{tree}') }, heads = { 1: head.a, 2: head.b };
    const look = github(git, heads);
    assert.deepEqual([await land(look, base, read.cars, false), look.merged], [[], []]);
    assert.deepEqual(await land(github(git, heads), base, read.cars, true), [1, 2]);
    assert.equal(git('rev-parse', 'main^{tree}'), git('rev-parse', 'train^{tree}'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('train: nothing merges without CI, on a moved main or with a changed head; a tree that differs stops the rest', async () => {
  for (const how of ['ci', 'main', 'head', 'tree']) {
    const { dir, git, head } = repo();
    try {
      const { cars: list } = couple(git, 'main', [{ number: 1, head: head.a, title: 'A' }, { number: 2, head: head.b, title: 'B' }]);
      const base = { commit: git('rev-parse', 'main'), tree: git('rev-parse', 'main^{tree}') }, heads: Record<number, string> = { 1: head.a, 2: head.b };
      const slip = (): void => { git('checkout', '-q', 'main'); writeFileSync(join(dir, 'slip'), 'x'); git('add', '-A'); git('commit', '-q', '-m', 'slip'); };
      if (how === 'main') slip();
      if (how === 'head') heads[2] = head.c;
      const hub = github(git, heads, { ci: how !== 'ci', twist: how === 'tree' ? slip : undefined });
      await assert.rejects(land(hub, base, list, true), { ci: /CI has not passed/, main: /main has moved/, head: /#2 is at .*nothing merged/, tree: /^Error: STOP: after #1 main's tree/ }[how]);
      assert.deepEqual(hub.merged, how === 'tree' ? [1] : [], how);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});
