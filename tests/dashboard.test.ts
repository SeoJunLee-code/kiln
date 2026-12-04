// The maintainer dashboard's pure parts: how a pull request is sorted into a state, how check
// runs are counted, how the repo is read from a remote URL, and the Host check that stops DNS
// rebinding. Nothing here starts the server, calls `gh` or touches the network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, classify, hostAllowed, ORDER, parseRepo, tally, type Checks, type State } from '../scripts/dashboard.ts';

const green: Checks = { ok: 3, failed: 0, pending: 0 };
const pr = (patch: Partial<Parameters<typeof classify>[0]> = {}) => ({ draft: false, labels: [] as string[], checks: green, awaitingApproval: 0, ...patch });

test('classify: each state', () => {
  assert.equal(classify(pr({ draft: true })), 'draft');
  assert.equal(classify(pr({ awaitingApproval: 1 })), 'approve-ci');
  assert.equal(classify(pr({ checks: { ok: 2, failed: 1, pending: 0 } })), 'failing');
  assert.equal(classify(pr({ checks: { ok: 2, failed: 0, pending: 1 } })), 'running');
  assert.equal(classify(pr({ labels: ['needs-maintainer'] })), 'read-code');
  assert.equal(classify(pr()), 'ready');
  assert.equal(classify(pr({ labels: ['docs'] })), 'ready', 'other labels do not matter');
});

test('classify: zero check runs counts as running, not ready', () => {
  assert.equal(classify(pr({ checks: { ok: 0, failed: 0, pending: 0 } })), 'running');
  assert.equal(classify(pr({ checks: { ok: 0, failed: 0, pending: 0 }, labels: ['needs-maintainer'] })), 'running');
});

test('classify: priority', () => {
  const failing: Checks = { ok: 0, failed: 1, pending: 1 };
  assert.equal(classify(pr({ draft: true, awaitingApproval: 2, checks: failing, labels: ['needs-maintainer'] })), 'draft', 'draft beats awaitingApproval');
  assert.equal(classify(pr({ awaitingApproval: 1, checks: failing })), 'approve-ci', 'awaitingApproval beats failing');
  assert.equal(classify(pr({ checks: failing })), 'failing', 'failing beats running');
  assert.equal(classify(pr({ checks: { ok: 1, failed: 0, pending: 1 }, labels: ['needs-maintainer'] })), 'running', 'running beats read-code');
});

test('tally: success/neutral/skipped are ok, other conclusions failed, not completed is pending', () => {
  assert.deepEqual(tally([]), { ok: 0, failed: 0, pending: 0 });
  const runs = [
    { status: 'completed', conclusion: 'success' },
    { status: 'completed', conclusion: 'neutral' },
    { status: 'completed', conclusion: 'skipped' },
    { status: 'completed', conclusion: 'failure' },
    { status: 'completed', conclusion: 'cancelled' },
    { status: 'completed', conclusion: 'timed_out' },
    { status: 'completed', conclusion: 'action_required' },
    { status: 'completed', conclusion: null },
    { status: 'in_progress', conclusion: null },
    { status: 'queued', conclusion: null },
    { status: 'in_progress', conclusion: 'success' },
  ];
  assert.deepEqual(tally(runs), { ok: 3, failed: 5, pending: 3 });
});

test('parseRepo: https, ssh, .git, trailing slash; non-GitHub is null', () => {
  assert.equal(parseRepo('https://github.com/alice/kiln'), 'alice/kiln');
  assert.equal(parseRepo('https://github.com/alice/kiln.git'), 'alice/kiln');
  assert.equal(parseRepo('https://github.com/alice/kiln/'), 'alice/kiln');
  assert.equal(parseRepo('https://github.com/alice/kiln.git\n'), 'alice/kiln', 'git remote output ends in a newline');
  assert.equal(parseRepo('git@github.com:alice/kiln.git'), 'alice/kiln');
  assert.equal(parseRepo('git@github.com:alice/kiln'), 'alice/kiln');
  assert.equal(parseRepo('ssh://git@github.com/alice/my.repo.git'), 'alice/my.repo');
  assert.equal(parseRepo('https://gitlab.com/alice/kiln.git'), null);
  assert.equal(parseRepo('git@bitbucket.org:alice/kiln.git'), null);
  assert.equal(parseRepo('/home/alice/kiln'), null);
  assert.equal(parseRepo(''), null);
});

test('hostAllowed: only 127.0.0.1:PORT and localhost:PORT', () => {
  assert.equal(hostAllowed('127.0.0.1:4173', 4173), true);
  assert.equal(hostAllowed('localhost:4173', 4173), true);
  assert.equal(hostAllowed('127.0.0.1:4174', 4173), false, 'other port');
  assert.equal(hostAllowed('localhost:80', 4173), false);
  assert.equal(hostAllowed('127.0.0.1', 4173), false, 'no port');
  assert.equal(hostAllowed('evil.com:4173', 4173), false, 'other host');
  assert.equal(hostAllowed('127.0.0.1.evil.com:4173', 4173), false);
  assert.equal(hostAllowed('[::1]:4173', 4173), false);
  assert.equal(hostAllowed(undefined, 4173), false);
  assert.equal(hostAllowed('', 4173), false);
});

test('ORDER: every State once, approve-ci first', () => {
  const all: State[] = ['approve-ci', 'read-code', 'ready', 'failing', 'running', 'draft'];
  assert.equal(ORDER[0], 'approve-ci');
  assert.equal(ORDER.length, all.length);
  assert.equal(new Set(ORDER).size, ORDER.length);
  assert.deepEqual([...ORDER].sort(), [...all].sort());
});

test('ACTIONS: exactly approve-ci, merge, merge-anyway, close', () => {
  assert.deepEqual([...ACTIONS].sort(), ['approve-ci', 'close', 'merge', 'merge-anyway']);
});
