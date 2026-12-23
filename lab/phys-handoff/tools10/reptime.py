# reptime.py N ON SCENES DIR...: fresh processes, median (min-max) of the ratio to the first DIR
import subprocess,sys,re,statistics as st,os
N=int(sys.argv[1]); W=os.environ['W']; D=sys.argv[4:]
for on in sys.argv[2].split(','):
    for sc in sys.argv[3].split(','):
        R=[]
        for i in range(N):
            o=subprocess.run(['node',W+'/rev/lab/review-536b/time.ts','--on',on,'--scene',sc]+[W+'/'+d for d in D],capture_output=True,text=True).stdout
            R.append([(float(a),float(b),float(c),float(d)) for a,b,c,d in re.findall(r'p50 ([\d.]+) \(([\d.]+)\) p95 ([\d.]+) \(([\d.]+)\)',o)])
        f=lambda j,k:f'{st.median(r[j][k] for r in R):.2f} ({min(r[j][k] for r in R):.2f}-{max(r[j][k] for r in R):.2f})'
        print(on,sc,' | '.join(f'{d} p50 {f(j,1)} p95 {f(j,3)} {st.median(r[j][2] for r in R):.3f} ms' for j,d in enumerate(D)),flush=True)
