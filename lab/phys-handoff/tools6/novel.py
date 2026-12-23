import subprocess as sp,sys,difflib
M=sys.argv[1]; B='443e7e51'
def show(r,f):
    p=sp.run(['git','show',f'{r}:{f}'],capture_output=True,text=True); return p.stdout.split('\n') if p.returncode==0 else []
heads={'543':'277a8891','545':'326b5791','529':'928f89b0','526':'0a21b1c8','551':'38841970'}
for f in sys.argv[2:]:
    m=show(M,f); known=set(); 
    for h in heads.values(): known|=set(show(h,f))
    base=show(B,f); novel=[l for l in m if l not in known]
    # lines some head added that are gone from merged
    ms=set(m); bs=set(show('origin/main',f)); lost=[]
    for n,h in heads.items():
        for l in show(h,f):
            if l not in bs and l not in ms and len(l.strip())>3: lost.append((n,l.strip()))
    print('##',f); [print('  NEW ',l.strip()[:200]) for l in novel]; [print('  GONE',n,l[:200]) for n,l in dict.fromkeys(lost)]
