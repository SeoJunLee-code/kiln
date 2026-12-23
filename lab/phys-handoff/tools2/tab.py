import re,collections,sys
T=collections.OrderedDict(); vs=[]
for l in open(sys.argv[1]):
    m=re.match(r'\[(\w+) (.*?)\] (box\dd) (.*)',l)
    if not m: continue
    v,a,e,r=m.groups()
    if v not in vs: vs.append(v)
    x=re.search(r'over 1.2 (\d+)/\d+.*most ([\d.]+)',r); y=re.search(r'off by 5% (\d+)/\d+.*over twice (\d+)',r)
    k=(e,a); 
    if k in T and v in T[k]: k=(e,a+' (2)')
    T.setdefault(k,{})[v]=f'{x[1]} ({x[2]}x)' if x else f'{y[1]}/{y[2]}' if y else r[:40]
print(vs)
for k,d in sorted(T.items()): print(*k,'|',' | '.join(d.get(v,'-') for v in sorted(vs,key=str)))
print(sorted(vs,key=str))
