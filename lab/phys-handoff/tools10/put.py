import subprocess,sys,os
name,b,base,ref,patch=sys.argv[1:6]; K=os.environ['K']; D=os.environ['S']+'/'+name
def g(*a,**k): return subprocess.run(['git',*a],cwd=k.pop('cwd',D),check=True,stdout=subprocess.PIPE,**k).stdout
g('checkout','-q','-b',b,base); g('checkout','-q','up','--','.'); g('apply','--whitespace=nowarn',input=g('show',f'{ref}:{patch}',cwd=K)); g('add','-A'); g('commit','-q','--allow-empty','-m',b); print(name,g('diff','--shortstat',base,b).decode().strip())
