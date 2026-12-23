import re
H=re.compile(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',re.S)
p='src/lint.ts'; s=open(p).read()
def f(m):
    b=m.group(2); i=b.index("    // Ice and trampolines"); assert 'K387' in b[:i] and 'K387' not in b[i:]; return b[i:]
open(p,'w').write(H.sub(f,s))
p='src/rigid.ts'; s=open(p).read()
def g(m):
    assert 'const desc = jointDesc' in m.group(2); return m.group(2).replace('jointDesc(w, link, id, to)','jointDesc(w, id, to, link)')
open(p,'w').write(H.sub(g,s))
