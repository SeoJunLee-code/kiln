#!/usr/bin/env node
// PreToolUse hook: only the model a file belongs to may change it (.claude/model-routes.json).
// The model is read from the transcript: the last assistant message records which model wrote it.
// Inside a subagent the subagent's own transcript is used. If the model cannot be found, an edit
// to a routed file is refused rather than let through.
// `node .claude/hooks/model-route.cjs --check` lists files under src/ and web/ that no route covers.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const routes = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude', 'model-routes.json'), 'utf8'));
const GROUPS = ['fable', 'opus'];

const norm = (p) => p.replace(/\\/g, '/');

function owner(rel) {
  for (const g of GROUPS) {
    for (const p of routes[g].paths) {
      if (p.endsWith('/') ? rel.startsWith(p) : rel === p) return g;
    }
  }
  return null;
}

function relOf(file, cwd) {
  const abs = path.resolve(cwd || ROOT, file);
  const rel = norm(path.relative(ROOT, abs));
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

if (process.argv[2] === '--check') {
  const missing = [];
  for (const dir of ['src', 'web']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      const rel = `${dir}/${f}`;
      if (fs.statSync(path.join(ROOT, rel)).isFile() && !owner(rel)) missing.push(rel);
    }
  }
  console.log(missing.length ? `unrouted:\n${missing.join('\n')}` : 'every file under src/ and web/ is routed');
  process.exit(missing.length ? 1 : 0);
}

function lastModel(file) {
  let text;
  try {
    const fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 4 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    text = buf.toString('utf8');
  } catch { return null; }
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"assistant"')) continue;
    try {
      const e = JSON.parse(lines[i]);
      const m = e.type === 'assistant' && e.message && e.message.model;
      if (m && m !== '<synthetic>') return m;
    } catch { /* first line of the window may be cut */ }
  }
  return null;
}

function transcriptFor(input) {
  const t = input.transcript_path;
  if (!t) return null;
  if (input.agent_id) {
    const sub = path.join(path.dirname(t), path.basename(t, '.jsonl'), 'subagents', `agent-${input.agent_id}.jsonl`);
    return fs.existsSync(sub) ? sub : null;
  }
  return t;
}

// Files a tool call would change. Bash is a best guess: a routed path named in a command that writes.
function targets(input) {
  const ti = input.tool_input || {};
  const cwd = input.cwd;
  if (input.tool_name === 'Bash' || input.tool_name === 'PowerShell') {
    const cmd = String(ti.command || '');
    const writes = /(^|[^<>&])>{1,2}(?!&)|\bsed\s+(-\w*\s+)*-i|\btee\b|\b(mv|cp|rm|truncate|patch)\b|\bgit\s+(apply|checkout|restore|mv|rm)\b|Set-Content|Out-File|Add-Content|Remove-Item|Move-Item|Copy-Item|writeFile/i;
    if (!writes.test(cmd)) return [];
    const hits = [];
    for (const g of GROUPS) {
      for (const p of routes[g].paths) {
        if (norm(cmd).includes(p)) hits.push(p);
      }
    }
    return hits;
  }
  const f = ti.file_path || ti.notebook_path;
  if (!f) return [];
  const rel = relOf(f, cwd);
  return rel ? [rel] : [];
}

function main(raw) {
  if (fs.existsSync(path.join(ROOT, '.claude', 'model-route.off'))) return;
  let input;
  try { input = JSON.parse(raw); } catch { return; }
  const owned = targets(input).map((rel) => [rel, owner(rel)]).filter(([, g]) => g);
  if (!owned.length) return;
  const model = lastModel(transcriptFor(input) || '') || '';
  const bad = owned.filter(([, g]) => !model.toLowerCase().includes(g));
  if (!bad.length) return;
  const lines = bad.map(([rel, g]) => `  ${rel} -> ${g} (${routes[g].why})`);
  process.stderr.write(
    `Kiln model routing: this session is running ${model || 'an unknown model'}, and these files belong to another model:\n` +
    `${lines.join('\n')}\n` +
    `Switch the session's model (or hand the change to a session on that model). Routes: .claude/model-routes.json\n`,
  );
  process.exit(2);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => main(raw));
