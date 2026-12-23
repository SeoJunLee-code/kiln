# d.py PATTERN TREE TREE .. : of each ruler, the lines that are not the same in all trees; the common head of a line once, then what each has
import sys,glob,os,re
S=os.environ['S']; pat=sys.argv[1]; T=sys.argv[2:]; w=int(os.environ.get('CUT','170'))
names=[l.split()[0] for l in open(S+'/tools/jobs.txt')]
for n in names:
    if not re.search(pat,n): continue
    L={}
    for t in T:
        p=f'{S}/out/{n}.{t}.txt'
        L[t]=[l.rstrip().replace(S,'') for l in open(p)][:-1] if os.path.exists(p) else None
    have=[t for t in T if L[t] is not None]; k=max((len(L[t]) for t in have),default=0); same=0; print('##',n,'' if len(have)==len(T) else 'missing: '+' '.join(t for t in T if t not in have))
    for i in range(k):
        v=[L[t][i] if i<len(L[t]) else '-' for t in have]
        if len(set(v))==1: same+=1; continue
        h=os.path.commonprefix(v); h=h[:max(h.rfind(' ',0,len(h)),0)+1]
        print('  '+h[:110])
        for t,x in zip(have,v): print(f'     {t:6} {x[len(h):][:w]}')
    print('  same lines:',same)
