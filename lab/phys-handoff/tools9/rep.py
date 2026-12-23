# rep.py PHYS SCENE N NEW...: N fresh processes each, in turn; median (min-max) of the ratios
import subprocess,sys,re,statistics as st,os
P,C,N=sys.argv[1:4]; W=os.environ['W']; old=os.environ.get('OLD','lifts'); R={n:[] for n in sys.argv[4:]}
for i in range(int(N)):
    for n in sys.argv[4:]:
        o=subprocess.run(['node',W+'/lifts/lab/floor-sink/big.ts','--old',W+'/'+old,'--new',W+'/'+n,'--physics',P,'--bodies','1000','--scene',C,'--seeds',os.environ.get('SEEDS','6')],capture_output=True,text=True).stdout
        l=[x for x in o.split('\n') if ' all ' in x][0]; g=re.findall(r'([\d.]+) -> ([\d.]+) \(([\d.]+)x\)',l); s=re.search(r'sum ([\d.]+)x',l)
        R[n].append((float(g[0][2]),float(g[1][2]),float(s[1]),float(g[1][0]),float(g[1][1])))
for n,r in R.items():
    f=lambda k:f'{st.median(x[k] for x in r):.3f} ({min(x[k] for x in r):.3f}-{max(x[k] for x in r):.3f})'
    print(f'{P} {C} {n:7} p50 {f(0)}  p95 {f(1)}  sum {f(2)}  ms {st.median(x[3] for x in r):.3f} -> {st.median(x[4] for x in r):.3f}',flush=True)
