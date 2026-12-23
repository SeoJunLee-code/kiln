import re,os
os.chdir(os.environ['S']+'/out')
def rd(n,t):
    p=f'{n}.{t}.txt'; return open(p).read() if os.path.exists(p) else ''
def s(p,x): return sum(int(a) for a in re.findall(p,x))
T=['old','main','lifts','mir','loss','one']
for n in ('lift.hero2','lift.hero3'): print(n,'hero lift leapt',{t:[s(k+r' (\d+) ' if k=='leapt' else k+r' (\d+) \(' if k=='hero' else k+r' (\d+) wall',rd(n,t)) for k in ('hero','lift','leapt')] for t in T})
for n in ('lift.drop2','lift.drop3','lift.down2','lift.down3'): print(n,'lift floor thru',{t:[s(r'in the lift (\d+)',rd(n,t)),s(r'in the floor (\d+)',rd(n,t)),s(r'thru(?: the floor)? (\d+)',rd(n,t))] for t in T})
print('pressed',{t:s(r'left over 0.03 in (\d+)',rd('new.pressed1',t)+rd('new.pressed2',t)) for t in T})
for k in ('S','L','Ll'): print('skin',k,{t:[s(r'left in (\d+)',rd('new.skin'+k,t)),s(r'thru (\d+)',rd('new.skin'+k,t))] for t in T})
C={}
for t in T:
    for k in (1,2,3):
        for a,b,x in re.findall(r'box3d (\S+)\s+(\w+)\s*: \w+ late (\d+)',rd(f'new.cross{k}',t)): C.setdefault((a,b),{}).setdefault(t,0); C[a,b][t]+=int(x)
for k,v in C.items():
    if k[1]!='ball': print(k,v)
print('K3 tiles',{t:s(r'tiles: over 0.1 in (\d+)',rd('sink.K3',t)) for t in T}, 'others',{t:s(r'D (?:solid|ramp|plate): over 0.1 in (\d+)',rd('sink.K3',t)) for t in T})
for n in ('new.turn2','new.turn3','new.slip2','new.slip3'): print(n,'in thru',{t:[s(r'\bin (\d+)',rd(n,t)),s(r'thru (\d+)',rd(n,t))] for t in ('main','lifts','mir','one')})
