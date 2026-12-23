#!/usr/bin/env python3
"""cost.py DIR ROUNDS SCENE[:args] ... -- ROOT ... : two scenes at once, two cores each (one core each swells p95: the collector and the compiler share it), the roots in turn, seeds 7,8,..; medians, and ratios to the first root by seed."""
import subprocess, sys, json, statistics as st, os
from concurrent.futures import ThreadPoolExecutor
d, rounds = sys.argv[1], int(sys.argv[2]); i = sys.argv.index('--'); scenes, roots = sys.argv[3:i], sys.argv[i+1:]
here = os.path.dirname(os.path.abspath(__file__))
def lane(job):
    core, sc = job; name, *extra = sc.split(':'); got = {k: [] for k in range(len(roots))}
    for n in range(rounds):
        for k in (range(len(roots)) if n % 2 == 0 else reversed(range(len(roots)))):
            o = subprocess.run(['taskset', '-c', str(core), 'node', here + '/cost.ts', '--root', f'{d}/{roots[k]}', '--scene', name, '--seed', str(7 + n), *extra], capture_output=True, text=True)
            got[k].append(json.loads(o.stdout) if o.returncode == 0 else sys.exit(o.stderr[:500]))
    out = []
    for k, r in enumerate(roots):
        m = {q: st.median(x[q] for x in got[k]) for q in ('first', 'p50', 'p95', 'sum')}
        q = {q: st.median(a[q] / b[q] for a, b in zip(got[k], got[0])) for q in m}
        out.append(f'{sc:24} {r:6} first {m["first"]:7.1f} p50 {m["p50"]:7.2f} p95 {m["p95"]:7.2f} ms   x{q["first"]:.2f} x{q["p50"]:.2f} x{q["p95"]:.2f} sum x{q["sum"]:.2f}')
    return '\n'.join(out)
with ThreadPoolExecutor(2) as ex:
    for o in ex.map(lane, [(('0,1', '2,3')[j % 2], s) for j, s in enumerate(scenes)]): print(o, flush=True)
