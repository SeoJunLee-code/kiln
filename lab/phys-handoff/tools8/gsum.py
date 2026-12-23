# sums every number of each gate line over seeds, per variant
import re,sys,glob,os,collections
S=os.environ['S']; V=sys.argv[1].split(','); 
for p in 'rooms row push slow carry rowload'.split():
    T={}
    for k in V:
        D=collections.OrderedDict()
        for f in sorted(glob.glob(f'{S}/g-{k}-*-{p}.txt')):
            for i,l in enumerate(open(f)):
                l=l.rstrip().split(' ',1)[1]; lab=re.sub(r'=[-\d./]+','=#',l); D.setdefault((i,lab),[]).append([float(x) for x in re.findall(r'=(-?\d+\.?\d*)',l)])
        T[k]=D
    for key in T[V[0]]:
        a=[[round(sum(c),3) for c in zip(*T[k].get(key,[[]]))] for k in V]
        if len(set(map(str,a)))>1 or p=='rooms': print(p,key[1][:120],'|',' | '.join(f'{k}{x}' for k,x in zip(V,a)))
