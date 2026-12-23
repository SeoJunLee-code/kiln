# After a stall a world is put on one thread for K steps: what the recorded runs would have been. One thread's cost: the same round's run of it.
import re,json
S='/tmp/claude-0/s/691540739350/scratchpad/logs/'
one={};runs=[]
for f in ('lab2.log','lab3.log','lab4.log'):
    for l in open(S+f):
        m=re.search(r'raw (\S+) (\d+) (\[.*\])',l)
        if not m: continue
        a=json.loads(m[3])[1:]
        if m[1]=='plain:0:1': one[f,m[2]]=a
        elif not m[1].startswith('diag') : runs.append((f,m[2],m[1],a))
q=lambda a,x:sorted(a)[min(len(a)-1,int(x*len(a)))]
med=lambda a:sorted(a)[len(a)//2]
for name,sel in (('nap builds',lambda a:a.startswith('nap')),('all threaded',lambda a:True)):
  R=[r for r in runs if sel(r[2])]
  print(name,len(R),'runs')
  for K in (0,15,60,200):
    P=[];M=[];w=0;w95=0;hit=0
    for f,r,arm,a in R:
        o=one[f,r];out=[];cool=0;mean=0;h=0
        for i,x in enumerate(a):
            if cool>0: cool-=1; out.append(o[i]); continue
            out.append(x)
            if K and mean and x>30 and x>2.5*mean: cool=K;h=1
            else: mean=mean+(x-mean)/8 if mean else x
        hit+=h; P.append((q(out,.5),q(out,.95),q(out,.99),max(out))); w+=max(out)>max(o); w95+=q(out,.95)>q(o,.95)
    print(f"  one thread for {K:3} steps: used in {hit:2} runs; medians p50 {med([p[0] for p in P])} p95 {med([p[1] for p in P])} p99 {med([p[2] for p in P])} max {med([p[3] for p in P])}, worst {max(p[3] for p in P)}; slowest tick worse than one thread {w}, p95 worse {w95}")
