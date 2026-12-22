// One evidence record per CI run (ROADMAP N1): what a commit was checked against, in one JSON file.
// The record is made from what the checks already print (test summary, examples/HASHES lines,
// the reference-image verdict, KilnBench JSON); nothing here runs a check. `kiln evidence A B`
// says what changed between two records.
//
// A part the run did not do is null, and its release check says "absent" with the reason, so a
// missing check is never read as a passing one.

import { createHash } from 'node:crypto';
import { budgetLine, colliderLine, statsLine, type MeshCheck } from './meshcheck.ts';

export const EVIDENCE_VERSION = 1;

export type Verdict = 'pass' | 'fail' | 'recorded' | 'partial' | 'absent' | 'n/a';
export type Gate = { verdict: Verdict; why: string };

// The eight release checks of the next-generation spec (docs/NEXTGEN-2026-12-07.ko.md 6.10),
// in its order, by what each one is in this repository.
export const GATES = ['tests', 'determinism', 'performance', 'leaks', 'images', 'build', 'rollback', 'platforms'] as const;
export type GateName = (typeof GATES)[number];

export type Evidence = {
  evidence: number;
  commit: string;
  os: string;
  tests: { tests: number; pass: number; fail: number; skipped: number } | null;
  hashes: { match: boolean; scenes: Record<string, { tick: number; hash: string; expects: string }> } | null;
  images: { reference: boolean; failed: number; scenes: Record<string, string> } | null;
  bench: { version: string; quick: boolean; counts: Record<string, number | string> } | null;
  // manifest: the manifest hash of each benchmark build (ROADMAP N4), the same on every OS.
  build: { bytes: Record<string, number>; manifest: Record<string, string> | null } | null;
  // frames: each scene's frame times in a headless browser (bench/ciframes.ts), in ms. One machine's
  // numbers: recorded, never compared across machines. Absent from records made before 2026-12-16.
  frames?: { browser: string; gpu: string; seconds: number; scenes: Record<string, { frames: number; frameMedian: number; frameP99: number; cpuMedian: number; cpuP99: number }> } | null;
  // assets: `kiln check` of each 3D part under examples/ (scripts/assetreport.ts): its K codes, triangles,
  // bytes once drawn, the collider check proposes, and a digest of what check printed, the same on every
  // OS. Absent from records made before 2026-12-21.
  assets?: { validator: string | null; files: Record<string, AssetEntry> } | null;
  // mutation: how many planted bugs each checker caught (proof/mutation/measure.ts), and a digest of every
  // verdict, the same on every OS. Absent from records made before 2026-12-21.
  mutation?: Mutation | null;
  gates: Record<GateName, Gate>;
};

export type Score = { caught: number; of: number };
export type Mutation = { seed: number; mutants: number; caught: number; caughtWithoutRecord: number; checkers: Record<string, Score>; kinds: Record<string, { mutants: number; caught: Record<string, number> }>; missed: string[]; digest: string };

// proof/mutation/measure.ts JSON. Null when it did not run or planted nothing.
export function parseMutation(text: string): Mutation | null {
  let r: Partial<Mutation> & { kilnMutation?: number };
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || r.kilnMutation !== 1 || !r.mutants || !r.checkers || !r.digest) return null;
  return { seed: r.seed ?? 1, mutants: r.mutants, caught: r.caught ?? 0, caughtWithoutRecord: r.caughtWithoutRecord ?? 0, checkers: r.checkers, kinds: r.kinds ?? {}, missed: r.missed ?? [], digest: r.digest };
}

export type AssetEntry = { codes: string[]; triangles: number; bytes: number; collider: string; digest: string };

/** One part's entry in the asset report, from what `check` found (src/meshcheck.ts). */
export function assetEntry(m: MeshCheck): AssetEntry {
  const codes = [...new Set([...m.errors, ...m.warnings].map((d) => d.code))].sort();
  const lines = [...m.errors.map((d) => `E ${d.code} ${d.msg}`), ...m.warnings.map((d) => `W ${d.code} ${d.msg}`), statsLine(m.stats), budgetLine(m.stats, m.memory), colliderLine(m.collider)];
  return { codes, triangles: m.stats.triangles, bytes: m.memory.total, collider: m.collider.shape, digest: createHash('sha256').update(lines.join('\n')).digest('hex') };
}

// scripts/assetreport.ts JSON. Null when it did not run or found no part.
export function parseAssets(text: string): Evidence['assets'] {
  let r: { kilnAssets?: number; validator?: string | null; files?: Record<string, AssetEntry> };
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || r.kilnAssets !== 1 || !r.files || !Object.keys(r.files).length) return null;
  return { validator: r.validator ?? null, files: r.files };
}

export type Inputs = { commit: string; os: string; tests?: string; hashes?: string; images?: string; bench?: string; frames?: string; assets?: string; mutation?: string };

// bench/ciframes.ts JSON: each scene's frame times. Null when it did not run or had no browser.
export function parseFrames(text: string): Evidence['frames'] {
  let r: { ciframes?: number; seconds?: number; browser?: string; gpu?: string; scenes?: { scene: string; frames: number; frameMedian: number; frameP99: number; cpuMedian: number; cpuP99: number }[] };
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || !Array.isArray(r.scenes) || !r.scenes.length) return null;
  const scenes: NonNullable<Evidence['frames']>['scenes'] = {};
  for (const x of r.scenes) scenes[x.scene] = { frames: x.frames, frameMedian: x.frameMedian, frameP99: x.frameP99, cpuMedian: x.cpuMedian, cpuP99: x.cpuP99 };
  return { browser: r.browser ?? '?', gpu: r.gpu ?? '?', seconds: r.seconds ?? 0, scenes };
}

// node --test summary lines: "ℹ tests 653", "ℹ pass 653", ... (spec and tap reporters both end so).
export function parseTests(text: string): Evidence['tests'] {
  const n = (k: string) => {
    const m = text.match(new RegExp(`^(?:ℹ|#) ${k} (\\d+)\\s*$`, 'm'));
    return m ? +m[1] : undefined;
  };
  const tests = n('tests'), pass = n('pass'), fail = n('fail');
  if (tests === undefined || pass === undefined || fail === undefined) return null;
  return { tests, pass, fail, skipped: n('skipped') ?? 0 };
}

// scripts/hashes.ts --check output.
export function parseHashes(text: string): Evidence['hashes'] {
  const scenes: NonNullable<Evidence['hashes']>['scenes'] = {};
  for (const m of text.matchAll(/^(\S+\.kiln) tick=(\d+) hash=([0-9a-f]+) expects=(\w+)$/gm)) {
    scenes[m[1]] = { tick: +m[2], hash: m[3], expects: m[4] };
  }
  if (!Object.keys(scenes).length) return null;
  return { match: /^ok hashes match$/m.test(text) && !/K900/.test(text), scenes };
}

// scripts/images.ts output: one line per picture ("ok   NAME ..." or "FAIL NAME ..."), then the verdict.
export function parseImages(text: string): Evidence['images'] {
  const end = text.match(/^(reference environment|not the reference environment).*?(\d+) failed\s*$/m);
  if (!end) return null;
  const scenes: Record<string, string> = {};
  // A 3D picture is drawn by two renderers under one name: the key carries the renderer.
  for (const m of text.matchAll(/^(ok  |FAIL) (\S+)(?: renderer=(\S+))?/gm)) scenes[m[3] ? `${m[2]}@${m[3]}` : m[2]] = m[1].trim();
  return { reference: end[1] === 'reference environment', failed: +end[2], scenes };
}

// KilnBench JSON (bench/kilnbench.ts): its counts only. Times belong to one machine and are not evidence.
export function parseBench(text: string): { bench: Evidence['bench']; build: Evidence['build'] } {
  let r: { kilnbench: string; quick: boolean; scenes: { scene: string; case?: string; counts: Record<string, number | string> }[] };
  try { r = JSON.parse(text); } catch { return { bench: null, build: null }; }
  if (!r || !Array.isArray(r.scenes)) return { bench: null, build: null };
  const counts: Record<string, number | string> = {};
  const bytes: Record<string, number> = {};
  const manifest: Record<string, string> = {};
  for (const s of r.scenes) {
    for (const [k, v] of Object.entries(s.counts ?? {})) {
      if (s.scene === 'build-bytes' && typeof v === 'number') bytes[k] = v;
      else if (s.scene === 'build-bytes' && k.endsWith('.manifest') && typeof v === 'string') manifest[k.slice(0, -9)] = v;
      // v0.2 runs one scene at several sizes or settings: each is its own case.
      else counts[`${s.scene}${s.case ? `@${s.case}` : ''}.${k}`] = v;
    }
  }
  return {
    bench: { version: r.kilnbench, quick: !!r.quick, counts },
    // A record from before ROADMAP N4 has no manifest hashes: null.
    build: Object.keys(bytes).length ? { bytes, manifest: Object.keys(manifest).length ? manifest : null } : null,
  };
}

export function gatesOf(e: Omit<Evidence, 'gates'>): Record<GateName, Gate> {
  const absent = (why: string): Gate => ({ verdict: 'absent', why });
  return {
    tests: e.tests
      ? { verdict: e.tests.fail ? 'fail' : 'pass', why: `${e.tests.pass}/${e.tests.tests} passed${e.tests.skipped ? `, ${e.tests.skipped} skipped` : ''}` }
      : absent('no test summary in this run'),
    determinism: e.hashes
      ? { verdict: e.hashes.match ? 'pass' : 'fail', why: `${Object.keys(e.hashes.scenes).length} example hashes ${e.hashes.match ? 'match' : 'differ from'} examples/HASHES` }
      : absent('hashes not checked in this run'),
    performance: e.bench
      ? { verdict: 'recorded', why: `KilnBench ${e.bench.version}${e.bench.quick ? ' quick' : ''} counts; times are not compared across machines` }
      : absent('KilnBench not run'),
    // Frame times sit beside the counts; like the bench's times they say how this machine did.
    ...(e.frames && { performance: { verdict: 'recorded' as Verdict, why: `${e.bench ? `KilnBench ${e.bench.version}${e.bench.quick ? ' quick' : ''} counts; ` : ''}frame work ${Object.entries(e.frames.scenes).map(([k, v]) => `${k.split('/').pop()} ${v.cpuMedian} ms (p99 ${v.cpuP99})`).join(', ')} in a headless browser; times are not compared across machines` } }),
    leaks: absent('no leak check yet: only bytes allocated per tick are measured (bench/alloc.ts), outside this record'),
    images: e.images
      ? e.images.reference
        ? { verdict: e.images.failed ? 'fail' : 'pass', why: `${e.images.failed} of ${Object.keys(e.images.scenes).length} pictures differ from their references` }
        : { verdict: 'recorded', why: 'not the reference environment (Linux CI): differences are not enforced' }
      : absent('reference images are compared by the images workflow, not this job'),
    build: e.build
      ? e.build.manifest
        ? { verdict: 'recorded', why: `build bytes and manifest hashes of ${Object.keys(e.build.manifest).join(', ')}; CI compares them across OSes` }
        : { verdict: 'recorded', why: 'build bytes recorded; no manifest hash in this run' }
      : absent('nothing built in this run'),
    rollback: { verdict: 'n/a', why: 'a release is undone with git; the engine has no step of its own' },
    platforms: { verdict: 'recorded', why: `this record is ${e.os}; CI writes one per OS` },
  };
}

export function make(i: Inputs): Evidence {
  const { bench, build } = i.bench ? parseBench(i.bench) : { bench: null, build: null };
  const base = {
    evidence: EVIDENCE_VERSION,
    commit: i.commit,
    os: i.os,
    tests: i.tests ? parseTests(i.tests) : null,
    hashes: i.hashes ? parseHashes(i.hashes) : null,
    images: i.images ? parseImages(i.images) : null,
    bench,
    build,
    frames: i.frames ? parseFrames(i.frames) : null,
    assets: i.assets ? parseAssets(i.assets) : null,
    mutation: i.mutation ? parseMutation(i.mutation) : null,
  };
  return { ...base, gates: gatesOf(base) };
}

// The record's form: what a test holds and what `kiln evidence` refuses to compare without.
export function problems(e: unknown): string[] {
  const p: string[] = [];
  const r = e as Partial<Evidence> | null;
  if (!r || typeof r !== 'object') return ['not an object'];
  if (r.evidence !== EVIDENCE_VERSION) p.push(`evidence version ${String(r.evidence)}, expected ${EVIDENCE_VERSION}`);
  if (typeof r.commit !== 'string' || !r.commit) p.push('no commit');
  if (typeof r.os !== 'string' || !r.os) p.push('no os');
  for (const k of ['tests', 'hashes', 'images', 'bench', 'build'] as const) if (!(k in r)) p.push(`no ${k} (null when not run)`);
  for (const g of GATES) {
    const c = r.gates?.[g];
    if (!c || typeof c.verdict !== 'string' || typeof c.why !== 'string') p.push(`no release check ${g}`);
  }
  return p;
}

// A few lines: what changed from record a to record b. Same counts and verdicts say "same".
export function diff(a: Evidence, b: Evidence): string[] {
  const out: string[] = [`${short(a.commit)} (${a.os}) -> ${short(b.commit)} (${b.os})`];
  if (a.tests && b.tests) {
    if (a.tests.tests !== b.tests.tests || a.tests.fail !== b.tests.fail) {
      out.push(`tests ${a.tests.pass}/${a.tests.tests} -> ${b.tests.pass}/${b.tests.tests}${b.tests.fail ? ` (${b.tests.fail} failed)` : ''}`);
    }
  } else if (!!a.tests !== !!b.tests) out.push(`tests ${a.tests ? 'recorded' : 'absent'} -> ${b.tests ? 'recorded' : 'absent'}`);
  if (a.hashes && b.hashes) {
    const names = [...new Set([...Object.keys(a.hashes.scenes), ...Object.keys(b.hashes.scenes)])].sort();
    const changed = names.filter((n) => a.hashes!.scenes[n]?.hash !== b.hashes!.scenes[n]?.hash);
    if (changed.length) out.push(`state hash changed: ${changed.map((n) => `${n} ${a.hashes!.scenes[n]?.hash ?? '-'} -> ${b.hashes!.scenes[n]?.hash ?? '-'}`).join(', ')}`);
  }
  if (a.images && b.images) {
    const names = [...new Set([...Object.keys(a.images.scenes), ...Object.keys(b.images.scenes)])].sort();
    const changed = names.filter((n) => a.images!.scenes[n] !== b.images!.scenes[n]);
    if (changed.length) out.push(`pictures: ${changed.map((n) => `${n} ${a.images!.scenes[n] ?? '-'} -> ${b.images!.scenes[n] ?? '-'}`).join(', ')}`);
  }
  if (a.bench && b.bench) {
    if (a.bench.quick !== b.bench.quick) out.push(`KilnBench counts not compared: one run is quick and the other full`);
    else {
      const keys = [...new Set([...Object.keys(a.bench.counts), ...Object.keys(b.bench.counts)])].sort();
      const changed = keys.filter((k) => a.bench!.counts[k] !== b.bench!.counts[k]);
      if (changed.length) out.push(`KilnBench counts: ${changed.map((k) => `${k} ${a.bench!.counts[k] ?? '-'} -> ${b.bench!.counts[k] ?? '-'}`).join(', ')}`);
    }
  }
  if (a.build && b.build) {
    const keys = [...new Set([...Object.keys(a.build.bytes), ...Object.keys(b.build.bytes)])].sort();
    const changed = keys.filter((k) => a.build!.bytes[k] !== b.build!.bytes[k]);
    if (changed.length) out.push(`build: ${changed.map((k) => `${k} ${a.build!.bytes[k] ?? '-'} -> ${b.build!.bytes[k] ?? '-'} (${sign((b.build!.bytes[k] ?? 0) - (a.build!.bytes[k] ?? 0))})`).join(', ')}`);
    const ma = a.build.manifest ?? {}, mb = b.build.manifest ?? {};
    const moved = [...new Set([...Object.keys(ma), ...Object.keys(mb)])].sort().filter((k) => ma[k] !== mb[k]);
    if (moved.length) out.push(`build manifest: ${moved.map((k) => `${k} ${ma[k]?.slice(0, 12) ?? '-'} -> ${mb[k]?.slice(0, 12) ?? '-'}`).join(', ')}`);
  }
  if (a.assets && b.assets) {
    const names = [...new Set([...Object.keys(a.assets.files), ...Object.keys(b.assets.files)])].sort();
    const changed = names.filter((n) => a.assets!.files[n]?.digest !== b.assets!.files[n]?.digest);
    const codes = (e?: AssetEntry) => (e ? e.codes.join('+') || 'clean' : '-');
    if (changed.length) out.push(`assets: ${changed.map((n) => `${n} ${codes(a.assets!.files[n])} -> ${codes(b.assets!.files[n])}`).join(', ')}`);
  }
  if (a.mutation && b.mutation && a.mutation.digest !== b.mutation.digest) {
    const [x, y] = [a.mutation, b.mutation], names = [...new Set([...Object.keys(x.checkers), ...Object.keys(y.checkers)])];
    const said = (s?: Score) => (s ? `${s.caught}/${s.of}` : '-'), moved = names.filter((n) => said(x.checkers[n]) !== said(y.checkers[n]));
    out.push(`mutation score: ${x.caught}/${x.mutants} -> ${y.caught}/${y.mutants}${moved.length ? ` (${moved.map((n) => `${n} ${said(x.checkers[n])} -> ${said(y.checkers[n])}`).join(', ')})` : ''}`);
  }
  const gates = GATES.filter((g) => a.gates[g].verdict !== b.gates[g].verdict);
  if (gates.length) out.push(`release checks: ${gates.map((g) => `${g} ${a.gates[g].verdict} -> ${b.gates[g].verdict}`).join(', ')}`);
  if (out.length === 1) out.push('same: counts, hashes, pictures and release checks');
  return out;
}

/**
 * Do the records of one commit (one per OS) agree on what must not depend on the OS: the
 * manifest hash of each build (ROADMAP N4) and the state hash of each example? Empty when
 * they do; otherwise one line per thing that differs, naming each OS's value.
 */
export function disagreements(records: Evidence[]): string[] {
  const out: string[] = [];
  const commits = [...new Set(records.map((r) => r.commit.replace(/\+changes$/, '')))];
  if (commits.length > 1) out.push(`not one commit: ${commits.map(short).join(', ')}`);
  const compare = (what: string, get: (r: Evidence) => Record<string, string> | null | undefined) => {
    const have = records.filter((r) => get(r));
    if (have.length < records.length) out.push(`${what}: missing on ${records.filter((r) => !get(r)).map((r) => r.os).join(', ')}`);
    const names = [...new Set(have.flatMap((r) => Object.keys(get(r)!)))].sort();
    for (const n of names) {
      const vals = have.map((r) => get(r)![n]);
      if (new Set(vals).size > 1) out.push(`${what} ${n}: ${have.map((r, i) => `${r.os}=${vals[i]?.slice(0, 12) ?? '-'}`).join(' ')}`);
    }
  };
  compare('build manifest', (r) => r.build?.manifest);
  // What check says of each 3D part is worked out from the file's bytes in a fixed order: the same on every OS.
  if (records.some((r) => r.assets)) compare('asset report', (r) => r.assets && Object.fromEntries(Object.entries(r.assets.files).map(([k, v]) => [k, v.digest])));
  // The mutants come from a seed and no checker's answer hangs on the clock: every verdict is the same.
  if (records.some((r) => r.mutation)) compare('mutation score', (r) => r.mutation && { digest: r.mutation.digest });
  compare('state hash', (r) => r.hashes && Object.fromEntries(Object.entries(r.hashes.scenes).map(([k, v]) => [k, v.hash])));
  return out;
}

const short = (c: string) => (/^[0-9a-f]{40}/.test(c) ? c.slice(0, 7) + c.slice(40) : c);
const sign = (n: number) => (n > 0 ? `+${n}` : String(n));
