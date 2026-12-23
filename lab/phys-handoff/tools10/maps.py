# maps.py N ROOT..: tile-seams/time.ts, a new process for each root and engine in turn; medians of the first tick, and the ratio to the first root by round
import subprocess,sys,re,os,statistics as st
W=os.environ['W']; N=int(sys.argv[1]); D=sys.argv[2:]; G={}
for on in ('box3d','box2d'):
    for n in range(N):
        for d in (D if n%2==0 else D[::-1]):
            o=subprocess.run(['node',W+'/one/lab/tile-seams/time.ts',W+'/'+d,on],capture_output=True,text=True).stdout
            for l in o.split('\n'):
                m=re.match(r'box\dd (\w+) ([\d.]+)',l)
                if m: G.setdefault((on,m[1]),{}).setdefault(d,[]).append(float(m[2]))
for (on,s),g in G.items(): print(on,s,' '.join(f'{d} {st.median(g[d]):.1f} ms x{st.median(a/b for a,b in zip(g[d],g[D[0]])):.2f}' for d in D))
