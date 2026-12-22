#!/usr/bin/env node
// PreToolUse hook on mcp__claude-code-remote__create_session: the hub may open a worker only
// when the worker was queued first in .claude/hub/workers.json (node scripts/hub.ts queue ...),
// fewer than `max` workers are active, and the call's model and effort match what was queued.
// Added 2026-12-16 after the hub opened 9 workers at once on one shared 5-hour limit.
// On success the entry becomes active. Exit 2 blocks the call and the message goes to the model.
'use strict';
const fs = require('fs');
const path = require('path');
const { MAX, decide } = require('./hub-rules.cjs');

const FILE = path.resolve(__dirname, '..', 'hub', 'workers.json');

let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  let call;
  try { call = JSON.parse(input); } catch { process.exit(0); }
  if (call.tool_name !== 'mcp__claude-code-remote__create_session') process.exit(0);
  const reg = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { max: MAX, workers: [] };
  const r = decide(reg, call.tool_input || {});
  if (!r.ok) { process.stderr.write(`hub-dispatch: ${r.why}\n`); process.exit(2); }
  fs.writeFileSync(FILE, JSON.stringify(r.reg, null, 2) + '\n');
  process.exit(0);
});
