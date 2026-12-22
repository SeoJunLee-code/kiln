// Specs made at random, each of which can be built for sure (its sizes are some of those a first layout
// of the same words gives), through the whole of scripts/make3d.ts:
//   node bench/compare3d/fuzz.ts FROM COUNT     seeds FROM to FROM + COUNT - 1; what fails is said with its spec
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { make3d } from '../../scripts/make3d.ts';
import { Planner } from '../../scripts/make3d/layout.ts';
import { faults } from '../../scripts/make3d/spec.ts';
const from = +(process.argv[2] ?? 1), count = +(process.argv[3] ?? 100);
const C = ['black','white','gray','red','orange','yellow','green','blue','purple','pink','brown'], D = ['width','height','depth'], X = ['x','y','z'];
let ok = 0, slow = 0; const seen: Record<string, number> = {};
for (let seed = from; seed < from + count; seed++) {
  let r = (seed * 2654435761) >>> 0; const rnd = () => { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)], n = 2 + Math.floor(rnd() * 4), colors = [...C].sort(() => rnd() - 0.5), parts: any[] = [];
  for (let i = 0; i < n; i++) {
    const p: any = { role: `p${i}`, count: 1, color: colors[i] };
    if (i) {
      const of = `p${Math.floor(rnd() * i)}`, w = pick(['above','below','left','right','front','front','back','sides','inside','corners','above','inside']);
      p.place = [{ word: w, of }];
      if (w === 'sides') p.count = pick([2, 2, 4]); else if (w === 'corners') p.count = pick([4, 4, 8]);
      else if (rnd() < 0.5) {
        p.count = 2 + Math.floor(rnd() * 5);
        // a row or a ring along the way the word stacks on fights with it only for `of` things one behind another: leave those out
        const ax = ({ above: 'y', below: 'y', left: 'x', right: 'x', front: 'z', back: 'z' } as any)[w];
        if (rnd() < 0.5) p.place.push({ word: 'row', along: pick(X.filter((a) => a !== ax)) });
        else if (rnd() < 0.7) p.place.push({ word: 'ring', about: ax ?? pick(X) });
      }
    } else if (rnd() < 0.15) { p.count = 2 + Math.floor(rnd() * 3); if (rnd() < 0.5) p.place = [{ word: 'row', along: pick(X) }]; }
    parts.push(p);
  }
  const m = Math.floor(rnd() * n);
  for (const i of new Set([m, rnd() < 0.3 ? Math.floor(rnd() * n) : m])) {
    const p = parts[i], kind = pick(['turn','slide','spin']); p.move = { kind, axis: pick(X) };
    if (p.place?.some((q: any) => q.word === 'ring') && rnd() < 0.8) { p.move.axis = p.place.find((q: any) => q.word === 'ring').about; p.move.together = true; } else if (p.count > 1 && rnd() < 0.3) p.move.together = true;
    if (kind === 'turn') p.move.amount = 10 + Math.floor(rnd() * 34) * 5; if (kind === 'slide') p.move.amount = +(0.05 + rnd()).toFixed(2);
  }
  for (const p of parts) { const q = p.place?.find((w: any) => w.of), h = q && parts.find((x) => x.role === q.of); if (h?.move && !p.move && rnd() < 0.7 && (p.count === 1 || h.count === 1 || h.move.together || p.count % h.count === 0)) p.with = h.role; }
  const k = 10 ** (rnd() * 2 - 1), size: any = {}; D.forEach((d) => { if (rnd() < 0.7) size[d] = +(k * (0.3 + rnd())).toPrecision(2); }); if (!Object.keys(size).length) size.height = +k.toPrecision(2);
  const spec: any = { name: `fuzz ${seed}`, size, parts };
  // Sizes that fit for sure: some of those a first layout gives.
  const l0 = new Planner(spec).best();
  if (l0.broken.length) { seen['no layout'] = (seen['no layout'] ?? 0) + 1; continue; }
  parts.forEach((p, i) => {
    const ps = l0.pieces.filter((x) => x.part === i), s = ps[0].s.map((v) => v * l0.unit), same = ps.every((x) => x.s.every((v, a) => Math.abs(v * l0.unit - s[a]) < 1e-6 * l0.unit)), o: any = {};
    const f = (v: number) => +(v * 0.999).toPrecision(3);
    if (same) D.forEach((d, a) => { if (rnd() < 0.25) o[d] = f(s[a]); });
    if (rnd() < 0.2 && Math.min(...s) > 0.004 * l0.unit && !Object.keys(o).length) o.thick = f(Math.min(...s)); else if (rnd() < 0.15 && same && !Object.keys(o).length) o.long = f(Math.max(...s));
    if (Object.keys(o).length) p.size = o;
  });
  const bad = faults(spec);
  if (bad.length) { console.log('FAULT', seed, bad[0], JSON.stringify(spec)); continue; }
  const dir = mkdtempSync(join(tmpdir(), 'make3d-fuzz-'));
  const t0 = performance.now(); let v; try { v = await make3d(JSON.stringify(spec), dir); } catch (e) { v = { code: 9, lines: [(e as Error).stack!.split('\n').slice(0, 3).join(' ')] }; }
  slow = Math.max(slow, performance.now() - t0);
  if (!v.code) ok++; else console.log('FAIL', seed, v.lines.filter((x) => !/^(measure|check|play|fail)/.test(x)).slice(0, 2).join(' | '), JSON.stringify(spec));
  rmSync(dir, { recursive: true, force: true });
}
console.log(`ok ${ok}/${count} slowest ${Math.round(slow)}ms`, JSON.stringify(seen));
