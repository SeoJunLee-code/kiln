import re
H=re.compile(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',re.S)
p='src/physics.ts'; s=open(p).read()
s=H.sub(lambda m:m.group(1).replace('still: new Set(), placed','still: new Set(), fresh: new Set(), placed'),s); assert 'fresh: new Set(), placed' in s; open(p,'w').write(s)
p='src/rigid.ts'; s=open(p).read()
def g(m):
    a=m.group(1)
    if 'w.link = link' in a: return a.replace('still: new Set(), placed','still: new Set(), fresh: new Set(), placed')
    assert 'removeBody' in a; return a.replace('still.delete(id); placed','still.delete(id); link.fresh.delete(id); placed')
open(p,'w').write(H.sub(g,s))
p='docs/PHYSICS-GOAL-2026-12-22.ko.md'; s=open(p).read()
def d(m):
    a=m.group(1).split('\n'); b=m.group(2).split('\n'); return '\n'.join([b[0]]+a[1:])
open(p,'w').write(H.sub(d,s))
