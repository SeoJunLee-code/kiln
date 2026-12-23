import sys
for n in sys.argv[2:]:
    p=f'{sys.argv[1]}/c{n}/src/physics_world.c'; s=open(p,newline='').read(); f=f'b{n}TreeStats b{n}World_CastShape('; i=s.index(f); a=f'\tfor ( int i = 0; i < b{n}_bodyTypeCount; ++i )'; j=s.index(a,i); nl='\r\n' if '\r\n' in s[i:j] else '\n'
    where='kb/box2d.patch' if n=='2' else 'k3/box3d.patch'
    s=s[:j]+f'\t// Kiln ({where}): the dynamic bodies alone. The glue passes over what a cast meets of the others, once each had been cast against in full.'+nl+f'\tfor ( int i = b{n}_dynamicBody; i < b{n}_bodyTypeCount; ++i )'+s[j+len(a):]
    open(p,'w',newline='').write(s)
