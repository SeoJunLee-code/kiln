#!/usr/bin/env node
// PreToolUse hook on file edits and shell commands: docs/GOAL.ko.md, the one goal document, changes only
// when the owner says so (2026-12-23). What would change it, this hook or its test is not refused but put
// to the owner ("ask"); a session where nobody can be asked is denied by Claude Code itself. Reading,
// searching, diffing and committing are not stopped. This reads words, it is not a sandbox: what it does
// not see (a script file, a patch, a switch of branch) is listed in tests/goallock.test.ts, whose fixed
// SHA-256 of the document is the second lock.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const LOCKED = ['docs/GOAL.ko.md', '.claude/hooks/goal-lock.cjs', 'tests/goallock.test.ts'];
const SETTINGS = '.claude/settings.json'; // where this hook is switched on
const NAMED = /GOAL\.ko\.md|goal-lock\.cjs|goallock\.test\.ts/i;
const slash = (p) => p.replace(/\\/g, '/');
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

/** The checkouts a path can be in: this one, and the worktree or clone that holds `from`. */
function roots(from) {
  const out = new Set([slash(real(ROOT))]);
  for (let d = from; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, LOCKED[0]))) out.add(slash(d));
    if (path.dirname(d) === d) return [...out];
  }
}

function globRe(g) {
  const one = g.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*+/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\{([^}]*)\}/g, (_, x) => `(${x.replace(/,/g, '|')})`);
  try { return new RegExp(`^${one}$`, 'i'); } catch { return /^$/; }
}

/** What a written path stands for: 'file' (a locked file), 'folder' (one that holds it, below the checkout), or null. */
function reach(word, cwd) {
  if (!word || /\n/.test(word)) return null;
  const abs = slash(path.resolve(cwd, slash(word))), low = abs.toLowerCase(), target = slash(real(abs)).toLowerCase();
  if (LOCKED.some((f) => low.endsWith(`/${f.toLowerCase()}`) || target.endsWith(`/${f.toLowerCase()}`))) return 'file';
  const re = /[*?[{]/.test(abs) && globRe(abs);
  for (const r of roots(cwd)) for (const f of LOCKED) {
    const full = `${r}/${f}`;
    if (re && re.test(full)) return 'file';
    if (abs.startsWith(`${r}/`) && full.toLowerCase().startsWith(`${low}/`)) return 'folder';
  }
  return null;
}

// Shell words with quotes taken off, operators and redirections. Not a whole shell.
function lex(s) {
  const toks = [];
  let i = 0, cur = null;
  const push = () => { if (cur !== null) { toks.push({ t: 'w', v: cur }); cur = null; } };
  while (i < s.length) {
    const c = s[i];
    if (c === "'") { const j = s.indexOf("'", i + 1), e = j < 0 ? s.length : j; cur = (cur ?? '') + s.slice(i + 1, e); i = e + 1; }
    else if (c === '"') {
      let v = ''; i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && '"\\$`\n'.includes(s[i + 1] ?? '')) { v += s[i + 1]; i += 2; } else v += s[i++]; }
      i++; cur = (cur ?? '') + v;
    } else if (c === '\\') { if (s[i + 1] !== '\n') cur = (cur ?? '') + (s[i + 1] ?? ''); i += 2; }
    else if (c === ' ' || c === '\t' || c === '\r') { push(); i++; }
    else if (c === '#' && cur === null) { while (i < s.length && s[i] !== '\n') i++; }
    else if (c === '>' || c === '<' || (c === '&' && s[i + 1] === '>')) {
      if (cur !== null && /^\d+$/.test(cur)) cur = null; else push();
      const m = /^(&>>|&>|>>|>\||>&|>|<<<|<&|<>|<)/.exec(s.slice(i))[0];
      toks.push({ t: 'r', v: m }); i += m.length;
    } else if (';&|\n()`'.includes(c)) {
      if (c === '(' && cur !== null && cur.endsWith('$')) cur = cur.slice(0, -1) || null;
      push();
      const m = /^(&&|\|\||;;|\|&|[;&|\n()`])/.exec(s.slice(i))[0];
      toks.push({ t: 'op', v: m }); i += m.length;
    } else { cur = (cur ?? '') + c; i++; }
  }
  push();
  return toks;
}

/** One entry per simple command: its words, the files it writes with `>`, and whether it reads a pipe. */
function commands(text) {
  const out = [], toks = lex(text);
  let c = { words: [], to: [], pipe: false };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'w') c.words.push(t.v);
    else if (t.t === 'r') { if (toks[i + 1]?.t === 'w') { i++; if (t.v.includes('>')) c.to.push(toks[i].v); } }
    else { out.push(c); c = { words: [], to: [], pipe: t.v === '|' || t.v === '|&' }; }
  }
  out.push(c);
  return out.filter((x) => x.words.length || x.to.length);
}

// Here-documents are text (a commit message, another file) unless a shell or an interpreter reads them.
function heredocs(cmd) {
  const lines = cmd.split('\n'), rest = [], shell = [], code = [];
  for (let i = 0; i < lines.length; i++) {
    const tags = [], head = lines[i];
    rest.push(head.replace(/(?<!<)<<(?!<)(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/g, (_, dash, q, tag) => { tags.push({ tag, dash }); return ''; }));
    for (const t of tags) {
      const body = [];
      while (++i < lines.length && (t.dash ? lines[i].replace(/^\t+/, '') : lines[i]) !== t.tag) body.push(lines[i]);
      if (/\b(bash|sh|zsh|dash)\b[^|;&]*<</.test(head)) shell.push(body.join('\n'));
      else if (/\b(node|deno|bun|python3?|ruby|perl)\b[^|;&]*<</.test(head)) code.push(body.join('\n'));
    }
  }
  return { rest: rest.join('\n'), shell, code };
}

const PREFIX = new Set(['sudo', 'env', 'command', 'nohup', 'time', 'exec', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '}', '!']);
// Commands that leave the files they name as they are. Any other command that names a locked file is asked about.
const READS = new Set(['cat', 'head', 'tail', 'less', 'more', 'bat', 'nl', 'tac', 'wc', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'cut', 'tr', 'uniq', 'diff', 'cmp', 'comm', 'od', 'xxd', 'hexdump', 'strings', 'base64',
  'ls', 'stat', 'file', 'du', 'tree', 'test', '[', '[[', 'echo', 'printf', 'basename', 'dirname', 'realpath', 'readlink', 'sha256sum', 'shasum', 'sha1sum', 'md5sum', 'cksum', 'jq', 'true', 'cd', 'pushd', 'read', 'export',
  'get-content', 'gc', 'type', 'select-string', 'get-childitem', 'dir', 'test-path', 'get-filehash', 'get-item', 'write-output', 'write-host', 'set-location']);
const INTERP = new Set(['node', 'deno', 'bun', 'python', 'python3', 'ruby', 'perl']);
const CODE_WRITES = /write|append|truncate|unlink|rename|remove|copy|replace|\bcpSync|\brm(Sync)?\b|\bmove\b|open\([^)]*,\s*(mode\s*=\s*)?['"][rbt]*[wax+]|>/i;
const codeWrites = (s) => NAMED.test(s) && CODE_WRITES.test(s);

/** Whether `name args` can change the locked files among `args`. */
function changes(name, args, cwd) {
  const at = (a) => reach(a, cwd) ?? (/^[\w-]+=/.test(a) ? reach(a.slice(a.indexOf('=') + 1), cwd) : null);
  const plain = args.filter((a) => !a.startsWith('-')), file = args.some((a) => at(a) === 'file'), folder = plain.some((a) => at(a) === 'folder');
  const holds = (a) => LOCKED.some((f) => path.basename(f).toLowerCase() === path.basename(slash(a)).toLowerCase());
  if (name === 'git') {
    let i = 0;
    while (i < args.length && args[i].startsWith('-')) i += /^-[Cc]$/.test(args[i]) ? 2 : 1;
    const sub = args[i], rest = args.slice(i + 1);
    if (sub === 'rm' || sub === 'mv') return (file || folder) && !rest.includes('--cached');
    if (sub === 'checkout') { // `git checkout -- FILE` puts back what the index has: an undo, not a change
      const cut = rest.indexOf('--'), before = (cut < 0 ? rest : rest.slice(0, cut)).filter((a) => !a.startsWith('-'));
      return (file || folder) && before.some((a) => !at(a));
    }
    if (sub === 'restore') return (file || folder) && rest.some((a) => /^(-s|--source)/.test(a));
    return false;
  }
  if (name === 'gh') return args[0] === 'api' && file && args.some((a) => /^(-X|--method|-f|-F|--field|--raw-field|--input)/.test(a)) && !args.some((a) => /^GET$/i.test(a));
  if (name === 'rm' || name === 'rmdir' || name === 'remove-item') return file || (folder && args.some((a) => /^-\w*r/i.test(a)));
  if (name === 'cp' || name === 'copy-item' || name === 'install' || name === 'rsync') {
    const t = args.findIndex((a) => /^(-t|--target-directory)$/.test(a)), to = t >= 0 ? args[t + 1] : plain[plain.length - 1], from = plain.filter((a) => a !== to);
    return at(to ?? '') === 'file' || (at(to ?? '') === 'folder' && from.some((a) => holds(a) && reach(path.join(to, path.basename(a)), cwd) === 'file'));
  }
  if (name === 'mv' || name === 'move-item') return file || plain.slice(0, -1).some((a) => at(a) === 'folder') || (folder && plain.slice(0, -1).some(holds));
  if (!file) return false;
  if (READS.has(name)) return false;
  if (name === 'sed') return args.some((a) => /^-[nErsuz]*i|^--in-place/.test(a));
  if (name === 'awk' || name === 'gawk') return args.includes('inplace');
  if (name === 'sort') return args.some((a) => /^(-o|--output)/.test(a));
  if (INTERP.has(name)) {
    if (name === 'perl' && args.some((a) => /^-\w*i/.test(a))) return true;
    if (args.some((a) => /^(-e|-p|-pe|-c|--eval|--print)$/.test(a))) return args.some((a) => CODE_WRITES.test(a));
    const script = slash(plain[0] ?? '');
    return !(args.includes('--test') || args.includes('--check') || /(^|\/)scripts\/[\w./-]+$/.test(script)); // the repository's own tools
  }
  return true;
}

/** Why a shell command is asked about, or null. */
function shell(text, cwd0) {
  const doc = heredocs(text);
  if (doc.code.some(codeWrites)) return 'a script on standard input that names a locked file and writes';
  for (const b of doc.shell) { const w = shell(b, cwd0); if (w) return w; }
  const vars = new Map();
  let cwd = cwd0, before = false;
  for (const c of commands(doc.rest)) {
    const fill = (w) => {
      const whole = /^\$\{?(\w+)\}?$/.exec(w);
      if (whole && vars.has(whole[1])) return vars.get(whole[1]);
      return [w.replace(/\$\{?(\w+)\}?/g, (m, v) => vars.get(v)?.[0] ?? m)];
    };
    // "$(...)" inside double quotes is one word here: look at what runs in it.
    for (const x of c.words) for (const m of x.matchAll(/\$\(([\s\S]*)\)|`([^`]*)`/g)) { const y = shell(m[1] ?? m[2], cwd); if (y) return y; }
    let w = c.words.flatMap(fill);
    for (const t of c.to.flatMap(fill)) if (reach(t, cwd) === 'file') return 'a redirection into a locked file';
    while (w.length && (PREFIX.has(w[0]) || /^[A-Za-z_]\w*=/.test(w[0]))) { const m = /^(\w+)=([\s\S]*)$/.exec(w[0]); if (m) vars.set(m[1], [m[2]]); w = w.slice(1); }
    if (!w.length) continue;
    if (w[0] === 'for' && w[2] === 'in') { vars.set(w[1], w.slice(3)); continue; }
    const name = path.basename(slash(w[0])).toLowerCase().replace(/\.exe$/, ''), args = w.slice(1), piped = c.pipe && before;
    if (name === 'cd' || name === 'pushd' || name === 'set-location') { if (args[0] && !/[$`]/.test(args[0])) cwd = path.resolve(cwd, args[0]); before = false; continue; }
    if (['bash', 'sh', 'zsh', 'dash', 'eval'].includes(name)) {
      const i = args.findIndex((a) => /^-\w*c$/.test(a)), y = shell(name === 'eval' ? args.join(' ') : i >= 0 ? args[i + 1] ?? '' : '', cwd);
      if (y) return y;
      if (name === 'eval' || i >= 0) continue;
    }
    const at = name === 'git' && args[0] === '-C' ? path.resolve(cwd, args[1] ?? '.') : cwd;
    if (INTERP.has(name) && args.some((a, i) => /^(-e|-p|-pe|-c|--eval|--print)$/.test(args[i - 1] ?? '') && codeWrites(a))) return `${name} code that names a locked file and writes`;
    if (changes(name, args, at)) return `${name} on a locked file`;
    // A list of files handed on: xargs, and find with -exec or -delete.
    const run = (xs) => { const i = xs.findIndex((a, k) => !a.startsWith('-') && !/^-[InPdLsEa]$/.test(xs[k - 1] ?? '')); return i < 0 ? null : [path.basename(xs[i]).toLowerCase(), xs.slice(i + 1)]; };
    if (name === 'xargs' && piped) { const r = run(args); if (r && changes(r[0], [...r[1], path.join(ROOT, LOCKED[0])], cwd)) return `xargs ${r[0]} on a list that holds a locked file`; }
    if (name === 'find') {
      const o = args.findIndex((a) => /^[-(!]/.test(a)), top = o < 0 ? args : args.slice(0, o), names = args.filter((_, i) => /^-i?name$/.test(args[i - 1] ?? ''));
      const over = (top.length ? top : ['.']).some((p) => reach(p, cwd) || roots(cwd).some((r) => `${r}/`.startsWith(`${slash(path.resolve(cwd, p))}/`)));
      before = over && (!names.length || names.some((n) => LOCKED.some((f) => globRe(n).test(path.basename(f)))));
      const e = args.findIndex((a) => /^-(exec|execdir|ok)$/.test(a));
      if (before && (args.includes('-delete') || (e >= 0 && changes(path.basename(args[e + 1] ?? '').toLowerCase(), [...args.slice(e + 2), path.join(ROOT, LOCKED[0])], cwd)))) return 'find that changes a locked file';
    } else before = piped || args.some((a) => reach(a, at) === 'file');
  }
  return null;
}

/** Why a tool call is put to the owner, or null. */
function asks(call) {
  const ti = call.tool_input || {}, cwd = path.resolve(call.cwd || ROOT);
  if (typeof ti.command === 'string') {
    const cmd = call.tool_name === 'PowerShell' ? slash(ti.command) : ti.command;
    try { return shell(cmd, cwd); } catch { return NAMED.test(cmd) ? 'a command that names a locked file and could not be read' : null; }
  }
  const file = ti.file_path || ti.notebook_path;
  if (!file || !['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(call.tool_name)) return null;
  if (reach(file, cwd) === 'file') return `${call.tool_name} of ${path.basename(file)}`;
  if (slash(path.resolve(cwd, file)).endsWith(`/${SETTINGS}`)) {
    const edits = ti.edits || [ti], off = edits.some((e) => /goal-lock/.test(e.old_string || '') && !/goal-lock/.test(e.new_string || ''));
    if (off || (typeof ti.content === 'string' && !/goal-lock/.test(ti.content))) return 'settings that switch this lock off';
  }
  return null;
}

module.exports = { asks, LOCKED };
if (require.main === module) {
  const why = asks(JSON.parse(fs.readFileSync(0, 'utf8')));
  if (why) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask',
    permissionDecisionReason: `목표 문서 잠금(goal-lock): ${why}. docs/GOAL.ko.md와 그 잠금을 고치려면 서준의 승인이 필요하다. 서준이 직접 정한 것이 아니면 거절한다.` } }));
}
