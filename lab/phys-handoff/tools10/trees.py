# trees.py NAME SRC PATCHPATH : a git repo of an engine's C tree in a NEW folder NAME, one branch for each PR's patch.
import subprocess, sys, os
name, src, patch = sys.argv[1:4]
K = os.environ['K']; D = os.path.join(os.environ['S'], name)
mir = os.environ.get('MIR', 'origin/claude/mirror-last')
os.mkdir(D)  # fails when it is there: nothing is overwritten
def g(*a, **k): return subprocess.run(['git', *a], cwd=k.pop('cwd', D), check=True, stdout=subprocess.PIPE, **k).stdout
subprocess.run(['tar', 'x', '-C', D], input=g('archive', 'HEAD', cwd=src), check=True)
g('init', '-q'); g('config', 'commit.gpgsign', 'false'); g('config', 'core.autocrlf', 'false')
g('add', '-Af'); g('commit', '-q', '-m', 'up'); g('branch', 'up')
def put(b, base, ref):
    g('checkout', '-q', '-b', b, base)
    g('checkout', '-q', 'up', '--', '.')
    g('apply', '--whitespace=nowarn', input=g('show', f'{ref}:{patch}', cwd=K))
    g('add', '-A'); g('commit', '-q', '--allow-empty', '-m', b)
    print(b, g('diff', '--shortstat', base, b).decode().strip())
put('main', 'up', 'origin/main'); put('lifts', 'main', '8612b37'); put('mir', 'lifts', mir)
put('arm', 'main', 'cbd2dacd'); put('thr', 'main', '7a2bc1fb')
