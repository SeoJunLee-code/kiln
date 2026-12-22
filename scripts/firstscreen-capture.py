# First windows of games people made, for scripts/firstscreen.ts (docs/FIRST-SCREEN-2026-12-22.ko.md): each game installed from
# the distribution runs in a virtual display of its own; its window is taken after 11 s (NAME.first.png), half a second on
# (first2), and after Return, space, Return, Return and a click (play, play2).
#   python3 scripts/firstscreen-capture.py OUTDIR LIST PARALLEL FIRST_DISPLAY     LIST: a line each, NAME COMMAND...
import subprocess as sp,sys,os,time,re,signal,tempfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import io,threading
out=sys.argv[1]; games=[l.split() for l in open(sys.argv[2])]
free=list(range(int(sys.argv[4]),int(sys.argv[4])+int(sys.argv[3]))); lock=threading.Lock()
def run(g):
    name,cmd=g[0],g[1:]
    with lock: n=free.pop()
    d=f':{n}'; home=tempfile.mkdtemp(prefix='h_'); env=dict(os.environ,DISPLAY=d,HOME=home,SDL_AUDIODRIVER='dummy',LIBGL_ALWAYS_SOFTWARE='1',XDG_RUNTIME_DIR=home,PATH='/usr/games:/usr/bin:/bin')
    env.pop('WAYLAND_DISPLAY',None)
    xv=sp.Popen(['Xvfb',d,'-screen','0','1024x768x24','-nolisten','tcp'],stderr=sp.DEVNULL); time.sleep(1.5)
    log=open(f'{out}/{name}.log','w'); p=sp.Popen(cmd,env=env,stdout=log,stderr=log,cwd=home,start_new_session=True)
    def geom():
        t=sp.run(['xwininfo','-root','-tree'],env=env,capture_output=True,text=True).stdout
        best=None
        for m in re.finditer(r' (\d+)x(\d+)\+(-?\d+)\+(-?\d+)  \+(-?\d+)\+(-?\d+)',t):
            w,h,_,_,x,y=map(int,m.groups())
            if w>=200 and h>=150 and w<=1024 and h<=768 and (best is None or w*h>best[2]*best[3]): best=(x,y,w,h)
        return best
    def shot(tag):
        r=sp.run(['import','-window','root','png:-'],env=env,capture_output=True)
        im=Image.open(io.BytesIO(r.stdout)).convert('RGB'); q=geom()
        if not q: return 'nowin'
        x,y,w,h=q; im=im.crop((max(0,x),max(0,y),min(1024,x+w),min(768,y+h))); im.save(f'{out}/{name}.{tag}.png'); return f'{w}x{h}'
    def key(*k):
        for a in k: sp.run(['xdotool','key','--delay','60',a],env=env,stderr=sp.DEVNULL); time.sleep(1.2)
    res=[]
    try:
        time.sleep(11); res.append(shot('first')); time.sleep(.5); shot('first2')
        key('Return','space','Return','Return'); sp.run(['xdotool','mousemove','512','384','click','1'],env=env); time.sleep(3)
        res.append(shot('play')); time.sleep(.5); shot('play2')
    except Exception as e: res.append(repr(e)[:80])
    try: os.killpg(p.pid,signal.SIGKILL)
    except Exception: res.append('exited')
    xv.terminate(); xv.wait()
    with lock: free.append(n)
    print(name,res,flush=True)
with ThreadPoolExecutor(int(sys.argv[3])) as ex: list(ex.map(run,games))
