#!/usr/bin/env node
// PreToolUse hook on Read, Grep and shell commands: no session opens a sealed spec
// (proof/compare/sealed/S*.md). A worker that has read one can no longer be measured on it, and a
// written rule did not hold (2026-12-21: a prompt told #329's worker to open three of them).
// Refused: what puts a spec's text in front of the session. Not refused: the runners that hand a
// spec to a judge or a build (scripts/ttvg.ts, scripts/c1pilot.ts), the hash check, listing or
// hashing the files, naming them in a commit message, a search or a here-document of plain text.
// Searches of a folder above are covered by .ignore for ripgrep, and here for grep -r, git grep and
// a glob that switches .ignore off. This reads words, it is not a sandbox: what it cannot see
// (a script file that opens a spec, a path put together at run time, copies in old run folders)
// is listed in tests/sealedhook.test.ts.
// The copies of S1, S2 and S4 in proof/ttvg/**/run/SPEC.md are left open on purpose: those specs have
// been used in public and the TTVG judging reads them.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const DIR = 'proof/compare/sealed';
const SPECS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${DIR}/S${n}.md`);
const slash = (p) => p.replace(/\\/g, '/');

// A spec, or the whole folder, written out anywhere in a text; its README and hash list are open.
const TEXT = /compare[\\/]+sealed(?![\\/]+(README|SEAL|\.git))|sealed[\\/]+S\d+\.md/i;
// The same inside code, where the path may be in pieces: join('sealed', 'S1.md').
const inCode = (s) => TEXT.test(s) || (/\bsealed\b/i.test(s) && /\bS\d|\.md\b|readdir|glob/.test(s));

/** A glob as a regular expression over a path; `cross`: `*` also matches a slash (git pathspecs). */
function globRe(g, cross) {
  let out = '', depth = 0;
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') { if (g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; out += '(.*/)?'; } else out += '.*'; } else out += cross ? '.*' : '[^/]*'; }
    else if (c === '?') out += '[^/]';
    else if (c === '[' && g.indexOf(']', i + 1) > 0) { const e = g.indexOf(']', i + 1); out += `[${g.slice(i + 1, e).replace(/^!/, '^')}]`; i = e; }
    else if (c === '{') { depth++; out += '('; }
    else if (c === '}' && depth) { depth--; out += ')'; }
    else if (c === ',' && depth) out += '|';
    else out += c.replace(/[.+^${}()|\\[\]]/g, '\\$&');
  }
  try { return new RegExp(`^${out}$`, 'i'); } catch { return /^$/; }
}

/** The checkouts a path can be in: this one, and the worktree or clone that holds `from`. */
function roots(from) {
  const out = new Set([slash(ROOT)]);
  for (let d = from; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, DIR))) out.add(slash(d));
    if (path.dirname(d) === d) return [...out];
  }
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } }; // a glob, or not there: as written

/** What a written path stands for: 'spec' (a spec, or the folder of them), 'above' (a folder that holds it), or null. */
function reach(word, cwd, cross) {
  if (TEXT.test(word)) return 'spec';
  const abs = slash(real(path.resolve(cwd, word)));
  const wild = /[*?[{]/.test(abs), re = wild && globRe(abs, cross);
  const same = (p) => (wild ? re.test(p) : p.toLowerCase() === abs.toLowerCase());
  let above = null;
  for (const r of roots(cwd)) {
    if ([...SPECS, ...(wild ? [] : [DIR])].some((s) => same(`${r}/${s}`))) return 'spec';
    if ([`${r}/${DIR}`, `${r}/proof/compare`, `${r}/proof`].some(same) || same(r) || r.startsWith(`${abs.replace(/\/$/, '')}/`)) above = 'above';
  }
  return above;
}

/** Whether a list of file globs lets a spec through; the last glob that matches decides, as in ripgrep. */
function globsLet(globs, none = true) {
  let let_ = globs.every((g) => g.startsWith('!')) ? none : false;
  for (const g of globs) {
    const neg = g.startsWith('!'), pat = neg ? g.slice(1) : g;
    if (globRe(pat.includes('/') ? `**/${pat.replace(/^\//, '')}` : pat).test(pat.includes('/') ? SPECS[0] : 'S1.md')) let_ = !neg;
  }
  return let_;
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
      if (c === '(' && cur !== null && cur.endsWith('$')) { cur = cur.slice(0, -1) || null; push(); toks.push({ t: 'op', v: '$(' }); i++; continue; }
      push();
      const m = /^(&&|\|\||;;|\|&|[;&|\n()`])/.exec(s.slice(i))[0];
      toks.push({ t: 'op', v: m }); i += m.length;
    } else { cur = (cur ?? '') + c; i++; }
  }
  push();
  return toks;
}

// One entry per simple command: its words, the files it reads with `<`, and whether its output becomes another's words.
function commands(text) {
  const out = [];
  let c = { words: [], from: [], sub: false }, depth = [], tick = false;
  const end = () => { if (c.words.length || c.from.length) out.push(c); c = { words: [], from: [], sub: tick || depth.includes('$(') }; };
  const toks = lex(text);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'w') c.words.push(t.v);
    else if (t.t === 'r') { if (toks[i + 1]?.t === 'w') { i++; if (t.v === '<' || t.v === '<>') c.from.push(toks[i].v); } }
    else {
      if (t.v === '(' || t.v === '$(') depth.push(t.v); else if (t.v === ')') depth.pop(); else if (t.v === '`') tick = !tick;
      end(); c.pipe = t.v === '|' || t.v === '|&';
    }
  }
  end();
  return out;
}

// Here-documents are text (a commit message, a file being written) unless a shell or an interpreter reads them.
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
// Commands that name a file without showing what is in it.
const NAMES = new Set(['ls', 'stat', 'wc', 'sha256sum', 'shasum', 'sha1sum', 'md5sum', 'cksum', 'test', '[', '[[', 'du', 'file', 'echo', 'printf', 'tree', 'basename', 'dirname',
  'realpath', 'readlink', 'mkdir', 'rm', 'touch', 'chmod', 'true', 'get-childitem', 'test-path', 'get-filehash', 'get-item', 'write-output', 'write-host']);
const LISTS = new Set(['ls', 'echo', 'printf', 'find', 'tree', 'realpath', 'git', 'get-childitem']);
const GIT_NAMES = new Set(['add', 'status', 'commit', 'ls-files', 'ls-tree', 'hash-object', 'check-ignore', 'check-attr', 'rev-parse', 'rev-list', 'rm', 'mv', 'checkout', 'restore', 'fetch', 'push', 'branch', 'merge', 'tag', 'reset', 'stash']);
const INTERP = new Set(['node', 'deno', 'bun', 'python', 'python3', 'ruby', 'perl']);
const COUNTS = /^(-[A-Za-z]*[lLcq][A-Za-z]*|--(files-with(out)?-match(es)?|count|quiet|files|name-only))$/;

// Options and operands of a search: the pattern is words to look for, not a file.
function search(args) {
  const valued = /^(-[ABCmdgteEf]|--(regexp|file|glob|iglob|type|max-count|context|after-context|before-context|max-depth|threads))$/;
  const s = { quiet: false, recurse: false, ignoreOff: false, globs: [], skip: [], files: [], paths: [] };
  let pattern = false, only = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i], v = () => (a.includes('=') ? a.slice(a.indexOf('=') + 1) : args[++i] ?? '');
    if (only || !a.startsWith('-') || a === '-') { if (pattern) s.paths.push(a); else pattern = true; continue; }
    if (a === '--') { only = true; continue; }
    if (COUNTS.test(a)) s.quiet = true;
    if (/^(-[A-Za-z]*[rR][A-Za-z]*|--(dereference-)?recursive)$/.test(a)) s.recurse = true;
    if (/^(-[A-Za-z]*u[A-Za-z]*|--no-ignore.*|--unrestricted)$/.test(a)) s.ignoreOff = true;
    if (/^--include/.test(a)) s.globs.push(v());
    else if (/^--exclude-dir/.test(a)) s.skip.push(v());
    else if (/^--exclude/.test(a)) s.globs.push(`!${v()}`);
    else if (/^(-g|--i?glob(=.*)?)$/.test(a)) s.globs.push(v());
    else if (/^-g./.test(a)) s.globs.push(a.slice(2));
    else if (/^(-f|--file(=.*)?)$/.test(a)) { s.files.push(v()); pattern = true; }
    else if (/^(-[A-Za-z]*e|--regexp(=.*)?)$/.test(a)) { v(); pattern = true; }
    else if (valued.test(a)) i++;
  }
  return s;
}

/** Why a shell command may not run, or null. */
function shell(text, cwd0) {
  const doc = heredocs(text);
  for (const b of doc.code) if (inCode(b)) return 'a script on standard input that opens a sealed spec';
  for (const b of doc.shell) { const w = shell(b, cwd0); if (w) return w; }
  const cs = commands(doc.rest);
  let cwd = cwd0, listed = null, listedIn = false, feeds = false;
  for (let k = 0; k < cs.length; k++) {
    const c = cs[k];
    let w = c.words.slice(), at = cwd;
    // "$(cat FILE)" inside double quotes is one word here: look at what runs in it.
    for (const x of w) for (const m of x.matchAll(/\$\(([\s\S]*)\)|`([^`]*)`/g)) { const y = shell(m[1] ?? m[2], cwd); if (y) return y; }
    while (w.length && (PREFIX.has(w[0]) || /^[A-Za-z_]\w*=/.test(w[0]))) { if (/^\w+=/.test(w[0]) && reach(w[0].slice(w[0].indexOf('=') + 1), cwd) === 'spec') return 'a variable that holds a sealed spec\'s path'; w.shift(); }
    const name = path.basename(slash(w[0] ?? '')).toLowerCase().replace(/\.exe$/, ''), args = w.slice(1);
    const spec = (xs, cross) => xs.find((a) => [a, a.slice(a.indexOf('=') + 1), a.slice(a.indexOf(':') + 1)].some((p) => p && reach(p, at, cross) === 'spec'));
    if (name === 'cd' || name === 'pushd' || name === 'set-location') { if (args[0] && !/[$`]/.test(args[0])) cwd = path.resolve(cwd, args[0]); continue; }
    if (['bash', 'sh', 'zsh', 'dash', 'eval'].includes(name)) {
      const i = args.findIndex((a) => /^-\w*c$/.test(a)), inner = name === 'eval' ? args.join(' ') : i >= 0 ? args[i + 1] : '';
      const y = inner && shell(inner, cwd); if (y) return y;
    }
    if (name === 'xargs' || name === 'parallel') {
      const s = args.findIndex((a, i) => !a.startsWith('-') && !/^-[InPdLsEa]$/.test(args[i - 1] ?? '')), run = path.basename(args[s] ?? 'echo');
      if (!NAMES.has(run) && !(/^(e|f)?grep$|^rg$/.test(run) && args.slice(s + 1).some((a) => COUNTS.test(a)))) feeds = true;
    } else if (name === 'read') feeds = true;
    if (/^(e|f|z)?grep$|^rg$|^ag$/.test(name)) {
      const s = search(args);
      if (c.pipe && listed === 'above') listed = null; // a list cut down by a pattern: taken as looked at
      if (s.quiet) continue;
      if (spec([...s.paths, ...s.files, ...c.from])) return `${name} on a sealed spec`;
      const rg = name === 'rg' || name === 'ag';
      const paths = s.paths.length ? s.paths : c.pipe ? [] : ['.'];
      const opens = rg ? s.ignoreOff ? globsLet(s.globs) : globsLet(s.globs, false) : s.recurse && globsLet(s.globs) && !s.skip.some((d) => ['sealed', 'compare', 'proof'].some((n) => globRe(d.replace(/\/$/, '')).test(n)));
      if (opens && paths.some((p) => reach(p, at) === 'above')) return `${name} over a folder that holds the sealed specs. ${rg ? "Add -g '!S[0-9].md'" : 'Add --exclude-dir=sealed, or use rg'}`;
      continue;
    }
    if (name === 'git') {
      let i = 0;
      while (i < args.length && args[i].startsWith('-')) { if (args[i] === '-C') at = path.resolve(at, args[++i] ?? '.'); else if (args[i] === '-c') i++; i++; }
      const sub = args[i], rest = args.slice(i + 1);
      if (sub === 'grep') {
        const s = search(rest), out = s.paths.filter((p) => /^:(!|\^|\(exclude\))/.test(p)), into = s.paths.filter((p) => !out.includes(p));
        if (s.quiet || out.some((p) => /sealed|compare|proof/.test(p))) continue;
        if ((into.length ? into : ['.']).some((p) => reach(p, at, true))) return "git grep over the sealed specs. Add ':!proof/compare/sealed' after --";
        continue;
      }
      const shows = !GIT_NAMES.has(sub) && !(sub === 'log' && !rest.some((a) => /^(-p|-u|--patch|-L.*|-G.*)$/.test(a))) && !rest.some((a) => /^--(stat|shortstat|numstat|name-only|name-status|summary|quiet)$/.test(a));
      if (spec(rest, true)) { if (shows) return `git ${sub} of a sealed spec`; if (/^ls-/.test(sub)) { listed = 'spec'; listedIn ||= c.sub; } }
      else if (sub === 'ls-files' && !rest.some((a) => !a.startsWith('-'))) listed = 'above';
      continue;
    }
    if (name === 'find') {
      const e = args.findIndex((a) => /^-(exec|execdir|ok)$/.test(a)), o = args.findIndex((a) => /^[-(!]/.test(a));
      const top = (o < 0 ? args : args.slice(0, o)).map((p) => reach(p, at)), not = (i) => /^(-not|!)$/.test(args[i - 2] ?? '');
      const names = args.flatMap((a, i) => (/^-i?name$/.test(args[i - 1] ?? '') ? [`${not(i) ? '!' : ''}${a}`] : []));
      const skips = args.some((a, i) => /sealed|compare|proof/.test(a) && (not(i) || args.includes('-prune'))) || /^[0-2]$/.test(args[args.indexOf('-maxdepth') + 1]);
      if ((top.some(Boolean) || !top.length) && !skips && globsLet(names)) {
        if (e >= 0 && !NAMES.has(path.basename(args[e + 1] ?? '')) && !args.slice(e + 2).some((a) => COUNTS.test(a))) return "find -exec over the sealed specs. Add -not -path '*/sealed/*'";
        listed = top.includes('spec') || args.some((a) => /sealed|S\d/.test(a)) ? 'spec' : 'above'; listedIn ||= c.sub;
      }
      continue;
    }
    if (INTERP.has(name)) {
      const at0 = args.findIndex((a) => /^(-e|-p|-pe|-c|--eval|--print)$/.test(a));
      if (at0 >= 0) { if (args.some(inCode) || (/sealed$/.test(slash(cwd)) && args.some((a) => /S\d+\.md/.test(a)))) return `${name} code that opens a sealed spec`; continue; }
      const file = args.find((a) => !a.startsWith('-')) ?? '', rel = slash(file);
      if (/ttvg\.ts$/.test(rel) && args.includes('judge') && args.includes('--dry')) {
        const next = cs[k + 1];
        if (!(next?.pipe && next.words[0] === 'head' && /^(-n ?)?-?[12]$/.test(next.words.slice(1).join(' ')))) return 'ttvg.ts judge --dry prints the spec. Pipe it into head -2';
      }
      if (/(^|\/)(scripts|bench|proof|tests)\/[\w./-]+\.[cm]?[jt]s$/.test(rel)) continue; // a runner reads it, the session does not
    }
    const hit = spec([...args, ...c.from]);
    if (!hit) continue;
    if (name === 'gh' && !/\/contents\/|\/blobs\//.test(args.join(' '))) continue;
    if (!NAMES.has(name)) return `${name || 'this'} on a sealed spec`;
    if (LISTS.has(name)) { listed = 'spec'; listedIn ||= c.sub; }
  }
  return listed && (feeds || listedIn) ? 'a list of the sealed specs handed to another command' : null;
}

/** Why a tool call may not run, or null. */
function refuse(call) {
  const ti = call.tool_input || {}, cwd = real(path.resolve(call.cwd || ROOT));
  if (typeof ti.command === 'string') {
    const cmd = call.tool_name === 'PowerShell' ? slash(ti.command) : ti.command;
    try { return shell(cmd, cwd); } catch { return TEXT.test(cmd) ? 'a command that names a sealed spec and could not be read' : null; }
  }
  if (call.tool_name === 'Read') return ti.file_path && reach(ti.file_path, cwd) === 'spec' ? 'Read of a sealed spec' : null;
  if (call.tool_name === 'Grep') {
    if (ti.output_mode !== 'content') return null; // names or counts
    const at = reach(ti.path || '.', cwd), globs = String(ti.glob || '').split(/[\s,]+(?![^{]*\})/).filter(Boolean);
    if (at === 'spec' && !/\.\w+$/.test(ti.path || '') && !globsLet(globs, false)) return null; // the folder: .ignore leaves its README
    if (at === 'spec') return 'Grep in a sealed spec';
    if (at === 'above' && globsLet(globs, false)) return `Grep with glob "${ti.glob}", which .ignore does not stop. Add !S[0-9].md to the glob`;
  }
  return null;
}

module.exports = { refuse, globRe };
if (require.main === module) {
  const why = refuse(JSON.parse(fs.readFileSync(0, 'utf8')));
  if (why) {
    process.stderr.write(`sealed-specs: refused, ${why}. Sealed specs (${DIR}/S*.md) are not opened by any session: refer to checks by number. The runners (scripts/ttvg.ts), the hash check (tests/sealed.test.ts), ls and sha256sum still work.\n`);
    process.exit(2);
  }
}
