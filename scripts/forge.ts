// Kiln Forge F0 (docs/FORGE-PLAN-2026-12-20.ko.md): three parts made by Bob, an outside 3D modeler
// (github.com/Bndrwe/bob, MIT), go through every gate before a game may use them, in one command:
//
//   Bob script (forge/NAME.pipe) -> GLB -> Khronos glTF-Validator -> kiln check -> rigid-body scene -> solve -> state hash
//
// Bob ships one binary, for Linux x86-64; it runs here only when it is that exact binary (BOB.sha256),
// and only inside limits: a wall-clock and CPU time limit, an address-space limit, a cap on the size of
// a file it writes, an empty folder of its own as its working folder, the script given on stdin, and a
// script that names no file (a path in a string is refused before Bob starts). These are resource
// limits, not a security sandbox. The GLBs are committed, so every other OS runs the rest of the chain
// on the same bytes, and the hash is compared on three OSes in CI.
//
//   node scripts/forge.ts                  the whole chain; Bob runs if it is found (KILN_BOB, --bob or PATH)
//   node scripts/forge.ts --write          also replace the committed GLBs, answer and hash with what this run made
//   node scripts/forge.ts --bob PATH       use this Bob binary (it must be the pinned one)
//
// The validator is an optional part, as backends/rapier is: npm ci --prefix tools/gltf-validator.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
export const DIR = root('forge');
export const SCENE = join(DIR, 'f0.kiln');

/** The one Bob this pipeline runs: the v0.1.10 release binary, by its SHA-256. "Forge gate" builds on this pin. */
export const BOB = {
  version: 'bob 0.1.10',
  tag: 'v0.1.10',
  commit: '33a5c5ef2a81eccae001b11f43aeecffea0dd092',
  sha256: '9eb178a38ede664475ca8f418aff7edff4cf656fd2012c720fd19670e1b212fb',
  bytes: 1109488,
  url: 'https://github.com/Bndrwe/bob/releases/download/v0.1.10/bob-linux-x86_64',
};
/** The parts, each made by forge/NAME.pipe into forge/NAME.glb. */
export const PARTS = ['crate', 'barrel', 'ramp'];

export interface Limits {
  /** Wall-clock seconds before the process is killed (and the same in CPU seconds, through RLIMIT_CPU). */
  seconds: number;
  /** Address space, MB (RLIMIT_AS). */
  memoryMB: number;
  /** The largest file it may write, MB (RLIMIT_FSIZE). */
  fileMB: number;
}
/** A part is built in milliseconds (Bob's own report); these leave room for a slow CI runner and stop anything far past that. */
export const LIMITS: Limits = { seconds: 10, memoryMB: 1024, fileMB: 64 };

export interface Limited {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  /** The wall-clock limit ended it. */
  timedOut: boolean;
  ms: number;
  /** Every file it left in its working folder, by name (the folder itself is removed). */
  files: Map<string, Uint8Array>;
}

/**
 * Run `cmd args` with `input` on stdin, in a fresh empty folder, inside `limits`. Linux: the limits are
 * set with prlimit(1) (util-linux), which then becomes the command (the same process, so the kill on
 * the time limit reaches it). The environment is cut to PATH, and HOME and TMPDIR point into the folder.
 */
export function limited(cmd: string, args: string[], input: string, limits: Limits = LIMITS): Limited {
  const work = mkdtempSync(join(tmpdir(), 'kiln-forge-'));
  const mb = 1024 * 1024;
  const prlimit = process.platform === 'linux' ? ['/usr/bin/prlimit', '/bin/prlimit'].find((p) => existsSync(p)) : undefined;
  const argv = prlimit
    ? [prlimit, `--as=${limits.memoryMB * mb}`, `--fsize=${limits.fileMB * mb}`, `--cpu=${limits.seconds}`, '--', cmd, ...args]
    : [cmd, ...args];
  const t0 = performance.now();
  try {
    const r = spawnSync(argv[0], argv.slice(1), {
      cwd: work, input, encoding: 'utf8', timeout: limits.seconds * 1000, killSignal: 'SIGKILL', maxBuffer: 16 * mb,
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: work, TMPDIR: work },
    });
    const ms = performance.now() - t0;
    const files = new Map<string, Uint8Array>();
    for (const f of readdirSync(work)) if (statSync(join(work, f)).isFile()) files.set(f, new Uint8Array(readFileSync(join(work, f))));
    const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT' || r.signal === 'SIGXCPU';
    if (r.error && !timedOut) throw r.error;
    return { code: r.status, signal: r.signal, stdout: r.stdout ?? '', stderr: r.stderr ?? '', timedOut, ms, files };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The strings in a Bob script that name a file or folder: a script may only write what --out names, in its own folder. */
export function namedPaths(script: string): string[] {
  const found: string[] = [];
  for (const line of script.split('\n')) {
    const code = line.replace(/#.*$/, '');
    for (const m of code.matchAll(/"([^"]*)"|'([^']*)'/g)) {
      const s = m[1] ?? m[2];
      if (/[/\\]|^~|^\.\.?$|\.\./.test(s) || /\.[a-z0-9]{2,5}$/i.test(s)) found.push(s);
    }
  }
  return found;
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The pinned Bob, if this machine can run it: from `given`, KILN_BOB or PATH. Else why not. */
export function findBob(given?: string): { path?: string; why?: string } {
  if (process.platform !== 'linux' || process.arch !== 'x64') return { why: `Bob ships for Linux x86-64 only (this is ${process.platform} ${process.arch})` };
  const candidates = given ? [given] : process.env.KILN_BOB ? [process.env.KILN_BOB] : (process.env.PATH ?? '').split(delimiter).map((d) => join(d, 'bob'));
  const path = candidates.find((p) => existsSync(p) && statSync(p).isFile());
  if (!path) return { why: `no Bob binary found (set KILN_BOB, pass --bob, or put ${BOB.tag} on PATH: ${BOB.url})` };
  const got = sha256(new Uint8Array(readFileSync(path)));
  if (got !== BOB.sha256) return { why: `${path} is not the pinned Bob ${BOB.tag} (sha256 ${got.slice(0, 12)}..., want ${BOB.sha256.slice(0, 12)}...)` };
  return { path };
}

export interface PartReport {
  name: string;
  glb?: Uint8Array;
  /** What is wrong with the part: Bob's error or warnings, or a check it does not pass. Empty when it may go on. */
  problems: string[];
  /** Bob's per-part numbers, as it reports them. */
  report?: Record<string, unknown>;
  ms?: number;
  timedOut?: boolean;
}

/** Run one Bob script inside the limits: `bob eval --json --out part.glb -`, the script on stdin. */
export function makePart(bob: string, name: string, script: string, limits: Limits = LIMITS): PartReport {
  const paths = namedPaths(script);
  if (paths.length) return { name, problems: [`E K501 forge/${name}.pipe names a file or folder (${paths.map((p) => JSON.stringify(p)).join(', ')}): a Bob script here may name none (hint: the pipeline gives --out itself)`] };
  const r = limited(bob, ['eval', '--json', '--out', 'part.glb', '-'], script, limits);
  if (r.timedOut) return { name, problems: [`E K502 bob ${name}: stopped at the time limit (${limits.seconds} s)`], ms: r.ms, timedOut: true };
  if (r.code !== 0) {
    const why = (r.stderr || r.stdout).trim().split('\n').slice(0, 4).join(' / ') || (r.signal ? `killed by ${r.signal} (a limit: memory ${limits.memoryMB} MB, file ${limits.fileMB} MB)` : `exit ${r.code}`);
    return { name, problems: [`E K502 bob ${name}: ${why}`], ms: r.ms };
  }
  const problems: string[] = [];
  let report: Record<string, unknown> | undefined;
  try {
    report = JSON.parse(r.stdout) as Record<string, unknown>;
  } catch {
    problems.push(`E K502 bob ${name}: --json gave no JSON (${r.stdout.slice(0, 80)})`);
  }
  if (report) problems.push(...partProblems(name, report));
  const glb = r.files.get('part.glb');
  if (!glb) problems.push(`E K502 bob ${name}: wrote no GLB`);
  const extra = [...r.files.keys()].filter((f) => f !== 'part.glb');
  if (extra.length) problems.push(`E K501 bob ${name}: wrote files it was not asked for (${extra.join(', ')})`);
  return { name, glb, problems, report, ms: r.ms };
}

/** Bob's checks on a part (`eval --json`): one closed solid in one piece and no warnings, or what is wrong. */
export function partProblems(name: string, report: Record<string, unknown>): string[] {
  // Bob 0.1.10: {"ok":true,"elapsed_ms":2,"parts":{"crate":{"faces":26,"watertight":true,"volume":...,"bbox_min":[...],...}}}
  const named = report.parts && typeof report.parts === 'object' && !Array.isArray(report.parts)
    ? Object.entries(report.parts as Record<string, Record<string, unknown>>).map(([n, p]) => ({ name: n, ...p }))
    : undefined;
  const parts = (named ?? (Array.isArray(report.parts) ? report.parts : [report])) as Record<string, unknown>[];
  const out: string[] = [];
  if (report.ok === false) out.push(`E K503 bob ${name}: the report says ok=false`);
  const warnings = [...(Array.isArray(report.warnings) ? report.warnings : []), ...parts.flatMap((p) => (Array.isArray(p.warnings) ? p.warnings : []))];
  for (const w of warnings) out.push(`E K503 bob ${name}: ${typeof w === 'string' ? w : JSON.stringify(w)}`);
  if (!parts.length) out.push(`E K503 bob ${name}: no part in the report`);
  for (const p of parts) {
    const label = typeof p.name === 'string' ? p.name : name;
    if (p.watertight !== true) out.push(`E K503 bob ${label}: not watertight`);
    if (typeof p.components === 'number' && p.components !== 1) out.push(`E K503 bob ${label}: ${p.components} pieces, not 1`);
  }
  return out;
}

export interface Validation { errors: number; warnings: number; infos: number; messages: string[] }
let validator: { validateBytes(b: Uint8Array, o?: object): Promise<{ issues: { numErrors: number; numWarnings: number; numInfos: number; messages: { code: string; message: string; severity: number; pointer?: string }[] } }> } | null | undefined;

/** The Khronos glTF-Validator's verdict on a GLB, or undefined when the optional part is not installed (npm ci --prefix tools/gltf-validator). */
export async function validate(bytes: Uint8Array): Promise<Validation | undefined> {
  if (validator === undefined) {
    const at = root('tools/gltf-validator/node_modules/gltf-validator/index.js');
    validator = existsSync(at) ? (await import(new URL(`file://${at.replace(/\\/g, '/').replace(/^(?=[A-Za-z]:)/, '/')}`).href)).default : null;
  }
  if (!validator) return undefined;
  const { issues } = await validator.validateBytes(bytes, { maxIssues: 100 });
  // Severity 0 is an error, 1 a warning, 2 an info, 3 a hint.
  const messages = issues.messages.filter((m) => m.severity <= 1).map((m) => `${m.severity ? 'W' : 'E'} ${m.code} ${m.pointer ?? ''} ${m.message}`.replace(/\s+/g, ' ').trim());
  return { errors: issues.numErrors, warnings: issues.numWarnings, infos: issues.numInfos, messages };
}

/** The answer and state hash the chain must end on, committed beside the scene (forge/HASH). */
export const HASH_FILE = join(DIR, 'HASH');
export const ANSWER = join(DIR, 'f0.input');

export interface ForgeOptions { bob?: string; write?: boolean; limits?: Limits; budget?: number }

/** The whole chain. Lines in Kiln's form (E/W/ok/fail), and 0 when every gate passed. */
export async function forge(o: ForgeOptions = {}): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  let bad = 0;
  const fail = (line: string): void => { lines.push(line); bad++; };
  const { command } = await import('../src/commands.ts');

  // 1. Bob makes each part, inside the limits; what it makes must match what is committed (or replaces it with --write).
  const found = findBob(o.bob);
  if (found.path) {
    for (const name of PARTS) {
      const p = makePart(found.path, name, readFileSync(join(DIR, `${name}.pipe`), 'utf8'), o.limits);
      for (const e of p.problems) fail(e);
      if (!p.glb) continue;
      const file = join(DIR, `${name}.glb`), was = existsSync(file) ? new Uint8Array(readFileSync(file)) : undefined;
      const same = !!was && sha256(was) === sha256(p.glb);
      if (o.write && !same) writeFileSync(file, p.glb);
      else if (!same) fail(`E K505 forge/${name}.glb differs from what ${BOB.tag} makes of ${name}.pipe (hint: node scripts/forge.ts --write)`);
      lines.push(`bob ${name} ms=${Math.round(p.ms ?? 0)} bytes=${p.glb.length} ${same ? 'same' : o.write ? 'wrote' : 'DIFFERS'}`);
    }
  } else lines.push(`W K500 bob skipped: ${found.why}; the committed GLBs go on`);

  // 2. The Khronos glTF-Validator: no errors and no warnings on any part.
  for (const name of PARTS) {
    const file = join(DIR, `${name}.glb`);
    if (!existsSync(file)) { fail(`E K504 forge/${name}.glb is missing`); continue; }
    const v = await validate(new Uint8Array(readFileSync(file)));
    if (!v) { lines.push(`W K504 validator skipped: not installed (npm ci --prefix tools/gltf-validator)`); break; }
    for (const m of v.messages) fail(`E K504 ${name}.glb: ${m}`);
    lines.push(`validator ${name}.glb errors=${v.errors} warnings=${v.warnings} infos=${v.infos}`);
  }

  // 3. kiln check reads each model as the player will: what it would lose is a warning, and there must be none.
  const checked = await command('check', { file: SCENE });
  const warns = checked.text.split('\n').filter((l) => /^W /.test(l));
  if (checked.code !== 0 || warns.length) fail(`E K315 check: ${checked.text.trim().split('\n').slice(-3).join(' / ')}`);
  lines.push(`check ${checked.text.trim().split('\n').at(-1)}`);

  // 4. solve: the search finds the input that meets the scene's goals with these parts as rigid bodies.
  const work = mkdtempSync(join(tmpdir(), 'kiln-forge-solve-'));
  try {
    const out = join(work, 'answer.input');
    const solved = await command('solve', { file: SCENE, out, budget: o.budget ?? 60 });
    const last = solved.text.trim().split('\n').at(-1) ?? '';
    if (solved.code !== 0) { fail(`E K131 solve: ${last}`); return finish(); }
    const answer = readFileSync(out, 'utf8');
    lines.push(`solve ${last.replace(/ wrote=\S+/, '')}`);
    if (o.write) writeFileSync(ANSWER, answer);
    else if (!existsSync(ANSWER) || readFileSync(ANSWER, 'utf8').replace(/\r\n/g, '\n') !== answer) fail(`E K505 solve found another answer than forge/f0.input (hint: node scripts/forge.ts --write)`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // 5. The answer plays to the goal, and the state at its end has the committed hash.
  const { loadBackend, physicsOf } = await import('../src/physics.ts');
  const { loadMods } = await import('../src/load.ts');
  const { run } = await import('../src/run.ts');
  const scene = readFileSync(SCENE, 'utf8');
  await loadBackend(physicsOf(scene), SCENE, scene);
  const r = run(scene, { input: existsSync(ANSWER) ? readFileSync(ANSWER, 'utf8') : '', file: 'f0.kiln', mods: await loadMods(scene, SCENE) });
  const now = `f0.kiln tick=${r.world.tick} hash=${r.hash} expects=${r.ok ? 'pass' : 'FAIL'}\n`;
  if (!r.ok) fail(`E K131 the answer does not meet the goals: ${r.expects.filter((e) => e.ok === false).map((e) => e.text).join('; ')}`);
  if (o.write) writeFileSync(HASH_FILE, now);
  else if (!existsSync(HASH_FILE) || readFileSync(HASH_FILE, 'utf8').replace(/\r\n/g, '\n') !== now) fail(`E K900 forge state hash ${now.trim()} differs from forge/HASH`);
  lines.push(`hash ${now.trim()}`);
  return finish();

  function finish(): { code: number; lines: string[] } {
    lines.push(bad ? `fail forge errors=${bad}` : `ok forge parts=${PARTS.length} bob=${found.path ? BOB.tag : 'skipped'}`);
    return { code: bad ? 1 : 0, lines };
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2), at = args.indexOf('--bob');
  const r = await forge({ write: args.includes('--write'), bob: at >= 0 ? args[at + 1] : undefined });
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exitCode = r.code;
}
