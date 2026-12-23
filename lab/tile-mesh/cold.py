#!/usr/bin/env python3
"""cold.py ROUNDS "SCENE [--flag value ...]" ROOT ROOT ... : the first tick of a game: a new process for each, in turn; the median and the least, in ms."""
import subprocess, sys, json, statistics as st, os
R, scene, roots = int(sys.argv[1]), sys.argv[2].split(), sys.argv[3:]; got = {r: [] for r in roots}
for n in range(R):
    for r in (roots if n % 2 == 0 else roots[::-1]):
        o = subprocess.run(['node', os.path.dirname(os.path.abspath(__file__)) + '/pair.ts', scene[0], r, '--again', '1', '--ticks', '1', *scene[1:]], capture_output=True, text=True, env={**os.environ, 'KILN_BOX3D_BUILD': 'compat'})
        if o.returncode: sys.exit(o.stderr[:600])
        got[r].append(json.loads(o.stdout)[0][1])
b = (st.median(got[roots[0]]), min(got[roots[0]]))
for r in roots: print(f'{sys.argv[2]:30} {r.split("/")[-1]:8} first tick, cold: median {st.median(got[r]):6.1f} least {min(got[r]):6.1f}  x{st.median(got[r]) / b[0]:.2f} x{min(got[r]) / b[1]:.2f}')
