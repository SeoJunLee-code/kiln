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

if (require.main === module && process.argv[2] === '--check') {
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

const ROUTED = GROUPS.flatMap((g) => routes[g].paths);

// Routed paths a text names anywhere. The fallback when a command's targets cannot be read off it.
const named = (text) => ROUTED.filter((p) => norm(text).includes(p));

// The routed paths a written word stands for: the file itself, every routed path under a folder
// (`rm -r src`), or what a glob matches (`rm src/*.ts`).
function expand(word, cwd) {
  const rel = relOf(word, cwd);
  if (rel === null) return [];
  const wild = rel.search(/[*?[]/);
  if (wild >= 0) {
    const re = new RegExp('^' + rel.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\0/g, '.*') + '$');
    const pre = rel.slice(0, wild);
    return ROUTED.filter((p) => (p.endsWith('/') ? re.test(p.slice(0, -1)) || pre.startsWith(p) : re.test(p)));
  }
  const r = rel.replace(/\/$/, '');
  if (owner(r)) return [r];
  return ROUTED.filter((p) => r === '' || p.startsWith(r + '/'));
}

// Heredoc bodies are data (a commit message, the text `cat > FILE` writes); the redirection stays.
function stripHeredocs(cmd) {
  const lines = cmd.split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const tags = [];
    out.push(lines[i].replace(/(?<!<)<<(?!<)(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/g, (_, dash, q, tag) => { tags.push({ tag, dash }); return ''; }));
    for (const t of tags) {
      while (++i < lines.length && (t.dash ? lines[i].replace(/^\t+/, '') : lines[i]) !== t.tag);
    }
  }
  return out.join('\n');
}

// Shell words with quotes taken off, control operators and redirections. Not a whole shell:
// enough to tell which words a command writes. `$(` and backticks split, so what runs inside
// them is looked at as a command of its own.
function lex(s) {
  const toks = [];
  let i = 0, cur = null;
  const push = () => { if (cur !== null) { toks.push({ t: 'w', v: cur }); cur = null; } };
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      const j = s.indexOf("'", i + 1), e = j < 0 ? s.length : j;
      cur = (cur ?? '') + s.slice(i + 1, e); i = e + 1;
    } else if (c === '"') {
      let v = ''; i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && '"\\$`\n'.includes(s[i + 1] ?? '')) { v += s[i + 1]; i += 2; } else v += s[i++];
      }
      i++; cur = (cur ?? '') + v;
    } else if (c === '\\') {
      if (s[i + 1] !== '\n') cur = (cur ?? '') + (s[i + 1] ?? '');
      i += 2;
    } else if (c === ' ' || c === '\t' || c === '\r') {
      push(); i++;
    } else if (c === '#' && cur === null) {
      while (i < s.length && s[i] !== '\n') i++;
    } else if (c === '>' || c === '<' || (c === '&' && s[i + 1] === '>')) {
      if (cur !== null && /^\d+$/.test(cur)) cur = null; else push(); // `2>`: the number is the stream
      const m = /^(&>>|&>|>>|>\||>&|>|<<<|<&|<>|<)/.exec(s.slice(i))[0];
      toks.push({ t: 'r', v: m }); i += m.length;
    } else if (';&|\n()`'.includes(c)) {
      push();
      const m = /^(&&|\|\||;;|\|&|[;&|\n()`])/.exec(s.slice(i))[0];
      toks.push({ t: 'op', v: m }); i += m.length;
    } else {
      cur = (cur ?? '') + c; i++;
    }
  }
  push();
  return toks;
}

function simpleCommands(toks) {
  const cmds = [];
  let c = { words: [], redirs: [] };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'op') { if (c.words.length || c.redirs.length) cmds.push(c); c = { words: [], redirs: [] }; }
    else if (t.t === 'r') { const n = toks[i + 1]; if (n && n.t === 'w') { c.redirs.push({ op: t.v, to: n.v }); i++; } }
    else c.words.push(t.v);
  }
  if (c.words.length || c.redirs.length) cmds.push(c);
  return cmds;
}

// Operands of a command: words that are not options, skipping the value of each option in `valued`.
function operands(args, valued = []) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { out.push(...args.slice(i + 1)); break; }
    if (valued.includes(a)) { i++; continue; }
    if (a.startsWith('-') && a !== '-') continue;
    out.push(a);
  }
  return out;
}
const valueOf = (args, flags) => { const i = args.findIndex((a) => flags.includes(a)); return i >= 0 ? args[i + 1] : undefined; };

const PREFIX = new Set(['sudo', 'env', 'command', 'nohup', 'time', 'exec', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '}', '!']);
const WRITERS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'touch', 'truncate', 'mv', 'cp', 'install', 'ln', 'tee', 'dd', 'patch']);
const INLINE_WRITE = /writeFile|appendFile|createWriteStream|rmSync|unlinkSync|renameSync|copyFile|truncate|\.write_text|os\.remove|os\.unlink|shutil\.|open\s*\([^)]*,\s*['"][wa+]/;
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// Files a Bash command writes, as routed paths. A target with a variable in it, or a writer fed by
// xargs, cannot be read off the command, so then every routed path the command names counts (the
// old rule). Reading a file, naming one in a message or a heredoc, and `2>/dev/null` change nothing.
function bashTargets(cmd, cwd0) {
  const out = new Set();
  let whole = false;
  let cwd = cwd0 || ROOT;
  for (const c of simpleCommands(lex(stripHeredocs(cmd)))) {
    let here = cwd;
    const add = (w) => { if (w === undefined) return; if (/[$`]/.test(w)) { whole = true; return; } for (const r of expand(w, here)) out.add(r); };
    const own = () => { for (const p of named([...c.words, ...c.redirs.map((r) => r.to)].join(' '))) out.add(p); };
    for (const r of c.redirs) {
      if (['>', '>>', '>|', '&>', '&>>', '<>'].includes(r.op) && !/^\/dev\//.test(r.to)) add(r.to);
      else if (r.op === '>&' && !/^(\d+|-)$/.test(r.to)) add(r.to);
    }
    let w = c.words.slice();
    while (w.length && (PREFIX.has(w[0]) || /^[A-Za-z_]\w*=/.test(w[0]))) w.shift();
    if (!w.length) continue;
    const name = path.basename(w[0]), args = w.slice(1);
    if (name === 'cd') { if (args[0] && !/[$`]/.test(args[0])) cwd = path.resolve(cwd, args[0]); continue; }
    if (['rm', 'rmdir', 'unlink', 'shred', 'touch', 'tee'].includes(name)) operands(args).forEach(add);
    else if (name === 'truncate') operands(args, ['-s', '-r', '--size', '--reference']).forEach(add);
    else if (name === 'mv') { operands(args, ['-t', '-S', '--target-directory', '--suffix']).forEach(add); add(valueOf(args, ['-t', '--target-directory'])); }
    else if (['cp', 'install', 'ln'].includes(name)) {
      const ops = operands(args, ['-t', '-S', '-m', '-o', '-g', '--target-directory', '--suffix', '--mode']);
      const dir = valueOf(args, ['-t', '--target-directory']);
      if (dir !== undefined) ops.forEach((s) => add(path.join(dir, path.basename(s))));
      else if (ops.length >= 2) {
        const dest = ops[ops.length - 1], srcs = ops.slice(0, -1);
        // Into a folder, the copies are what change, not the folder's other files.
        if (dest.endsWith('/') || srcs.length > 1 || isDir(path.resolve(here, dest))) srcs.forEach((s) => add(path.join(dest, path.basename(s))));
        else add(dest);
      }
    } else if (name === 'sed' || name === 'perl') {
      if (!args.some((a) => a === '--in-place' || /^-[A-Za-z]*i/.test(a))) {
        if (name === 'perl' && INLINE_WRITE.test(args.join(' '))) own();
        continue;
      }
      const script = name === 'sed' ? ['-e', '-f', '--expression', '--file'] : ['-e', '-E'];
      const ops = operands(args, [...script, '-l', '-M', '-I', '--line-length']);
      (args.some((a) => script.includes(a)) ? ops : ops.slice(1)).forEach(add);
    } else if (name === 'dd') args.filter((a) => a.startsWith('of=')).forEach((a) => add(a.slice(3)));
    else if (name === 'git') {
      let i = 0;
      while (i < args.length && args[i].startsWith('-')) {
        if (args[i] === '-C' && args[i + 1] !== undefined) here = path.resolve(here, args[++i]);
        else if (args[i] === '-c') i++;
        i++;
      }
      const sub = args[i], rest = args.slice(i + 1);
      const dd = rest.indexOf('--');
      if (sub === 'checkout') {
        if (dd >= 0) rest.slice(dd + 1).forEach(add);
        else operands(rest, ['-b', '-B', '--orphan']).filter((a) => isFile(path.resolve(here, a))).forEach(add);
      } else if (sub === 'restore') operands(rest, ['-s', '--source']).forEach(add);
      else if (sub === 'rm' || sub === 'mv') operands(rest).forEach(add);
      else if (sub === 'apply' || sub === 'am') own();
    } else if (name === 'patch') own();
    else if (name === 'xargs') {
      const inner = operands(args, ['-I', '-n', '-P', '-d', '-L', '-s', '-E', '-a'])[0];
      if (inner && (WRITERS.has(path.basename(inner)) || ((inner === 'sed' || inner === 'perl') && args.some((a) => /^-[A-Za-z]*i/.test(a))))) whole = true;
    } else if (name === 'find') {
      const e = args.findIndex((a) => a === '-exec' || a === '-execdir');
      if (args.includes('-delete') || (e >= 0 && (WRITERS.has(path.basename(args[e + 1] || '')) || /^-[A-Za-z]*i/.test(args[e + 2] || '')))) own();
    } else if (['bash', 'sh', 'zsh', 'dash'].includes(name)) {
      const i = args.indexOf('-c');
      if (i >= 0 && args[i + 1] !== undefined) bashTargets(args[i + 1], here).forEach((p) => out.add(p));
    } else if (['node', 'deno', 'bun', 'python', 'python3', 'ruby'].includes(name)) {
      if (INLINE_WRITE.test(args.join(' '))) own();
    }
  }
  if (whole) for (const p of named(cmd)) out.add(p);
  return [...out];
}

// Files a tool call would change. Bash: what bashTargets reads off the command. PowerShell keeps
// the coarse rule: a routed path named in a command that looks like it writes.
function targets(input) {
  const ti = input.tool_input || {};
  const cwd = input.cwd;
  if (input.tool_name === 'Bash') return bashTargets(String(ti.command || ''), cwd);
  if (input.tool_name === 'PowerShell') {
    const cmd = String(ti.command || '');
    const writes = /(^|[^<>&])>{1,2}(?!&)|\b(mv|cp|rm)\b|\bgit\s+(apply|checkout|restore|mv|rm)\b|Set-Content|Out-File|Add-Content|Remove-Item|Move-Item|Copy-Item|writeFile/i;
    return writes.test(cmd) ? named(cmd) : [];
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

module.exports = { targets, bashTargets, owner };

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => main(raw));
}
