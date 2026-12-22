// The engine's own source as a map, for a session that works on it: what each file is,
// what it exports and imports; where a name is defined and used; and which test
// files a change can break, so the first test run after a change is the short one.
//
//   node scripts/repomap.ts                    one line per file: lines, exports, imports
//   node scripts/repomap.ts --symbol NAME      where NAME is defined, and the lines that use it
//   node scripts/repomap.ts --affected [FILES] the test files a change to FILES reaches (default:
//                                              what differs from origin/main, committed or not)
//   node scripts/repomap.ts --affected --run   and run them (npm run test:affected)
//   node scripts/repomap.ts --task NAME        one answer for working on NAME: its definition (with
//                                              the comment above it), the lines that use it, the tests
//                                              that name it or reach its file, the last commit that
//                                              touched the definition
//   node scripts/repomap.ts --missed LOG [FILES]  the test files that failed in the full run LOG
//                                              (node --test output) but --affected would not have chosen
//
// The index is kept in .cache/repomap.json and only files whose content changed are read again.
// It reads text, not a syntax tree: imports are `from './x.ts'`, `import('./x.ts')` and
// `new URL('./x.ts', import.meta.url)`; definitions are top-level declarations. A test also
// counts as reaching a file when it starts the CLI (it names cli.ts) or names the file. When a
// change reaches no test, or touches something no rule covers (package.json, a workflow), the
// answer is "all". The full suite still runs before a push: this is the first run, not the last.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'repomap.json');
const DIRS = ['src', 'web', 'scripts', 'scripts/batch', 'bench', 'tests', 'backends/rapier'];
const VERSION = 1;

export interface Sym { name: string; kind: string; line: number; exported: boolean }
export interface Entry { hash: string; lines: number; imports: string[]; symbols: Sym[] }
export interface Index { version: number; files: Record<string, Entry> }

/** Top-level declarations and local imports of one file, from its text. */
export function scan(path: string, text: string): Omit<Entry, 'hash'> {
  const symbols: Sym[] = [], imports = new Set<string>();
  const dir = posix.dirname(path);
  const local = (spec: string): void => {
    if (!spec.startsWith('.')) return;
    imports.add(posix.normalize(posix.join(dir, spec)));
  };
  text.split('\n').forEach((l, i) => {
    const m = /^(export\s+)?(?:default\s+)?(?:async\s+)?(function\*?|class|interface|type|const|let|var|enum)\s+([A-Za-z_$][\w$]*)/.exec(l);
    if (m) symbols.push({ name: m[3], kind: m[2].replace('*', ''), line: i + 1, exported: !!m[1] });
    for (const x of l.matchAll(/(?:from\s+|import\s*\(\s*|new URL\(\s*)(['"])(\.{1,2}\/[^'"]+)\1/g)) local(x[2]);
  });
  return { lines: text.split('\n').length, imports: [...imports].filter((p) => /\.(ts|js|cjs|mjs)$/.test(p)).sort(), symbols };
}

/** Every source file the map covers, relative to the root, with forward slashes. */
export function sources(root = ROOT): string[] {
  const out: string[] = [];
  for (const d of DIRS) {
    if (!existsSync(join(root, d))) continue;
    for (const f of readdirSync(join(root, d))) {
      const rel = `${d}/${f}`;
      if (/\.(ts|cjs|js)$/.test(f) && statSync(join(root, rel)).isFile()) out.push(rel);
    }
  }
  return out.sort();
}

/** The index, brought up to date: a file is read again only when its content changed. */
export function index(root = ROOT, cacheFile = CACHE): { idx: Index; read: number; reused: number } {
  let old: Index = { version: VERSION, files: {} };
  try { const c = JSON.parse(readFileSync(cacheFile, 'utf8')) as Index; if (c.version === VERSION) old = c; } catch { /* no cache yet */ }
  const idx: Index = { version: VERSION, files: {} };
  let read = 0, reused = 0;
  for (const f of sources(root)) {
    const text = readFileSync(join(root, f), 'utf8'), hash = createHash('sha1').update(text).digest('hex');
    const was = old.files[f];
    if (was && was.hash === hash) { idx.files[f] = was; reused++; continue; }
    idx.files[f] = { hash, ...scan(f, text) };
    read++;
  }
  try { mkdirSync(dirname(cacheFile), { recursive: true }); writeFileSync(cacheFile, JSON.stringify(idx)); } catch { /* a read-only checkout still answers */ }
  return { idx, read, reused };
}

/**
 * The test files a change can break. A test reaches a file when it imports it, directly or
 * through other files; when it starts the CLI (names cli.ts) and the CLI reaches it; or when the
 * test's text names the file (examples, docs, fixtures). A physics backend is imported by a name made while running
 * (src/physics.ts loadBackend), which no import tells: what reaches src/physics.ts reaches every file of every backend.
 * Null means "run them all".
 */
export function affected(changed: string[], idx: Index, readTest: (f: string) => string): string[] | null {
  const files = Object.keys(idx.files), tests = files.filter((f) => /^tests\/.*\.test\.ts$/.test(f));
  const reach = new Map<string, Set<string>>();
  const closure = (f: string): Set<string> => {
    if (reach.has(f)) return reach.get(f)!;
    const seen = new Set<string>([f]);
    reach.set(f, seen);
    const stack = [f];
    while (stack.length) for (const i of idx.files[stack.pop()!]?.imports ?? []) if (!seen.has(i)) { seen.add(i); stack.push(i); }
    return seen;
  };
  const cli = closure('src/cli.ts');
  // A test that opens the player in a browser, serves it or builds it hands the browser every
  // engine file: it reaches them all. Read from what the test calls, not from its imports
  // (commands.ts imports build.ts for one helper, and most tests import commands.ts).
  const serves = (t: string): boolean => /\b(launch|serve|look|build|desktop|openPlayer|lookAnswer)\(|cmd: 'look'|findChrome/.test(readTest(t));
  const out = new Set<string>();
  for (const c of changed) {
    if (/^tests\/.*\.test\.ts$/.test(c)) { out.add(c); continue; }
    if (/^(package\.json|package-lock\.json|\.github\/|tests\/(images|fixtures)\/?$)/.test(c)) return null;
    let hit = false;
    for (const t of tests) {
      const text = readTest(t), name = c.split('/').at(-1)!, at = /^backends\//.test(c) ? 'src/physics.ts' : c;
      const viaImport = closure(t).has(c) || closure(t).has(at) || (/^(src|web|backends)\//.test(c) && serves(t)), viaCli = cli.has(at) && /cli\.ts/.test(text);
      const named = text.includes(c) || (name.length > 4 && text.includes(name)) || (/^examples\//.test(c) && text.includes(`'${name.replace(/\.\w+$/, '')}'`));
      // A test that goes through the whole folder names none of its files.
      const listed = /^(examples|templates|forge)\//.test(c) && /readdirSync/.test(text) && text.includes(c.split('/')[0]);
      if (viaImport || viaCli || named || listed) { out.add(t); hit = true; }
    }
    // Code, or a game the engine is held to, that no test is seen to reach is a gap worth hearing about: run everything.
    if (!hit && /^(src|web|backends|examples|templates|forge)\//.test(c)) return null;
  }
  return [...out].sort();
}

/** The test files a node --test run names under "failing tests" (spec reporter; tap's "# Subtest" too). */
export function failedFiles(log: string): string[] {
  const at = log.lastIndexOf('failing tests:');
  const part = at >= 0 ? log.slice(at) : '';
  return [...new Set([...part.matchAll(/^test at (tests\/[^:\s]+\.test\.ts):\d+/gm)].map((m) => m[1].replace(/\\/g, '/')))].sort();
}

/** Of the failed test files, those the affected selection left out (none when it chose them all). */
export function missed(failed: string[], chosen: string[] | null): string[] {
  return chosen === null ? [] : failed.filter((f) => !chosen.includes(f));
}

/** Files that differ from origin/main: committed on this branch, staged, changed or new. */
export function changedFiles(root = ROOT): string[] {
  const git = (...a: string[]): string => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout ?? '';
  const base = git('merge-base', 'HEAD', 'origin/main').trim() || 'HEAD';
  const names = [git('diff', '--name-only', base), git('diff', '--name-only'), git('diff', '--name-only', '--cached'), git('ls-files', '--others', '--exclude-standard')].join('\n');
  return [...new Set(names.split('\n').map((s) => s.trim()).filter(Boolean))].sort();
}

export type Task = {
  // from: the first line shown (the comment above the definition); text: the lines shown.
  defs: { file: string; line: number; from: number; kind: string; exported: boolean; text: string[]; more: number }[];
  uses: string[];
  usesMore: number;
  tests: { naming: string[]; reaching: string[] | null };
};

const wordOf = (name: string) => new RegExp(`(^|[^\\w$])${name.replace(/[$]/g, '\\$')}([^\\w$]|$)`);

/**
 * Everything a session needs before changing NAME, in one answer (ROADMAP N5): each definition
 * with the comment above it (at most `body` lines), the lines outside tests that use it (at most
 * `cap`), and the tests: those that name it, and those that reach its file without naming it
 * (null: a change there runs them all).
 */
export function task(name: string, idx: Index, read: (f: string) => string, cap = 25, body = 30): Task {
  const word = wordOf(name);
  const defs: Task['defs'] = [];
  for (const [file, e] of Object.entries(idx.files)) {
    const syms = [...e.symbols].sort((a, b) => a.line - b.line);
    syms.forEach((s, k) => {
      if (s.name !== name) return;
      const lines = read(file).split('\n');
      let top = s.line - 1;
      while (top > 0 && /^\s*(\/\/|\/\*\*?|\*)/.test(lines[top - 1])) top--;
      let end = (syms[k + 1]?.line ?? lines.length + 1) - 1;
      // Blank lines and the next definition's comment are not this one's.
      while (end > s.line && (!lines[end - 1].trim() || /^\s*(\/\/|\/\*\*?|\*)/.test(lines[end - 1]))) end--;
      const all = lines.slice(top, end);
      defs.push({ file, line: s.line, from: top + 1, kind: s.kind, exported: s.exported, text: all.slice(0, body), more: Math.max(0, all.length - body) });
    });
  }
  const uses: string[] = [];
  const tests = Object.keys(idx.files).filter((f) => /^tests\/.*\.test\.ts$/.test(f));
  for (const f of Object.keys(idx.files)) {
    if (tests.includes(f)) continue;
    const shown = defs.filter((x) => x.file === f);
    read(f).split('\n').forEach((l, i) => {
      if (shown.some((d) => i + 1 >= d.from && i + 1 < d.from + d.text.length)) return; // already in a definition shown
      if (word.test(l)) uses.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`);
    });
  }
  const naming = defs.length ? tests.filter((t) => word.test(read(t))) : [];
  const reach = defs.length ? affected([...new Set(defs.map((d) => d.file))], idx, read) : [];
  return {
    defs,
    uses: uses.slice(0, cap),
    usesMore: Math.max(0, uses.length - cap),
    tests: { naming, reaching: reach === null ? null : reach.filter((t) => !naming.includes(t)) },
  };
}

/** The last commit that changed lines a..b of a file (git log -L), or that touched the file. */
function lastCommit(file: string, a: number, b: number): string {
  const git = (...x: string[]) => spawnSync('git', x, { cwd: ROOT, encoding: 'utf8' }).stdout?.trim() ?? '';
  const last = git('log', '-1', '--format=%h %ad %s', '--date=short', '-s', `-L${a},${b}:${file}`).split('\n')[0]
    || git('log', '-1', '--format=%h %ad %s', '--date=short', '--', file) || 'unknown (no history here)';
  return git('status', '--porcelain', '--', file) ? `${last}; the file has uncommitted changes` : last;
}

function main(argv: string[]): number {
  const { idx, read, reused } = index();
  if (argv.includes('--symbol')) {
    const name = argv[argv.indexOf('--symbol') + 1] ?? '';
    const word = new RegExp(`(^|[^\\w$])${name.replace(/[$]/g, '\\$')}([^\\w$]|$)`);
    const defs = Object.entries(idx.files).flatMap(([f, e]) => e.symbols.filter((s) => s.name === name).map((s) => `def ${f}:${s.line} ${s.exported ? 'export ' : ''}${s.kind} ${s.name}`));
    const uses: string[] = [];
    for (const f of Object.keys(idx.files)) readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (word.test(l) && !defs.includes(`def ${f}:${i + 1}`)) uses.push(`use ${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
    console.log([...defs, ...uses.slice(0, 60), ...(uses.length > 60 ? [`(${uses.length - 60} more)`] : []), `${defs.length ? 'ok' : 'fail'} symbol ${name} defined=${defs.length} used=${uses.length}`].join('\n'));
    return defs.length ? 0 : 1;
  }
  if (argv.includes('--task')) {
    const name = argv[argv.indexOf('--task') + 1] ?? '';
    const t = task(name, idx, (f) => readFileSync(join(ROOT, f), 'utf8'));
    const out: string[] = [];
    for (const d of t.defs) {
      out.push(`def ${d.file}:${d.line} ${d.exported ? 'export ' : ''}${d.kind} ${name} (last commit ${lastCommit(d.file, d.line, d.from + d.text.length + d.more - 1)})`);
      out.push(...d.text.map((l) => `  ${l}`), ...(d.more ? [`  ... ${d.more} more lines`] : []));
    }
    out.push(...t.uses.map((u) => `use ${u}`), ...(t.usesMore ? [`(${t.usesMore} more uses)`] : []));
    out.push(`tests naming it: ${t.tests.naming.join(' ') || 'none'}`);
    // The tests that reach a file without naming it are often most of them: a count, and names only when few.
    const r = t.tests.reaching;
    out.push(r === null ? 'tests reaching its file: all (a change there runs them all)' : `tests reaching its file: ${r.length > 8 ? `${r.length} (npm run test:affected runs them)` : r.join(' ') || 'none'}`);
    out.push(`${t.defs.length ? 'ok' : 'fail'} task ${name} defined=${t.defs.length} uses=${t.uses.length + t.usesMore} tests=${t.tests.naming.length}+${t.tests.reaching?.length ?? 'all'}`);
    if (!t.defs.length) out.splice(0, out.length, `fail task ${name}: no top-level definition (node scripts/repomap.ts --symbol ${name} finds other uses)`);
    console.log(out.join('\n'));
    return t.defs.length ? 0 : 1;
  }
  if (argv.includes('--missed')) {
    const log = argv[argv.indexOf('--missed') + 1] ?? '';
    const given = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--missed').map((f) => relative(ROOT, resolve(f)).replace(/\\/g, '/'));
    const changed = given.length ? given : changedFiles();
    const chosen = affected(changed, idx, (f) => readFileSync(join(ROOT, f), 'utf8'));
    const failed = failedFiles(readFileSync(log, 'utf8').replace(/\r\n/g, '\n'));
    const left = missed(failed, chosen);
    console.log(`changed ${changed.length}; affected chose ${chosen === null ? 'all' : chosen.length} test files; ${failed.length} failed in the full run`);
    // A report, not a gate: the full run already fails the build. This says the selection has a hole.
    console.log(left.length ? `W K902 affected missed ${left.length}: ${left.join(' ')} failed but was not chosen for ${changed.join(' ')}` : 'ok affected missed none');
    return 0;
  }
  if (argv.includes('--affected')) {
    const given = argv.filter((a) => !a.startsWith('--')).map((f) => relative(ROOT, resolve(f)).replace(/\\/g, '/'));
    const changed = given.length ? given : changedFiles();
    const tests = affected(changed, idx, (f) => readFileSync(join(ROOT, f), 'utf8'));
    const list = tests ?? Object.keys(idx.files).filter((f) => /^tests\/.*\.test\.ts$/.test(f));
    console.log(`changed ${changed.length}: ${changed.slice(0, 12).join(' ')}${changed.length > 12 ? ' ...' : ''}`);
    console.log(tests === null ? `affected: all ${list.length} test files (a change no rule narrows)` : `affected: ${list.length} of ${Object.keys(idx.files).filter((f) => /\.test\.ts$/.test(f)).length} test files: ${list.join(' ') || 'none'}`);
    if (argv.includes('--run') && list.length) return spawnSync(process.execPath, ['--test', ...list], { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
    return 0;
  }
  for (const [f, e] of Object.entries(idx.files)) {
    const exp = e.symbols.filter((s) => s.exported).map((s) => s.name);
    const imp = e.imports.map((i) => i.replace(/^(src|web)\//, '').replace(/\.ts$/, ''));
    console.log(`${f} ${e.lines}${exp.length ? ` exports: ${exp.slice(0, 10).join(' ')}${exp.length > 10 ? ` +${exp.length - 10}` : ''}` : ''}${imp.length ? ` imports: ${imp.join(' ')}` : ''}`);
  }
  console.log(`ok repomap files=${Object.keys(idx.files).length} read=${read} reused=${reused} (--symbol NAME, --affected [FILES] [--run])`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
