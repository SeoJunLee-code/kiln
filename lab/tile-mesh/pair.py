#!/usr/bin/env python3
"""pair.py ROUNDS "SCENE [--flag value ...]" ROOT ROOT ... : pair.ts in ROUNDS new processes, one at a time (seeds 7, 8, ...); medians of the times and of the ratios, and the least and the most of the p95 ratio."""
import subprocess, sys, json, statistics as st, os
R, scene, roots = int(sys.argv[1]), sys.argv[2].split(), sys.argv[3:]; got = []
for n in range(R):
    o = subprocess.run(['node', os.path.dirname(os.path.abspath(__file__)) + '/pair.ts', scene[0], *roots, '--seed', str(7 + n), *scene[1:]], capture_output=True, text=True, env={**os.environ, 'KILN_BOX3D_BUILD': 'compat'})
    if o.returncode: sys.exit(o.stderr[:600])
    got.append(json.loads(o.stdout))
for k in range(len(roots)):
    m = [st.median(g[k][i] for g in got) for i in range(1, 9)]
    print(f'{sys.argv[2]:22} {got[0][k][0]:7} first {m[0]:6.1f} p50 {m[1]:6.3f} p95 {m[2]:6.3f} mean {m[3]:6.3f}  x{m[4]:.3f} x{m[5]:.3f} x{m[6]:.3f} x{m[7]:.3f}  p95 from x{min(g[k][7] for g in got):.2f} to x{max(g[k][7] for g in got):.2f}', flush=True)
