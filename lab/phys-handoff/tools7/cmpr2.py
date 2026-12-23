import json,sys
def load(p):
    d={}
    for l in open(p):
        r=json.loads(l)
        if 'scene' in r: d.setdefault(r['scene'],[]).append(r)
    return d
o,n=load(sys.argv[1]),load(sys.argv[2])
def flat(r,pre=''):
    out={}
    for k,v in r.items():
        if isinstance(v,dict): out.update(flat(v,pre+k+'.'))
        elif isinstance(v,(int,float)) and not isinstance(v,bool): out[pre+k]=v
    return out
for s in n:
    O=[flat(r) for r in o[s]]; N=[flat(r) for r in n[s]]
    for k in O[0]:
        if 'seed' in k or 'ms' in k.lower(): continue
        a=[r.get(k,0) for r in O]; b=[r.get(k,0) for r in N]
        ma,mb=sum(a)/len(a),sum(b)/len(b); spread=max(max(a)-min(a),max(b)-min(b))
        if abs(mb-ma)>max(spread*0.5,abs(ma)*0.04,1e-6): print(f'{s:16s} {k.split(".")[-1]:15s} old {ma:11.5g} [{min(a):.4g},{max(a):.4g}] new {mb:11.5g} [{min(b):.4g},{max(b):.4g}]')
