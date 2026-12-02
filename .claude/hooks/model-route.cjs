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

// A refused change is not lost: it goes to the queue in HANDOFF.md for the model that owns the file,
// with the exact tool call saved under .claude/handoff/ so that model can carry it out.
const HANDOFF = path.join(ROOT, 'HANDOFF.md');
const QUEUE = '## 모델 작업 대기열';

function enqueue(input, bad, model) {
  const crypto = require('crypto');
  const call = { tool_name: input.tool_name, tool_input: input.tool_input };
  const id = crypto.createHash('sha1').update(JSON.stringify(call)).digest('hex').slice(0, 8);
  const proposal = `.claude/handoff/${id}.json`;
  let doc = fs.existsSync(HANDOFF) ? fs.readFileSync(HANDOFF, 'utf8') : '# HANDOFF\n';
  if (doc.includes(proposal)) return proposal;
  fs.mkdirSync(path.join(ROOT, '.claude', 'handoff'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, proposal), JSON.stringify({ ...call, from: model || 'unknown', files: bad.map(([r]) => r) }, null, 2) + '\n');
  const day = new Date().toISOString().slice(0, 10);
  const entries = bad.map(([rel, g]) =>
    `- [ ] **${g}** · \`${rel}\` · ${day} ${model || 'unknown'}가 막힘 · 제안 \`${proposal}\` · 이유: (막힌 모델이 채울 것)`).join('\n');
  if (!doc.includes(QUEUE)) {
    const intro = `${QUEUE}\n\n담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.\n\n`;
    const at = doc.search(/^## /m);
    doc = at < 0 ? `${doc.trimEnd()}\n\n${intro}` : doc.slice(0, at) + intro + doc.slice(at);
  }
  const start = doc.indexOf(QUEUE);
  const next = doc.indexOf('\n## ', start + QUEUE.length);
  const end = next < 0 ? doc.length : next + 1;
  doc = doc.slice(0, end).trimEnd() + '\n' + entries + '\n\n' + doc.slice(end);
  fs.writeFileSync(HANDOFF, doc);
  return proposal;
}

// SessionStart: tell the model what is waiting for it.
function announce(input) {
  const model = String(input.model || '').toLowerCase();
  const g = GROUPS.find((x) => model.includes(x));
  if (!g || !fs.existsSync(HANDOFF)) return;
  const mine = fs.readFileSync(HANDOFF, 'utf8').split('\n').filter((l) => l.startsWith(`- [ ] **${g}**`));
  if (mine.length) {
    process.stdout.write(`Kiln: HANDOFF.md "${QUEUE.slice(3)}"에 이 모델(${g}) 담당 일이 ${mine.length}건 있다. 먼저 처리하고 끝난 줄과 제안 파일을 지운다.\n${mine.join('\n')}\n`);
  }
}

function main(raw) {
  if (fs.existsSync(path.join(ROOT, '.claude', 'model-route.off'))) return;
  let input;
  try { input = JSON.parse(raw); } catch { return; }
  if (input.hook_event_name === 'SessionStart') return announce(input);
  const owned = targets(input).map((rel) => [rel, owner(rel)]).filter(([, g]) => g);
  if (!owned.length) return;
  const model = lastModel(transcriptFor(input) || '') || '';
  const bad = owned.filter(([, g]) => !model.toLowerCase().includes(g));
  if (!bad.length) return;
  const lines = bad.map(([rel, g]) => `  ${rel} -> ${g} (${routes[g].why})`);
  // 2026-12-02 rule: delegate to a subagent of the owning model (Agent tool, effort high).
  // The queue entry is only the fallback for when no agent can run.
  const who = [...new Set(bad.map(([, g]) => g))].join(' or ');
  let proposal = '';
  let queued = '';
  try {
    proposal = enqueue(input, bad, model);
  } catch (e) {
    queued = `Saving the call failed (${e.message}).\n`;
  }
  queued += `Delegate this change: start an Agent subagent with model: ${who} and effort: high, give it the change in words` +
    `${proposal ? ` and the saved call at ${proposal}` : ''}, and let it make the edit. Its own transcript is the one the hook reads, so it passes. ` +
    `Afterwards delete the queue line and the proposal file in HANDOFF.md ("${QUEUE.slice(3)}"). ` +
    `If no agent can run, leave the line there for the owning model and carry on with other work.\n`;
  process.stderr.write(
    `Kiln model routing: this session is running ${model || 'an unknown model'}, and these files belong to another model:\n` +
    `${lines.join('\n')}\n${queued}Routes: .claude/model-routes.json\n`,
  );
  process.exit(2);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => main(raw));
