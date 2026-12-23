import re,sys
H=re.compile(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',re.S)
p='src/guide.ts'; s=open(p).read()
s=H.sub('''rigid ... damp=0.1 spin=0.1 loses that share of speed and of turning each second.
ccd=1 for bullets. rot (spin= too) is its start. 2D (no eye): bodies stay on x/y.
A ramp: solid + rot 20 axis=x (or quat): all go on it as drawn.
A pile sags, a joint opens (test: sunk, loose): world substeps=8 (4-16; slower).
''',s); open(p,'w').write(s)
for p,h in zip(('tests/box2d.test.ts','tests/rigid2d.test.ts'),sys.argv[1:]):
    s=open(p).read(); s=H.sub(f"const PINNED = '{h}';\n",s); open(p,'w').write(s)
