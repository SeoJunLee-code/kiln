// Summary of a V8 .cpuprofile (node --cpu-prof): the functions with the most self time, and the
// ones with the most inclusive time with who calls them.
//
//   node bench/profsum.ts FILE.cpuprofile [--top 25] [--inclusive 15] [--callers 3]
//
// Self time: the samples whose top frame is the function. Inclusive: the samples with the
// function anywhere on the stack, each sample counted once however often the function recurs.
// A function is its name, file and line (url:line, 1-based); file paths are shown from the repo.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Frame = { functionName: string; url: string; lineNumber: number; columnNumber: number };
type PNode = { id: number; callFrame: Frame; hitCount?: number; children?: number[] };
type Profile = { nodes: PNode[]; startTime: number; endTime: number; samples: number[]; timeDeltas: number[] };

const file = process.argv[2];
if (!file) { console.error('usage: node bench/profsum.ts FILE.cpuprofile [--top 25] [--inclusive 15] [--callers 3]'); process.exit(2); }
const opt = (name: string, def: number): number => { const i = process.argv.indexOf(name); return i >= 0 ? Number(process.argv[i + 1]) : def; };
const TOP = opt('--top', 25), INCL = opt('--inclusive', 15), CALLERS = opt('--callers', 3);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..') + '/';

const p: Profile = JSON.parse(readFileSync(file, 'utf8'));
const byId = new Map<number, PNode>(), parent = new Map<number, number>();
for (const n of p.nodes) byId.set(n.id, n);
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);

const where = (f: Frame): string => {
  let u = f.url.replace(/^file:\/\//, '');
  if (u.startsWith(ROOT)) u = u.slice(ROOT.length);
  else if (u.startsWith('node:')) u = u;
  else if (u) u = u.split('/').slice(-2).join('/');
  return u ? `${u}:${f.lineNumber + 1}` : '';
};
const keyOf = (n: PNode): string => `${n.callFrame.functionName || '(anonymous)'} ${where(n.callFrame)}`.trim();

// Time per sample: the delta to the next sample (the last gets the mean).
const self = new Map<number, number>();
const total = (p.endTime - p.startTime) / 1000;
for (let i = 0; i < p.samples.length; i++) {
  const dt = (i + 1 < p.timeDeltas.length ? p.timeDeltas[i + 1] : (p.endTime - p.startTime) / p.samples.length) / 1000;
  self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + dt);
}

const selfBy = new Map<string, number>(), inclBy = new Map<string, number>(), callers = new Map<string, Map<string, number>>();
for (const [id, t] of self) {
  const n = byId.get(id)!, k = keyOf(n);
  selfBy.set(k, (selfBy.get(k) ?? 0) + t);
  // Up the stack: each function once per sample; its caller is the frame just above its first (innermost) appearance.
  const seen = new Set<string>();
  for (let cur: number | undefined = id; cur !== undefined; cur = parent.get(cur)) {
    const cn = byId.get(cur)!, ck = keyOf(cn);
    if (seen.has(ck)) continue;
    seen.add(ck);
    inclBy.set(ck, (inclBy.get(ck) ?? 0) + t);
    const up = parent.get(cur), uk = up === undefined ? '(top)' : keyOf(byId.get(up)!);
    const m = callers.get(ck) ?? new Map<string, number>();
    m.set(uk, (m.get(uk) ?? 0) + t);
    callers.set(ck, m);
  }
}

const pct = (v: number): string => ((100 * v) / total).toFixed(1).padStart(5);
const msf = (v: number): string => v.toFixed(0).padStart(7);
console.log(`profile ${file}: ${total.toFixed(0)} ms, ${p.samples.length} samples`);
console.log(`\ntop ${TOP} by self time\n${'ms'.padStart(7)} ${'%'.padStart(5)}  function url:line`);
for (const [k, v] of [...selfBy].sort((a, b) => b[1] - a[1]).slice(0, TOP)) console.log(`${msf(v)} ${pct(v)}  ${k}`);

// Inclusive: the wrappers every sample is under ((root), the CLI's own entry) say nothing; left out.
const SKIP = /^\((root|program|idle|garbage collector)\)|^(\(anonymous\) |)(node:|$)/;
console.log(`\ntop ${INCL} by inclusive time (callers: share of that function's inclusive time)\n${'ms'.padStart(7)} ${'%'.padStart(5)}  function url:line`);
const incl = [...inclBy].filter(([k, v]) => !SKIP.test(k) && v < total * 0.995).sort((a, b) => b[1] - a[1]).slice(0, INCL);
for (const [k, v] of incl) {
  console.log(`${msf(v)} ${pct(v)}  ${k}`);
  const cs = [...(callers.get(k) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, CALLERS);
  for (const [c, t] of cs) console.log(`${''.padStart(14)}  <- ${((100 * t) / v).toFixed(0).padStart(3)}%  ${c}`);
}
