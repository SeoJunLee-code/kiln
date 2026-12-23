import json,sys,collections
def L(f):
    p=json.load(open(f)); N={n['id']:n for n in p['nodes']}; t=collections.Counter()
    for s,d in zip(p['samples'],p['timeDeltas']):
        c=N[s]['callFrame']; t[c['functionName'] or '?']+=d
    return t
fs=sys.argv[1:]; h=len(fs)//2; a=collections.Counter(); b=collections.Counter()
for f in fs[:h]: a.update(L(f))
for f in fs[h:]: b.update(L(f))
d={k:(b[k]-a[k])/1000/h for k in set(a)|set(b)}
for k,v in sorted(d.items(),key=lambda x:-abs(x[1]))[:22]: print(f'{k:36} {a[k]/1000/h:7.1f} {b[k]/1000/h:7.1f} {v:+.1f}')
print('sum',sum(a.values())/1000/h,sum(b.values())/1000/h)
