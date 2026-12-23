import re
p='src/rigid.ts'; s=open(p).read()
H=lambda s:re.compile(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',re.S)
def f(m):
    a,b=m.group(1),m.group(2)
    if 'w.link = link' in a: return a.replace('maps: new Set()','maps: new Map()')
    if 'const all' in a: return a.replace('...maps])]','...maps.keys()])]')
    if 'eachCell(w, id' in a: return b
    raise Exception(a)
s=H(s).sub(f,s); assert 'eachCell' not in s; open(p,'w').write(s)
p='tests/box2d.test.ts'; t=open(p).read(); t=H(t).sub(lambda m:"const PINNED = 'b7e3ac85';\n",t); open(p,'w').write(t)
