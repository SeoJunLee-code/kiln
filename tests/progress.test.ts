// The public progress page is built from files in the repository and from numbers the GitHub
// API gives. This checks that it reads the real scoreboard and roadmap, that what a stranger
// can write (a gallery title) cannot put markup on the page, and how the outside numbers are
// counted. Nothing here calls `gh` or the network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isOutside, ladder, median, summarize, type Community } from '../scripts/community.ts';
import type { Entry } from '../scripts/gallery.ts';
import { TTVG_RUN, parityCounts, render, roadmapPhases, ttvgKpi } from '../scripts/progress.ts';

const read = (p: string) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const parity = read('docs/PARITY.md');
const roadmap = read('ROADMAP.md');

test('parityCounts: the summary sentence of docs/PARITY.md agrees with its edition table', () => {
  const c = parityCounts(parity);
  assert.match(c.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(c.rows > 0);
  assert.deepEqual(
    c.editions.map((e) => e.edition),
    ['all', 'Lite', 'Standard', '—'],
  );
  const sum = (k: 'full' | 'part' | 'works' | 'none' | 'number' | 'rows') => c.editions.reduce((n, e) => n + e[k], 0);
  const numbers = sum('number');
  assert.equal(c.rows, c.full + c.part + c.works + c.none + numbers, 'rows = full + part + works + none + number rows');
  assert.equal(sum('full'), c.full);
  assert.equal(sum('part'), c.part);
  assert.equal(sum('works'), c.works);
  assert.equal(sum('none'), c.none);
  assert.equal(sum('rows'), c.rows);
  for (const e of c.editions) assert.equal(e.rows, e.full + e.part + e.works + e.none + e.number, e.edition);
});

test('parityCounts: a summary in another form is an error, not a zero', () => {
  assert.throws(() => parityCounts('# Scoreboard\n\nNo counts here.\n'), /Counted on/);
});

test('roadmapPhases: ROADMAP.md has Now, Next and Later, each with steps', () => {
  const phases = roadmapPhases(roadmap);
  assert.deepEqual(
    phases.map((p) => p.key),
    ['Now', 'Next', 'Later'],
  );
  for (const p of phases) {
    assert.ok(p.steps.length > 0, p.heading);
    for (const s of p.steps) {
      assert.ok(s.title.length > 0, `${p.heading}: a step without a title`);
      assert.notEqual(s.title, 'Step', 'the header row is not a step');
      assert.ok(!/[*`]|\]\(/.test(s.title + s.detail + s.state), `markdown left in "${s.title}"`);
    }
  }
  const now = phases[0];
  assert.ok(now.steps.some((s) => s.done), 'at least one step in Now is done');
  for (const s of now.steps) assert.equal(s.done, /^done\b/i.test(s.state));
});

const counts = { date: '2026-12-04', rows: 10, full: 4, part: 3, works: 1, none: 1, editions: [{ edition: 'all', full: 4, part: 3, works: 1, none: 1, number: 1, rows: 10 }] };
const phases = [{ key: 'Now' as const, heading: 'Now', steps: [{ title: 'First step', detail: 'when it is done', state: 'done 2026-12-04', done: true }, { title: 'Second <step>', detail: 'later', state: '', done: false }] }];
const community: Community = {
  repo: 'someone/kiln',
  generated: '2026-12-04T00:00:00Z',
  stars: 321,
  forks: 45,
  people: 17,
  issues: 23,
  prs: 11,
  prsMerged: 7,
  prsOpen: 2,
  gamesPublished: 3,
  firstAnswerHours: 5.5,
  answered: 9,
  ladder: { tried: 30, wrote: 17, sent: 8, merged: 5, returned: 2 },
};
const evilGame: Entry = {
  title: '<script>alert(1)</script>',
  github: 'alice',
  repo: 'https://github.com/alice/dodge',
  url: 'https://alice.github.io/dodge/"><script>alert(2)</script>',
  description: 'Fun & <b>games</b>',
  edition: 'lite',
  added: '2026-12-04',
};

test('render: the numbers are on the page and a stranger’s text is escaped', () => {
  const html = render({ counts, phases, community, games: [evilGame], generated: '2026-12-04' });
  for (const want of ['<b>17</b><span>people from outside', '<b>7</b><span>outside pull requests merged', '<b>11</b><span>outside pull requests<', '<b>23</b><span>outside issues', '<b>3</b><span>games published', '5.5 h', 'Stars 321', 'forks 45', '10 features counted on 2026-12-04', '4 gated in full', '3 gated in part', '1 a number, not a status', '1 of 2 done', 'https://github.com/someone/kiln']) {
    assert.ok(html.includes(want), want);
  }
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'the title is escaped');
  assert.ok(html.includes('Fun &amp; &lt;b&gt;games&lt;/b&gt;'), 'the description is escaped');
  assert.ok(html.includes('Second &lt;step&gt;'), 'roadmap text is escaped');
  assert.ok(!/<script/i.test(html), 'no script tag anywhere');
  assert.ok(html.includes('href="https://alice.github.io/dodge/&quot;&gt;&lt;script&gt;alert(2)'), 'the link cannot close its attribute');
  assert.ok(!html.includes('could not be read'));
});

test('render: no community numbers, or an error, shows the fallback sentence', () => {
  const fallback = 'The numbers could not be read when this page was built.';
  const failed = render({ counts, phases, community: { ...community, error: 'gh: HTTP 502' }, games: [], generated: '2026-12-04' });
  assert.ok(failed.includes(fallback));
  assert.ok(!failed.includes('<span>people from outside'), 'no number cards');
  assert.ok(!failed.includes('gh: HTTP 502'), 'the error text is not shown');
  assert.ok(failed.includes('No game yet.'));
  const none = render({ counts, phases, community: null, games: [], generated: '2026-12-04' });
  assert.ok(none.includes(fallback));
  assert.ok(!/<script/i.test(none));
});

test('render: the real scoreboard and roadmap build a page', () => {
  const html = render({ counts: parityCounts(parity), phases: roadmapPhases(roadmap), community: null, games: [], generated: '2026-12-04' });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(!/<script/i.test(html));
  assert.ok(html.includes(`${parityCounts(parity).rows} features counted`));
});

// ---- community.ts ----

const item = (login: string, association: string, extra: Record<string, unknown> = {}, type = 'User') => ({ user: { login, type }, author_association: association, state: 'closed', ...extra });

test('community: only people from outside are counted', () => {
  const items = [
    item('ann', 'NONE'),
    item('ann', 'NONE', { pull_request: { merged_at: '2026-12-01T00:00:00Z' } }),
    item('Ann', 'CONTRIBUTOR', { pull_request: { merged_at: null }, state: 'open' }),
    item('ben', 'FIRST_TIME_CONTRIBUTOR', { pull_request: { merged_at: '2026-12-02T00:00:00Z' } }),
    item('cat', 'CONTRIBUTOR'),
    item('owner', 'OWNER'),
    item('owner', 'OWNER', { pull_request: { merged_at: '2026-12-02T00:00:00Z' } }),
    item('member', 'MEMBER', { pull_request: { merged_at: '2026-12-02T00:00:00Z' } }),
    item('collab', 'COLLABORATOR'),
    item('dependabot', 'NONE', { pull_request: { merged_at: '2026-12-02T00:00:00Z' } }, 'Bot'),
    item('renovate[bot]', 'CONTRIBUTOR', { pull_request: { merged_at: null } }),
  ];
  const c = summarize('o/r', items, { stargazers_count: 5, forks_count: 2 }, [3, 1, 2], 4, 'T');
  assert.deepEqual(c, {
    repo: 'o/r',
    generated: 'T',
    stars: 5,
    forks: 2,
    people: 3, // ann (any case), ben, cat
    issues: 2, // ann, cat
    prs: 3,
    prsMerged: 2,
    prsOpen: 1,
    gamesPublished: 4,
    firstAnswerHours: 2,
    answered: 3,
    ladder: { tried: 3, wrote: 3, sent: 2, merged: 2, returned: 0 },
  });
  assert.equal(isOutside(item('x', 'OWNER')), false);
  assert.equal(isOutside(item('x', 'NONE', {}, 'Bot')), false);
  assert.equal(isOutside(item('x', 'NONE')), true);
});

test('community: no items and no answers give zeros and null', () => {
  const c = summarize('o/r', [], {}, [], 0, 'T');
  assert.equal(c.people, 0);
  assert.equal(c.stars, 0);
  assert.equal(c.firstAnswerHours, null);
  assert.equal(summarize('o/r', [], {}, [1, 2.26], 0, 'T').firstAnswerHours, 1.6, 'rounded to a tenth');
});

test('median: odd, even and empty', () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([7]), 7);
  assert.equal(median([]), null);
  const xs = [3, 1, 2];
  median(xs);
  assert.deepEqual(xs, [3, 1, 2], 'the input is not sorted in place');
});

test('community: the ladder counts each outside person once per step, forks only at the first', () => {
  const at = (d: string) => `2026-12-${d}T00:00:00Z`;
  const outside = [
    item('ann', 'NONE', { created_at: at('01') }),
    item('ann', 'NONE', { created_at: at('02'), pull_request: { merged_at: at('03') } }),
    item('Ann', 'CONTRIBUTOR', { created_at: at('05') }), // after her first merge: came back
    item('ben', 'NONE', { created_at: at('02'), pull_request: { merged_at: at('04') } }),
    item('ben', 'NONE', { created_at: at('03') }), // before his merge: not a return
    item('cat', 'NONE', { created_at: at('01'), pull_request: { merged_at: null } }),
    item('dan', 'NONE', { created_at: at('01') }),
  ];
  assert.deepEqual(ladder(outside, ['eve', 'Dan', 'fay']), { tried: 6, wrote: 4, sent: 3, merged: 2, returned: 1 });
  assert.deepEqual(ladder([], []), { tried: 0, wrote: 0, sent: 0, merged: 0, returned: 0 });
});

test('progress page: the ladder shows each step with its share of the step before', () => {
  const html = render({ counts, phases, community, games: [], generated: '2026-12-04' });
  for (const want of ['<b>30</b> tried it', '<b>17</b> opened an issue or pull request <small>57% of the step before', '<b>8</b> sent a pull request', '<b>5</b> had a pull request merged', '<b>2</b> came back after a merge <small>40%']) assert.ok(html.includes(want), want);
  assert.ok(html.indexOf('tried it') < html.indexOf('came back'), 'in order');
});

// ---- key numbers (KPI) ----

test('render: the key numbers come first, with Time-to-Verified-Game from the committed series', () => {
  const t = ttvgKpi();
  assert.equal(t.cells.length, 6, 'three specs on two engines');
  const html = render({ counts, phases, community, games: [], generated: '2026-12-21', ttvg: t });
  const kpi = html.indexOf('id="kpi"');
  assert.ok(kpi > 0 && kpi < html.indexOf('Outside the project'), 'the key numbers are the first section');
  for (const r of t.ratios) assert.ok(html.includes(`<b>${r.ratio === null ? 'no verdict' : `${r.ratio.toFixed(2)}×`}</b><span>Time-to-Verified-Game ${r.spec}:`), r.spec);
  for (const want of ['<b>7 of 10</b><span>features a CI check guards', '<b>1 of 2</b><span>roadmap steps done', '<b>17</b><span>people from outside', `node scripts/ttvg.ts table ${TTVG_RUN.dir}`]) assert.ok(html.includes(want), want);
  // The table says what ttvg.ts says: one row per spec and engine.
  assert.equal((html.match(/<tr><td>S\d<\/td><td>(Kiln|Godot)<\/td>/g) ?? []).length, 6);
  assert.ok(!/<script/i.test(html));
  // Without the series (an old caller), the page still builds, without that table.
  assert.ok(!render({ counts, phases, community, games: [], generated: '2026-12-21' }).includes('Median time'));
});
