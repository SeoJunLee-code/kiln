#!/usr/bin/env python3
"""ticks.py COST.ts ROUNDS SCENE[:--flag:value..] ... -- NAME=ROOT[,BOX3D_BUILD_DIR] ... : ticks.ts for each in turn, a new process each, two at a time on two cores each; medians, and the median ratio to the first by round (seeds 7, 8, ...)."""
import subprocess, sys, json, statistics as st, os
from concurrent.futures import ThreadPoolExecutor
cost, rounds = sys.argv[1], int(sys.argv[2]); i = sys.argv.index('--'); scenes = sys.argv[3:i]; vs = [a.split('=') for a in sys.argv[i + 1:]]
here = os.path.dirname(os.path.abspath(__file__))
def one(core, sc, spec, seed):
    root, *build = spec.split(','); name, *extra = sc.split(':'); env = {**os.environ, 'KILN_BOX3D_BUILD': os.environ.get('BUILD', 'compat'), **({'KILN_BOX3D_DIR': build[0]} if build else {})}
    o = subprocess.run(['taskset', '-c', core, 'node', here + '/ticks.ts', cost, '--root', root, '--scene', name, '--seed', str(seed), *extra], capture_output=True, text=True, env=env)
    return json.loads(o.stdout) if o.returncode == 0 else sys.exit(o.stderr[:600])
def lane(job):
    core, sc = job; got = [[] for _ in vs]
    for n in range(rounds):
        for k in (range(len(vs)) if n % 2 == 0 else reversed(range(len(vs)))): got[k].append(one(core, sc, vs[k][1], 7 + n))
    out = []
    for k, (name, _) in enumerate(vs):
        m = {q: st.median(x[q] for x in got[k]) for q in ('first', 'p50', 'p95', 'mean')}; r = {q: st.median(a[q] / b[q] for a, b in zip(got[k], got[0])) for q in m}
        out.append(f'{sc:26} {name:6} first {m["first"]:6.1f} p50 {m["p50"]:6.2f} p95 {m["p95"]:6.2f} mean {m["mean"]:6.2f}   ' + ' '.join(f'x{r[q]:.2f}' for q in m))
    return '\n'.join(out)
with ThreadPoolExecutor(2) as ex:
    for o in ex.map(lane, [(('0,1', '2,3')[j % 2], s) for j, s in enumerate(scenes)]): print(o, flush=True)
