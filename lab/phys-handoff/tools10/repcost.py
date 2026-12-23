import subprocess,re,statistics as st,os,sys
W=os.environ['W']; new=sys.argv[1:]
for on,l in (('box2d','40'),('box3d','36')):
    for n in new:
        r=[]
        for i in range(5):
            o=subprocess.run(['node',W+'/lifts/lab/lift-hero/cost.ts','--old',W+'/main','--new',W+'/'+n,'--physics',on,'--bodies','1000','--lifts',l,'--seeds','2'],capture_output=True,text=True).stdout
            x=[y for y in o.split('\n') if ' all ' in y][0]; r.append([tuple(map(float,g)) for g in re.findall(r'([\d.]+) -> ([\d.]+) \(([\d.]+)x\)',x)[:2]])
        print(on,'pour on lifts',n,' '.join(f"{q} {st.median(y[k][2] for y in r):.3f} ({min(y[k][2] for y in r):.3f}-{max(y[k][2] for y in r):.3f})" for k,q in ((0,'p50'),(1,'p95'))),f"{st.median(y[1][0] for y in r):.3f} -> {st.median(y[1][1] for y in r):.3f} ms",flush=True)
