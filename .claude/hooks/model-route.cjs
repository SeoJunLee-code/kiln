#!/usr/bin/env node
// PreToolUse hook: a model other than Opus may not change src/, backends/ or web/.
// The model is the one that wrote the last assistant message of the transcript (a subagent has its
// own); when it cannot be found the change is refused. A shell command is judged coarsely: one of
// the folders and something that writes in the same command. .claude/model-route.off pauses it.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const SHELL_DIR = /(^|[\s"'`=(/])(src|backends|web)(?=[/\s"'`;&|)]|$)/m;
const SHELL_WRITE = />|\b(rm|mv|cp|tee|touch|truncate|patch|install|ln|dd|rmdir|unlink)\b|\b(sed|perl)\b.*\s(-\w*i|--in-place)|\bgit\b.*\s(apply|am|checkout|restore|reset|stash|mv|rm)\b|writeFile|appendFile|(rm|unlink|rename|cp|copyFile)Sync|write_text|open\([^)]*,\s*['"][wa]|(Set|Add|Remove|Move|Copy)-(Content|Item)|Out-File/;

function writes(call) {
  const ti = call.tool_input || {}, file = ti.file_path || ti.notebook_path;
  if (file) return /^(src|backends|web)\//.test(path.relative(ROOT, path.resolve(call.cwd || ROOT, file)).replace(/\\/g, '/'));
  const cmd = String(ti.command || '').replace(/\d?>+\s*\/dev\/null|\d?>&\d/g, '');
  return SHELL_DIR.test(cmd) && SHELL_WRITE.test(cmd);
}

function lastModel(call) {
  let f = call.transcript_path || '';
  if (call.agent_id) f = path.join(f.replace(/\.jsonl$/, ''), 'subagents', `agent-${call.agent_id}.jsonl`);
  try { return fs.readFileSync(f).subarray(-4e6).toString().split('\n').filter((l) => l.includes('"assistant"')).map((l) => { try { return JSON.parse(l).message.model; } catch { return ''; } }).filter((m) => m && m !== '<synthetic>').pop() || ''; } catch { return ''; }
}

module.exports = { writes };
if (require.main === module) {
  const call = JSON.parse(fs.readFileSync(0, 'utf8'));
  if (fs.existsSync(path.join(ROOT, '.claude', 'model-route.off')) || !writes(call)) process.exit(0);
  const model = lastModel(call);
  if (/opus/i.test(model)) process.exit(0);
  process.stderr.write(`model-route: ${model || 'an unknown model'} may not change src/, backends/ or web/. Give the change to an Agent with model: opus.\n`);
  process.exit(2);
}
